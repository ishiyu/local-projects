import { test } from "node:test";
import assert from "node:assert/strict";
import { cardOf } from "../src/client/card.ts";
import { blocksOf, inlinesOf } from "../src/client/markdown.ts";

const QUESTION = [
  "# t011 の質問: 宿の一覧を写真で選ぶ形にするか",
  "",
  "前置きの 1 文。",
  "",
  "## 決まっていないこと（聞きたいこと）",
  "",
  "最初の画面を、写真のカードにするか、地図にするか。",
  "",
  "## 選択肢",
  "",
  "どちらも 1 日で作れる。",
  "",
  "### A: 写真で選ぶ",
  "",
  "- 選ぶとどうなるか: カードを 2 列で並べる",
  "- 失うもの: 場所の近さが分からない",
  "",
  "### B: 地図で選ぶ",
  "",
  "- 選ぶとどうなるか: 地図にピンを置く",
  "",
  "```",
  "### C: コードの中の見出しは案にしない",
  "```",
  "",
  "## 決めないと何がいつ起きるか",
  "",
  "t011 が止まったままになる。",
  "",
  "## 事実と根拠",
  "",
  "- 検索の 7 割が地名から始まる",
  "",
  "## 推奨が成り立つ条件",
  "",
  "写真が全部の宿にあること。",
  "",
  "## 推奨",
  "",
  "A。一覧のまま比べやすい。",
].join("\n");

test("質問を、題名・聞きたいこと・推奨・案ごとの本文・残りの節に分ける", () => {
  const card = cardOf(QUESTION);
  assert.equal(card.title, "t011 の質問: 宿の一覧を写真で選ぶ形にするか");
  assert.equal(card.intro, "前置きの 1 文。");
  assert.equal(card.ask, "最初の画面を、写真のカードにするか、地図にするか。");
  assert.equal(card.recommendation, "A。一覧のまま比べやすい。");
  assert.deepEqual(card.recommended, ["A"]);
  assert.equal(card.choicesIntro, "どちらも 1 日で作れる。");
  assert.deepEqual(card.choices.map((c) => [c.key, c.name, c.recommended]), [["A", "写真で選ぶ", true], ["B", "地図で選ぶ", false]]);
  assert.equal(card.choices[0].body, "- 選ぶとどうなるか: カードを 2 列で並べる\n- 失うもの: 場所の近さが分からない");
  assert.match(card.choices[1].body, /### C: コードの中の見出しは案にしない/, "コードの中の見出しは、手前の案の本文のまま");
  assert.deepEqual(card.rest.map((r) => r.heading), ["決めないと何がいつ起きるか", "事実と根拠", "推奨が成り立つ条件"]);
  assert.equal(card.rest[2].body, "写真が全部の宿にあること。");
});

test("節は順番ではなく見出しの名前で読む（古い順番で書いた質問も同じ形になる）", () => {
  const old = [
    "# 並びをどうするか",
    "## 推奨",
    "B。",
    "## 事実と根拠",
    "- 根拠",
    "## 選択肢",
    "### A: 右",
    "右に置く。",
    "### B: 下",
    "下に置く。",
    "## 決まっていないこと（聞きたいこと）",
    "右か下か。",
  ].join("\n");
  const card = cardOf(old);
  assert.equal(card.ask, "右か下か。");
  assert.equal(card.recommendation, "B。");
  assert.deepEqual(card.choices.map((c) => [c.key, c.body, c.recommended]), [["A", "右に置く。", false], ["B", "下に置く。", true]]);
  assert.deepEqual(card.rest, [{ heading: "事実と根拠", body: "- 根拠" }]);
});

test("見出しの無い質問・選択肢の無い質問も、落ちずに読める", () => {
  assert.deepEqual(cardOf("トークンの値を教えてほしい。"),
    { title: "", intro: "トークンの値を教えてほしい。", ask: "", recommendation: "", recommended: [], choicesIntro: "", choices: [], rest: [] });
  const noChoices = cardOf("# 値を教えてほしい\n\n## 決まっていないこと（聞きたいこと）\n\nポートの番号。\n\n## 推奨\n\n推奨は無い。");
  assert.equal(noChoices.ask, "ポートの番号。");
  assert.deepEqual(noChoices.recommended, []);
  assert.deepEqual(noChoices.choices, []);
});

test("Markdown を、見出し・段落・箇条書き（入れ子）・表・コード・引用・区切り線に読む", () => {
  const blocks = blocksOf([
    "### 見出し",
    "段落の 1 行目",
    "2 行目",
    "",
    "- 項目 1",
    "  - 中の項目",
    "- 項目 2",
    "  続きの行",
    "",
    "1. 番号つき",
    "",
    "| 案 | 速さ |",
    "|---|---|",
    "| A | `1|2` |",
    "| B |",
    "",
    "```ts",
    "const a = 1; // **太字にしない**",
    "```",
    "> 引用",
    "---",
    "<!-- 読まない -->",
  ].join("\n"));
  assert.deepEqual(blocks.map((b) => b.type), ["heading", "paragraph", "list", "list", "table", "code", "quote", "rule"]);
  assert.deepEqual(blocks[1], { type: "paragraph", children: [{ type: "text", text: "段落の 1 行目\n2 行目" }] });
  const list = blocks[2] as Extract<(typeof blocks)[number], { type: "list" }>;
  assert.equal(list.ordered, false);
  assert.equal(list.items.length, 2);
  assert.deepEqual(list.items[0].blocks.map((b) => b.type), ["list"]);
  assert.deepEqual(list.items[1].children, [{ type: "text", text: "項目 2\n続きの行" }]);
  assert.equal((blocks[3] as typeof list).ordered, true);
  const table = blocks[4] as Extract<(typeof blocks)[number], { type: "table" }>;
  assert.equal(table.head.length, 2);
  assert.deepEqual(table.rows[0][1], [{ type: "code", text: "1|2" }], "コードの中の | は列の区切りにしない");
  assert.deepEqual(table.rows[1], [[{ type: "text", text: "B" }], []], "足りない列は空で埋める");
  assert.deepEqual(blocks[5], { type: "code", text: "const a = 1; // **太字にしない**" });
});

test("文の中は、コード・太字・リンクを読む。リンクにするのは http と https だけ", () => {
  assert.deepEqual(inlinesOf("`pj ls` を **必ず** 呼ぶ"), [
    { type: "code", text: "pj ls" }, { type: "text", text: " を " }, { type: "strong", children: [{ type: "text", text: "必ず" }] }, { type: "text", text: " 呼ぶ" },
  ]);
  assert.deepEqual(inlinesOf("[文書](https://example.com/a) と https://example.com/b。"), [
    { type: "link", href: "https://example.com/a", children: [{ type: "text", text: "文書" }] },
    { type: "text", text: " と " },
    { type: "link", href: "https://example.com/b", children: [{ type: "text", text: "https://example.com/b" }] },
    { type: "text", text: "。" },
  ]);
  assert.deepEqual(inlinesOf("[押す](javascript:alert(1)) [相対](./a.md)"), [{ type: "text", text: "[押す](javascript:alert(1)) [相対](./a.md)" }]);
  assert.deepEqual(inlinesOf("a * b ** c"), [{ type: "text", text: "a * b ** c" }]);
});
