// 画面が持つ状態と、その変え方。DOM にも通信にも触らないので、node のテストから動かせる。
// どの thread をどのタブ・見出しに入れるかは pj ls が決めた tab・group をそのまま使い、ここでは判定しない

import { answerLine, answerStateFor, withChoice } from "../../../core/src/answer.js";
import { TABS } from "../../../core/src/state.js";
import type { Attachment, Listing, ListedThread, ServerMessage } from "../shared/protocol.ts";

export type ProjectState = { listing: Listing | null; error: string };

export type State = {
  // サーバーとつながっているか
  connected: boolean;
  // つながらない・切れた理由（無ければ空）
  connectionError: string;
  // project のフォルダごとの一覧。サーバーが送った並び（起動の引数の順）
  projects: Record<string, ProjectState>;
  // 選んでいるタブ。開いたときは先頭（user が動かないと進まない thread）
  tab: string;
  // 選んでいる行（rowKey）。行が無ければ null
  selected: string | null;
  // 開いている添付の名前（選んでいる行の添付）。開いていなければ null。行を替えると閉じる
  viewing: string | null;
  // 回答欄に書きかけの文（rowKey ごと。行を替えても残す）
  drafts: Record<string, string>;
  // 答えの送信の状態（rowKey ごと）
  answers: Record<string, Answer>;
};

// 答えの送信の状態。形は中核の answer.js の AnswerState（id は rowKey）で、送信中は、結果と突き合わせる requestId を持つ。
// question は送ったときの質問の文（次の問いに書き直されたら「回答を送信済み」を出さないため）
export type Answer =
  | { id: string; kind: "sending"; text: ""; question: string | null; value: string; requestId: string }
  | { id: string; kind: "sent"; text: ""; at: number; question: string | null }
  | { id: string; kind: "error"; text: string; value: string };

export const INITIAL: State = { connected: false, connectionError: "", projects: {}, tab: TABS[0], selected: null, viewing: null, drafts: {}, answers: {} };

// 行の見分け。thread の id は project ごとの番号で、project をまたぐと重なるので、project のフォルダと組にする
export function rowKey(project: string, id: string): string {
  return `${project}\n${id}`;
}

export type Row = { key: string; project: string; thread: ListedThread };

// 選んでいるタブの行。project はサーバーが送った並び、project の中は pj ls が出した順のまま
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

// 選んでいる行がいまのタブに無ければ、先頭の行を選ぶ（行が無ければ選ばない）。TUI と同じ。
// 開いている添付は、行が替わるか、その添付が一覧から消えたら閉じる
function settled(state: State): State {
  const rows = rowsOf(state);
  const row = rows.find((r) => r.key === state.selected) ?? rows[0];
  const selected = row?.key ?? null;
  const viewing = selected === state.selected && (row?.thread.attachments ?? []).some((a) => a.name === state.viewing) ? state.viewing : null;
  if (selected === state.selected && viewing === state.viewing) return state;
  return { ...state, selected, viewing };
}

export function applyMessage(state: State, message: ServerMessage, now = Date.now()): State {
  if (message.type === "answerResult") return finishSend(state, message, now);
  if (message.type === "projects") {
    // サーバーが決めた並び（起動の引数の順）にそろえる。もう届いている一覧は残し、並びに無い project は消す
    const projects: Record<string, ProjectState> = {};
    for (const project of message.projects) projects[project] = state.projects[project] ?? { listing: null, error: "" };
    return settled({ ...state, projects });
  }
  const before = state.projects[message.project] ?? { listing: null, error: "" };
  const after: ProjectState = message.type === "listing"
    ? { ...before, listing: message.listing }
    : { ...before, error: message.message };
  return settled({ ...state, projects: { ...state.projects, [message.project]: after } });
}

// つながりが切れたら、送信中の答えは届いたか分からない。送れたことにも送れなかったことにもせず、文を残してその旨を出す
export function applyConnection(state: State, connected: boolean, error = ""): State {
  const answers = { ...state.answers };
  if (!connected) {
    for (const [key, answer] of Object.entries(answers)) {
      if (answer.kind !== "sending") continue;
      answers[key] = { id: key, kind: "error", text: "送っている間にサーバーとのつながりが切れました。届いたかは分かりません。coordinator の画面で確かめてから送り直してください", value: answer.value };
    }
  }
  return { ...state, connected, connectionError: error, answers };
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
  return selectRow(state, rows[Math.min(rows.length - 1, Math.max(0, at + delta))].key);
}

