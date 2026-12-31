// 一覧の画面の部品。React.createElement で書き（JSX を使わない）、node のテストが react-dom/server でそのまま描ける。
// 左にタブと行、右に選んだ行の詳細。どの thread をどのタブ・見出しに入れるかは pj ls が決めた tab・group をそのまま使う

import { createElement as h, type ReactElement, type ReactNode } from "react";
import { TABS, questionCount, questionLabel, tabColorOf } from "../../../core/src/state.js";
import type { Attachment, ListedThread } from "../shared/protocol.ts";
import { cardOf, type Card } from "./card.ts";
import { blocksOf, type Block, type Inline } from "./markdown.ts";
import { detailTextOf, projectLabels, rowViewOf } from "./rows.ts";
import { answerOf, canSend, draftOf, isSending, rowsOf, selectedRow, viewedAttachment, type Row, type State } from "./store.ts";

export type Handlers = {
  selectTab: (tab: string) => void;
  selectRow: (key: string) => void;
  // 回答欄: 文を書く・選択肢の記号を先頭に入れる・送る（key は rowKey）
  setDraft: (key: string, value: string) => void;
  choose: (key: string, choice: string) => void;
  send: (key: string) => void;
  // 選んでいる行の添付を開く・閉じる
  openAttachment: (name: string) => void;
  closeAttachment: () => void;
};

// タブごとの数。全部の project の合計（数えるだけで、判定はしない）
export function tabCountsOf(state: State): Record<string, number> {
  const counts: Record<string, number> = Object.fromEntries(TABS.map((tab) => [tab, 0]));
  for (const { listing } of Object.values(state.projects)) {
    for (const [tab, count] of Object.entries(listing?.tabs ?? {})) counts[tab] = (counts[tab] ?? 0) + count;
  }
  return counts;
}

function allThreads(state: State): ListedThread[] {
  return Object.values(state.projects).flatMap(({ listing }) => listing?.threads ?? []);
}

// 行を project → 見出しの順にまとめる。並びは rowsOf のまま（見出しが変わるところで区切る）
export function sectionsOf(rows: Row[]): { project: string; groups: { group: string; tab: string; rows: Row[] }[] }[] {
  const sections: { project: string; groups: { group: string; tab: string; rows: Row[] }[] }[] = [];
  for (const row of rows) {
    let section = sections[sections.length - 1];
    if (section === undefined || section.project !== row.project) {
      section = { project: row.project, groups: [] };
      sections.push(section);
    }
    const last = section.groups[section.groups.length - 1];
    if (last !== undefined && last.group === row.thread.group) last.rows.push(row);
    else section.groups.push({ group: row.thread.group, tab: row.thread.tab, rows: [row] });
  }
  return sections;
}

// pj ls が知らないタブを返したら、色を付けない
function toneOf(tab: string): string {
  const color = (TABS as string[]).includes(tab) ? tabColorOf(tab as (typeof TABS)[number]) : undefined;
  return color === undefined ? "" : ` tone-${color}`;
}

// 見出しに出す project の名前（rows.ts の projectLabels）。部品に渡して使う
type Labels = Record<string, string>;

// ここまでの数なら、上に project の名前を並べる。超えたら数だけ出す（名前は一覧の見出しにある）
const NAMES_IN_HEADER = 3;

function Header({ state, labels }: { state: State; labels: Labels }): ReactElement {
  const threads = allThreads(state);
  const questions = questionCount(threads.map((t) => ({ question: t.questionText })));
  const projects = Object.keys(state.projects);
  return h("header", { className: "top" },
    h("div", { className: "top-line" },
      h("h1", null, "Threads"),
      h("span", { className: "muted" }, projects.length <= NAMES_IN_HEADER ? projects.map((project) => labels[project]).join(" · ") : `${projects.length} projects`),
      h("span", { className: "spacer" }),
      questions > 0 ? h("span", { className: "questions" }, questionLabel(questions)) : null,
      h("span", { className: "muted count", title: "thread の数" }, String(threads.length))),
    state.connectionError === "" ? null : h("p", { className: "error", role: "alert" }, state.connectionError));
}

