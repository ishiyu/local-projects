import { test } from "node:test";
import assert from "node:assert/strict";
import { request } from "node:http";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { WebSocket } from "ws";
import { attachmentHeaders, findAttachment, HTML_CSP, INERT_CSP, servable } from "../src/server/attachments.ts";
import { startServer } from "../src/server/server.ts";
import type { Attachment } from "../src/shared/protocol.ts";
import { FAKE_PJ, P, Q, attachment, fakePjDir, json, listing, thread, until } from "./helpers.ts";

type Reply = { status: number; headers: Record<string, string | string[] | undefined>; body: string };

function get(port: number, path: string, headers: Record<string, string> = {}, method = "GET"): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port, path, method, headers: { host: `127.0.0.1:${port}`, ...headers } }, (res) => {
      let body = "";
      res.setEncoding("utf8").on("data", (s) => {
        body += s;
      });
      res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body }));
    });
    req.on("error", reject);
    req.end();
  });
}

const url = (project: number | string, id: string, name: string) => `/attachment?${new URLSearchParams({ project: String(project), thread: id, name })}`;

test("添付は、いまの一覧の thread の id と名前で引く（一覧に無い thread・名前は引けない）", () => {
  const a = attachment("report.html", "html");
  const list = listing([{ ...thread("t001"), attachments: [a] }, thread("t002")]);
  assert.equal(findAttachment(list, "t001", "report.html"), a);
  assert.equal(findAttachment(list, "t001", "other.html"), null);
  assert.equal(findAttachment(list, "t001", "../report.html"), null);
  assert.equal(findAttachment(list, "t002", "report.html"), null, "attachments の項目が無い thread");
  assert.equal(findAttachment(list, "t009", "report.html"), null);
  assert.equal(findAttachment(list, null, "report.html"), null);
  assert.equal(findAttachment(list, "t001", null), null);
  assert.equal(findAttachment(null, "t001", "report.html"), null);
});

test("添付の HTML には、枠の外に出られず、どこにも通信できないヘッダを付ける", () => {
  const headers = attachmentHeaders(attachment("report.html", "html"));
  assert.equal(headers["content-type"], "text/html; charset=utf-8");
  assert.equal(headers["content-security-policy"], HTML_CSP);
  assert.equal(headers["x-content-type-options"], "nosniff");
  const csp = HTML_CSP.split("; ");
  // 別のタブで直接開いても、このサーバーと同じ origin にしない（allow-same-origin を付けない）
  assert.ok(csp.includes("sandbox allow-scripts"));
  assert.ok(!HTML_CSP.includes("allow-same-origin"));
  // fetch・WebSocket・EventSource を止める（答えを送る口と一覧を流す口にも、外のサーバーにもつなげない）
  assert.ok(csp.includes("connect-src 'none'"));
  assert.ok(csp.includes("default-src 'none'"));
  assert.ok(csp.includes("form-action 'none'"));
  assert.ok(csp.includes("base-uri 'none'"));
  assert.ok(csp.includes("frame-ancestors 'self'"));
  // 外の URL からスクリプト・画像・フォントを読み込めない
  for (const directive of csp) assert.ok(!/https?:|\*|'self'/.test(directive) || directive === "frame-ancestors 'self'", directive);
});

test("HTML のほかは、スクリプトを動かさないヘッダで配る。種類は pj ls の kind と拡張子で決め、知らないものは保存させる", () => {
  const image = attachmentHeaders(attachment("shot.PNG", "image"));
  assert.equal(image["content-type"], "image/png");
  assert.equal(image["content-security-policy"], INERT_CSP);
  assert.ok(INERT_CSP.startsWith("sandbox;"), "SVG を直接開いても、中のスクリプトを動かさない");
  assert.equal(attachmentHeaders(attachment("a.svg", "image"))["content-type"], "image/svg+xml");
  assert.equal(attachmentHeaders(attachment("notes.md", "file"))["content-type"], "text/plain; charset=utf-8");
  const zip = attachmentHeaders(attachment("データ.zip", "file"));
  assert.equal(zip["content-type"], "application/octet-stream");
  assert.equal(zip["content-disposition"], `attachment; filename*=UTF-8''${encodeURIComponent("データ.zip")}`);
  // 名前が .html でも、pj ls が html と言っていなければ HTML として配らない
  assert.equal(attachmentHeaders(attachment("page.html", "file"))["content-type"], "application/octet-stream");
  // kind が image でも、知らない拡張子は画像として配らない
  assert.equal(attachmentHeaders(attachment("x.bmp", "image"))["content-type"], "application/octet-stream");
});

// 添付の実物を置いたフォルダと、それを指す一覧を出す偽の pj でサーバーを動かす
async function setup() {
  const fake = await fakePjDir();
  const root = await mkdtemp(join(tmpdir(), "web-attach-"));
  const dist = join(root, "dist");
  const files = join(root, "files");
  await mkdir(dist);
  await mkdir(files);
  await writeFile(join(dist, "index.html"), "x");
  await writeFile(join(files, "report.html"), "<h1>報告</h1><script>document.title = 'ran'</script>");
  await writeFile(join(files, "chart.png"), "png の中身");
  await writeFile(join(root, "secret.txt"), "配ってはいけない");
  await symlink(join(root, "secret.txt"), join(files, "link.txt"));
  const at = (name: string, kind: Attachment["kind"]): Attachment => ({ ...attachment(name, kind), path: join(files, name) });
  const list = listing([
    { ...thread("t001"), attachments: [at("chart.png", "image"), at("gone.html", "html"), at("link.txt", "file"), at("report.html", "html")] },
    thread("t002"),
  ]);
  await fake.script("ls@p.1.sh", `echo ${json(list)}`);
  await fake.script("ls@q.1.sh", `echo ${json(listing([thread("t001")], Q))}`);
  const running = await startServer({ projects: [P, Q], host: "127.0.0.1", port: 0, staticDir: dist, pj: FAKE_PJ, retryMs: 50 });
  const cookie = `lp_web_${running.port}=${running.token}`;
  // サーバーが一覧を読めるまで待つ
  await until(async () => (await get(running.port, url(0, "t001", "report.html"), { cookie })).status === 200, "一覧が届く");
  const done = async () => {
    await running.close();
    await fake.remove();
    await rm(root, { recursive: true });
  };
  return { ...fake, running, port: running.port, cookie, root, files, done };
}

