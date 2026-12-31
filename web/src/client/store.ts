// 画面が持つ状態と、その変え方。DOM にも通信にも触らないので、node のテストから動かせる。
// どの thread をどのタブ・見出しに入れるかは pj ls が決めた tab・group をそのまま使い、ここでは判定しない

import { TABS } from "../../../core/src/state.js";
import type { Listing, ListedThread, ServerMessage } from "../shared/protocol.ts";

export type ProjectState = { listing: Listing | null; error: string };

export type State = {
  // サーバーとつながっているか
  connected: boolean;
  // つながらない・切れた理由（無ければ空）
  connectionError: string;
  // project のフォルダごとの一覧。届いた順
  projects: Record<string, ProjectState>;
  // 選んでいるタブ。開いたときは先頭（user が動かないと進まない thread）
  tab: string;
  // 選んでいる行（rowKey）。行が無ければ null
  selected: string | null;
};

export const INITIAL: State = { connected: false, connectionError: "", projects: {}, tab: TABS[0], selected: null };

// 行の見分け。thread の id は project ごとの番号で、project をまたぐと重なるので、project のフォルダと組にする
export function rowKey(project: string, id: string): string {
  return `${project}\n${id}`;
}

export type Row = { key: string; project: string; thread: ListedThread };

// 選んでいるタブの行。project は届いた順、project の中は pj ls が出した順のまま
export function rowsOf(state: State, tab = state.tab): Row[] {
  const rows: Row[] = [];
  for (const [project, { listing }] of Object.entries(state.projects)) {
    for (const thread of listing?.threads ?? []) {
      if (thread.tab === tab) rows.push({ key: rowKey(project, thread.id), project, thread });
    }
  }
  return rows;
}

export function selectedRow(state: State): Row | null {
  return rowsOf(state).find((row) => row.key === state.selected) ?? null;
}

// 選んでいる行がいまのタブに無ければ、先頭の行を選ぶ（行が無ければ選ばない）。TUI と同じ
function settled(state: State): State {
  const rows = rowsOf(state);
  if (rows.some((row) => row.key === state.selected)) return state;
  return { ...state, selected: rows[0]?.key ?? null };
}

export function applyMessage(state: State, message: ServerMessage): State {
  const before = state.projects[message.project] ?? { listing: null, error: "" };
  const after: ProjectState = message.type === "listing"
    ? { ...before, listing: message.listing }
    : { ...before, error: message.message };
  return settled({ ...state, projects: { ...state.projects, [message.project]: after } });
}

export function applyConnection(state: State, connected: boolean, error = ""): State {
  return { ...state, connected, connectionError: error };
}

export function selectTab(state: State, tab: string): State {
  return settled({ ...state, tab });
}

// タブを delta だけ動かす。端でつながる（TUI と同じ）
export function moveTab(state: State, delta: number): State {
  const at = Math.max(0, TABS.indexOf(state.tab as (typeof TABS)[number]));
  return selectTab(state, TABS[(at + delta + TABS.length) % TABS.length]);
}

// 行を delta だけ動かす。端で止まる（TUI と同じ）
export function moveRow(state: State, delta: number): State {
  const rows = rowsOf(state);
  if (rows.length === 0) return state;
  const at = Math.max(0, rows.findIndex((row) => row.key === state.selected));
  return { ...state, selected: rows[Math.min(rows.length - 1, Math.max(0, at + delta))].key };
}

export function selectRow(state: State, key: string): State {
  return rowsOf(state).some((row) => row.key === key) ? { ...state, selected: key } : state;
}
