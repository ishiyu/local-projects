import { test } from "node:test";
import assert from "node:assert/strict";
import { answerKey } from "../src/client/keys.ts";
import {
  answerOf, applyConnection, applyMessage, canSend, chooseChoice, draftOf, INITIAL, isSending, rowKey, rowsOf, selectRow, setDraft, startSend,
  type Row, type State,
} from "../src/client/store.ts";
import { P, listing, thread } from "./helpers.ts";

const QUESTION = "# 並び\n\n## 選択肢\n\n### A: 右\n\n### B: 下\n\n### J: 縦\n\n## 推奨\n\nA。\n";
const question = (id: string, text = QUESTION) => thread(id, { question: "並び", questionText: text, choices: [{ key: "A", name: "右" }, { key: "B", name: "下" }, { key: "J", name: "縦" }] });
const KEY = rowKey(P, "t002");
const loaded = (threads = [question("t002"), thread("t001")]): State =>
  selectRow(applyMessage(applyConnection(INITIAL, true), { type: "listing", project: P, listing: listing(threads) }), KEY);
const row = (state: State): Row => rowsOf(state).find((r) => r.key === KEY) as Row;

test("回答欄の文は行ごとに持ち、選択肢を選ぶと先頭の記号だけが替わる（補足は残る）", () => {
  let state = setDraft(loaded(), KEY, "右のほうが見やすい");
  state = chooseChoice(state, KEY, "A");
  assert.equal(draftOf(state, KEY), "A。右のほうが見やすい");
  state = chooseChoice(state, KEY, "B");
  assert.equal(draftOf(state, KEY), "B。右のほうが見やすい");
  assert.equal(draftOf(state, rowKey(P, "t001")), "", "ほかの行の回答欄は空のまま");
});

test("送れるのは、つながっていて、質問があり、中身のある文のときだけ", () => {
  const state = loaded();
  assert.equal(canSend(state, row(state)), false, "空");
  assert.equal(canSend(setDraft(state, KEY, "  \n "), row(state)), false, "空白だけ");
  const written = setDraft(state, KEY, "A");
  assert.equal(canSend(written, row(written)), true);
  assert.equal(canSend(applyConnection(written, false, "切れました"), row(written)), false, "つながっていない");
  const other = rowsOf(written).find((r) => r.thread.id === "t001") as Row;
  assert.equal(canSend(setDraft(written, other.key, "A"), other), false, "質問の無い行");
});

test("送っている間は文を替えられず、送れたら回答欄を空にして「回答を送信済み」にする", () => {
  let state = startSend(setDraft(loaded(), KEY, "A。右"), row(loaded()), "r1");
  assert.equal(isSending(state, KEY), true);
  assert.equal(draftOf(state, KEY), "A。右", "送った文を見せ続ける");
  assert.equal(setDraft(state, KEY, "書き換え"), state);
  assert.equal(chooseChoice(state, KEY, "B"), state);
  assert.equal(canSend(state, row(state)), false, "二重に送らない");
  assert.equal(startSend(state, row(state), "r2"), state);
  // ほかの requestId の結果では変わらない
  assert.equal(applyMessage(state, { type: "answerResult", requestId: "other", ok: true }), state);
  state = applyMessage(state, { type: "answerResult", requestId: "r1", ok: true }, 1000);
  assert.deepEqual(answerOf(state, row(state)), { id: KEY, kind: "sent", text: "", at: 1000, question: QUESTION });
  assert.equal(draftOf(state, KEY), "");
});

test("送れなかったら、文を残して理由を出す。送り直せる", () => {
  let state = startSend(setDraft(loaded(), KEY, "A。右"), row(loaded()), "r1");
  state = applyMessage(state, { type: "answerResult", requestId: "r1", ok: false, error: "coordinator が動いていません" });
  assert.deepEqual(answerOf(state, row(state)), { id: KEY, kind: "error", text: "coordinator が動いていません", value: "A。右" });
  assert.equal(draftOf(state, KEY), "A。右");
  assert.equal(canSend(state, row(state)), true);
});

test("送っている間につながりが切れたら、送れたことにも送れなかったことにもせず、文を残してその旨を出す", () => {
  let state = startSend(setDraft(loaded(), KEY, "A。右"), row(loaded()), "r1");
  state = applyConnection(state, false, "切れました");
  const answer = answerOf(state, row(state));
  assert.equal(answer?.kind, "error");
  assert.match(answer?.text ?? "", /届いたかは分かりません/);
  assert.equal(draftOf(state, KEY), "A。右");
  // 切れた後に遅れて届いた結果では変えない
  assert.equal(applyMessage(state, { type: "answerResult", requestId: "r1", ok: true }), state);
});

test("「回答を送信済み」は、質問が次の問いに書き直されると消える（id が同じでも）", () => {
  let state = startSend(setDraft(loaded(), KEY, "A"), row(loaded()), "r1");
  state = applyMessage(state, { type: "answerResult", requestId: "r1", ok: true });
  assert.equal(answerOf(state, row(state))?.kind, "sent");
  state = applyMessage(state, { type: "listing", project: P, listing: listing([question("t002", "# 次の問い\n\n### A: はい\n"), thread("t001")]) });
  assert.equal(answerOf(state, row(state)), null);
});

test("選択肢の記号で回答欄へ移る。一覧を動かす字（h j k l）は、大文字のときだけ選択肢として受ける", () => {
  const state = loaded();
  assert.deepEqual(answerKey(state, { key: "a" }), { choice: "A" });
  assert.deepEqual(answerKey(state, { key: "B" }), { choice: "B" });
  assert.equal(answerKey(state, { key: "j" }), null, "j は一覧を下へ動かす");
  assert.deepEqual(answerKey(state, { key: "J" }), { choice: "J" });
  assert.equal(answerKey(state, { key: "c" }), null, "選択肢に無い記号");
  assert.equal(answerKey(state, { key: "a" }, true), null, "入力欄で打っている間");
  assert.equal(answerKey(state, { key: "a", metaKey: true }), null);
  assert.equal(answerKey(selectRow(state, rowKey(P, "t001")), { key: "a" }), null, "質問の無い行");
  assert.equal(answerKey(startSend(setDraft(state, KEY, "A"), row(state), "r1"), { key: "b" }), null, "送信中");
});

test("Enter は、推奨の案が 1 つならその記号を入れて回答欄へ移る（Enter だけでは送らない）", () => {
  assert.deepEqual(answerKey(loaded(), { key: "Enter" }), { choice: "A" });
  const two = loaded([question("t002", "# 並び\n\n## 選択肢\n\n### A: 右\n\n### B: 下\n\n## 推奨\n\nA と B。\n"), thread("t001")]);
  assert.deepEqual(answerKey(two, { key: "Enter" }), { choice: null }, "推奨が 2 つなら記号を入れずに移る");
  const none = loaded([question("t002", "# 並び\n\n### A: 右\n"), thread("t001")]);
  assert.deepEqual(answerKey(none, { key: "Enter" }), { choice: null });
  assert.equal(answerKey(selectRow(loaded(), rowKey(P, "t001")), { key: "Enter" }), null);
});
