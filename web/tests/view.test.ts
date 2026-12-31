import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { detailTextOf, projectLabels, projectName, rowViewOf } from "../src/client/rows.ts";
import { applyConnection, applyMessage, INITIAL, selectRow, selectTab, setDraft, startSend, rowKey, rowsOf, type Row, type State } from "../src/client/store.ts";
import { App, Markdown, sectionsOf, tabCountsOf } from "../src/client/view.ts";
import { P, Q, listing, thread } from "./helpers.ts";

const NOW = Date.parse("2026-12-05T03:00:00Z");
const on = { selectTab: () => {}, selectRow: () => {}, setDraft: () => {}, choose: () => {}, send: () => {} };
const QUESTION = [
  "# どちらの並びにするか", "", "## 決まっていないこと（聞きたいこと）", "", "並びを決めたい。", "", "## 選択肢", "", "### A: 右", "", "- 得るもの: 幅を使える", "",
  "### B: 下", "", "- 得るもの: 狭い画面で読める", "", "## 決めないと何がいつ起きるか", "", "t004 が止まったままになる。", "", "## 事実と根拠", "",
  "| 幅 | 件数 |", "|---|---|", "| 広い | 7 割 |", "", "## 推奨", "", "A。`pj ls` の幅に合う。",
].join("\n");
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

test("右の枠には、選んだ行の題名と、質問の判断カードか報告の要約が出る", () => {
  const question = render(selectRow(loaded(), rowKey(P, "t004")));
  assert.match(question, /<div class="detail-head"><h2>t004 の題名<\/h2><p class="muted">p · t004 · あなた待ち<\/p>/);
  assert.match(question, /<h3 class="card-title">どちらの並びにするか<\/h3>/);
  assert.ok(!question.includes("thread の画面で見るもの"));
  const permission = render(loaded());
  assert.match(permission, /この行は thread の画面で見るものです/);
  assert.match(permission, /<div class="md"><p>報告はまだありません。<\/p><\/div>/);
  assert.ok(!permission.includes("<textarea"), "質問の無い行には回答欄を出さない");
  assert.match(render(selectRow(loaded(), rowKey(P, "t003"))), /coordinator が質問を準備中です/);
  assert.match(render(selectTab(loaded(), "待ち")), /行を選ぶと、ここに質問か最後の報告が出ます/);
});

test("つながらない理由は上に、project の一覧の理由は、その project の見出しに出す", () => {
  let state = applyMessage(loaded(), { type: "listError", project: P, message: "pj ls が終わりました" });
  state = applyConnection(state, false, "サーバーとのつながりが切れました。つなぎ直しています");
  const html = render(state);
  assert.match(html, /<header class="top">.*role="alert">サーバーとのつながりが切れました.*<\/header>/);
  assert.match(html, /<h2 title="[^"]*\/p">p<span class="muted"> 3<\/span><\/h2>.*?<p class="error project-error" role="alert">pj ls が終わりました<\/p>/);
  assert.ok(!/<header class="top">.*pj ls が終わりました.*<\/header>/.test(html));
});

test("2 つの project は、タブの下に project の見出しで分けて並べる。タブの数は合計", () => {
  let state = applyMessage(applyConnection(INITIAL, true), { type: "projects", projects: [P, Q] });
  // Q の一覧が先に届いても、見出しはサーバーが送った並び（P が先）
  state = applyMessage(state, { type: "listing", project: Q, listing: listing([thread("t001", { title: "q の t001" }), thread("t009", { tab: "作業中", group: "作業中" })], Q) });
  const half = render(state);
  assert.match(half, /<h2 title="[^"]*\/p">p<span class="muted"> 0<\/span><\/h2><p class="muted project-loading">読み込み中…<\/p>/, "まだ届いていない project は、見出しと読み込み中を出す");
  state = applyMessage(state, { type: "listing", project: P, listing: listing(threads) });
  const html = render(state);
  assert.deepEqual(tabCountsOf(state), { 要対応: 4, 作業中: 2, 待ち: 0, 対応完了: 1 });
  assert.match(html, /role="tab" aria-selected="true"[^>]*>要対応<span class="tab-count">4<\/span>/);
  assert.equal(count(html, /<section class="project">/g), 2);
  assert.ok(html.indexOf('<h2 title="/repo/.local/local-projects/p">p<span class="muted"> 3</span>') < html.indexOf('<h2 title="/repo/.local/local-projects/q">q<span class="muted"> 1</span>'));
  assert.equal(count(html, /role="option"/g), 4);
  assert.match(html, /<span class="muted">p · q<\/span>/);
  // 同じ id の行が 2 つあり、選んでいるのは 1 つだけ
  assert.equal(count(html, /<span class="id">t001<\/span>/g), 1, "P の t001 は対応完了のタブ");
  const both = render(selectTab(applyMessage(state, { type: "listing", project: P, listing: listing([thread("t001")]) }), "要対応"));
  assert.equal(count(both, /<span class="id">t001<\/span>/g), 2);
  assert.equal(count(both, /role="option" aria-selected="true"/g), 1);
  const q = render(selectRow(applyMessage(state, { type: "listing", project: P, listing: listing([thread("t001")]) }), rowKey(Q, "t001")));
  assert.match(q, /<div class="detail-head"><h2>q の t001<\/h2><p class="muted">q · t001 · あなた待ち<\/p>/);
});