// 行を選ぶ。行が替わったら、開いている添付を閉じる
export function selectRow(state: State, key: string): State {
  if (key === state.selected || !rowsOf(state).some((row) => row.key === key)) return state;
  return { ...state, selected: key, viewing: null };
}

// 選んでいる行の添付を開く。その名前の添付が無ければ何もしない
export function openAttachment(state: State, name: string): State {
  return settled({ ...state, viewing: name });
}

export function closeAttachment(state: State): State {
  return state.viewing === null ? state : { ...state, viewing: null };
}

// 開いている添付と、それを配る URL。開いていなければ null
export function viewedAttachment(state: State): { row: Row; attachment: Attachment; url: string } | null {
  const row = selectedRow(state);
  const attachment = (row?.thread.attachments ?? []).find((a) => a.name === state.viewing);
  if (row === null || attachment === undefined) return null;
  return { row, attachment, url: attachmentUrl(state, row, attachment) };
}

// 添付を配る口の URL。パスは送らず、project の番号（サーバーが送った並びでの位置）・thread の id・添付の名前で指す。
// v は書かれた時刻。同じ名前で書き直されると URL が変わり、開いている枠が読み直す
export function attachmentUrl(state: State, row: Row, attachment: Attachment): string {
  const query = new URLSearchParams({
    project: String(Object.keys(state.projects).indexOf(row.project)), thread: row.thread.id, name: attachment.name, v: attachment.modifiedAt,
  });
  return `/attachment?${query}`;
}

// その行に出してよい送信の状態。送れた状態は、送ったときの質問の文がいまと同じあいだだけ出す（中核の answerStateFor の決まり）
export function answerOf(state: State, row: Row): Answer | null {
  return answerStateFor(state.answers[row.key], { id: row.key, question: row.thread.questionText }) as Answer | null;
}

export function isSending(state: State, key: string): boolean {
  return state.answers[key]?.kind === "sending";
}

// 回答欄の文。送信中は送った文を出す（読み取り専用で見せる）
export function draftOf(state: State, key: string): string {
  const answer = state.answers[key];
  return answer?.kind === "sending" ? answer.value : (state.drafts[key] ?? "");
}

export function setDraft(state: State, key: string, value: string): State {
  if (isSending(state, key)) return state;
  return { ...state, drafts: { ...state.drafts, [key]: value } };
}

// 回答欄の先頭を選んだ記号にする（別の記号があれば置き換え、補足は残す。中核の withChoice）
export function chooseChoice(state: State, key: string, choice: string): State {
  return setDraft(state, key, withChoice(state.drafts[key] ?? "", choice));
}

// 送れる文か（中身が空なら送らない。中核の answerLine と同じ決まり）
export function canSend(state: State, row: Row): boolean {
  return state.connected && !isSending(state, row.key) && row.thread.questionText !== null && answerLine(row.thread.id, state.drafts[row.key]) !== null;
}

// 送信中にする。送る通（サーバーへ渡す）は呼び出し側が組む
export function startSend(state: State, row: Row, requestId: string): State {
  if (!canSend(state, row)) return state;
  const answer: Answer = { id: row.key, kind: "sending", text: "", question: row.thread.questionText, value: state.drafts[row.key], requestId };
  return { ...state, answers: { ...state.answers, [row.key]: answer } };
}

// 送った結果を受ける。送れたら回答欄を空にし、送れなければ文を残して理由を出す
function finishSend(state: State, result: { requestId: string; ok: boolean; error?: string }, now: number): State {
  const found = Object.entries(state.answers).find(([, a]) => a.kind === "sending" && a.requestId === result.requestId);
  if (found === undefined) return state;
  const [key, sending] = found as [string, Extract<Answer, { kind: "sending" }>];
  if (result.ok) {
    const { [key]: _sent, ...drafts } = state.drafts;
    return { ...state, drafts, answers: { ...state.answers, [key]: { id: key, kind: "sent", text: "", at: now, question: sending.question } } };
  }
  return { ...state, answers: { ...state.answers, [key]: { id: key, kind: "error", text: result.error ?? "送れませんでした", value: sending.value } } };
}
