// threads/<id>/ の thread.json・status.json・question.md・report-current（報告の印）を、変わったものだけ読んで覚えておく。pj ls が使う。
// thread が置いた添付（threads/<id>/attachments/ の直下のファイル）の名前と stat も覚える（中身は開かない）。
// bun（Apple 以外の署名）はファイルの open をセキュリティ製品に待たされる（1 回 数十 ms）ので、周期的に全部を読み直さない。
// stat は待たされないので、変わったかどうかは stat の mtime・size・inode で見て、変わったファイルだけを開く。
// どの id を読むか、ファイルの中身から thread の値をどう組むかは、一覧の mod と同じ state.js の threadIdsOf・threadOf に任せる。
// 読み直すきっかけは pj ls --watch が渡す: threads/ の監視（fs.watch。macOS では FSEvents で、ファイルを開いて見張るわけではない）、
// 動いている thread の terminal のうち thread.json をまだ読めていないもの（refresh）、取りこぼしに備えた周期的な stat の見比べ（sweep）。
// 加えて、知らせを受けるたびに RECHECK_MS 後にもう一度見比べる（handleWatch）

import * as fsPromises from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { threadIdsOf, threadOf } from "../state.js";

// 知らせを受けてから、同じ thread をもう一度見比べるまでの待ち。Bun 1.4.4 の fs.watch は、同じパス・同じ種類の知らせを前の知らせから
// 1 ms 以内なら JS に渡さない（oven-sh/bun の src/runtime/node/path_watcher.rs の ChangeEvent::should_emit）。空にしてから書かれると
// （シェルの > とその後の書き込みが、Linux の inotify ではどちらも change になる）書いた知らせが来ず、空か書きかけを読んだまま次の sweep まで残る。
// Bun の版を上げたら、この捨て方が残っているかを見直す
export const RECHECK_MS = 20;

// 順に読む間に bin/report が書くと、新しい印と前の status.json の組になることがある。印は status.json を書き終えてから置かれるので、
// 印の変化の知らせで全部を見比べ直せば（handleWatch）そろう
export const FILES = { thread: "thread.json", status: "status.json", question: "question.md", current: "report-current" };
type FileKey = keyof typeof FILES;
const FILE_KEYS = Object.keys(FILES) as FileKey[];
// 中身を JSON として読むファイル。書きかけを読むと threadOf が失敗する
const JSON_FILES: FileKey[] = ["thread", "status"];

// thread が user に見せるために置くファイル（添付）のフォルダ。threads/<id>/attachments/ の直下のファイルだけを添付として出す
// （下のフォルダと、. で始まる名前は出さない）。中身は開かず、名前と stat だけを見る
export const ATTACHMENTS = "attachments";
// 画面がどう開くかの種類。名前の拡張子で決める（中身は見ない）。html は枠の中で開くページ、image は画像、ほかは file
export type AttachmentKind = "html" | "image" | "file";
export type Attachment = {
  name: string;
  // 絶対パス。画面は、thread のファイルの置き場所を知らずに、このパスを読む
  path: string;
  kind: AttachmentKind;
  size: number;
  // 最後に書かれた時刻（ISO 8601）。同じ名前で書き直されたことを、画面がこの値の違いで知る
  modifiedAt: string;
};

const KIND_OF: Record<string, AttachmentKind> = {
  html: "html", htm: "html",
  png: "image", jpg: "image", jpeg: "image", gif: "image", webp: "image", avif: "image", svg: "image",
};

export function attachmentKindOf(name: string): AttachmentKind {
  const dot = name.lastIndexOf(".");
  return (dot > 0 ? KIND_OF[name.slice(dot + 1).toLowerCase()] : undefined) ?? "file";
}

export type Change = { sweep: true } | { id: string; file: FileKey | "dir" | "attachments" };
export type Thread = NonNullable<ReturnType<typeof threadOf>>;

type Stat = { mtimeMs: number; size: number; ino: number; isFile?: () => boolean };
// node:fs/promises のうち使うもの。テストで差し替える
export type ThreadFs = {
  stat(path: string): Promise<Stat>;
  readFile(path: string, encoding: "utf8"): Promise<string>;
  readdir(path: string): Promise<string[]>;
};

type Stamp = string | null;
// 読んだ 1 つのファイル。無ければ text と stamp は null
type Got = { text: string | null; stamp: Stamp };
type Entry = {
  texts: Record<FileKey, string | null>;
  stamps: Record<FileKey, Stamp>;
  // threadOf の結果（thread.json が無ければ null）
  thread: Thread | null;
  error: string | null;
  // 添付（名前の順）と、添付のフォルダの stamp（フォルダの出入りが無ければ readdir しないため）
  attachments: Attachment[];
  attachmentsDir: Stamp;
};

