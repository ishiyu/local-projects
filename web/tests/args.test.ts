import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { parseArgs } from "../src/main.ts";

test("既定では手元のアドレス（127.0.0.1）だけで待ち受ける", () => {
  assert.deepEqual(parseArgs(["/p"]), { projects: ["/p"], host: "127.0.0.1", port: 4310, allowHosts: [] });
  assert.deepEqual(parseArgs(["rel/p"]), { projects: [path.resolve("rel/p")], host: "127.0.0.1", port: 4310, allowHosts: [] });
});

test("アドレス・ポート・受ける Host は、引数で渡したときだけ変わる", () => {
  assert.deepEqual(parseArgs(["/p", "--host", "100.64.0.5", "--port", "8080", "--allow-host", "a.example", "--allow-host", "b.example:8443"]),
    { projects: ["/p"], host: "100.64.0.5", port: 8080, allowHosts: ["a.example", "b.example:8443"] });
});

test("どのアドレスでも受ける形と、読めない引数は断る", () => {
  assert.match(parseArgs(["/p", "--host", "0.0.0.0"]) as string, /使えません/);
  assert.match(parseArgs(["/p", "--host", "::"]) as string, /使えません/);
  assert.match(parseArgs(["/p", "--port", "abc"]) as string, /--port/);
  assert.match(parseArgs(["/p", "--port", "70000"]) as string, /--port/);
  assert.match(parseArgs(["/p", "--port"]) as string, /値がありません/);
  assert.match(parseArgs(["/p", "--verbose"]) as string, /知らないオプション/);
  assert.equal(parseArgs([]), "");
});

test("project のフォルダは 2 つ以上渡せる。渡した順に持ち、同じフォルダは 1 つにする", () => {
  assert.deepEqual((parseArgs(["/p", "--port", "8080", "/q", "/p/", "rel/../q2"]) as { projects: string[] }).projects, ["/p", "/q", path.resolve("q2")]);
});
