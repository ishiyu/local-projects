// 画面が持つ状態と、サーバーから届いた 1 通での変え方。DOM にも通信にも触らないので、node のテストから動かせる

import type { Listing, ServerMessage } from "../shared/protocol.ts";

export type ProjectState = { listing: Listing | null; error: string };

export type State = {
  // サーバーとつながっているか
  connected: boolean;
  // つながらない・切れた理由（無ければ空）
  connectionError: string;
  // project のフォルダごとの一覧。届いた順
  projects: Record<string, ProjectState>;
};

export const INITIAL: State = { connected: false, connectionError: "", projects: {} };

export function applyMessage(state: State, message: ServerMessage): State {
  const before = state.projects[message.project] ?? { listing: null, error: "" };
  const after: ProjectState = message.type === "listing"
    ? { ...before, listing: message.listing }
    : { ...before, error: message.message };
  return { ...state, projects: { ...state.projects, [message.project]: after } };
}

export function applyConnection(state: State, connected: boolean, error = ""): State {
  return { ...state, connected, connectionError: error };
}
