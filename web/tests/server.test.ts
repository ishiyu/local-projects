import { test } from "node:test";
import assert from "node:assert/strict";
import { request } from "node:http";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { WebSocket } from "ws";
import { startServer } from "../src/server/server.ts";
import type { ServerMessage } from "../src/shared/protocol.ts";
import { FAKE_PJ, P, Q, fakePjDir, json, listing, thread, until } from "./helpers.ts";

type Reply = { status: number; headers: Record<string, string | string[] | undefined>; body: string };

// Host などのヘッダをそのまま決めて送る（fetch は Host と Origin を自分で決めるので使わない）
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

// 偽の pj と、画面のファイルの代わりのフォルダでサーバーを動かす
async function setup() {
  const fake = await fakePjDir();
  const root = await mkdtemp(join(tmpdir(), "web-static-"));
  const staticDir = join(root, "dist");
  await mkdir(join(staticDir, "assets"), { recursive: true });
  await writeFile(join(staticDir, "index.html"), "<!doctype html><title>画面</title>");
  await writeFile(join(staticDir, "assets/app-abc.js"), "console.log(1)");
  // 画面のファイルのフォルダの外に置く（配ってはいけないもの）
  await writeFile(join(root, "secret.txt"), "外のファイル");
  await fake.script("ls.1.sh", `echo ${json(listing([thread("t001")]))}`);
  const running = await startServer({ projects: [P], host: "127.0.0.1", port: 0, staticDir, pj: FAKE_PJ, retryMs: 50 });
  const { port, token } = running;
  const cookie = `lp_web_${port}=${token}`;
  const origin = `http://127.0.0.1:${port}`;
  const sockets: WebSocket[] = [];
  // WebSocket をつなぐ。つながったら届いた通をためる。断られたら返ってきた番号を返す
  const open = (headers: Record<string, string>, path = "/ws") =>
    new Promise<{ status: number; messages: ServerMessage[] }>((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}${path}`, { headers });
      sockets.push(ws);
      const messages: ServerMessage[] = [];
      ws.on("message", (data) => messages.push(JSON.parse(String(data))));
      ws.on("open", () => resolve({ status: 101, messages }));
      ws.on("unexpected-response", (_req, res) => {
        res.resume();
        resolve({ status: res.statusCode ?? 0, messages });
      });
      ws.on("error", (e) => {
        if (ws.readyState === WebSocket.CONNECTING) reject(e);
      });
    });
  const done = async () => {
    for (const ws of sockets) ws.terminate();
    await running.close();
    await fake.remove();
    await rm(root, { recursive: true });
  };
  return { ...fake, running, port, token, cookie, origin, open, done };
}

test("合言葉つきの URL で開くと、合言葉を cookie に移して、合言葉の無い URL へ送り直す", async () => {
  const { running, port, token, done } = await setup();
  try {
    assert.equal(running.url, `http://127.0.0.1:${port}/?token=${token}`);
    const reply = await get(port, `/?token=${token}`);
    assert.equal(reply.status, 302);
    assert.equal(reply.headers.location, "/");
    assert.deepEqual(reply.headers["set-cookie"], [`lp_web_${port}=${token}; HttpOnly; SameSite=Strict; Path=/`]);
    const wrong = await get(port, "/?token=wrong");
    assert.equal(wrong.status, 401);
    assert.equal(wrong.headers["set-cookie"], undefined);
  } finally {
    await done();
  }
});

test("合言葉の cookie が無いと画面を配らず、あると配る", async () => {
  const { port, cookie, done } = await setup();
  try {
    const without = await get(port, "/");
    assert.equal(without.status, 401);
    assert.match(without.body, /起動したときに出た URL/);
    assert.equal((await get(port, "/assets/app-abc.js")).status, 401);
    const page = await get(port, "/", { cookie });
    assert.equal(page.status, 200);
    assert.match(page.body, /画面/);
    assert.equal(page.headers["cache-control"], "no-store");
    assert.match(String(page.headers["content-security-policy"]), /default-src 'self'/);
    assert.match(String(page.headers["content-security-policy"]), new RegExp(`connect-src 'self' ws://127\\.0\\.0\\.1:${port} `));
    assert.match(String(page.headers["content-security-policy"]), /frame-ancestors 'none'/);
    const asset = await get(port, "/assets/app-abc.js", { cookie });
    assert.equal(asset.status, 200);
    assert.match(String(asset.headers["content-type"]), /^text\/javascript/);
    assert.match(String(asset.headers["cache-control"]), /immutable/);
  } finally {
    await done();
  }
});

