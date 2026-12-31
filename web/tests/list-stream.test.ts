import { test } from "node:test";
import assert from "node:assert/strict";
import { readdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { ListStream, PJ } from "../src/server/list-stream.ts";
import { FAKE_PJ, P, fakePjDir, json, listing, thread, until } from "./helpers.ts";

async function setup() {
  const fake = await fakePjDir();
  const stream = new ListStream(P, { pj: FAKE_PJ, retryMs: 50 });
  const done = async () => {
    stream.close();
    await fake.remove();
  };
  return { ...fake, stream, done };
}

test("pj は web のフォルダからの相対パス（repo の core/src/bin/pj）で呼ぶ", async () => {
  assert.match(PJ, /\/core\/src\/bin\/pj$/);
  assert.ok((await readdir(fileURLToPath(new URL("../../core/src/bin/", import.meta.url)))).includes("pj"));
});

test("pj ls --json --watch の行を一覧として受け、stderr の最後の 1 行を理由に入れて、次の一覧の行で消す", async () => {
  const { stream, script, calls, done } = await setup();
  try {
    await script("ls.1.sh", [
      `echo ${json(listing([thread("t001")]))}`,
      "/bin/sleep 0.3",
      "echo '前の行' >&2",
      "echo '読めないファイルがあります: threads/t001/status.json を JSON として読めません' >&2",
      "/bin/sleep 0.3",
      `echo ${json(listing([thread("t001"), thread("t002")]))}`,
    ].join("\n"));
    const changes: string[] = [];
    stream.subscribe((change) => changes.push(Object.keys(change).sort().join("+")));
    stream.start();
    await until(() => stream.state.listing?.threads.length === 1, "最初の一覧");
    assert.deepEqual(await calls(), [`ls ${P} --json --watch`]);
    await until(() => stream.state.error.includes("status.json"), "stderr の最後の 1 行");
    await until(() => stream.state.listing?.threads.length === 2, "次の一覧");
    assert.equal(stream.state.error, "");
    assert.ok(changes.includes("error+listing"));
  } finally {
    await done();
  }
});

test("JSON として読めない行は、理由を出して前の一覧を残す", async () => {
  const { stream, script, done } = await setup();
  try {
    await script("ls.1.sh", [`echo ${json(listing([thread("t001")]))}`, "/bin/sleep 0.2", "echo '{こわれた'"].join("\n"));
    stream.start();
    await until(() => stream.state.error.includes("JSON として読めません"), "読めない行の理由");
    assert.equal(stream.state.listing?.threads.length, 1);
  } finally {
    await done();
  }
});

test("pj ls が終わると理由を出し、待ってからつなぎ直す", async () => {
  const { stream, script, calls, done } = await setup();
  try {
    await script("ls.1.sh", [`echo ${json(listing([thread("t001")]))}`, "echo 'host から変化を受けられません' >&2", "exit 1"].join("\n"));
    await script("ls.2.sh", `echo ${json(listing([thread("t001"), thread("t002")]))}`);
    const errors: string[] = [];
    stream.subscribe((change) => {
      if (change.error) errors.push(change.error);
    });
    stream.start();
    await until(() => stream.state.listing?.threads.length === 2, "つなぎ直した後の一覧");
    assert.ok(errors.some((e) => e.startsWith("pj ls が終わりました（host から変化を受けられません）") && e.includes("0.05 秒後につなぎ直します")));
    assert.equal(stream.state.error, "");
    assert.equal((await calls()).length, 2);
  } finally {
    await done();
  }
});

test("close の後はつなぎ直さない", async () => {
  const { stream, script, calls, done } = await setup();
  try {
    await script("ls.1.sh", `echo ${json(listing([thread("t001")]))}`);
    stream.start();
    await until(() => stream.state.listing !== null, "最初の一覧");
    stream.close();
    await new Promise((r) => setTimeout(r, 200));
    assert.equal((await calls()).length, 1);
  } finally {
    await done();
  }
});
