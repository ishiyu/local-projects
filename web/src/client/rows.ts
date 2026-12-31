// 一覧の 1 行と詳細に出すものを、pj ls の thread の 1 件から決める。DOM に触らないので、node のテストから動かせる。
// 表示の関数は中核の state.js をそのまま使い、写しを持たない（行に出すものは TUI の rowLines と同じ）

import { age, contextLabel, hasQuestion, reportSummaryText } from "../../../core/src/state.js";
import type { ListedThread } from "../shared/protocol.ts";

// 行の印。質問を準備中は、まだ答えるものが無いので目立たせない
export type Mark = { text: string; kind: "question" | "sent" | "pending" };

export type RowView = {
  id: string;
  title: string;
  mark: Mark | null;
  // モデル・最後の報告の時点の context の大きさ・経過時間
  meta: string[];
  // 2 行目。質問があれば報告の要約より質問の一言を出す
  note: string;
  noteIsQuestion: boolean;
  // terminal が無い（止まった）thread
  stopped: boolean;
};

// sent は、この画面からこの質問への答えを送った後か
export function rowViewOf(thread: ListedThread, now: number, sent = false): RowView {
  const since = Date.parse(thread.report?.at ?? thread.startedAt ?? "");
  const question = hasQuestion({ question: thread.questionText });
  const mark: Mark | null = question
    ? (sent ? { text: "回答を送信済み", kind: "sent" } : { text: "質問", kind: "question" })
    : thread.questionPending ? { text: "質問を準備中", kind: "pending" } : null;
  return {
    id: thread.id,
    title: thread.title ?? "",
    mark,
    meta: [thread.model ?? "", contextLabel(thread.report?.contextTokens), Number.isNaN(since) ? "" : age(now - since)].filter(Boolean),
    note: (question ? thread.question : thread.summary) ?? "",
    noteIsQuestion: question,
    stopped: thread.terminal === null,
  };
}

// 詳細に出す文（Markdown）。質問があれば質問の全文、無ければ最後の報告の要約
export function detailTextOf(thread: ListedThread): { kind: "question" | "summary"; text: string } {
  return hasQuestion({ question: thread.questionText })
    ? { kind: "question", text: thread.questionText as string }
    : { kind: "summary", text: reportSummaryText(thread.report) };
}

// project のフォルダから、見出しに出す名前（フォルダの名前）
export function projectName(project: string): string {
  return project.split("/").filter(Boolean).pop() ?? project;
}

// 並べる project の、見出しに出す名前。フォルダの名前が重なる project には、フォルダを上へたどって最初に違う所の名前を添える
// （例: 2 つの repo の同じ名前の project は「main（yado）」「main（shop）」）。フォルダの置き方の決まりは知らず、パスの違いだけを見る
export function projectLabels(projects: string[]): Record<string, string> {
  const labels: Record<string, string> = {};
  const parts = (project: string) => project.split("/").filter(Boolean).reverse();
  for (const project of projects) {
    const name = projectName(project);
    const same = projects.filter((other) => projectName(other) === name);
    if (same.length === 1) {
      labels[project] = name;
      continue;
    }
    const mine = parts(project);
    // 上へ 1 つずつたどり、同じ名前の project の間で全部が違う所を探す
    let hint: string | undefined;
    for (let depth = 1; depth < mine.length && hint === undefined; depth++) {
      const at = same.map((other) => parts(other)[depth]);
      if (new Set(at).size === same.length) hint = mine[depth];
    }
    labels[project] = hint === undefined ? project : `${name}（${hint}）`;
  }
  return labels;
}
