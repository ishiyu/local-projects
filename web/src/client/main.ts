// ブラウザの画面の入口。サーバーにつなぎ、届いた一覧を描く

import { createElement as h, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { connect } from "./connection.ts";
import { applyConnection, applyMessage, INITIAL } from "./store.ts";
import { App } from "./view.ts";
import "./styles.css";

function Root() {
  const [state, setState] = useState(INITIAL);
  useEffect(() => connect({
    message: (message) => setState((s) => applyMessage(s, message)),
    status: (connected, error) => setState((s) => applyConnection(s, connected, error)),
  }), []);
  return h(App, { state });
}

createRoot(document.getElementById("root") as HTMLElement).render(h(Root));
