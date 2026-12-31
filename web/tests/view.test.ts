import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { detailTextOf, projectName, rowViewOf } from "../src/client/rows.ts";
import { applyConnection, applyMessage, INITIAL, selectRow, selectTab, rowKey, rowsOf, type State } from "../src/client/store.ts";
import { App, sectionsOf, tabCountsOf } from "../src/client/view.ts";
import { P, listing, thread } from "./helpers.ts";

const NOW = Date.parse("2026-12-05T03:00:00Z");
const on = { selectTab: () => {}, selectRow: () => {} };
const QUESTION = "# どちらの並びにするか\n\n## 決まっていないこと（聞きたいこと）\n\n並びを決めたい。\n\n## 選択肢\n\n### A: 右\n\n### B: 下\n";
const threads = [
  thread("t005", { group: "許可待ち", opensDetail: false, model: "opus" }),
  thread("t004", { question: "どちらの並びにするか", questionText: QUESTION, choices: [{ key: "A", name: "右" }, { key: "B", name: "下" }], summary: "報告の要約" }),
  thread("t003", { questionPending: true, summary: "needs-you: 並びを決めたい" }),
  thread("t002", { tab: "作業中", group: "作業中", opensDetail: false, model: "sonnet", startedAt: "2026-12-05T02:30:00Z" }),
  thread("t001", {
    tab: "対応完了", group: "停止", terminal: null, summary: "最後の報告 done: 直した",
    report: { status: "done", at: "2026-12-04T03:00:00Z", summary: "直した", detail: null, contextTokens: 123456 },
  }),
].map((t) => ({ ...t, terminal: t.id === "t001" ? null : "t9" }));
const loaded = (state: State = applyConnection(INITIAL, true)) => applyMessage(state, { type: "listing", project: P, listing: { ...listing(threads), umbrella: "#214 ブラウザで描く" } });
const render = (state: State) => renderToStaticMarkup(h(App, { state, now: NOW, on }));
const count = (html: string, re: RegExp) => [...html.matchAll(re)].length;

test("行に出すものは、id・印・題名・モデル・context の大きさ・経過時間と、2 行目（質問の一言か報告の要約）", () => {
  const [permission, question, pending, working, stopped] = threads;
  assert.deepEqual(rowViewOf(question, NOW), {
    id: "t004", title: "t004 の題名", mark: { text: "質問", kind: "question" }, meta: ["3h"], note: "どちらの並びにするか", noteIsQuestion: true, stopped: false,
  });
  assert.deepEqual(rowViewOf(question, NOW, true).mark, { text: "回答を送信済み", kind: "sent" });
  assert.deepEqual(rowViewOf(pending, NOW).mark, { text: "質問を準備中", kind: "pending" });
  assert.equal(rowViewOf(pending, NOW).note, "needs-you: 並びを決めたい");
  assert.equal(rowViewOf(permission, NOW).mark, null);
  assert.deepEqual(rowViewOf(permission, NOW).meta, ["opus", "3h"]);
  assert.deepEqual(rowViewOf(working, NOW).meta, ["sonnet", "30m"], "報告が無ければ起動からの時間");
  assert.deepEqual(rowViewOf(stopped, NOW).meta, ["123k", "1d"], "報告があれば、その時点の context の大きさと、報告からの時間");
  assert.equal(rowViewOf(stopped, NOW).stopped, true);
  assert.equal(rowViewOf(thread("t9", { startedAt: null }), NOW).meta.length, 0, "時刻が無ければ経過時間を出さない");
});

test("詳細には、質問があれば質問の全文、無ければ最後の報告の要約を出す", () => {
  assert.deepEqual(detailTextOf(threads[1]), { kind: "question", text: QUESTION });
  assert.equal(detailTextOf(threads[4]).kind, "summary");
  assert.match(detailTextOf(threads[4]).text, /\*\*done\*\*.*\n\n直した/);
  assert.match(detailTextOf(threads[0]).text, /報告はまだありません/);
  assert.equal(projectName(P), "p");
});

test("タブの数は pj ls の値の合計で、行は project → 見出しの順にまとめる", () => {
  const state = loaded();
  assert.deepEqual(tabCountsOf(state), { 要対応: 3, 作業中: 1, 待ち: 0, 対応完了: 1 });
  assert.deepEqual(sectionsOf(rowsOf(state)).map((s) => [s.project, s.groups.map((g) => [g.group, g.rows.map((r) => r.thread.id)])]),
    [[P, [["許可待ち", ["t005"]], ["あなた待ち", ["t004", "t003"]]]]]);
});

