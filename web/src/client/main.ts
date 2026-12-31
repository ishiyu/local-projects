// ブラウザの画面の入口。サーバーにつなぎ、届いた一覧を描き、キーとクリックを状態の変え方に渡す

import { createElement as h, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { connect } from "./connection.ts";
import { applyKey } from "./keys.ts";
import { applyConnection, applyMessage, INITIAL, selectRow, selectTab } from "./store.ts";
import { App } from "./view.ts";
import "./styles.css";

// 経過時間の表示を進める間隔（TUI と同じ）
const TICK_MS = 30000;

// 文字を打つ場所にフォーカスがあるか（そのときは一覧をキーで動かさない）
function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || target.tagName === "TEXTAREA" || target.tagName === "INPUT" || target.tagName === "SELECT";
}

function Root() {
  const [state, setState] = useState(INITIAL);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => connect({
    message: (message) => setState((s) => applyMessage(s, message)),
    status: (connected, error) => setState((s) => applyConnection(s, connected, error)),
  }), []);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(timer);
  }, []);
  // キーを扱うかは、押された時点の状態で決める（扱うときだけブラウザの元の動きを止める）
  const current = useRef(state);
  current.current = state;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const next = applyKey(current.current, event, isTyping(event.target));
      if (next === null) return;
      event.preventDefault();
      current.current = next;
      setState(next);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  // 選んだ行が見える所まで一覧を動かす
  useEffect(() => {
    document.querySelector('.row[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [state.selected, state.tab]);
  return h(App, {
    state, now,
    on: {
      selectTab: (tab) => setState((s) => selectTab(s, tab)),
      selectRow: (key) => setState((s) => selectRow(s, key)),
    },
  });
}

createRoot(document.getElementById("root") as HTMLElement).render(h(Root));
