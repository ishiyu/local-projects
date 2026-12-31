// サーバーとブラウザが WebSocket でやり取りする形。型だけを置く（サーバーとブラウザの両方が import する）。

// pj ls --json の一覧のうち、この画面が読む項目（中核の core/src/bin/pj-ls.ts が出す形）。
// 中核は形の型を export していないので、TUI（tui/src/lib/screen.ts）と同じくここに書く
export type ListedThread = {
  id: string;
  title: string | null;
  model: string | null;
  startedAt: string | null;
  tab: string;
  group: string;
  terminal: string | null;
  status: string | null;
  summary: string;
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
  // pj ls --json --watch が出した 1 行。project は project のフォルダ（複数の project を並べるときの見分け）
  | { type: "listing"; project: string; listing: Listing }
  // pj ls の stderr の最後の 1 行か、pj ls が終わった理由。空なら消す
  | { type: "listError"; project: string; message: string };