function Tabs({ state, on }: { state: State; on: Handlers }): ReactElement {
  const counts = tabCountsOf(state);
  return h("div", { className: "tabs", role: "tablist", "aria-label": "thread の状態" },
    TABS.map((tab, i) =>
      h("button", {
        key: tab, type: "button", role: "tab", "aria-selected": tab === state.tab, title: `${i + 1}`,
        className: `tab${toneOf(tab)}${counts[tab] === 0 ? " empty" : ""}`, onClick: () => on.selectTab(tab),
      }, tab, h("span", { className: "tab-count" }, String(counts[tab])))));
}

function RowItem({ row, selected, sent, now, on }: { row: Row; selected: boolean; sent: boolean; now: number; on: Handlers }): ReactElement {
  const view = rowViewOf(row.thread, now, sent);
  return h("li", { role: "none" },
    h("button", {
      type: "button", role: "option", "aria-selected": selected, className: `row${view.stopped ? " stopped" : ""}`,
      "data-key": row.key, onClick: () => on.selectRow(row.key),
    },
      h("span", { className: "row-line" },
        h("span", { className: "id" }, view.id),
        view.mark === null ? null : h("span", { className: `mark mark-${view.mark.kind}` }, view.mark.text),
        h("span", { className: "title" }, view.title === "" ? "（題名なし）" : view.title),
        view.meta.length === 0 ? null : h("span", { className: "meta" }, view.meta.join(" · "))),
      view.note === "" ? null : h("span", { className: `note${view.noteIsQuestion ? " note-question" : ""}` }, view.note)));
}

function List({ state, labels, now, on }: { state: State; labels: Labels; now: number; on: Handlers }): ReactElement {
  const groupsOf = new Map(sectionsOf(rowsOf(state)).map(({ project, groups }) => [project, groups]));
  // いまのタブに行がある project と、一覧をまだ読めていない・理由が出ている project を、サーバーが送った並びのまま出す。
  // 理由は、その project の見出しに出す（1 つの project の pj ls が終わっても、ほかの project の行は出たまま）
  const shown = Object.entries(state.projects).filter(([project, { listing, error }]) => groupsOf.has(project) || listing === null || error !== "");
  if (shown.length === 0) {
    const none = Object.keys(state.projects).length === 0;
    return h("p", { className: "muted empty-list" }, none ? "読み込み中…" : allThreads(state).length === 0 ? "thread はまだありません" : `${state.tab}の thread はありません`);
  }
  return h("div", { className: "sections", role: "listbox", "aria-label": `${state.tab}の thread` },
    shown.map(([project, { listing, error }]) => {
      const groups = groupsOf.get(project) ?? [];
      return h("section", { key: project, className: "project" },
        h("h2", { title: project }, labels[project],
          h("span", { className: "muted" }, ` ${groups.reduce((n, g) => n + g.rows.length, 0)}`)),
        listing?.umbrella ? h("p", { className: "umbrella muted" }, listing.umbrella) : null,
        error === "" ? null : h("p", { className: "error project-error", role: "alert" }, error),
        listing === null && error === "" ? h("p", { className: "muted project-loading" }, "読み込み中…") : null,
        groups.map(({ group, tab, rows: groupRows }) =>
          h("div", { key: group, className: "group" },
            h("h3", null, h("span", { className: `dot${toneOf(tab)}`, "aria-hidden": true }, "●"), ` ${group} ${groupRows.length}`),
            h("ul", null, groupRows.map((row) =>
              h(RowItem, { key: row.key, row, selected: row.key === state.selected, sent: answerOf(state, row)?.kind === "sent", now, on }))))));
    }));
}

function inlines(children: Inline[]): ReactNode[] {
  return children.map((node, i) => {
    if (node.type === "text") return node.text;
    if (node.type === "code") return h("code", { key: i }, node.text);
    if (node.type === "strong") return h("strong", { key: i }, inlines(node.children));
    // リンクは別のタブで開く（この画面の Origin と開いた先を切り離す）
    return h("a", { key: i, href: node.href, target: "_blank", rel: "noopener noreferrer" }, inlines(node.children));
  });
}