test("待ち受けたアドレスと違う Host は、合言葉があっても断る（localhost の名前は受ける）", async () => {
  const { port, cookie, token, done } = await setup();
  try {
    assert.equal((await get(port, "/", { cookie, host: "evil.example" })).status, 403);
    assert.equal((await get(port, "/", { cookie, host: `evil.example:${port}` })).status, 403);
    assert.equal((await get(port, `/?token=${token}`, { host: `evil.example:${port}` })).status, 403);
    assert.equal((await get(port, "/", { cookie, host: `localhost:${port}` })).status, 200);
  } finally {
    await done();
  }
});

test("画面のファイルのフォルダの外は配らない。GET のほかは受けない", async () => {
  const { port, cookie, done } = await setup();
  try {
    assert.equal((await get(port, "/%2e%2e/secret.txt", { cookie })).status, 404);
    assert.equal((await get(port, "/..%2fsecret.txt", { cookie })).status, 404);
    assert.equal((await get(port, "/assets/%2e%2e/%2e%2e/secret.txt", { cookie })).status, 404);
    assert.equal((await get(port, "/nothing.js", { cookie })).status, 404);
    assert.equal((await get(port, "/%E0%A4%A", { cookie })).status, 400);
    const post = await get(port, "/", { cookie }, "POST");
    assert.equal(post.status, 405);
  } finally {
    await done();
  }
});

test("WebSocket は、Origin と合言葉がそろったときだけつなぎ、つないだ時点の一覧をすぐ送る", async () => {
  const { port, cookie, origin, open, calls, done } = await setup();
  try {
    assert.equal((await open({ cookie })).status, 403, "Origin が無い");
    assert.equal((await open({ cookie, origin: "http://evil.example" })).status, 403, "ほかのサイトの Origin");
    assert.equal((await open({ cookie, origin: `http://localhost:${port}` })).status, 403, "Host と違う名前の Origin");
    assert.equal((await open({ origin })).status, 401, "合言葉が無い");
    assert.equal((await open({ origin, cookie: `lp_web_${port}=wrong` })).status, 401, "合言葉が違う");
    assert.equal((await open({ cookie, origin: "http://evil.example", host: `evil.example:${port}` })).status, 403, "Host が違う");
    assert.equal((await open({ cookie, origin }, "/other")).status, 403, "無い口");
    const { status, messages } = await open({ cookie, origin });
    assert.equal(status, 101);
    await until(() => messages.length >= 2, "つないだ時点の一覧");
    assert.deepEqual(messages[0], { type: "projects", projects: [P] });
    assert.deepEqual(messages[1], { type: "listing", project: P, listing: listing([thread("t001")]) });
    // 断った接続では pj を起こしていない（一覧は起動のときの 1 本だけ）
    assert.deepEqual(await calls(), [`ls ${P} --json --watch`]);
  } finally {
    await done();
  }
});

