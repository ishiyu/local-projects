// 1 つの project の一覧を、中核の `pj ls --json --watch` を子のプロセスとして 1 本流して受ける（変わったときだけ 1 行届く）。
// TUI（tui/src/lib/app.ts）と同じ受け方。hc・Herdr・Tern と thread のファイルには直接触らない。
// http には触らないので、node のテストから偽の pj で動かせる

import { spawn, type ChildProcess } from "node:child_process";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import type { Listing } from "../shared/protocol.ts";

// Web サーバーは repo の中から動く。pj は PATH に無い
export const PJ = fileURLToPath(new URL("../../../core/src/bin/pj", import.meta.url));
// pj ls --watch が終わったときにつなぎ直すまでの待ち（TUI と同じ）
export const RETRY_MS = 2000;

// listing は最初の 1 行が届くまで null。error は pj ls の stderr の最後の 1 行か、終わった理由（無ければ空）
export type ListState = { listing: Listing | null; error: string };
export type ListChange = { listing?: Listing; error?: string };

export class ListStream {
  project: string;
  pj: string;
  retryMs: number;
  state: ListState;
  listeners: Set<(change: ListChange) => void>;
  child: ChildProcess | null;
  retryTimer: ReturnType<typeof setTimeout> | undefined;
  closed: boolean;

  // pj と retryMs はテストで差し替える
  constructor(project: string, { pj = PJ, retryMs = RETRY_MS }: { pj?: string; retryMs?: number } = {}) {
    this.project = project;
    this.pj = pj;
    this.retryMs = retryMs;
    this.state = { listing: null, error: "" };
    this.listeners = new Set();
    this.child = null;
    this.retryTimer = undefined;
    this.closed = false;
  }

  subscribe(fn: (change: ListChange) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  set(change: ListChange): void {
    if (change.listing !== undefined) this.state.listing = change.listing;
    if (change.error !== undefined) this.state.error = change.error;
    for (const fn of this.listeners) fn(change);
  }

  // stderr の最後の 1 行を error に入れ、次の一覧の行を受けたら消す。終わったらつなぎ直す
  start(): void {
    if (this.closed) return;
    const child = spawn(this.pj, ["ls", this.project, "--json", "--watch"], { stdio: ["ignore", "pipe", "pipe"] });
    this.child = child;
    let lastError = "";
    createInterface({ input: child.stdout }).on("line", (line) => {
      let listing: Listing;
      try {
        listing = JSON.parse(line);
      } catch {
        this.set({ error: "pj ls の出力を JSON として読めません。前の一覧のままです" });
        return;
      }
      this.set({ listing, error: "" });
    });
    createInterface({ input: child.stderr }).on("line", (line) => {
      lastError = line;
      this.set({ error: line });
    });
    child.on("error", (e) => {
      lastError = e.message;
    });
    child.on("close", (code) => {
      if (this.closed) return;
      this.set({ error: `pj ls が終わりました（${lastError || `終了コード ${code}`}）。thread の状態が古いままです。${this.retryMs / 1000} 秒後につなぎ直します` });
      this.retryTimer = setTimeout(() => this.start(), this.retryMs);
    });
  }

  close(): void {
    this.closed = true;
    this.child?.kill();
    clearTimeout(this.retryTimer);
  }
}
