// サーバーとの WebSocket。切れたらつなぎ直す

import type { ClientMessage, ServerMessage } from "../shared/protocol.ts";

// つなぎ直すまでの待ち
const RETRY_MS = 2000;
// 一度もつながらないまま、この回数つなぎ損ねたら、合言葉が無い（サーバーを起動し直した）とみなして案内を出す
const GIVE_HINT_AFTER = 2;

export type Handlers = {
  message: (message: ServerMessage) => void;
  status: (connected: boolean, error: string) => void;
};

export type Connection = {
  // サーバーへ 1 通送る。つながっていなければ送らずに偽を返す
  send: (message: ClientMessage) => boolean;
  close: () => void;
};

export function connect(handlers: Handlers): Connection {
  let socket: WebSocket | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let closed = false;
  let failures = 0;

  function open() {
    const scheme = location.protocol === "https:" ? "wss" : "ws";
    socket = new WebSocket(`${scheme}://${location.host}/ws`);
    let opened = false;
    socket.addEventListener("open", () => {
      opened = true;
      failures = 0;
      handlers.status(true, "");
    });
    socket.addEventListener("message", (event) => {
      handlers.message(JSON.parse(String(event.data)));
    });
    socket.addEventListener("close", () => {
      if (closed) return;
      if (!opened) failures += 1;
      handlers.status(false, failures >= GIVE_HINT_AFTER
        ? "サーバーにつながりません。サーバーを起動し直したなら、新しく出た URL から開き直してください"
        : "サーバーとのつながりが切れました。つなぎ直しています");
      timer = setTimeout(open, RETRY_MS);
    });
  }

  open();
  return {
    send: (message) => {
      if (socket === null || socket.readyState !== WebSocket.OPEN) return false;
      socket.send(JSON.stringify(message));
      return true;
    },
    close: () => {
      closed = true;
      clearTimeout(timer);
      socket?.close();
    },
  };
}
