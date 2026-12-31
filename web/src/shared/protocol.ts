// サーバーとブラウザが WebSocket でやり取りする形。型だけを置く（サーバーとブラウザの両方が import する）。

// pj ls --json の一覧のうち、この画面が読む項目（中核の core/src/bin/pj-ls.ts が出す形）。
// 中核は形の型を export していないので、TUI（tui/src/lib/screen.ts）と同じくここに書く
// 最後の報告。項目は status.json に欠けていても消えずに null で届く
export type Report = { status: string | null; at: string | null; summary: string | null; detail: string | null; contextTokens: number | null };

// thread が user に見せるために置いたファイル（中核が threads/<id>/attachments/ の直下から拾う）。path は絶対パス。
// kind は中核が名前の拡張子で決めた種類。modifiedAt は最後に書かれた時刻（同じ名前での書き直しを、この値の違いで知る）
export type Attachment = { name: string; path: string; kind: "html" | "image" | "file"; size: number; modifiedAt: string };

export type ListedThread = {
  id: string;
  title: string | null;
  model: string | null;
  startedAt: string | null;
  // どのタブ・見出しに入れるかは pj ls が決める。画面は判定しない
  tab: string;
  group: string;
  terminal: string | null;
  status: string | null;
  summary: string;
  report: Report | null;
  // 質問の題名と全文（質問が無ければ null）
  question: string | null;
  questionText: string | null;
  // 質問の選択肢（見出しが無ければ空の並び、質問が無ければ null）
  choices: { key: string; name: string }[] | null;
  // thread が needs-you・blocked を報告し、coordinator が質問をまだ書いていない行で真
  questionPending: boolean;
  // 行を押したときに詳細を開くか（偽なら thread の画面を開く行）
  opensDetail: boolean;
  // 添付（名前の順。無ければ空の並び）。この項目を出さない古い中核では undefined
  attachments?: Attachment[];
};

export type Listing = {
  version: number;
  project: string;
  umbrella: string;
  tabs: Record<string, number>;
  threads: ListedThread[];
};

// サーバー → ブラウザ
export type ServerMessage =
  // 一覧に出す project のフォルダの並び（起動の引数の順）。つないだ時点で最初に送る
  | { type: "projects"; projects: string[] }
  // pj ls --json --watch が出した 1 行。project は project のフォルダ（複数の project を並べるときの見分け）
  | { type: "listing"; project: string; listing: Listing }
  // pj ls の stderr の最後の 1 行か、pj ls が終わった理由。空なら消す
  | { type: "listError"; project: string; message: string }
  // 答えを送った結果。requestId は、ブラウザが answer に付けた値
  | { type: "answerResult"; requestId: string; ok: true }
  | { type: "answerResult"; requestId: string; ok: false; error: string };

// ブラウザ → サーバー
export type ClientMessage =
  // 回答欄の文（value）を、project の thread（id）への答えとして coordinator に送る
  { type: "answer"; requestId: string; project: string; id: string; value: string };
