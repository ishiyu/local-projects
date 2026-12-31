// ブラウザの画面の入口。サーバーにつなぎ、届いた一覧を描き、キーとクリックを状態の変え方に渡す

import { createElement as h, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { connect, type Connection } from "./connection.ts";
import { answerKey, applyKey } from "./keys.ts";
import { applyConnection, applyMessage, canSend, chooseChoice, closeAttachment, INITIAL, openAttachment, rowsOf, selectRow, selectTab, setDraft, startSend, type State } from "./store.ts";
import { App } from "./view.ts";
import "./styles.css";

// 経過時間の表示を進める間隔（TUI と同じ）
const TICK_MS = 30000;

// 文字を打つ場所にフォーカスがあるか（そのときは一覧をキーで動かさない）
function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || target.tagName === "TEXTAREA" || target.tagName === "INPUT" || target.tagName === "SELECT";
}

// Enter を自分で使うボタン（タブ・選択肢・送る）にフォーカスがあるか。行のボタンは除く（行で Enter を押すと回答欄へ移る）
function isOtherButton(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && target.tagName === "BUTTON" && !target.classList.contains("row");
}

// 回答欄へ移る。フォーカスはすぐ移し（続けて打った字を取りこぼさない）、入れた記号が描かれてから、文の末尾へ移る
function focusAnswer(): void {
  const box = document.querySelector<HTMLTextAreaElement>(".answer textarea");
  if (box === null) return;
  box.focus();
  setTimeout(() => box.setSelectionRange(box.value.length, box.value.length), 0);
}

// 送った通と結果を突き合わせる値（秘密ではない。https でない所では crypto.randomUUID が無いので使わない）
let requests = 0;
const nextRequestId = () => `${Date.now().toString(36)}-${(requests++).toString(36)}`;

function Root() {
  const [state, setState] = useState(INITIAL);
  const [now, setNow] = useState(() => Date.now());
  // 状態は、押された・届いた時点の値から変える（描き直しを待たずに続けて変えても食い違わないよう、最新の値を手元に持つ）
  const current = useRef(state);
  const connection = useRef<Connection | null>(null);
  const update = (change: (state: State) => State) => {
    current.current = change(current.current);
    setState(current.current);
  };
  useEffect(() => {
    const conn = connect({
      message: (message) => update((s) => applyMessage(s, message)),
      status: (connected, error) => update((s) => applyConnection(s, connected, error)),
    });
    connection.current = conn;
    return () => conn.close();
  }, []);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const typing = isTyping(event.target);
      // 回答欄へ移るキー（選択肢の記号と Enter）。Enter は、ほかのボタンの上では、そのボタンを押すキーのままにする
      const answer = event.key === "Enter" && isOtherButton(event.target) ? null : answerKey(current.current, event, typing);
      if (answer !== null) {
        event.preventDefault();
        const key = current.current.selected as string;
        if (answer.choice !== null) update((s) => chooseChoice(s, key, answer.choice as string));
        focusAnswer();
        return;
      }
      const next = applyKey(current.current, event, typing);
      if (next === null) return;
      event.preventDefault();
      update(() => next);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  // 選んだ行が見える所まで一覧を動かす
  useEffect(() => {
    document.querySelector('.row[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [state.selected, state.tab]);

  const send = (key: string) => {
    const before = current.current;
    const row = rowsOf(before).find((r) => r.key === key);
    if (row === undefined || !canSend(before, row)) return;
    const requestId = nextRequestId();
    const value = before.drafts[key];
    update((s) => startSend(s, row, requestId));
    const sent = connection.current?.send({ type: "answer", requestId, project: row.project, id: row.thread.id, value }) ?? false;
    if (!sent) update((s) => applyMessage(s, { type: "answerResult", requestId, ok: false, error: "サーバーとつながっていません。つながってから送り直してください" }));
  };

  return h(App, {
    state, now,
    on: {
      selectTab: (tab) => update((s) => selectTab(s, tab)),
      selectRow: (key) => update((s) => selectRow(s, key)),
      setDraft: (key, value) => update((s) => setDraft(s, key, value)),
      choose: (key, choice) => {
        update((s) => chooseChoice(s, key, choice));
        focusAnswer();
      },
      send,
      openAttachment: (name) => update((s) => openAttachment(s, name)),
      closeAttachment: () => update((s) => closeAttachment(s)),
    },
  });
}

createRoot(document.getElementById("root") as HTMLElement).render(h(Root));