test("一覧の変化と、pj ls が終わった理由とつなぎ直しが、つないだままのブラウザに届く", async () => {
  const fake = await fakePjDir();
  const root = await mkdtemp(join(tmpdir(), "web-static-"));
  await writeFile(join(root, "index.html"), "x");
  await fake.script("ls.1.sh", [
    `echo ${json(listing([thread("t001")]))}`,
    "/bin/sleep 0.4",
    `echo ${json(listing([thread("t001"), thread("t002", { tab: "作業中", group: "作業中" })]))}`,
    "/bin/sleep 0.2",
    "echo 'host から変化を受けられません' >&2",
    "exit 1",
  ].join("\n"));
  await fake.script("ls.2.sh", `echo ${json(listing([thread("t003")]))}`);
  const running = await startServer({ projects: [P], host: "127.0.0.1", port: 0, staticDir: root, pj: FAKE_PJ, retryMs: 50 });
  const ws = new WebSocket(`ws://127.0.0.1:${running.port}/ws`, { headers: { cookie: `lp_web_${running.port}=${running.token}`, origin: `http://127.0.0.1:${running.port}` } });
  try {
    const messages: ServerMessage[] = [];
    ws.on("message", (data) => messages.push(JSON.parse(String(data))));
    const listings = () => messages.filter((m) => m.type === "listing").map((m) => m.listing.threads.map((t) => t.id).join(","));
    const errors = () => messages.filter((m) => m.type === "listError").map((m) => m.message);
    await until(() => listings().includes("t001,t002"), "変わった後の一覧");
    await until(() => errors().some((e) => e.startsWith("pj ls が終わりました（host から変化を受けられません）")), "終わった理由");
    await until(() => listings().includes("t003"), "つなぎ直した後の一覧");
    assert.equal(errors().at(-1), "", "次の一覧で理由を消す");
    assert.deepEqual(listings(), ["t001", "t001,t002", "t003"]);
  } finally {
    ws.terminate();
    await running.close();
    await fake.remove();
    await rm(root, { recursive: true });
  }
});

test("--allow-host で足した名前の Host と、その名前の Origin を受ける", async () => {
  const fake = await fakePjDir();
  const root = await mkdtemp(join(tmpdir(), "web-static-"));
  await writeFile(join(root, "index.html"), "x");
  const running = await startServer({ projects: [P], host: "127.0.0.1", port: 0, allowHosts: ["mac.example.ts.net"], staticDir: root, pj: FAKE_PJ, retryMs: 50 });
  const cookie = `lp_web_${running.port}=${running.token}`;
  try {
    assert.equal((await get(running.port, "/", { cookie, host: "mac.example.ts.net" })).status, 200);
    assert.equal((await get(running.port, "/", { cookie, host: "other.example.ts.net" })).status, 403);
    const status = await new Promise<number>((resolve) => {
      const ws = new WebSocket(`ws://127.0.0.1:${running.port}/ws`, { headers: { cookie, host: "mac.example.ts.net", origin: "https://mac.example.ts.net" } });
      ws.on("open", () => {
        ws.terminate();
        resolve(101);
      });
      ws.on("unexpected-response", (_req, res) => resolve(res.statusCode ?? 0));
    });
    assert.equal(status, 101);
  } finally {
    await running.close();
    await fake.remove();
    await rm(root, { recursive: true });
  }
});

// つないだ WebSocket で 1 通送り、同じ requestId の結果を待つ
function ask(ws: WebSocket, message: Record<string, unknown>): Promise<ServerMessage> {
  return new Promise((resolve) => {
    const onMessage = (data: unknown) => {
      const reply = JSON.parse(String(data)) as ServerMessage;
      if (reply.type !== "answerResult" || reply.requestId !== message.requestId) return;
      ws.off("message", onMessage);
      resolve(reply);
    };
    ws.on("message", onMessage);
    ws.send(JSON.stringify(message));
  });
}

