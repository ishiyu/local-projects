// 一覧の画面の部品。React.createElement で書き（JSX を使わない）、node のテストが react-dom/server でそのまま描ける。
// どの thread をどのタブ・見出しに入れるかは pj ls が決めた tab・group をそのまま使い、ここでは判定しない

import { createElement as h, type ReactElement } from "react";
import type { Listing, ListedThread } from "../shared/protocol.ts";
import type { ProjectState, State } from "./store.ts";

// 一覧の行を、タブ → 見出しの順にまとめる。並びは pj ls が出した順のまま
export function groupedBy(listing: Listing): { tab: string; count: number; groups: { group: string; threads: ListedThread[] }[] }[] {
  return Object.entries(listing.tabs).map(([tab, count]) => {
    const groups: { group: string; threads: ListedThread[] }[] = [];
    for (const thread of listing.threads) {
      if (thread.tab !== tab) continue;
      const last = groups[groups.length - 1];
      if (last !== undefined && last.group === thread.group) last.threads.push(thread);
      else groups.push({ group: thread.group, threads: [thread] });
    }
    return { tab, count, groups };
  });
}

function ProjectList({ project, state }: { project: string; state: ProjectState }): ReactElement {
  return h("section", { className: "project" },
    h("h2", null, project),
    state.error === "" ? null : h("p", { className: "error" }, state.error),
    state.listing === null
      ? h("p", { className: "muted" }, "一覧を読み込み中…")
      : groupedBy(state.listing).map(({ tab, count, groups }) =>
        h("div", { key: tab, className: "tab" },
          h("h3", null, `${tab} ${count}`),
          groups.map(({ group, threads }) =>
            h("div", { key: group, className: "group" },
              h("h4", null, `${group} ${threads.length}`),
              h("ul", null, threads.map((thread) =>
                h("li", { key: thread.id }, h("span", { className: "id" }, thread.id), " ", thread.title ?? "（題名なし）"))))))));
}

export function App({ state }: { state: State }): ReactElement {
  const projects = Object.entries(state.projects);
  return h("main", null,
    h("h1", null, "local projects"),
    state.connectionError === "" ? null : h("p", { className: "error" }, state.connectionError),
    projects.length === 0 && state.connectionError === "" ? h("p", { className: "muted" }, state.connected ? "一覧を待っています…" : "サーバーにつないでいます…") : null,
    projects.map(([project, projectState]) => h(ProjectList, { key: project, project, state: projectState })));
}