test("いまのタブに行の無い project は出さない。ただし理由が出ている project は、見出しと理由を出す（ほかの project の行は出たまま）", () => {
  let state = applyMessage(applyConnection(INITIAL, true), { type: "projects", projects: [P, Q] });
  state = applyMessage(state, { type: "listing", project: P, listing: listing(threads) });
  state = applyMessage(state, { type: "listing", project: Q, listing: listing([thread("t009", { tab: "作業中", group: "作業中" })], Q) });
  const plain = render(state);
  assert.equal(count(plain, /<section class="project">/g), 1, "要対応に行の無い Q は出さない");
  state = applyMessage(state, { type: "listError", project: Q, message: "pj ls が終わりました（host から変化を受けられません）" });
  const html = render(state);
  assert.equal(count(html, /<section class="project">/g), 2);
  assert.match(html, /<h2 title="[^"]*\/q">q<span class="muted"> 0<\/span><\/h2><p class="error project-error" role="alert">pj ls が終わりました（host から変化を受けられません）<\/p><\/section>/);
  assert.equal(count(html, /role="option"/g), 3, "P の行は出たまま");
});

test("フォルダの名前が重なる project は、上のフォルダで最初に違う所の名前を添えて見分ける", () => {
  assert.deepEqual(projectLabels([P, Q]), { [P]: "p", [Q]: "q" });
  const a = "/src/github.com/acme/yado/.local/local-projects/main";
  const b = "/src/github.com/acme/shop/.local/local-projects/main";
  const c = "/src/github.com/acme/shop/.local/local-projects/web";
  assert.deepEqual(projectLabels([a, b, c]), { [a]: "main（yado）", [b]: "main（shop）", [c]: "web" });
  assert.deepEqual(projectLabels(["/x/main", "/x/main"]), { "/x/main": "/x/main" });
  let state = applyMessage(applyConnection(INITIAL, true), { type: "projects", projects: [a, b] });
  state = applyMessage(state, { type: "listing", project: a, listing: listing([thread("t001")], a) });
  assert.match(render(state), />main（yado）<span class="muted"> 1<\/span><\/h2>/);
  // 4 つ以上は、上には数だけ出す
  const many = applyMessage(applyConnection(INITIAL, true), { type: "projects", projects: [a, b, c, P] });
  assert.match(render(many), /<span class="muted">4 projects<\/span>/);
});

