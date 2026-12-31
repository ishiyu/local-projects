// web/tests のテストが共に使う補助
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Attachment, Listing, ListedThread } from "../src/shared/protocol.ts";

export const FAKE_PJ = fileURLToPath(new URL("./fixtures/fake-pj", import.meta.url));
export const P = "/repo/.local/local-projects/p";
// 2 つ目の project（フォルダの名前が P と違う）
export const Q = "/repo/.local/local-projects/q";

export const thread = (id: string, over: Partial<ListedThread> = {}): ListedThread => ({
  id, title: `${id} の題名`, model: null, startedAt: "2026-12-05T00:00:00Z", tab: "要対応", group: "あなた待ち", terminal: null, status: null,
  summary: "", report: null, question: null, questionText: null, choices: null, questionPending: false, opensDetail: true, ...over,
});

// 添付の 1 件。path は、中核が出す形（thread のフォルダの下の絶対パス）に似せるだけで、画面は読まない
export const attachment = (name: string, kind: Attachment["kind"], modifiedAt = "2026-12-05T01:00:00.000Z"): Attachment => ({
  name, path: `/repo/files/${name}`, kind, size: 10, modifiedAt,
});

export const listing = (threads: ListedThread[], project = P): Listing => ({
  version: 1, project, umbrella: "",
  tabs: Object.fromEntries(["要対応", "作業中", "待ち", "対応完了"].map((tab) => [tab, threads.filter((t) => t.tab === tab).length])),
  threads,
});

// bash の 1 行に渡せる形にする
export const json = (x: unknown) => `'${JSON.stringify(x).replaceAll("'", "'\\''")}'`;

// 偽の pj の振る舞いを書くフォルダを作る。FAKE_PJ_DIR は偽の pj が読む
export async function fakePjDir() {
  const dir = await mkdtemp(join(tmpdir(), "web-test-"));
  process.env.FAKE_PJ_DIR = dir;
  return {
    dir,
    script: (name: string, body: string) => writeFile(join(dir, name), body),
    calls: async () => (await readFile(join(dir, "calls"), "utf8").catch(() => "")).trim().split("\n").filter(Boolean),
    remove: () => rm(dir, { recursive: true }),
  };
}

export async function until(check: () => boolean | Promise<boolean>, what: string) {
  for (let i = 0; i < 200; i++) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, 25));
  }
  assert.fail(`${what} にならない`);
}
