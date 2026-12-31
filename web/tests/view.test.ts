import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { applyConnection, applyMessage, INITIAL } from "../src/client/store.ts";
import { App, groupedBy } from "../src/client/view.ts";
import { P, listing, thread } from "./helpers.ts";

const threads = [
  thread("t003", { group: "許可待ち" }),
  thread("t002"),
  thread("t001"),
  thread("t004", { tab: "作業中", group: "作業中" }),
];

test("届いた一覧と理由を project ごとに持ち、片方が届いても、もう片方を消さない", () => {
  let state = applyMessage(INITIAL, { type: "listing", project: P, listing: listing(threads) });
  state = applyMessage(state, { type: "listError", project: P, message: "読めないファイルがあります" });
  assert.equal(state.projects[P].listing?.threads.length, 4);
  assert.equal(state.projects[P].error, "読めないファイルがあります");
  state = applyMessage(state, { type: "listing", project: P, listing: listing([threads[0]]) });
  assert.equal(state.projects[P].error, "読めないファイルがあります");
  state = applyMessage(state, { type: "listError", project: P, message: "" });
  assert.equal(state.projects[P].error, "");
  assert.equal(state.projects[P].listing?.threads.length, 1);
  assert.deepEqual(applyConnection(state, false, "切れました").connectionError, "切れました");
});

test("行は pj ls が決めたタブと見出しのとおりに、出した順のまままとめる", () => {
  const grouped = groupedBy(listing(threads));
  assert.deepEqual(grouped.map((t) => [t.tab, t.count]), [["要対応", 3], ["作業中", 1], ["待ち", 0], ["対応完了", 0]]);
  assert.deepEqual(grouped[0].groups.map((g) => [g.group, g.threads.map((t) => t.id)]), [["許可待ち", ["t003"]], ["あなた待ち", ["t002", "t001"]]]);
  assert.deepEqual(grouped[2].groups, []);
});

test("一覧を描くと、タブ・見出し・id・題名が出る。理由があれば上に出る", () => {
  let state = applyConnection(INITIAL, true);
  assert.match(renderToStaticMarkup(h(App, { state })), /一覧を待っています/);
  state = applyMessage(state, { type: "listing", project: P, listing: listing(threads) });
  state = applyMessage(state, { type: "listError", project: P, message: "pj ls が終わりました" });
  const html = renderToStaticMarkup(h(App, { state }));
  assert.match(html, /要対応 3/);
  assert.match(html, /許可待ち 1/);
  assert.match(html, /<span class="id">t002<\/span> t002 の題名/);
  assert.match(html, /class="error">pj ls が終わりました/);
  assert.ok(html.indexOf("t003") < html.indexOf("t002") && html.indexOf("t002") < html.indexOf("t004"));
});
