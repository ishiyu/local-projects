import { test } from "node:test";
import assert from "node:assert/strict";
import { TABS } from "../../core/src/state.js";
import { applyKey } from "../src/client/keys.ts";
import { applyConnection, applyMessage, INITIAL, moveRow, moveTab, rowKey, rowsOf, selectRow, selectTab, selectedRow, type State } from "../src/client/store.ts";
import { P, Q, listing, thread } from "./helpers.ts";

const threads = [
  thread("t005", { group: "許可待ち" }),
  thread("t003"),
  thread("t001"),
  thread("t004", { tab: "作業中", group: "作業中" }),
  thread("t002", { tab: "対応完了", group: "報告済み" }),
];
const loaded = (state: State = INITIAL) => applyMessage(state, { type: "listing", project: P, listing: listing(threads) });
const ids = (state: State) => rowsOf(state).map((row) => row.thread.id);

test("届いた一覧と理由を project ごとに持ち、片方が届いても、もう片方を消さない", () => {
  let state = applyMessage(loaded(), { type: "listError", project: P, message: "読めないファイルがあります" });
  assert.equal(state.projects[P].listing?.threads.length, 5);
  assert.equal(state.projects[P].error, "読めないファイルがあります");
  state = applyMessage(state, { type: "listing", project: P, listing: listing([threads[0]]) });
  assert.equal(state.projects[P].error, "読めないファイルがあります");
  state = applyMessage(state, { type: "listError", project: P, message: "" });
  assert.equal(state.projects[P].error, "");
  assert.equal(applyConnection(state, false, "切れました").connectionError, "切れました");
});

test("開いたときは先頭のタブを選び、そのタブの先頭の行を選ぶ", () => {
  assert.equal(INITIAL.tab, TABS[0]);
  assert.equal(INITIAL.selected, null);
  const state = loaded();
  assert.deepEqual(ids(state), ["t005", "t003", "t001"]);
  assert.equal(selectedRow(state)?.thread.id, "t005");
});

test("どのタブでも、行は pj ls が決めたタブの thread を、pj ls が出した順のまま並べる（TUI の tabRows と同じ決まり）", () => {
  const state = loaded();
  for (const tab of TABS) {
    assert.deepEqual(rowsOf(state, tab).map((row) => row.thread.id), threads.filter((t) => t.tab === tab).map((t) => t.id), tab);
  }
});

test("行は端で止まり、タブは端でつながる。タブを替えると、そのタブの先頭の行を選ぶ", () => {
  let state = loaded();
  state = moveRow(state, -1);
  assert.equal(selectedRow(state)?.thread.id, "t005");
  state = moveRow(moveRow(moveRow(state, 1), 1), 1);
  assert.equal(selectedRow(state)?.thread.id, "t001");
  state = moveTab(state, 1);
  assert.equal(state.tab, TABS[1]);
  assert.equal(selectedRow(state)?.thread.id, "t004");
  state = moveTab(state, 1);
  assert.equal(state.tab, TABS[2]);
  assert.equal(state.selected, null, "行の無いタブでは選ばない");
  assert.equal(moveRow(state, 1), state);
  assert.equal(moveTab(INITIAL, -1).tab, TABS[TABS.length - 1]);
  assert.equal(moveTab(selectTab(INITIAL, TABS[TABS.length - 1]), 1).tab, TABS[0]);
});

test("選んでいた行が一覧から消えるか、ほかのタブへ移ると、いまのタブの先頭の行を選ぶ", () => {
  let state = selectRow(loaded(), rowKey(P, "t003"));
  assert.equal(selectedRow(state)?.thread.id, "t003");
  // t003 が作業中へ移る
  state = applyMessage(state, { type: "listing", project: P, listing: listing(threads.map((t) => (t.id === "t003" ? { ...t, tab: "作業中", group: "作業中" } : t))) });
  assert.equal(selectedRow(state)?.thread.id, "t005");
  // 選んだままの行は、一覧が届いても動かさない
  state = selectRow(state, rowKey(P, "t001"));
  state = applyMessage(state, { type: "listing", project: P, listing: listing(threads) });
  assert.equal(selectedRow(state)?.thread.id, "t001");
  // いまのタブに無い行は選べない
  assert.equal(selectRow(state, rowKey(P, "t004")), state);
});