test("ブラウザからの答えを pj answer --value に渡し、結果を返す。一覧に無い thread・ほかの project・空の答えは pj を起こさずに断る", async () => {
  const fake = await fakePjDir();
  const root = await mkdtemp(join(tmpdir(), "web-static-"));
  await writeFile(join(root, "index.html"), "x");
  await fake.script("ls.1.sh", `echo ${json(listing([thread("t001"), thread("t002")]))}`);
  await fake.script("answer.2.sh", "echo 't002 の質問は回答済みです' >&2; exit 1");
  const running = await startServer({ projects: [P], host: "127.0.0.1", port: 0, staticDir: root, pj: FAKE_PJ, retryMs: 50 });
  const ws = new WebSocket(`ws://127.0.0.1:${running.port}/ws`, { headers: { cookie: `lp_web_${running.port}=${running.token}`, origin: `http://127.0.0.1:${running.port}` } });
  try {
    // つないだ時点の一覧が届く（= サーバーが一覧を読めている）のを待つ
    await new Promise<void>((resolve) => {
      const onMessage = (data: unknown) => {
        if ((JSON.parse(String(data)) as ServerMessage).type !== "listing") return;
        ws.off("message", onMessage);
        resolve();
      };
      ws.on("message", onMessage);
    });
    const answers = async () => (await fake.calls()).filter((line) => !line.startsWith("ls "));
    assert.deepEqual(await ask(ws, { type: "answer", requestId: "r1", project: P, id: "t001", value: "A。右にする" }), { type: "answerResult", requestId: "r1", ok: true });
    assert.deepEqual(await answers(), [`answer ${P} t001 --value A。右にする`]);
    assert.deepEqual(await ask(ws, { type: "answer", requestId: "r2", project: P, id: "t002", value: "B" }), { type: "answerResult", requestId: "r2", ok: false, error: "t002 の質問は回答済みです" });
    // ここから下は pj を起こさない
    const refused = [
      await ask(ws, { type: "answer", requestId: "r3", project: P, id: "t009", value: "A" }),
      await ask(ws, { type: "answer", requestId: "r4", project: "/other/project", id: "t001", value: "A" }),
      await ask(ws, { type: "answer", requestId: "r5", project: P, id: "t001", value: "   " }),
      await ask(ws, { type: "answer", requestId: "r6", project: P, id: "t001" }),
    ] as { ok: boolean; error: string }[];
    assert.deepEqual(refused.map((r) => r.ok), [false, false, false, false]);
    assert.match(refused[0].error, /t009 は一覧にありません/);
    assert.match(refused[1].error, /この project は開いていません/);
    assert.match(refused[2].error, /空です/);
    assert.match(refused[3].error, /形が読めません/);
    // 読めない通と、知らない種類の通は捨てる（落ちない）
    ws.send("{こわれた");
    ws.send(JSON.stringify({ type: "other", requestId: "r7" }));
    assert.deepEqual(await ask(ws, { type: "answer", requestId: "r8", project: P, id: "t001", value: "C" }), { type: "answerResult", requestId: "r8", ok: true });
    assert.equal((await answers()).length, 3);
  } finally {
    ws.terminate();
    await running.close();
    await fake.remove();
    await rm(root, { recursive: true });
  }
});

test("Origin か合言葉が違う相手は WebSocket をつなげないので、答えを送る口に届かない（pj answer を起こさない）", async () => {
  const { port, cookie, origin, open, calls, done } = await setup();
  try {
    const wrong: Record<string, string>[] = [{ cookie, origin: "http://evil.example" }, { origin }, { cookie }, { origin, cookie: `lp_web_${port}=wrong` }];
    for (const headers of wrong) {
      assert.notEqual((await open(headers)).status, 101);
    }
    // ページの読み込みの口（GET）に答えの形を付けても、何も起こさない
    assert.equal((await get(port, `/?type=answer&id=t001&value=A`, { cookie })).status, 200);
    assert.equal((await get(port, "/ws", { cookie }, "POST")).status, 405);
    assert.deepEqual(await calls(), [`ls ${P} --json --watch`]);
  } finally {
    await done();
  }
});

// 2 つの project（P と Q）でサーバーを動かし、WebSocket を 1 本つないで、届いた通をためる
async function setupTwo(scripts: Record<string, string>) {
  const fake = await fakePjDir();
  const root = await mkdtemp(join(tmpdir(), "web-static-"));
  await writeFile(join(root, "index.html"), "x");
  for (const [name, body] of Object.entries(scripts)) await fake.script(name, body);
  const running = await startServer({ projects: [P, Q], host: "127.0.0.1", port: 0, staticDir: root, pj: FAKE_PJ, retryMs: 50 });
  const ws = new WebSocket(`ws://127.0.0.1:${running.port}/ws`, { headers: { cookie: `lp_web_${running.port}=${running.token}`, origin: `http://127.0.0.1:${running.port}` } });
  const messages: ServerMessage[] = [];
  ws.on("message", (data) => messages.push(JSON.parse(String(data))));
  // project ごとの、届いた一覧の thread の id の並び
  const listings = (project: string) => messages.flatMap((m) => (m.type === "listing" && m.project === project ? [m.listing.threads.map((t) => t.id).join(",")] : []));
  const errors = (project: string) => messages.flatMap((m) => (m.type === "listError" && m.project === project ? [m.message] : []));
  const done = async () => {
    ws.terminate();
    await running.close();
    await fake.remove();
    await rm(root, { recursive: true });
  };
  return { ...fake, ws, messages, listings, errors, done };
}