function block(node: Block, key: number): ReactElement {
  switch (node.type) {
    case "heading":
      // カードの中の見出しは、カードの見出し（h3）より下の段にする
      return h(node.level <= 3 ? "h4" : node.level === 4 ? "h5" : "h6", { key }, inlines(node.children));
    case "paragraph":
      return h("p", { key }, inlines(node.children));
    case "list":
      return h(node.ordered ? "ol" : "ul", { key }, node.items.map((item, i) => h("li", { key: i }, inlines(item.children), item.blocks.map(block))));
    case "code":
      return h("pre", { key }, h("code", null, node.text));
    case "table":
      return h("div", { key, className: "table-wrap" }, h("table", null,
        h("thead", null, h("tr", null, node.head.map((cell, i) => h("th", { key: i }, inlines(cell))))),
        h("tbody", null, node.rows.map((row, r) => h("tr", { key: r }, row.map((cell, c) => h("td", { key: c }, inlines(cell))))))));
    case "quote":
      return h("blockquote", { key }, node.blocks.map(block));
    case "rule":
      return h("hr", { key });
  }
}

// Markdown を描く。HTML は解釈せず、読んだブロックから部品を組む（agent が書いた文をタグとして入れない）
export function Markdown({ text }: { text: string }): ReactElement {
  return h("div", { className: "md" }, blocksOf(text).map(block));
}

function CardView({ card }: { card: Card }): ReactElement {
  return h("div", { className: "card" },
    card.title === "" ? null : h("h3", { className: "card-title" }, card.title),
    card.intro === "" ? null : h(Markdown, { text: card.intro }),
    card.ask === "" ? null : h("div", { className: "card-part card-ask" }, h("p", { className: "label" }, "聞きたいこと"), h(Markdown, { text: card.ask })),
    card.recommendation === "" ? null : h("div", { className: "card-part card-recommend" }, h("p", { className: "label" }, "推奨"), h(Markdown, { text: card.recommendation })),
    card.choices.length === 0 && card.choicesIntro === "" ? null : h("div", { className: "card-part" },
      h("p", { className: "label" }, "選択肢"),
      card.choicesIntro === "" ? null : h(Markdown, { text: card.choicesIntro }),
      h("div", { className: "choices" }, card.choices.map((choice) =>
        h("div", { key: choice.key, className: `choice${choice.recommended ? " recommended" : ""}` },
          h("p", { className: "choice-head" },
            h("span", { className: "choice-key" }, choice.key), h("span", { className: "choice-name" }, choice.name),
            choice.recommended ? h("span", { className: "tag" }, "推奨") : null),
          choice.body === "" ? null : h(Markdown, { text: choice.body }))))),
    card.rest.map(({ heading, body }) =>
      h("details", { key: heading, className: "card-rest" }, h("summary", null, heading), h(Markdown, { text: body }))));
}

function AnswerBox({ state, row, on }: { state: State; row: Row; on: Handlers }): ReactElement {
  const answer = answerOf(state, row);
  const sending = isSending(state, row.key);
  const recommended = cardOf(row.thread.questionText ?? "").recommended;
  return h("form", {
    className: "answer",
    onSubmit: (event: { preventDefault: () => void }) => {
      event.preventDefault();
      on.send(row.key);
    },
  },
    answer?.kind === "sent"
      ? h("p", { className: "sent", role: "status" }, `${row.thread.id} への答えを coordinator に送りました。coordinator が thread に伝えると、質問は回答済みになります`)
      : answer?.kind === "error" ? h("p", { className: "error", role: "alert" }, answer.text)
      : sending ? h("p", { className: "muted", role: "status" }, "送信中…") : null,
    (row.thread.choices ?? []).length === 0 ? null : h("div", { className: "answer-choices" },
      (row.thread.choices ?? []).map((choice) =>
        h("button", {
          key: choice.key, type: "button", disabled: sending, className: `choice-button${recommended.includes(choice.key) ? " recommended" : ""}`,
          onClick: () => on.choose(row.key, choice.key),
        }, h("span", { className: "choice-key" }, choice.key), choice.name, recommended.includes(choice.key) ? h("span", { className: "tag" }, "推奨") : null))),
    h("textarea", {
      "aria-label": `${row.thread.id} への答え`, rows: 3, value: draftOf(state, row.key), readOnly: sending,
      placeholder: "答えを書く（選択肢を押すと、先頭に記号が入ります。補足を続けて書けます）",
      onChange: (event: { target: { value: string } }) => on.setDraft(row.key, event.target.value),
      onKeyDown: (event: { key: string; metaKey: boolean; ctrlKey: boolean; preventDefault: () => void; currentTarget: { blur: () => void } }) => {
        if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
          event.preventDefault();
          on.send(row.key);
        } else if (event.key === "Escape") event.currentTarget.blur();
      },
    }),
    h("div", { className: "answer-actions" },
      h("span", { className: "muted keys-hint" }, "⌘Enter か Ctrl+Enter で送る　Esc で一覧へ"),
      h("button", { type: "submit", className: "send", disabled: !canSend(state, row) }, "送る")));
}

