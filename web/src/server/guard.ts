// ブラウザからのリクエストを受けてよいかの確かめ。http にもプロセスにも触らないので、node のテストから動かせる。
//
// この Web サーバーは、coordinator の入力欄に文を送る口（pj answer）を持つ。届く相手はコマンドを実行できるのと同じなので、
// 次の 3 つを確かめる。
// - Host: 待ち受けたアドレスの名前で届いたか（ほかのサイトが自分の名前をこのアドレスに付け替えて読むのを断る）
// - Origin: このサーバー自身のページから出たか（ほかのサイトのページから操作させない）
// - 合言葉: 起動ごとに作る値を cookie で持っているか（同じマシンのほかの利用者・ほかのページから届かせない）

import { timingSafeEqual } from "node:crypto";

export type Guard = {
  // 受ける Host の値（小文字。例: 127.0.0.1:4310）
  allowedHosts: Set<string>;
  token: string;
  cookieName: string;
};

export type Verdict = { ok: true } | { ok: false; status: 401 | 403; reason: string };

// Host の値の形にする（IPv6 は [] で囲む）
function hostWithPort(host: string, port: number): string {
  return `${host.includes(":") ? `[${host}]` : host}:${port}`;
}

// 待ち受けたアドレスから、受ける Host の値を決める。手元のアドレス（127.0.0.1・::1）は localhost の名前でも受ける。
// extra は --allow-host で足した名前（手前に置いた proxy が付ける Host。ポートまで書いた形で比べる）
export function allowedHostsOf(host: string, port: number, extra: string[] = []): Set<string> {
  const hosts = new Set([hostWithPort(host, port)]);
  if (host === "127.0.0.1" || host === "::1") hosts.add(`localhost:${port}`);
  for (const name of extra) hosts.add(name);
  return new Set([...hosts].map((h) => h.toLowerCase()));
}

export function isAllowedHost(header: string | undefined, allowed: Set<string>): boolean {
  return header !== undefined && allowed.has(header.toLowerCase());
}

// Origin が、リクエストの届いた Host と同じか。URL の host は既定のポート（80・443）を省くので、proxy 越しの
// https://名前 と Host: 名前 も同じとみなす
export function isSameOrigin(origin: string | undefined, hostHeader: string): boolean {
  if (origin === undefined) return false;
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    return false;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return false;
  return url.host === hostHeader.toLowerCase();
}

// 長さの違いも含めて、比べる時間から中身が漏れない形で比べる
export function tokenMatches(given: string | undefined, token: string): boolean {
  if (given === undefined) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function cookieOf(header: string | undefined, name: string): string | undefined {
  if (header === undefined) return undefined;
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    if (part.slice(0, eq).trim() === name) return part.slice(eq + 1).trim();
  }
  return undefined;
}

// cookie の名前。cookie はポートで分かれないので、同じマシンで 2 つ起動しても混ざらないようポートを入れる
export function cookieNameOf(port: number): string {
  return `lp_web_${port}`;
}

type Headers = { host?: string; origin?: string; cookie?: string };

// リクエストを受けてよいか。needsOrigin は、状態を変える口（WebSocket の接続など）で真にする。
// ページの読み込み（ブラウザが Origin を付けない）では偽にするが、Origin が付いていて違えば断る
export function checkRequest(headers: Headers, guard: Guard, { needsOrigin }: { needsOrigin: boolean }): Verdict {
  if (!isAllowedHost(headers.host, guard.allowedHosts)) {
    return { ok: false, status: 403, reason: "Host が待ち受けたアドレスと違います" };
  }
  if ((needsOrigin || headers.origin !== undefined) && !isSameOrigin(headers.origin, headers.host as string)) {
    return { ok: false, status: 403, reason: "Origin がこのサーバーのページではありません" };
  }
  if (!tokenMatches(cookieOf(headers.cookie, guard.cookieName), guard.token)) {
    return { ok: false, status: 401, reason: "合言葉がありません。起動したときに出た URL から開いてください" };
  }
  return { ok: true };
}
