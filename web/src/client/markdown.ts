// 質問と報告の Markdown を、描くための形（ブロックの並び）に読む。DOM に触らないので、node のテストから動かせる。
// 読むのは質問のファイルに出てくるものだけ（見出し・段落・箇条書き・表・コード・引用・区切り線、文の中のコード・太字・リンク）。
// HTML は解釈しない（そのまま文字として出す）。agent が書いた文を、タグとして画面に入れないため

export type Inline =
  | { type: "text"; text: string }
  | { type: "code"; text: string }
  | { type: "strong"; children: Inline[] }
  | { type: "link"; href: string; children: Inline[] };

export type ListItem = { children: Inline[]; blocks: Block[] };

export type Block =
  | { type: "heading"; level: number; children: Inline[] }
  | { type: "paragraph"; children: Inline[] }
  | { type: "list"; ordered: boolean; items: ListItem[] }
  | { type: "code"; text: string }
  | { type: "table"; head: Inline[][]; rows: Inline[][][] }
  | { type: "quote"; blocks: Block[] }
  | { type: "rule" };

// リンクにしてよい先（http と https だけ。javascript: などは文字のまま出す）
function safeHref(href: string): string | null {
  return /^https?:\/\//i.test(href) ? href : null;
}

const INLINE = /(`+)([\s\S]*?[^`])\1(?!`)|\*\*([^\s*](?:[\s\S]*?[^\s*])?)\*\*|\[([^\]\n]+)\]\(([^)\s]+)\)|(https?:\/\/[^\s<>()「」、。]+)/g;

export function inlinesOf(text: string): Inline[] {
  const out: Inline[] = [];
  const push = (s: string) => {
    if (s === "") return;
    const last = out[out.length - 1];
    if (last !== undefined && last.type === "text") last.text += s;
    else out.push({ type: "text", text: s });
  };
  let at = 0;
  for (const m of text.matchAll(INLINE)) {
    push(text.slice(at, m.index));
    at = m.index + m[0].length;
    if (m[1] !== undefined) out.push({ type: "code", text: m[2].replace(/^ (.*) $/, "$1") });
    else if (m[3] !== undefined) out.push({ type: "strong", children: inlinesOf(m[3]) });
    else if (m[4] !== undefined) {
      const href = safeHref(m[5]);
      if (href === null) push(m[0]);
      else out.push({ type: "link", href, children: inlinesOf(m[4]) });
    } else out.push({ type: "link", href: m[6], children: [{ type: "text", text: m[6] }] });
  }
  push(text.slice(at));
  return out;
}

const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const HEADING = /^ {0,3}(#{1,6})[ \t]+(.*?)[ \t]*#*[ \t]*$/;
const RULE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const ITEM = /^( *)([-*+]|\d{1,9}[.)])[ \t]+(.*)$/;
const TABLE_RULE = /^ {0,3}\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/;

// 表の 1 行をセルに分ける（`\\|` と、コードの中の | は区切りにしない）
function cellsOf(line: string): string[] {
  const cells: string[] = [];
  let cell = "";
  let inCode = false;
  const body = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (ch === "\\" && body[i + 1] === "|") {
      cell += "|";
      i++;
    } else if (ch === "`") {
      inCode = !inCode;
      cell += ch;
    } else if (ch === "|" && !inCode) {
      cells.push(cell.trim());
      cell = "";
    } else cell += ch;
  }
  cells.push(cell.trim());
  return cells;
}

function isBlockStart(line: string, next: string | undefined): boolean {
  return FENCE.test(line) || HEADING.test(line) || RULE.test(line) || ITEM.test(line) || /^ {0,3}>/.test(line)
    || (line.includes("|") && next !== undefined && TABLE_RULE.test(next) && next.includes("-"));
}