test("一覧を描くと、タブと数・project の見出し・見出しと数・行が pj ls の値のとおりに並ぶ", () => {
  const html = render(loaded());
  // タブは 4 つ。選んでいるのは先頭で、数が付く
  assert.equal(count(html, /role="tab"/g), 4);
  assert.match(html, /role="tab" aria-selected="true"[^>]*>要対応<span class="tab-count">3<\/span>/);
  assert.match(html, /role="tab" aria-selected="false"[^>]*class="tab tone-working empty"[^>]*>待ち<span class="tab-count">0<\/span>/);
  // project の見出しと umbrella
  assert.match(html, /<h2 title="\/repo\/\.local\/local-projects\/p">p<span class="muted"> 3<\/span><\/h2>/);
  assert.match(html, /#214 ブラウザで描く/);
  // 見出しは pj ls の順で、数が合う
  assert.ok(html.indexOf("許可待ち 1") < html.indexOf("あなた待ち 2"));
  // 行は 3 つ（いまのタブの分だけ）で、先頭の行を選んでいる
  assert.equal(count(html, /role="option"/g), 3);
  assert.match(html, /role="option" aria-selected="true"[^>]*data-key="[^"]*t005"/);
  assert.ok(html.indexOf(">t005<") < html.indexOf(">t004<") && html.indexOf(">t004<") < html.indexOf(">t003<"));
  assert.ok(!html.includes(">t002<") && !html.includes(">t001<"), "ほかのタブの行は出さない");
  // 印と 2 行目
  assert.match(html, /<span class="mark mark-question">質問<\/span><span class="title">t004 の題名<\/span>/);
  assert.match(html, /<span class="note note-question">どちらの並びにするか<\/span>/);
  assert.match(html, /<span class="mark mark-pending">質問を準備中<\/span>/);
  assert.match(html, /<span class="meta">opus · 3h<\/span>/);
  // ヘッダ: 未回答の質問の数と thread の数
  assert.match(html, /<span class="questions">質問 1<\/span>/);
  assert.match(html, /<span class="muted count"[^>]*>5<\/span>/);
});

test("タブを替えると、そのタブの行だけが出る。行の無いタブは、その旨を出す", () => {
  const done = render(selectTab(loaded(), "対応完了"));
  assert.equal(count(done, /role="option"/g), 1);
  assert.match(done, /class="row stopped"/);
  assert.match(done, /<span class="meta">123k · 1d<\/span>/);
  assert.match(render(selectTab(loaded(), "待ち")), /待ちの thread はありません/);
  assert.match(render(applyConnection(INITIAL, true)), /読み込み中…/);
  assert.match(render(applyMessage(applyConnection(INITIAL, true), { type: "listing", project: P, listing: listing([]) })), /thread はまだありません/);
});

test("右の枠には、選んだ行の題名と、質問の全文か報告の要約が素のまま出る", () => {
  const question = render(selectRow(loaded(), rowKey(P, "t004")));
  assert.match(question, /<div class="detail-head"><h2>t004 の題名<\/h2><p class="muted">p · t004 · あなた待ち<\/p>/);
  assert.match(question, /<pre class="detail-text detail-question"># どちらの並びにするか/);
  assert.ok(!question.includes("thread の画面で見るもの"));
  const permission = render(loaded());
  assert.match(permission, /この行は thread の画面で見るものです/);
  assert.match(permission, /<pre class="detail-text detail-summary">報告はまだありません。/);
  assert.match(render(selectRow(loaded(), rowKey(P, "t003"))), /coordinator が質問を準備中です/);
  assert.match(render(selectTab(loaded(), "待ち")), /行を選ぶと、ここに質問か最後の報告が出ます/);
});

test("つながらない理由と、project ごとの一覧の理由を上に出す", () => {
  let state = applyMessage(loaded(), { type: "listError", project: P, message: "pj ls が終わりました" });
  state = applyConnection(state, false, "サーバーとのつながりが切れました。つなぎ直しています");
  const html = render(state);
  assert.match(html, /role="alert">サーバーとのつながりが切れました/);
  assert.match(html, /role="alert">p: pj ls が終わりました/);
});
