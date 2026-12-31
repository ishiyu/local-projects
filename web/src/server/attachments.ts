// thread が置いた添付（pj ls --json の attachments）をブラウザへ配るときの決まり。http には触らない。
//
// 添付は agent が書いたファイルなので信頼しない。配るのは pj ls が渡したパスのファイルだけで、ブラウザからはパスを受けない
// （project の番号・thread の id・添付の名前を受け、いまの一覧から引く）。HTML は、枠（sandbox）の中でだけスクリプトを動かし、
// 外への通信とこのサーバーの口の呼び出しを、配るときのヘッダでも止める

import { realpath, stat } from "node:fs/promises";
import path from "node:path";
import type { Attachment, Listing } from "../shared/protocol.ts";

// いまの一覧から、添付を引く。無ければ null（thread が一覧に無い・添付がその名前で無い）
export function findAttachment(listing: Listing | null, threadId: string | null, name: string | null): Attachment | null {
  if (listing === null || threadId === null || name === null) return null;
  const thread = listing.threads.find((t) => t.id === threadId);
  return thread?.attachments?.find((a) => a.name === name) ?? null;
}

// 配ってよいファイルか。ふつうのファイルで、名前が symlink でないこと（添付のフォルダの外を指す symlink を置かれても、外を配らない）。
// フォルダの側の symlink（/tmp → /private/tmp など）は構わない
export async function servable(file: string): Promise<boolean> {
  try {
    const real = await realpath(file);
    if (real !== path.join(await realpath(path.dirname(file)), path.basename(file))) return false;
    return (await stat(real)).isFile();
  } catch {
    return false;
  }
}

// 文字として読める種類（枠の中にそのまま出す）。ほかの file は、開かずに保存させる
const TEXT = new Set([".txt", ".md", ".csv", ".tsv", ".json", ".log", ".yaml", ".yml", ".xml"]);
const IMAGES: Record<string, string> = {
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp", ".avif": "image/avif", ".svg": "image/svg+xml",
};

// 添付の HTML に付ける Content-Security-Policy。
// - sandbox allow-scripts: 別のタブで直接開いても、このサーバーと同じ origin として扱わせない（cookie も、このサーバーの画面の状態も読めない）
// - connect-src 'none': fetch・WebSocket・EventSource を止める（答えを送る口・一覧を流す口・外のサーバーのどこにもつなげない）
// - script・style は中に書いたものだけ。画像・フォントは中に埋め込んだもの（data:）だけ。外の URL は読み込めない
// - form-action・base-uri: フォームの送信と、相対 URL の付け替えを止める
// - frame-ancestors 'self': このサーバーの画面の枠にだけ入る
export const HTML_CSP = [
  "sandbox allow-scripts",
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  "img-src data: blob:",
  "font-src data:",
  "media-src data: blob:",
  "connect-src 'none'",
  "form-action 'none'",
  "base-uri 'none'",
  "frame-ancestors 'self'",
].join("; ");

// HTML のほか（画像・文字・保存させるファイル）に付ける。スクリプトを動かさない（SVG を直接開いても動かない）
export const INERT_CSP = ["sandbox", "default-src 'none'", "style-src 'unsafe-inline'", "img-src data:", "frame-ancestors 'self'"].join("; ");

// 配るときのヘッダ。種類は pj ls が決めた kind に従い、中身からは決めない（nosniff）
export function attachmentHeaders(attachment: Attachment): Record<string, string> {
  const ext = path.extname(attachment.name).toLowerCase();
  const common = {
    "x-content-type-options": "nosniff",
    "cache-control": "no-store",
    "referrer-policy": "no-referrer",
    "cross-origin-resource-policy": "same-origin",
  };
  if (attachment.kind === "html") return { ...common, "content-type": "text/html; charset=utf-8", "content-security-policy": HTML_CSP };
  if (attachment.kind === "image" && IMAGES[ext] !== undefined) return { ...common, "content-type": IMAGES[ext], "content-security-policy": INERT_CSP };
  if (TEXT.has(ext)) return { ...common, "content-type": "text/plain; charset=utf-8", "content-security-policy": INERT_CSP };
  return {
    ...common,
    "content-type": "application/octet-stream",
    "content-security-policy": INERT_CSP,
    "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(attachment.name)}`,
  };
}