const KIND_LABEL: Record<Attachment["kind"], string> = { html: "HTML", image: "画像", file: "ファイル" };

// 選んでいる行の添付の一覧。押すと、同じ画面で開く
function Attachments({ attachments, on }: { attachments: Attachment[]; on: Handlers }): ReactElement {
  return h("div", { className: "attachments" },
    h("p", { className: "label" }, "添付"),
    h("div", { className: "attachment-list" }, attachments.map((attachment) =>
      h("button", { key: attachment.name, type: "button", className: "attachment", onClick: () => on.openAttachment(attachment.name) },
        h("span", { className: "attachment-kind" }, KIND_LABEL[attachment.kind]), attachment.name))));
}

// 開いた添付。agent が書いたファイルなので、HTML は sandbox の枠の中に出す（allow-same-origin を付けない。枠の中のスクリプトは、
// この画面にも、このサーバーの口にも触れない）。配る側のヘッダでも、外への通信を止めている（server/attachments.ts）
function Viewer({ attachment, url, on }: { attachment: Attachment; url: string; on: Handlers }): ReactElement {
  return h("div", { className: "viewer" },
    h("div", { className: "viewer-bar" },
      h("button", { type: "button", className: "viewer-close", onClick: () => on.closeAttachment() }, "← 戻る"),
      h("span", { className: "viewer-name" }, attachment.name),
      h("a", { href: url, target: "_blank", rel: "noopener noreferrer" }, attachment.kind === "file" ? "別のタブで開く・保存する" : "別のタブで開く")),
    attachment.kind === "html"
      ? h("iframe", { key: url, className: "viewer-frame", src: url, sandbox: "allow-scripts", referrerPolicy: "no-referrer", title: attachment.name })
      : attachment.kind === "image"
        ? h("div", { className: "viewer-image" }, h("img", { src: url, alt: attachment.name }))
        : h("p", { className: "muted viewer-none" }, "この種類のファイルは、ここでは開けません。上のリンクから開いてください"));
}

function Detail({ state, labels, on }: { state: State; labels: Labels; on: Handlers }): ReactElement {
  const row = selectedRow(state);
  if (row === null) return h("section", { className: "detail" }, h("p", { className: "muted" }, "行を選ぶと、ここに質問か最後の報告が出ます"));
  const { thread } = row;
  const detail = detailTextOf(thread);
  const viewed = viewedAttachment(state);
  const attachments = thread.attachments ?? [];
  return h("section", { className: "detail" },
    // 添付を開いている間は、カードの場所に添付を出す。回答欄は下に残す
    viewed !== null
      ? h(Viewer, { attachment: viewed.attachment, url: viewed.url, on })
      : h("div", { className: "detail-body", "aria-live": "polite" },
        h("div", { className: "detail-head" },
          h("h2", null, thread.title ?? "（題名なし）"),
          h("p", { className: "muted" }, [labels[row.project], thread.id, thread.group, thread.model ?? ""].filter(Boolean).join(" · "))),
        attachments.length === 0 ? null : h(Attachments, { attachments, on }),
        thread.opensDetail ? null : h("p", { className: "hint" }, "この行は thread の画面で見るものです（この画面からは、まだ開けません）"),
        thread.questionPending ? h("p", { className: "hint" }, "coordinator が質問を準備中です") : null,
        detail.kind === "question" ? h(CardView, { card: cardOf(detail.text) }) : h(Markdown, { text: detail.text })),
    // 回答欄は質問のある行にだけ出す。行を替えたら作り直す（書きかけは状態の側に残る）
    detail.kind === "question" ? h(AnswerBox, { key: row.key, state, row, on }) : null);
}

export function App({ state, now, on }: { state: State; now: number; on: Handlers }): ReactElement {
  const labels = projectLabels(Object.keys(state.projects));
  return h("div", { className: "app" },
    h(Header, { state, labels }),
    h("div", { className: "panes" },
      h("nav", { className: "list" }, h(Tabs, { state, on }), h(List, { state, labels, now, on }),
        h("p", { className: "keys muted" }, "↑↓ 選ぶ　←→ タブ　Enter 回答欄へ")),
      h(Detail, { state, labels, on })));
}