test("2 つの project に同じ id の thread があっても、行を取り違えない", () => {
  let state = loaded();
  state = applyMessage(state, { type: "listing", project: Q, listing: listing([thread("t001", { title: "q の t001" })], Q) });
  assert.deepEqual(rowsOf(state).map((row) => [row.project, row.thread.id]), [[P, "t005"], [P, "t003"], [P, "t001"], [Q, "t001"]]);
  state = selectRow(state, rowKey(Q, "t001"));
  assert.equal(selectedRow(state)?.thread.title, "q の t001");
  state = moveRow(state, -1);
  assert.equal(selectedRow(state)?.project, P);
  assert.equal(selectedRow(state)?.thread.id, "t001");
});

test("キーだけで行とタブを動かせる（TUI と同じ割り当て。Tab は取らない）", () => {
  const state = loaded();
  const after = (key: string, from = state) => applyKey(from, { key });
  assert.equal(selectedRow(after("ArrowDown") as State)?.thread.id, "t003");
  assert.equal(selectedRow(after("j") as State)?.thread.id, "t003");
  assert.equal(selectedRow(after("k", after("j") as State) as State)?.thread.id, "t005");
  assert.equal(selectedRow(after("ArrowUp", after("ArrowDown") as State) as State)?.thread.id, "t005");
  assert.equal((after("ArrowRight") as State).tab, TABS[1]);
  assert.equal((after("l") as State).tab, TABS[1]);
  assert.equal((after("ArrowLeft") as State).tab, TABS[TABS.length - 1]);
  assert.equal((after("h") as State).tab, TABS[TABS.length - 1]);
  TABS.forEach((tab, i) => assert.equal((after(String(i + 1)) as State).tab, tab));
  assert.equal(after(String(TABS.length + 1)), null);
  assert.equal(after("Tab"), null);
  assert.equal(after("Enter"), null);
});

test("入力欄で打っている間と、修飾キーを押している間は、一覧を動かさない", () => {
  const state = loaded();
  assert.equal(applyKey(state, { key: "j" }, true), null);
  assert.equal(applyKey(state, { key: "1" }, true), null);
  assert.equal(applyKey(state, { key: "l", ctrlKey: true }), null);
  assert.equal(applyKey(state, { key: "ArrowLeft", metaKey: true }), null);
  assert.equal(applyKey(state, { key: "ArrowLeft", altKey: true }), null);
});

test("project の並びはサーバーが送った順にそろえる。一覧が逆の順に届いても変わらず、並びに無い project は消える", () => {
  let state = applyMessage(INITIAL, { type: "projects", projects: [P, Q] });
  assert.deepEqual(Object.keys(state.projects), [P, Q]);
  assert.deepEqual(state.projects[Q], { listing: null, error: "" });
  state = applyMessage(state, { type: "listing", project: Q, listing: listing([thread("t001")], Q) });
  state = applyMessage(state, { type: "listing", project: P, listing: listing([thread("t001")]) });
  assert.deepEqual(rowsOf(state).map((row) => row.project), [P, Q]);
  // つなぎ直して並びがもう一度届いても、届いている一覧は残す
  state = applyMessage(state, { type: "projects", projects: [Q, P] });
  assert.deepEqual(rowsOf(state).map((row) => row.project), [Q, P]);
  // サーバーを 1 つの project で起動し直した
  state = selectRow(state, rowKey(P, "t001"));
  state = applyMessage(state, { type: "projects", projects: [Q] });
  assert.deepEqual(Object.keys(state.projects), [Q]);
  assert.equal(selectedRow(state)?.project, Q, "消えた project の行を選んでいたら、残った先頭の行へ");
});
