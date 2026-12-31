// ブラウザに一覧の画面を配り、一覧（pj ls --json --watch の行）を WebSocket で流す http のサーバー。
// 画面のファイルは build の成果物（staticDir）をそのまま配る。受けてよいリクエストかは guard.ts で確かめる

import { randomBytes } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { createReadStream } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { Duplex } from "node:stream";
import { WebSocketServer, type WebSocket } from "ws";
import { refusalOf, sendAnswer } from "./answer.ts";
import { attachmentHeaders, findAttachment, servable } from "./attachments.ts";
import { allowedHostsOf, checkRequest, cookieNameOf, isAllowedHost, tokenMatches, type Guard } from "./guard.ts";
import { ListStream, PJ, type ListChange } from "./list-stream.ts";
import type { ServerMessage } from "../shared/protocol.ts";

export type ServerOptions = {
  // 一覧に出す project のフォルダ（1 つ以上。画面には、この順に並ぶ）
  projects: string[];
  // 待ち受けるアドレスとポート（ポート 0 は空いている番号。テストで使う）
  host: string;
  port: number;
  // 待ち受けたアドレスのほかに受ける Host の値（手前に置いた proxy の名前）
  allowHosts?: string[];
  // 配る画面のファイルのフォルダ（build の成果物）
  staticDir: string;
  // テストで差し替える
  pj?: string;
  retryMs?: number;
  answerTimeoutMs?: number;
};

export type Running = {
  port: number;
  // 合言葉つきの、最初に開く URL
  url: string;
  token: string;
  close: () => Promise<void>;
};

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".map": "application/json; charset=utf-8",
};

// つながったままの相手が生きているかを確かめる間隔
const PING_MS = 30000;
// ブラウザから受ける 1 通の上限
const MAX_PAYLOAD = 64 * 1024;

