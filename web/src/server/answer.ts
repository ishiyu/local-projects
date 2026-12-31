// 一覧の回答欄の答えを、中核の `pj answer <project> <id> --value <回答欄の文>` で coordinator に送る。
// 1 行に組むのは中核（answer.js の answerLine）で、ここでは組まない。http には触らないので、node のテストから偽の pj で動かせる

import { execFile } from "node:child_process";

// pj answer の待ちの上限（TUI・一覧の mod と同じ。hc send は coordinator の入力欄に人の書きかけがあると最大 60 秒待つ）
export const ANSWER_TIMEOUT_MS = 150000;
// 回答欄の文の長さの上限（文字数）
export const MAX_VALUE = 20000;

export type AnswerResult = { ok: true } | { ok: false; error: string };

// 送る前の確かめ。ids は、その project の一覧にいま出ている thread の id（一覧に無い thread へは送らない）
export function refusalOf(id: unknown, value: unknown, ids: string[] | null): string | null {
  if (typeof id !== "string" || typeof value !== "string") return "答えの形が読めません";
  if (ids === null) return "一覧をまだ読めていません";
  if (!ids.includes(id)) return `${id} は一覧にありません`;
  if (value.trim() === "") return "答えが空です";
  if (value.length > MAX_VALUE) return `答えが長すぎます（${MAX_VALUE} 文字まで）`;
  return null;
}

export function sendAnswer(pj: string, project: string, id: string, value: string, timeoutMs = ANSWER_TIMEOUT_MS): Promise<AnswerResult> {
  return new Promise((resolve) => {
    execFile(pj, ["answer", project, id, "--value", value], { timeout: timeoutMs }, (err, _stdout, stderr) => {
      if (err === null) {
        resolve({ ok: true });
        return;
      }
      resolve({
        ok: false,
        error: String(stderr).trim() || (err.killed ? "pj answer が時間切れで止められました" : `pj answer が終了コード ${err.code} で終わりました`),
      });
    });
  });
}
