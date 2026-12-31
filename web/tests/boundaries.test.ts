// web/ が触ってよいものの境目を、コードを検索して守る。一覧と thread の状態は中核の pj から受け、
// hc・Herdr・Tern の CLI と、thread のファイル・project.json の置き場所の決まりには直接触らない
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GROUPS, TABS } from "../../core/src/state.js";

const SRC = fileURLToPath(new URL("../src/", import.meta.url));

async function sources(dir = SRC): Promise<string[]> {
  const found: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...(await sources(file)));
    else if (entry.name.endsWith(".ts")) found.push(file);
  }
  return found.sort();
}

// コメント（行の // から後ろ）を除いたコード。URL の中の // は残す
function codeOf(text: string): string {
  return text.split("\n").map((line) => line.replace(/(^|[^:"'`])\/\/.*$/, "$1")).join("\n");
}

const rel = (file: string) => path.relative(SRC, file);

// プロセスを起こしてよいファイル（どれも中核の pj だけを起こす）
const SPAWNERS = ["server/answer.ts", "server/list-stream.ts"];

test("プロセスを起こすのは決まったファイルだけで、起こすのは中核の pj だけ", async () => {
  const spawners: string[] = [];
  for (const file of await sources()) {
    const code = codeOf(await readFile(file, "utf8"));
    if (!code.includes("node:child_process")) continue;
    spawners.push(rel(file));
    const calls = [...code.matchAll(/\b(spawn|spawnSync|exec|execSync|execFile|execFileSync|fork)\(([^,)]*)/g)];
    assert.ok(calls.length > 0, `${rel(file)} は child_process を読み込むが、呼び出しが見つからない`);
    for (const call of calls) assert.match(call[2].trim(), /^(this\.)?pj$/, `${rel(file)} の ${call[1]} は pj だけを起こす`);
  }
  assert.deepEqual(spawners, SPAWNERS);
});

test("host の CLI の名前と、thread のファイル・project.json の名前がコードに無い", async () => {
  const forbidden = [
    /["'`](hc|tern|herdr|herdr-app)["'`]/,
    /project\.json/,
    /thread\.json/,
    /status\.json/,
    /question\.md/,
    /answers\.log/,
    /["'`/]threads\//,
  ];
  for (const file of await sources()) {
    let code = codeOf(await readFile(file, "utf8"));
    // 入口だけは、渡されたのが project のフォルダかを確かめるために project.json があるかを 1 回見る（TUI と同じ。中身は読まない）
    if (rel(file) === "main.ts") {
      assert.equal(code.split("project.json").length - 1, 2, "main.ts の project.json は、あるかの確かめと、その断りの文だけ");
      assert.match(code, /await stat\(`\$\{args\.project\}\/project\.json`\)/);
      code = code.replaceAll("project.json", "");
    }
    for (const re of forbidden) assert.doesNotMatch(code, re, `${rel(file)} に ${re} がある`);
  }
});

test("ブラウザで動く側（client/）は node の部品とサーバーの側を読み込まない", async () => {
  for (const file of await sources(path.join(SRC, "client"))) {
    const code = codeOf(await readFile(file, "utf8"));
    assert.doesNotMatch(code, /from "node:/, `${rel(file)} が node の部品を読み込む`);
    assert.doesNotMatch(code, /from "\.\.\/server\//, `${rel(file)} がサーバーの側を読み込む`);
  }
});

test("ブラウザで動く側（client/）は、タブと見出しの名前を自分で持たない（判定の写しを作らず、pj ls の値と中核の state.js を使う）", async () => {
  const names = [...new Set([...TABS, ...GROUPS])];
  for (const file of await sources(path.join(SRC, "client"))) {
    const code = codeOf(await readFile(file, "utf8"));
    for (const name of names) assert.ok(!code.includes(name), `${rel(file)} に「${name}」がある`);
  }
});
