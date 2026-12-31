// キーを、画面の状態の変え方に読み替える。DOM に触らないので、node のテストから動かせる。割り当ては TUI と同じ。
// ただし Tab は取らない（ブラウザでは、ボタンや入力欄へフォーカスを移すキーのままにする）

import { TABS } from "../../../core/src/state.js";
import { moveRow, moveTab, selectTab, type State } from "./store.ts";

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
  }
  // 1 から順にタブを選ぶ
  const index = /^[1-9]$/.test(key.key) ? Number(key.key) - 1 : -1;
  return index >= 0 && index < TABS.length ? selectTab(state, TABS[index]) : null;
}