test("一覧にある添付を、名前で引いて配る。HTML には枠と通信を止めるヘッダが付く", async () => {
  const { port, cookie, done } = await setup();
  try {
    const html = await get(port, url(0, "t001", "report.html"), { cookie });
    assert.equal(html.status, 200);
    assert.match(html.body, /<h1>報告<\/h1>/);
    assert.equal(html.headers["content-type"], "text/html; charset=utf-8");
    assert.equal(html.headers["content-security-policy"], HTML_CSP);
    assert.equal(html.headers["cache-control"], "no-store");
    const image = await get(port, url(0, "t001", "chart.png"), { cookie });
    assert.equal(image.status, 200);
    assert.equal(image.headers["content-type"], "image/png");
    assert.equal(image.body, "png の中身");
    const head = await get(port, url(0, "t001", "report.html"), { cookie }, "HEAD");
    assert.equal(head.status, 200);
    assert.equal(head.body, "");
  } finally {
    await done();
  }
});

test("配るのは pj ls が渡したパスだけ。一覧に無い名前・thread・project、パスを指す名前、symlink、消えたファイルは配らない", async () => {
  const { port, cookie, root, files, done } = await setup();
  try {
    const refused = [
      url(0, "t001", "other.html"),
      url(0, "t001", "../secret.txt"),
      url(0, "t001", join(root, "secret.txt")),
      url(0, "t001", join(files, "report.html")),
      url(0, "t002", "report.html"),
      url(0, "t009", "report.html"),
      url(1, "t001", "report.html"),
      url(2, "t001", "report.html"),
      url(-1, "t001", "report.html"),
      url("0x0", "t001", "report.html"),
      url(P, "t001", "report.html"),
      "/attachment",
      "/attachment?project=0&thread=t001",
      // 一覧にはあるが、名前が添付のフォルダの外を指す symlink
      url(0, "t001", "link.txt"),
      // 一覧にはあるが、ファイルがもう無い
      url(0, "t001", "gone.html"),
    ];
    for (const path of refused) {
      const reply = await get(port, path, { cookie });
      assert.equal(reply.status, 404, path);
      assert.ok(!reply.body.includes("配ってはいけない"), path);
    }
    // パスをそのまま指しても、画面のファイルの口からは配らない
    assert.equal((await get(port, `/..%2ffiles%2freport.html`, { cookie })).status, 404);
  } finally {
    await done();
  }
});

test("添付も、合言葉の cookie と、待ち受けたアドレスの Host が無ければ配らない", async () => {
  const { port, cookie, done } = await setup();
  try {
    assert.equal((await get(port, url(0, "t001", "report.html"))).status, 401);
    assert.equal((await get(port, url(0, "t001", "report.html"), { cookie: `lp_web_${port}=wrong` })).status, 401);
    assert.equal((await get(port, url(0, "t001", "report.html"), { cookie, host: `evil.example:${port}` })).status, 403);
    assert.equal((await get(port, url(0, "t001", "report.html"), { cookie }, "POST")).status, 405);
  } finally {
    await done();
  }
});

test("sandbox の枠の中（Origin が null）からは、合言葉があっても WebSocket をつなげない（答えを送る口と一覧を流す口に届かない）", async () => {
  const { port, cookie, calls, done } = await setup();
  try {
    const status = await new Promise<number>((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, { headers: { cookie, origin: "null" } });
      ws.on("open", () => {
        ws.terminate();
        resolve(101);
      });
      ws.on("unexpected-response", (_req, res) => resolve(res.statusCode ?? 0));
      ws.on("error", (e) => {
        if (ws.readyState === WebSocket.CONNECTING) reject(e);
      });
    });
    assert.equal(status, 403);
    assert.ok((await calls()).every((line) => line.startsWith("ls ")));
  } finally {
    await done();
  }
});

test("symlink でない、ふつうのファイルだけを配ってよいとする", async () => {
  const root = await mkdtemp(join(tmpdir(), "web-servable-"));
  try {
    await mkdir(join(root, "real"));
    await writeFile(join(root, "real", "a.html"), "x");
    await symlink(join(root, "real"), join(root, "dir-link"));
    await symlink(join(root, "real", "a.html"), join(root, "real", "file-link.html"));
    assert.equal(await servable(join(root, "real", "a.html")), true);
    assert.equal(await servable(join(root, "dir-link", "a.html")), true, "フォルダの側の symlink は構わない");
    assert.equal(await servable(join(root, "real", "file-link.html")), false);
    assert.equal(await servable(join(root, "real")), false, "フォルダ");
    assert.equal(await servable(join(root, "real", "none.html")), false);
  } finally {
    await rm(root, { recursive: true });
  }
});