test("判断カードは、聞きたいことと推奨を先に出し、案を並べ、残りの節を畳んで置く", () => {
  const html = render(selectRow(loaded(), rowKey(P, "t004")));
  const at = (text: string) => {
    const i = html.indexOf(text);
    assert.ok(i >= 0, `${text} が出ていない`);
    return i;
  };
  assert.ok(at(">聞きたいこと<") < at(">推奨<") && at('<p class="label">推奨</p>') < at('<p class="label">選択肢</p>'));
  assert.match(html, /<div class="card-part card-ask"><p class="label">聞きたいこと<\/p><div class="md"><p>並びを決めたい。<\/p>/);
  assert.match(html, /<div class="card-part card-recommend"><p class="label">推奨<\/p><div class="md"><p>A。<code>pj ls<\/code> の幅に合う。<\/p>/);
  // 案は 2 つ。推奨の案に印が付く
  assert.match(html, /<div class="choice recommended"><p class="choice-head"><span class="choice-key">A<\/span><span class="choice-name">右<\/span><span class="tag">推奨<\/span><\/p><div class="md"><ul><li>得るもの: 幅を使える<\/li><\/ul>/);
  assert.match(html, /<div class="choice"><p class="choice-head"><span class="choice-key">B<\/span><span class="choice-name">下<\/span><\/p>/);
  // 残りの節は畳んで置き、開けば読める（表も描く）
  assert.match(html, /<details class="card-rest"><summary>決めないと何がいつ起きるか<\/summary><div class="md"><p>t004 が止まったままになる。<\/p>/);
  assert.match(html, /<details class="card-rest"><summary>事実と根拠<\/summary><div class="md"><div class="table-wrap"><table><thead><tr><th>幅<\/th><th>件数<\/th><\/tr><\/thead><tbody><tr><td>広い<\/td><td>7 割<\/td>/);
  assert.ok(!html.includes("<details open"), "残りの節は畳んである");
});

test("回答欄は質問のある行にだけ出る。案ごとのボタン（推奨に印）と、空のときは押せない「送る」", () => {
  const html = render(selectRow(loaded(), rowKey(P, "t004")));
  assert.match(html, /<form class="answer">/);
  assert.match(html, /<button type="button" class="choice-button recommended"><span class="choice-key">A<\/span>右<span class="tag">推奨<\/span><\/button>/);
  assert.match(html, /<button type="button" class="choice-button"><span class="choice-key">B<\/span>下<\/button>/);
  assert.match(html, /<textarea aria-label="t004 への答え"[^>]*><\/textarea>/);
  assert.match(html, /<button type="submit" class="send" disabled="">送る<\/button>/);
  const written = render(setDraft(selectRow(loaded(), rowKey(P, "t004")), rowKey(P, "t004"), "A。右にする"));
  assert.match(written, /<textarea[^>]*>A。右にする<\/textarea>/);
  assert.match(written, /<button type="submit" class="send">送る<\/button>/);
});

test("送信中は打てなくして「送信中…」、送れたら行の印を「回答を送信済み」に、送れなければ文を残して理由を出す", () => {
  const key = rowKey(P, "t004");
  const base = setDraft(selectRow(loaded(), key), key, "A。右にする");
  const row = rowsOf(base).find((r) => r.key === key) as Row;
  const sending = startSend(base, row, "r1");
  const during = render(sending);
  assert.match(during, /role="status">送信中…/);
  assert.match(during, /<textarea[^>]*readOnly=""[^>]*>A。右にする<\/textarea>/);
  assert.equal([...during.matchAll(/<button type="button" disabled=""/g)].length, 2, "案のボタンも押せない");
  assert.match(during, /<button type="submit" class="send" disabled="">/);
  const sent = render(applyMessage(sending, { type: "answerResult", requestId: "r1", ok: true }));
  assert.match(sent, /role="status">t004 への答えを coordinator に送りました/);
  assert.match(sent, /<span class="mark mark-sent">回答を送信済み<\/span>/);
  assert.match(sent, /<textarea[^>]*><\/textarea>/);
  const failed = render(applyMessage(sending, { type: "answerResult", requestId: "r1", ok: false, error: "coordinator が許可の確認で止まっています" }));
  assert.match(failed, /class="error" role="alert">coordinator が許可の確認で止まっています/);
  assert.match(failed, /<textarea[^>]*>A。右にする<\/textarea>/);
  assert.match(failed, /<span class="mark mark-question">質問<\/span>/);
});

test("質問の文の中の HTML は、タグとして入れずに文字のまま出す。リンクは http と https だけ、別のタブで開く", () => {
  const html = renderToStaticMarkup(h(Markdown, { text: '<img src=x onerror=alert(1)> と <script>alert(1)</script>\n\n[文書](https://example.com/a) [悪い](javascript:alert(1))' }));
  assert.ok(!html.includes("<img") && !html.includes("<script"));
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.match(html, /<a href="https:\/\/example\.com\/a" target="_blank" rel="noopener noreferrer">文書<\/a>/);
  assert.ok(!html.includes('href="javascript'));
});