test("project を 2 つ渡すと、project ごとに pj ls を 1 本ずつ流し、並びと、それぞれの一覧を送る。何も起きていない間は pj を呼ばない", async () => {
  const { messages, listings, calls, done } = await setupTwo({
    "ls@p.1.sh": `echo ${json(listing([thread("t001"), thread("t002")]))}`,
    "ls@q.1.sh": `echo ${json(listing([thread("t001", { title: "q の t001" })], Q))}`,
  });
  try {
    await until(() => listings(P).length === 1 && listings(Q).length === 1, "2 つの project の一覧");
    assert.deepEqual(messages[0], { type: "projects", projects: [P, Q] });
    assert.deepEqual(listings(P), ["t001,t002"]);
    assert.deepEqual(listings(Q), ["t001"]);
    // 一覧に変化が無い間、周期的に pj を呼ばない（子のプロセスは project ごとに 1 本のまま）
    await new Promise((r) => setTimeout(r, 400));
    assert.deepEqual((await calls()).sort(), [`ls ${P} --json --watch`, `ls ${Q} --json --watch`]);
  } finally {
    await done();
  }
});

test("片方の project の pj ls が終わっても、もう片方の一覧は流れ続ける。理由は終わった project にだけ付き、つなぎ直す", async () => {
  const { listings, errors, done } = await setupTwo({
    "ls@p.1.sh": [`echo ${json(listing([thread("t001")]))}`, "echo 'host から変化を受けられません' >&2", "exit 1"].join("\n"),
    "ls@p.2.sh": ["/bin/sleep 0.3", `echo ${json(listing([thread("t001"), thread("t002")]))}`].join("\n"),
    "ls@q.1.sh": [`echo ${json(listing([thread("t001")], Q))}`, "/bin/sleep 0.15", `echo ${json(listing([thread("t001"), thread("t003")], Q))}`].join("\n"),
  });
  try {
    await until(() => errors(P).some((e) => e.startsWith("pj ls が終わりました（host から変化を受けられません）")), "P の終わった理由");
    await until(() => listings(Q).includes("t001,t003"), "P が終わっている間の Q の変化");
    assert.deepEqual(errors(Q).filter(Boolean), [], "Q には理由が付かない（届くのは、一覧のたびの空の理由だけ）");
    await until(() => listings(P).includes("t001,t002"), "P のつなぎ直した後の一覧");
    assert.equal(errors(P).at(-1), "");
  } finally {
    await done();
  }
});

test("2 つの project に同じ id の thread があっても、答えは選んだ project の pj answer に渡る", async () => {
  const { ws, listings, calls, done } = await setupTwo({
    "ls@p.1.sh": `echo ${json(listing([thread("t001"), thread("t002")]))}`,
    "ls@q.1.sh": `echo ${json(listing([thread("t001")], Q))}`,
  });
  try {
    await until(() => listings(P).length === 1 && listings(Q).length === 1, "2 つの project の一覧");
    assert.deepEqual(await ask(ws, { type: "answer", requestId: "r1", project: Q, id: "t001", value: "A" }), { type: "answerResult", requestId: "r1", ok: true });
    assert.deepEqual(await ask(ws, { type: "answer", requestId: "r2", project: P, id: "t001", value: "B" }), { type: "answerResult", requestId: "r2", ok: true });
    // P にだけある id を Q へは送らない
    const refused = await ask(ws, { type: "answer", requestId: "r3", project: Q, id: "t002", value: "A" }) as { ok: boolean; error: string };
    assert.equal(refused.ok, false);
    assert.match(refused.error, /t002 は一覧にありません/);
    assert.deepEqual((await calls()).filter((line) => line.startsWith("answer ")), [`answer ${Q} t001 --value A`, `answer ${P} t001 --value B`]);
  } finally {
    await done();
  }
});
