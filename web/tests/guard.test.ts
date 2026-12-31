import { test } from "node:test";
import assert from "node:assert/strict";
import { allowedHostsOf, checkRequest, cookieNameOf, cookieOf, isAllowedHost, isSameOrigin, tokenMatches, type Guard } from "../src/server/guard.ts";

const guard: Guard = { allowedHosts: allowedHostsOf("127.0.0.1", 4310), token: "secret-token", cookieName: cookieNameOf(4310) };
const ok = { host: "127.0.0.1:4310", origin: "http://127.0.0.1:4310", cookie: "lp_web_4310=secret-token" };

test("受ける Host は待ち受けたアドレスとポート。手元のアドレスは localhost の名前でも受ける", () => {
  assert.deepEqual([...allowedHostsOf("127.0.0.1", 4310)].sort(), ["127.0.0.1:4310", "localhost:4310"]);
  assert.deepEqual([...allowedHostsOf("::1", 4310)].sort(), ["[::1]:4310", "localhost:4310"]);
  assert.deepEqual([...allowedHostsOf("100.64.0.5", 8080)], ["100.64.0.5:8080"]);
  assert.deepEqual([...allowedHostsOf("127.0.0.1", 4310, ["Mac.Example.ts.net"])].sort(), ["127.0.0.1:4310", "localhost:4310", "mac.example.ts.net"]);
});

test("Host は大文字小文字を区別せずに比べ、無い・違うポート・ほかの名前は断る", () => {
  const allowed = allowedHostsOf("127.0.0.1", 4310);
  assert.equal(isAllowedHost("LOCALHOST:4310", allowed), true);
  assert.equal(isAllowedHost(undefined, allowed), false);
  assert.equal(isAllowedHost("127.0.0.1:4311", allowed), false);
  assert.equal(isAllowedHost("127.0.0.1", allowed), false);
  assert.equal(isAllowedHost("evil.example:4310", allowed), false);
});

test("Origin は届いた Host と同じときだけ通す。https の既定のポートは省いた形で同じとみなす", () => {
  assert.equal(isSameOrigin("http://127.0.0.1:4310", "127.0.0.1:4310"), true);
  assert.equal(isSameOrigin("https://mac.example.ts.net", "mac.example.ts.net"), true);
  assert.equal(isSameOrigin("http://localhost:4310", "127.0.0.1:4310"), false);
  assert.equal(isSameOrigin("http://evil.example", "127.0.0.1:4310"), false);
  assert.equal(isSameOrigin("null", "127.0.0.1:4310"), false);
  assert.equal(isSameOrigin("file:///tmp/a.html", "127.0.0.1:4310"), false);
  assert.equal(isSameOrigin(undefined, "127.0.0.1:4310"), false);
});

test("合言葉は同じ値だけ通す（長さの違い・無い値は断る）", () => {
  assert.equal(tokenMatches("secret-token", "secret-token"), true);
  assert.equal(tokenMatches("secret-tokeN", "secret-token"), false);
  assert.equal(tokenMatches("secret", "secret-token"), false);
  assert.equal(tokenMatches("", "secret-token"), false);
  assert.equal(tokenMatches(undefined, "secret-token"), false);
});

test("cookie は名前で読む。ポートの違う cookie は別の名前になる", () => {
  assert.equal(cookieOf("a=1; lp_web_4310=xyz; b=2", "lp_web_4310"), "xyz");
  assert.equal(cookieOf("lp_web_4311=xyz", "lp_web_4310"), undefined);
  assert.equal(cookieOf(undefined, "lp_web_4310"), undefined);
  assert.notEqual(cookieNameOf(4310), cookieNameOf(4311));
});

test("状態を変える口は、Host・Origin・合言葉のどれが欠けても違っても断る", () => {
  const check = (headers: Record<string, string | undefined>) => checkRequest(headers, guard, { needsOrigin: true });
  assert.deepEqual(check(ok), { ok: true });
  assert.equal(check({ ...ok, host: "evil.example:4310" }).ok, false);
  assert.equal(check({ ...ok, origin: undefined }).ok, false);
  assert.equal(check({ ...ok, origin: "http://evil.example" }).ok, false);
  assert.equal(check({ ...ok, cookie: undefined }).ok, false);
  assert.equal(check({ ...ok, cookie: "lp_web_4310=wrong" }).ok, false);
  // 何が違うかで返す番号を分ける（合言葉が無いときだけ 401）
  assert.equal((check({ ...ok, origin: "http://evil.example" }) as { status: number }).status, 403);
  assert.equal((check({ ...ok, cookie: undefined }) as { status: number }).status, 401);
});

test("ページの読み込みは Origin が無くても通すが、付いていて違えば断る", () => {
  const check = (headers: Record<string, string | undefined>) => checkRequest(headers, guard, { needsOrigin: false });
  assert.deepEqual(check({ ...ok, origin: undefined }), { ok: true });
  assert.equal(check({ ...ok, origin: "http://evil.example" }).ok, false);
  assert.equal(check({ ...ok, origin: undefined, cookie: undefined }).ok, false);
});
