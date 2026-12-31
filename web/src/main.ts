#!/usr/bin/env node
// project の thread の一覧を、ブラウザで開く画面として出す。ローカルで http のサーバーを動かし、一覧を WebSocket で流す。
// TUI（tui/）・Herdr アプリの一覧の mod・Tern のプラグインと並ぶ、もう 1 つの画面。
//
// usage: node main.ts <project のフォルダ>... [--port <番号>] [--host <アドレス>] [--allow-host <Host の値>]...
//
// 一覧と thread の状態は中核の pj（repo の core/src/bin/pj）から受け、hc・Herdr・Tern と thread のファイルには直接触らない
// （server/list-stream.ts）。受けてよいリクエストかの確かめは server/guard.ts

import { stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildIfNeeded } from "./server/build.ts";
import { startServer } from "./server/server.ts";

const DEFAULT_HOST = "127.0.0.1";
const DEFAULT_PORT = 4310;
const WEB_DIR = fileURLToPath(new URL("..", import.meta.url));

function usage(message?: string): never {
  if (message) process.stderr.write(`${message}\n`);
  process.stderr.write([
    "usage: node main.ts <project のフォルダ>... [--port <番号>] [--host <アドレス>] [--allow-host <Host の値>]...",
    "  project のフォルダは 1 つ以上。2 つ以上渡すと、1 つの画面に project ごとの見出しで並べる",
    `  --port        待ち受けるポート（既定 ${DEFAULT_PORT}）`,
    `  --host        待ち受けるアドレス（既定 ${DEFAULT_HOST}。ほかのマシンから開くときだけ、そのマシンに届くアドレスを渡す）`,
    "  --allow-host  待ち受けたアドレスのほかに受ける Host の値（手前に proxy を置くとき、その名前。ポートがあれば付ける）",
    "",
  ].join("\n"));
  process.exit(1);
}

type Args = { projects: string[]; host: string; port: number; allowHosts: string[] };

export function parseArgs(argv: string[]): Args | string {
  // 渡された順に持つ（画面に、この順に並ぶ）。同じフォルダを 2 回渡されたら 1 つにする
  const projects: string[] = [];
  let host = DEFAULT_HOST;
  let port = DEFAULT_PORT;
  const allowHosts: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--port" || arg === "--host" || arg === "--allow-host") {
      const value = argv[++i];
      if (value === undefined || value === "") return `${arg} に値がありません`;
      if (arg === "--host") host = value;
      else if (arg === "--allow-host") allowHosts.push(value);
      else if (/^[0-9]+$/.test(value) && Number(value) <= 65535) port = Number(value);
      else return `--port は 0〜65535 の数です: ${value}`;
      continue;
    }
    if (arg.startsWith("-")) return `知らないオプションです: ${arg}`;
    const project = path.resolve(arg);
    if (!projects.includes(project)) projects.push(project);
  }
  if (projects.length === 0) return "";
  // どのアドレスでも受ける形は、受ける Host を決められないので断る（--host に届くアドレスを 1 つ渡す）
  if (host === "0.0.0.0" || host === "::") return `--host ${host} は使えません。待ち受けるアドレスを 1 つ渡してください`;
  return { projects, host, port, allowHosts };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (typeof args === "string") usage(args === "" ? undefined : args);
  // 渡されたのが project のフォルダかだけを確かめる（TUI の main.ts と同じ。中身は読まない）
  for (const project of args.projects) {
    try {
      await stat(`${project}/project.json`);
    } catch {
      usage(`${project}/project.json がありません（project のフォルダを渡してください）`);
    }
  }
  if (await buildIfNeeded(WEB_DIR)) process.stderr.write("画面を build しました\n");
  const running = await startServer({ ...args, staticDir: path.join(WEB_DIR, "dist") });
  // 合言葉つきの URL。ここから開くと、合言葉は cookie に移る
  process.stdout.write(`${running.url}\n`);
  if (args.host !== DEFAULT_HOST) {
    process.stderr.write(`${args.host} で待ち受けています。この URL を開ける相手は、coordinator に文を送れます\n`);
  }
  const stop = () => {
    running.close().then(() => process.exit(0));
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
}

// テストが parseArgs だけを import したときは動かさない
if (process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    process.stderr.write(`${e instanceof Error ? e.message : String(e)}\n`);
    process.exit(1);
  });
}