function send(res: ServerResponse, status: number, body: string, headers: Record<string, string> = {}): void {
  res.writeHead(status, { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", ...headers });
  res.end(body);
}

// 画面のファイルに付けるヘッダ。ほかのサイトの枠の中に出させず、スクリプトと通信の先をこのサーバーだけにする。
// host は確かめた後の Host の値（WebSocket の先を名前で書く。'self' を ws: に当てないブラウザのため）
function pageHeaders(host: string): Record<string, string> {
  return {
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    "content-security-policy": [
      "default-src 'self'",
      `connect-src 'self' ws://${host} wss://${host}`,
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data:",
      // 添付（/attachment）を枠の中に出す
      "frame-src 'self'",
      "frame-ancestors 'none'",
      "base-uri 'none'",
      "form-action 'none'",
    ].join("; "),
  };
}

export async function startServer(options: ServerOptions): Promise<Running> {
  const { projects, host, staticDir } = options;
  const token = randomBytes(32).toString("base64url");
  const staticRoot = path.resolve(staticDir);
  const pj = options.pj ?? PJ;
  // project ごとに pj ls --json --watch を 1 本ずつ流す。1 本が終わっても、ほかの project の一覧は流れ続ける
  const streams = new Map(projects.map((project) => [project, new ListStream(project, { pj, retryMs: options.retryMs })]));
  // listen の後に、決まったポートで埋める
  const guard: Guard = { allowedHosts: new Set(), token, cookieName: "" };

  async function serveFile(res: ServerResponse, pathname: string, hostHeader: string, head: boolean): Promise<void> {
    let decoded: string;
    try {
      decoded = decodeURIComponent(pathname);
    } catch {
      send(res, 400, "パスを読めません");
      return;
    }
    const file = path.resolve(staticRoot, `.${decoded === "/" ? "/index.html" : decoded}`);
    // 配るのは画面のファイルのフォルダの中だけ
    if (file !== staticRoot && !file.startsWith(staticRoot + path.sep)) {
      send(res, 404, "ありません");
      return;
    }
    let body: Buffer;
    try {
      body = await readFile(file);
    } catch {
      send(res, 404, "ありません");
      return;
    }
    const ext = path.extname(file);
    res.writeHead(200, {
      "content-type": TYPES[ext] ?? "application/octet-stream",
      // 名前に中身の hash が入るファイル（assets/）は持ち続けてよい。入口の index.html は毎回読み直させる
      "cache-control": decoded.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-store",
      ...pageHeaders(hostHeader),
    });
    res.end(head ? undefined : body);
  }

  // 添付を配る。ブラウザからはパスを受けず、project の番号・thread の id・添付の名前で、いまの一覧（pj ls が渡したパス）から引く
  async function serveAttachment(res: ServerResponse, query: URLSearchParams, head: boolean): Promise<void> {
    const index = query.get("project");
    const project = index !== null && /^[0-9]+$/.test(index) ? projects[Number(index)] : undefined;
    const attachment = project === undefined ? null : findAttachment(streams.get(project)?.state.listing ?? null, query.get("thread"), query.get("name"));
    if (attachment === null || !(await servable(attachment.path))) {
      send(res, 404, "この添付はありません");
      return;
    }
    res.writeHead(200, attachmentHeaders(attachment));
    if (head) {
      res.end();
      return;
    }
    createReadStream(attachment.path).on("error", () => res.destroy()).pipe(res);
  }

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const hostHeader = req.headers.host;
    if (!isAllowedHost(hostHeader, guard.allowedHosts)) {
      send(res, 403, "Host が待ち受けたアドレスと違います");
      return;
    }
    if (req.method !== "GET" && req.method !== "HEAD") {
      send(res, 405, "この口は GET だけを受けます", { allow: "GET, HEAD" });
      return;
    }
    const url = new URL(req.url ?? "/", `http://${hostHeader}`);
    // 起動したときに出した URL（合言葉つき）で開いたら、合言葉を cookie に移して、合言葉の無い URL へ送り直す
    // （URL に残すと、ブラウザの履歴や画面の共有から読める）
    const given = url.searchParams.get("token");
    if (url.pathname === "/" && given !== null) {
      if (!tokenMatches(given, token)) {
        send(res, 401, "合言葉が違います。起動し直したなら、新しく出た URL から開いてください");
        return;
      }
      res.writeHead(302, {
        location: "/",
        "set-cookie": `${guard.cookieName}=${token}; HttpOnly; SameSite=Strict; Path=/`,
        "cache-control": "no-store",
        "referrer-policy": "no-referrer",
      });
      res.end();
      return;
    }
    const verdict = checkRequest(req.headers, guard, { needsOrigin: false });
    if (!verdict.ok) {
      send(res, verdict.status, verdict.reason);
      return;
    }
    if (url.pathname === "/attachment") {
      await serveAttachment(res, url.searchParams, req.method === "HEAD");
      return;
    }
    await serveFile(res, url.pathname, hostHeader as string, req.method === "HEAD");
  }

  const server: Server = createServer((req, res) => {
    handle(req, res).catch((e) => {
      if (!res.headersSent) send(res, 500, `サーバーの中で失敗しました: ${e instanceof Error ? e.message : String(e)}`);
      else res.end();
    });
  });

  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_PAYLOAD });
  const alive = new WeakSet<WebSocket>();

  function refuse(socket: Duplex, status: number, reason: string): void {
    const body = Buffer.from(reason);
    socket.end(`HTTP/1.1 ${status} ${status === 401 ? "Unauthorized" : "Forbidden"}\r\ncontent-type: text/plain; charset=utf-8\r\ncontent-length: ${body.length}\r\nconnection: close\r\n\r\n${reason}`);
  }

  // WebSocket は、Host・Origin・合言葉を確かめてからつなぐ（つないだ後の通信は、この確かめを通った相手だけ）
  server.on("upgrade", (req, socket, head) => {
    const verdict = checkRequest(req.headers, guard, { needsOrigin: true });
    if (!verdict.ok) {
      refuse(socket, verdict.status, verdict.reason);
      return;
    }
    if (new URL(req.url ?? "/", "http://x").pathname !== "/ws") {
      refuse(socket, 403, "この口はありません");
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit("connection", ws, req));
  });

  wss.on("connection", (ws: WebSocket) => {
    const say = (message: ServerMessage) => ws.send(JSON.stringify(message));
    // 最初に project の並びを送り、続けて、つないだ時点の一覧と理由をすぐ送る
    say({ type: "projects", projects });
    const unsubscribes: (() => void)[] = [];
    for (const [project, stream] of streams) {
      if (stream.state.listing !== null) say({ type: "listing", project, listing: stream.state.listing });
      if (stream.state.error !== "") say({ type: "listError", project, message: stream.state.error });
      unsubscribes.push(stream.subscribe((change: ListChange) => {
        if (change.listing !== undefined) say({ type: "listing", project, listing: change.listing });
        if (change.error !== undefined) say({ type: "listError", project, message: change.error });
      }));
    }
    // ブラウザからの 1 通。つなぐときに Host・Origin・合言葉を確かめてあるので、ここでは形と中身だけを確かめる
    ws.on("message", (data) => {
      let message: unknown;
      try {
        message = JSON.parse(String(data));
      } catch {
        return;
      }
      if (typeof message !== "object" || message === null) return;
      const { type, requestId, project: target, id, value } = message as Record<string, unknown>;
      if (type !== "answer" || typeof requestId !== "string" || requestId.length > 64) return;
      // 答えの送り先は、project のフォルダと id の組で決める（id は project をまたぐと重なる）
      const stream = typeof target === "string" ? streams.get(target) : undefined;
      const refusal = stream === undefined
        ? "この project は開いていません"
        : refusalOf(id, value, stream.state.listing?.threads.map((t) => t.id) ?? null);
      if (stream === undefined || refusal !== null) {
        say({ type: "answerResult", requestId, ok: false, error: refusal as string });
        return;
      }
      sendAnswer(pj, stream.project, id as string, value as string, options.answerTimeoutMs).then((result) => {
        if (ws.readyState === ws.OPEN) say({ type: "answerResult", requestId, ...result });
      });
    });
    alive.add(ws);
    ws.on("pong", () => alive.add(ws));
    ws.on("close", () => {
      for (const unsubscribe of unsubscribes) unsubscribe();
    });
    ws.on("error", () => ws.terminate());
  });

  // 返事の無い相手を切る（ブラウザを閉じずにつながりだけ切れたとき、購読を残さない）
  const pingTimer = setInterval(() => {
    for (const ws of wss.clients) {
      if (!alive.has(ws)) {
        ws.terminate();
        continue;
      }
      alive.delete(ws);
      ws.ping();
    }
  }, PING_MS);

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.port, host, () => resolve());
  });
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("待ち受けたポートを読めません");
  const port = address.port;
  guard.allowedHosts = allowedHostsOf(host, port, options.allowHosts);
  guard.cookieName = cookieNameOf(port);
  for (const stream of streams.values()) stream.start();

  return {
    port,
    url: `http://${host.includes(":") ? `[${host}]` : host}:${port}/?token=${token}`,
    token,
    close: () =>
      new Promise<void>((resolve) => {
        clearInterval(pingTimer);
        for (const stream of streams.values()) stream.close();
        for (const ws of wss.clients) ws.terminate();
        wss.close();
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}
