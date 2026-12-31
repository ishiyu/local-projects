// キーを、画面の状態の変え方に読み替える。DOM に触らないので、node のテストから動かせる。割り当ては TUI と同じ。
// ただし Tab は取らない（ブラウザでは、ボタンや入力欄へフォーカスを移すキーのままにする）

import { recommendedOf } from "../../../core/src/question-view.js";
import { TABS } from "../../../core/src/state.js";
import { closeAttachment, isSending, moveRow, moveTab, selectTab, selectedRow, type State } from "./store.ts";

// KeyboardEvent のうち読む項目
export type Key = { key: string; ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean };

// キーで変えた後の状態。このキーを扱わないときは null（ブラウザの元の動きに任せる）。
// typing は、文字を打つ場所（入力欄）にフォーカスがあるとき真。そのときは一覧を動かさない
export function applyKey(state: State, key: Key, typing = false): State | null {
  if (typing || key.ctrlKey || key.metaKey || key.altKey) return null;
  switch (key.key) {
    case "ArrowUp":
    case "k":
      return moveRow(state, -1);
    case "ArrowDown":
    case "j":
      return moveRow(state, 1);
    case "ArrowLeft":
    case "h":
      return moveTab(state, -1);
    case "ArrowRight":
    case "l":
      return moveTab(state, 1);
    case "Escape":
      // 開いている添付を閉じる（開いていなければ扱わない）
      return state.viewing === null ? null : closeAttachment(state);
  }
  // 1 から順にタブを選ぶ
  const index = /^[1-9]$/.test(key.key) ? Number(key.key) - 1 : -1;
  return index >= 0 && index < TABS.length ? selectTab(state, TABS[index]) : null;
}

// 一覧を動かすキー（選択肢の記号と重なる字）。小文字のままなら一覧を動かし、選択肢は大文字（Shift）で選ぶ
const LIST_KEYS = "hjkl";

// 質問のある行を選んでいるときに、回答欄へ移るキー。扱わないときは null。
// - 選択肢の記号（A〜Z）: その記号を回答欄の先頭に入れて、回答欄へ移る（TUI と同じ）
// - Enter: 推奨の案が 1 つならその記号を入れて、回答欄へ移る。送るのは回答欄の ⌘Enter（Enter だけでは送らない）
export function answerKey(state: State, key: Key, typing = false): { choice: string | null } | null {
  if (typing || key.ctrlKey || key.metaKey || key.altKey) return null;
  const row = selectedRow(state);
  if (row === null || row.thread.questionText === null || isSending(state, row.key)) return null;
  if (key.key === "Enter") {
    const recommended = recommendedOf(row.thread.questionText);
    return { choice: recommended.length === 1 ? recommended[0] : null };
  }
  if (!/^[A-Za-z]$/.test(key.key) || LIST_KEYS.includes(key.key)) return null;
  const choice = key.key.toUpperCase();
  return (row.thread.choices ?? []).some((c) => c.key === choice) ? { choice } : null;
}