// fs.watch（recursive）が返す threads/ からの相対パスを、読み直す対象にする。
// { id, file: "thread" | "status" | "question" | "current" | "dir" } か、全部を見比べる { sweep: true }、関係なければ null。
// フォルダの出入り（bin/cleanup が .deleted/ へ移す）は元と先の両方のパスで届くので、どちらも「dir」にする
export function changeOf(relPath: string | null | undefined): Change | null {
  if (relPath === null || relPath === undefined || relPath === "") return { sweep: true };
  const p = String(relPath).replace(/\\/g, "/").replace(/\/+$/, "");
  let m = /^(?:\.deleted\/)?(t\d+)$/.exec(p);
  if (m) return { id: m[1], file: "dir" };
  m = /^(t\d+)\/([^/]+)$/.exec(p);
  const name = m?.[2];
  const file = FILE_KEYS.find((k) => FILES[k] === name);
  if (m && file) return { id: m[1], file };
  // 回答済みにすると question.md が questions/ へ移る
  m = /^(t\d+)\/questions(?:\/.*)?$/.exec(p);
  if (m) return { id: m[1], file: "question" };
  // 添付のフォルダと、その中のファイルの出入り・書き直し
  m = /^(t\d+)\/attachments(?:\/.*)?$/.exec(p);
  if (m) return { id: m[1], file: "attachments" };
  return null;
}

function stampOf(stat: Stat | null): Stamp {
  return stat === null ? null : `${stat.mtimeMs}:${stat.size}:${stat.ino}`;
}

