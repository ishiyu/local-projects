import { test } from "node:test";
import assert from "node:assert/strict";
import { MAX_VALUE, refusalOf, sendAnswer } from "../src/server/answer.ts";
import { FAKE_PJ, P, fakePjDir } from "./helpers.ts";

test("送る前に、形・一覧にある thread か・空でないか・長さを確かめる", () => {
  const ids = ["t001", "t002"];
  assert.equal(refusalOf("t001", "A。右にする", ids), null);
  assert.match(refusalOf("t009", "A", ids) as string, /t009 は一覧にありません/);
  assert.match(refusalOf("--value", "A", ids) as string, /一覧にありません/);
  assert.match(refusalOf("t001", "  \n ", ids) as string, /空です/);
  assert.match(refusalOf("t001", "あ".repeat(MAX_VALUE + 1), ids) as string, /長すぎます/);
  assert.match(refusalOf(1, "A", ids) as string, /形が読めません/);
  assert.match(refusalOf("t001", null, ids) as string, /形が読めません/);
  assert.match(refusalOf("t001", "A", null) as string, /まだ読めていません/);
});

test("答えは pj answer <project> <id> --value <回答欄の文> で送る（1 行に組むのは中核）", async () => {
  const fake = await fakePjDir();
  try {
    assert.deepEqual(await sendAnswer(FAKE_PJ, P, "t002", "A。補足は\n2 行目に"), { ok: true });
    assert.deepEqual(await fake.calls(), [`answer ${P} t002 --value A。補足は`, "2 行目に"]);
  } finally {
    await fake.remove();
  }
});

test("送れないときは pj answer の理由を返す。理由が無ければ終了コード、時間切れならその旨", async () => {
  const fake = await fakePjDir();
  try {
    await fake.script("answer.1.sh", "echo 't002 の質問は回答済みです' >&2; exit 1");
    assert.deepEqual(await sendAnswer(FAKE_PJ, P, "t002", "A"), { ok: false, error: "t002 の質問は回答済みです" });
    await fake.script("answer.2.sh", "exit 3");
    assert.deepEqual(await sendAnswer(FAKE_PJ, P, "t002", "A"), { ok: false, error: "pj answer が終了コード 3 で終わりました" });
    await fake.script("answer.3.sh", "exec /bin/sleep 5");
    assert.deepEqual(await sendAnswer(FAKE_PJ, P, "t002", "A", 100), { ok: false, error: "pj answer が時間切れで止められました" });
  } finally {
    await fake.remove();
  }
});