// 箇条書きを読む。字下げが深い項目は、手前の項目の中の箇条書きにする
function listOf(lines: string[], start: number): { block: Block; next: number } {
  const first = ITEM.exec(lines[start]) as RegExpExecArray;
  const indent = first[1].length;
  const ordered = /\d/.test(first[2]);
  const items: ListItem[] = [];
  let i = start;
  while (i < lines.length) {
    const m = ITEM.exec(lines[i]);
    if (m === null || m[1].length < indent) break;
    // 同じ深さで記号と番号が替わったら、別の箇条書き
    if (m[1].length === indent && /\d/.test(m[2]) !== ordered) break;
    if (m[1].length > indent) {
      // 深い項目。手前の項目があれば、その中に入れる
      const nested = listOf(lines, i);
      if (items.length > 0) items[items.length - 1].blocks.push(nested.block);
      i = nested.next;
      continue;
    }
    let text = m[3];
    i++;
    // 続きの行（字下げした、項目でも空行でもない行）は同じ項目の文
    while (i < lines.length && lines[i].trim() !== "" && ITEM.exec(lines[i]) === null && /^ +/.test(lines[i]) && !FENCE.test(lines[i])) {
      text += `\n${lines[i].trim()}`;
      i++;
    }
    items.push({ children: inlinesOf(text), blocks: [] });
    // 項目の間の空行は 1 つまで読み飛ばす（次も同じ箇条書きの項目のときだけ）
    const after = i + 1 < lines.length && lines[i].trim() === "" ? ITEM.exec(lines[i + 1]) : null;
    if (after !== null && (after[1].length > indent || (after[1].length === indent && /\d/.test(after[2]) === ordered))) i++;
  }
  return { block: { type: "list", ordered, items }, next: i };
}

export function blocksOf(markdown: string): Block[] {
  const lines = markdown.replace(/<!--[\s\S]*?(?:-->|$)/g, "").replace(/\r\n?/g, "\n").split("\n");
  const blocks: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (line.trim() === "") {
      i++;
      continue;
    }
    const fence = FENCE.exec(line);
    if (fence !== null) {
      const body: string[] = [];
      i++;
      while (i < lines.length) {
        const close = FENCE.exec(lines[i]);
        if (close !== null && close[1][0] === fence[1][0] && close[1].length >= fence[1].length && lines[i].trim() === close[1]) break;
        body.push(lines[i]);
        i++;
      }
      i++;
      blocks.push({ type: "code", text: body.join("\n") });
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading !== null) {
      blocks.push({ type: "heading", level: heading[1].length, children: inlinesOf(heading[2]) });
      i++;
      continue;
    }
    if (RULE.test(line)) {
      blocks.push({ type: "rule" });
      i++;
      continue;
    }
    if (ITEM.test(line)) {
      const list = listOf(lines, i);
      blocks.push(list.block);
      i = list.next;
      continue;
    }
    if (/^ {0,3}>/.test(line)) {
      const body: string[] = [];
      while (i < lines.length && /^ {0,3}>/.test(lines[i])) {
        body.push(lines[i].replace(/^ {0,3}> ?/, ""));
        i++;
      }
      blocks.push({ type: "quote", blocks: blocksOf(body.join("\n")) });
      continue;
    }
    if (line.includes("|") && i + 1 < lines.length && TABLE_RULE.test(lines[i + 1]) && lines[i + 1].includes("-")) {
      const head = cellsOf(line).map(inlinesOf);
      const rows: Inline[][][] = [];
      i += 2;
      while (i < lines.length && lines[i].trim() !== "" && lines[i].includes("|")) {
        const cells = cellsOf(lines[i]).map(inlinesOf);
        // 列の数を見出しにそろえる
        while (cells.length < head.length) cells.push([]);
        rows.push(cells.slice(0, head.length));
        i++;
      }
      blocks.push({ type: "table", head, rows });
      continue;
    }
    const body: string[] = [line.trim()];
    i++;
    while (i < lines.length && lines[i].trim() !== "" && !isBlockStart(lines[i], lines[i + 1])) {
      body.push(lines[i].trim());
      i++;
    }
    blocks.push({ type: "paragraph", children: inlinesOf(body.join("\n")) });
  }
  return blocks;
}
