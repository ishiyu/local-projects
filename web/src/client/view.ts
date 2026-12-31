// 一覧の画面の部品。React.createElement で書き（JSX を使わない）、node のテストが react-dom/server でそのまま描ける。
// 左にタブと行、右に選んだ行の詳細。どの thread をどのタブ・見出しに入れるかは pj ls が決めた tab・group をそのまま使う

import { createElement as h, type ReactElement } from "react";
import { TABS, questionCount, questionLabel, tabColorOf } from "../../../core/src/state.js";
import type { ListedThread } from "../shared/protocol.ts";
import { detailTextOf, projectName, rowViewOf } from "./rows.ts";
import { rowsOf, selectedRow, type Row, type State } from "./store.ts";

export type Handlers = { selectTab: (tab: string) => void; selectRow: (key: string) => void };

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

function Header({ state }: { state: State }): ReactElement {
  const threads = allThreads(state);
  const questions = questionCount(threads.map((t) => ({ question: t.questionText })));
  const loading = Object.values(state.projects).some(({ listing }) => listing === null);
  const errors = [state.connectionError, ...Object.entries(state.projects).map(([project, { error }]) => (error === "" ? "" : `${projectName(project)}: ${error}`))].filter(Boolean);
  return h("header", { className: "top" },
    h("div", { className: "top-line" },
      h("h1", null, "Threads"),
      h("span", { className: "muted" }, Object.keys(state.projects).map(projectName).join(" · ") + (loading ? "（読み込み中）" : "")),
      h("span", { className: "spacer" }),
      questions > 0 ? h("span", { className: "questions" }, questionLabel(questions)) : null,
      h("span", { className: "muted count", title: "thread の数" }, String(threads.length))),
    errors.map((text) => h("p", { key: text, className: "error", role: "alert" }, text)));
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

function RowItem({ row, selected, now, on }: { row: Row; selected: boolean; now: number; on: Handlers }): ReactElement {
  const view = rowViewOf(row.thread, now);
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

function List({ state, now, on }: { state: State; now: number; on: Handlers }): ReactElement {
  const rows = rowsOf(state);
  const total = allThreads(state).length;
  const loading = Object.keys(state.projects).length === 0 || Object.values(state.projects).some(({ listing }) => listing === null);
  if (rows.length === 0) {
    return h("p", { className: "muted empty-list" }, loading ? "読み込み中…" : total === 0 ? "thread はまだありません" : `${state.tab}の thread はありません`);
  }
  return h("div", { className: "sections", role: "listbox", "aria-label": `${state.tab}の thread` },
    sectionsOf(rows).map(({ project, groups }) =>
      h("section", { key: project, className: "project" },
        h("h2", { title: project }, projectName(project),
          h("span", { className: "muted" }, ` ${groups.reduce((n, g) => n + g.rows.length, 0)}`)),
        state.projects[project]?.listing?.umbrella ? h("p", { className: "umbrella muted" }, state.projects[project].listing?.umbrella) : null,
        groups.map(({ group, tab, rows: groupRows }) =>
          h("div", { key: group, className: "group" },
            h("h3", null, h("span", { className: `dot${toneOf(tab)}`, "aria-hidden": true }, "●"), ` ${group} ${groupRows.length}`),
            h("ul", null, groupRows.map((row) =>
              h(RowItem, { key: row.key, row, selected: row.key === state.selected, now, on }))))))));
}

function Detail({ state }: { state: State }): ReactElement {
  const row = selectedRow(state);
  if (row === null) return h("section", { className: "detail" }, h("p", { className: "muted" }, "行を選ぶと、ここに質問か最後の報告が出ます"));
  const { thread } = row;
  const detail = detailTextOf(thread);
  return h("section", { className: "detail", "aria-live": "polite" },
    h("div", { className: "detail-head" },
      h("h2", null, thread.title ?? "（題名なし）"),
      h("p", { className: "muted" }, [projectName(row.project), thread.id, thread.group, thread.model ?? ""].filter(Boolean).join(" · "))),
    thread.opensDetail ? null : h("p", { className: "hint" }, "この行は thread の画面で見るものです（この画面からは、まだ開けません）"),
    thread.questionPending ? h("p", { className: "hint" }, "coordinator が質問を準備中です") : null,
    // Markdown はまだ描かず、素のまま出す（判断カードで描く）
    h("pre", { className: `detail-text detail-${detail.kind}` }, detail.text));
}

export function App({ state, now, on }: { state: State; now: number; on: Handlers }): ReactElement {
  return h("div", { className: "app" },
    h(Header, { state }),
    h("div", { className: "panes" },
      h("nav", { className: "list" }, h(Tabs, { state, on }), h(List, { state, now, on }),
        h("p", { className: "keys muted" }, "↑↓ 選ぶ　←→ タブ　1〜4 タブ")),
      h(Detail, { state })));
}