function parses(text: string): boolean {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

function noFiles(): Record<FileKey, null> {
  return { thread: null, status: null, question: null, current: null };
}

export class ThreadFiles {
  dir: string;
  fs: ThreadFs;
  onChange: () => void;
  entries: Map<string, Entry>;
  queue: Map<string, Promise<void>>;
  opened: number;
  recheckMs: number;

  constructor(
    project: string,
    { fs = fsPromises, onChange = () => {}, recheckMs = RECHECK_MS }: { fs?: ThreadFs; onChange?: () => void; recheckMs?: number } = {},
  ) {
    this.dir = `${project}/threads`;
    this.fs = fs;
    this.onChange = onChange;
    this.recheckMs = recheckMs;
    this.entries = new Map();
    // 同じ thread の読み直しを重ねない（id → 実行中の Promise）
    this.queue = new Map();
    // 開いた回数。何も変わっていなければ増えないことをテストで確かめる
    this.opened = 0;
  }

  async stat(path: string): Promise<Stat | null> {
    try {
      return await this.fs.stat(path);
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (code === "ENOENT" || code === "ENOTDIR") return null;
      throw e;
    }
  }

  // threads/ が無ければ失敗する（bin/open が project を作るときに threads/ も作る）
  async ids(): Promise<string[]> {
    return threadIdsOf(await this.fs.readdir(this.dir));
  }

  // 1 つのファイルを、stat が前と違うときだけ開いて読む。前と同じなら undefined
  async readIfChanged(id: string, file: FileKey, entry: Entry): Promise<Got | undefined> {
    const path = `${this.dir}/${id}/${FILES[file]}`;
    const stat = await this.stat(path);
    const stamp = stampOf(stat);
    if (stamp === entry.stamps[file]) return undefined;
    if (stat === null) return { text: null, stamp: null };
    try {
      this.opened++;
      return { text: await this.fs.readFile(path, "utf8"), stamp };
    } catch (e) {
      // stat と open の間に消えた（question.md が回答済みへ移された）
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
      return { text: null, stamp: null };
    }
  }

  // 添付のフォルダを見比べる。フォルダの出入り（stamp の違い）があったときだけ readdir し、無ければ覚えている名前を stat するだけ
  // （同じ名前での書き直しは、フォルダの stamp を変えないので、ファイルの stat で拾う）。ファイルは開かない
  async refreshAttachments(id: string): Promise<void> {
    const entry = this.entries.get(id);
    if (entry === undefined) return;
    const dir = `${this.dir}/${id}/${ATTACHMENTS}`;
    const dirStat = await this.stat(dir);
    const dirStamp = stampOf(dirStat);
    let names: string[];
    if (dirStat === null) names = [];
    else if (dirStamp === entry.attachmentsDir) names = entry.attachments.map((a) => a.name);
    else {
      try {
        names = (await this.fs.readdir(dir)).filter((name) => !name.startsWith(".")).sort();
      } catch (e) {
        // stat と readdir の間に消えた、または attachments がフォルダでない
        const code = (e as NodeJS.ErrnoException).code;
        if (code !== "ENOENT" && code !== "ENOTDIR") throw e;
        names = [];
      }
    }
    const attachments: Attachment[] = [];
    for (const name of names) {
      const stat = await this.stat(`${dir}/${name}`);
      if (stat === null || stat.isFile?.() === false) continue;
      attachments.push({ name, path: `${dir}/${name}`, kind: attachmentKindOf(name), size: stat.size, modifiedAt: new Date(stat.mtimeMs).toISOString() });
    }
    entry.attachmentsDir = dirStamp;
    if (JSON.stringify(attachments) === JSON.stringify(entry.attachments)) return;
    entry.attachments = attachments;
    this.onChange();
  }

  // thread 1 つのファイルを見比べて、変わったものを読む。フォルダが無くなっていれば忘れる。
  // files を渡すとそのファイルだけを見る。attachments が真なら、添付のフォルダも見比べる（files を渡さなければ見比べる）
  refresh(id: string, files: readonly FileKey[] = FILE_KEYS, attachments = files === FILE_KEYS): Promise<void> {
    const run = async () => {
      await readFiles();
      if (attachments) await this.refreshAttachments(id);
    };
    const readFiles = async () => {
      const dirStat = await this.stat(`${this.dir}/${id}`);
      if (dirStat === null) {
        if (this.entries.delete(id)) this.onChange();
        return;
      }
      const isNew = !this.entries.has(id);
      const entry = this.entries.get(id) ?? { texts: noFiles(), stamps: noFiles(), thread: null, error: null, attachments: [], attachmentsDir: null };
      this.entries.set(id, entry);
      const read = new Map<FileKey, Got>();
      // 前に読めなかったファイルは stamp を覚えていないので、ほかのファイルの知らせでも一緒に読み直す（読めないまま error を消さない）
      for (const file of entry.error === null ? files : FILE_KEYS) {
        const got = await this.readIfChanged(id, file, entry);
        if (got !== undefined) read.set(file, got);
      }
      if (read.size === 0) {
        if (isNew) this.onChange();
        return;
      }
      const texts = { ...entry.texts };
      for (const [file, got] of read) texts[file] = got.text;
      let thread;
      try {
        thread = threadOf({ thread: texts.thread, status: texts.status, question: texts.question, current: texts.current });
      } catch (e) {
        // 書きかけか壊れた JSON を読んだ。stamp を覚えずに前の値を残し、次の見比べで読み直す。
        // threadOf の失敗はどのファイルかを持たないので、理由に書くファイルだけをここで見分ける
        const names = JSON_FILES.filter((file) => {
          const text = read.get(file)?.text;
          return text != null && !parses(text);
        }).map((file) => FILES[file]);
        entry.error = `threads/${id}/${names.join("・")} を JSON として読めません: ${(e as Error).message}`;
        this.onChange();
        return;
      }
      entry.texts = texts;
      for (const [file, got] of read) entry.stamps[file] = got.stamp;
      entry.thread = thread;
      entry.error = null;
      this.onChange();
    };
    const prev = this.queue.get(id) ?? Promise.resolve();
    const next = prev.then(run, run);
    this.queue.set(id, next);
    next.finally(() => {
      if (this.queue.get(id) === next) this.queue.delete(id);
    }).catch(() => {});
    return next;
  }

  // 初回に全部の thread を読む。concurrency は同時に読む thread の数
  async loadAll({ concurrency = 4 }: { concurrency?: number } = {}): Promise<void> {
    const ids = await this.ids();
    let next = 0;
    const worker = async () => {
      while (next < ids.length) await this.refresh(ids[next++]);
    };
    await Promise.all(Array.from({ length: Math.min(concurrency, ids.length) }, worker));
  }

  // 取りこぼしに備えた見比べ。フォルダの出入りを readdir で、ファイルの変化を stat で見る（開くのは変わったものだけ）
  async sweep(): Promise<void> {
    const ids = new Set(await this.ids());
    for (const id of [...this.entries.keys()]) {
      if (!ids.has(id)) {
        this.entries.delete(id);
        this.onChange();
      }
    }
    for (const id of ids) await this.refresh(id);
  }

  // fs.watch の 1 件。知らせが続いても間引かず、どの知らせにもその RECHECK_MS 以上後の見比べを 1 回付ける
  async handleWatch(relPath: string | null): Promise<void> {
    const change = changeOf(relPath);
    if (change === null) return;
    if ("sweep" in change) return this.sweep();
    // 添付の出入り・書き直し。もう読んである thread なら、添付だけを見比べる（thread のファイルは開かない）
    if (change.file === "attachments" && this.entries.has(change.id)) {
      await this.refresh(change.id, [], true);
      await delay(this.recheckMs);
      await this.refresh(change.id, [], true);
      return;
    }
    // フォルダごと新しい thread なら全部読む。報告の印は status.json の at と合わせて使うので、印の変化でも全部を見比べる
    const files = change.file !== "dir" && change.file !== "attachments" && this.entries.has(change.id) && change.file !== "current" ? [change.file] : undefined;
    await this.refresh(change.id, files);
    await delay(this.recheckMs);
    await this.refresh(change.id, files);
  }

  // 一覧の mod の読み込みと同じ形（threadOf の結果）。thread.json がまだ無い thread は出さない
  threads(): Thread[] {
    return [...this.entries.values()].map((e) => e.thread).filter((thread) => thread !== null)
      .sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }));
  }

  // thread の添付（名前の順）。無ければ空の並び
  attachmentsOf(id: string): Attachment[] {
    return this.entries.get(id)?.attachments ?? [];
  }

  errors(): string[] {
    return [...this.entries.values()].map((e) => e.error).filter((error) => error !== null);
  }
}
