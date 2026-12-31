# thread の一覧

[仕組みの細部の目次](README.md)

## Herdr の一覧の mod

mod は thread の一覧を pane に出す。
thread の記録（`threads/<id>/thread.json`・`status.json`）と terminal の状態を合わせ、要対応（許可待ち・エラー・あなた待ち・行き詰まり）/ 作業中 / 待ち（待機中・未報告）/ 対応完了（報告済み・停止）のタブに分け、タブには thread の数を添える（開いたときは要対応を選ぶ）。
タブの文字は theme の色で塗り分ける（要対応 `blocked`、作業中と待ち `working`、対応完了 `ansi2`）。
選んだタブの thread を見出しごとに、id・題名・モデル・最後の報告の時点の context の大きさ（例 `150k`）・最新の報告の要約を並べる。
thread が needs-you・blocked を報告してから coordinator が質問のファイル（`question.md`）を書くまでの行（判定は `state.js` の `isQuestionPending`）には、「質問」の印と同じ位置（id の後、題名の前）に「質問を準備中」を目立たない色（`t.muted`）で出す。まだ答えるものが無いので、2 行目（報告の要約）・押して開くもの・上の「質問 N」の件数は質問の無い行のまま変えない（件数は答えられる質問の数）。
行を押すと、あなた待ち・行き詰まりと止まった thread は pane の中で質問か最後の報告を開き（[questions.md](questions.md) の「local projects の質問」）、ほかの thread は画面を重ねて開く（`terminal.peek`）。

### thread の画面を開く mod

thread の画面を、Herdr の terminal の画面の代わりに、user が選んだ mod で開ける（claude の会話をチャットの画面で描く mod など）。
`~/.config/local-projects/herdr-viewer.txt` に、mod の名前（`~/.config/herdr-app/mods/` のフォルダの名前）を 1 行で書く。`#` から後ろと空行は読まず、最初の 1 行を使う。

```
my-chat
```

- 一覧の行と「画面」のボタンは、`terminal.peek` の代わりに、その mod を window に重ねて開く（`openOverlay`。dialog、幅 92%・高さ 90%）。押すたびにファイルを読むので、書き換えは一覧を開き直さなくても効く
- `pj attach` は、Herdr アプリの terminal の中なら、その mod のタブに開く（[入口 `pj`](pj.md)）
- mod には thread の terminal の番号を props の `terminal` で渡す。mod の側は、その番号の terminal を描く
- ファイルが無い・中身が無い・名前が mod の名前の形（英小文字・数字・`-`）でないときは、これまでどおり terminal の画面を開く。名前の mod が入っているかは確かめない
- 「タブで開く」（`terminal.keep`）は、この設定に依らず terminal の画面をタブにする
行の上のボタンで、押して開かない側（画面か詳細）を開く・タブに出す・停止する。
一覧は thread の起動と報告のたびに描き直す。

## local projects の一覧を terminal で開く（tui）

[tui](../../tui/) は、local projects の一覧（mod）と同じ情報を、terminal の中で動く画面（node と [Ink](https://github.com/vadimdemedes/ink)）として出すもの。mod ではないので `~/.config/herdr-app/mods/` には置かず、この repo の中から直接動かす。一覧と thread の状態は中核の `pj ls --json --watch` から読み、thread の画面は `pj attach`（開く）・`pj hide`（隠す）、回答欄の答えは `pj answer` で扱う（`pj` は repo の `core/src/bin/pj` を、TUI のフォルダからの相対パスで呼ぶ）。hc・Herdr・Tern と thread のファイル・`project.json` には直接触らない。どの thread をどの見出し・タブに入れるかは `pj ls` が決めた値（`group`・`tab`・`summary`・`tabs`）をそのまま描き、自分では判定しない。回答の 1 行の形、送信済みの印を出す条件と、色・ラベル・経過時間などの表示は、mod と同じ `core/src/state.js`・`answer.js`・`question-view.js` を import して使う（写しは作らない）。

- 入れ方: `pnpm -C tui install`（依存は `package.json` で版を固定し、`pnpm-lock.yaml` を git に入れる）。node 22.18 以上（`.ts` をそのまま動かす）
- 起動: `node tui/src/main.ts <project のフォルダ>`（1 project に 1 つ）
- 出すもの: ヘッダ（project の名前・未回答の質問の数・thread の数・umbrella）、4 つのタブ（要対応・作業中・待ち・対応完了）と件数、見出しごとの行（id・質問／回答を送信済み／質問を準備中の印・題名・モデル・context の大きさ・経過時間と、質問の一言か報告の要約）。質問を準備中の印（`pj ls --json` の `questionPending`）は mod と同じ位置に灰色の太字で出し（選んだ行は太字）、上の未回答の質問の数には数えない。質問（`question.md`）のある行で Enter を押すと質問の Markdown を開く（見出しは太字と下の線、推奨の選択肢は色と「推奨」の印、表は日本語の幅で桁をそろえる）。それ以外の行で Enter を押すと、`pj attach` で thread の画面を開く（Ink の画面を止めて端末を渡し、戻ったら描き直す。Tern で開いた project では、thread のタブに表示が切り替わってすぐ戻る）。開けなければ（terminal が動いていないなど）、`pj attach` の理由を一覧の上に一言で出す
- 回答欄: 質問を読んでいる間に選択肢の記号（`A`〜`Z`、小文字も可）を押すと、回答欄の先頭に `A。` を入れて回答欄へ移る。選択肢でない文字（日本語の確定など）を打つと、回答欄へ移ってそのまま入る。Enter は改行、`Ctrl+S` で送る（kitty keyboard protocol で ⌘ が届く terminal では ⌘Enter も）。`Tab` で質問と回答欄を行き来し、`Esc` で一覧に戻る。送るのは `pj answer`（mod と同じ `bin/answer`）で、1 行の形も同じ `<id> は <答え>（一覧の回答欄から）`。送れなければ `pj answer` の理由を回答欄の下に出す（待ちの上限は 150 秒）。日本語の変換は terminal が受け持ち、TUI は回答欄のカーソルの位置に terminal のカーソルを置く（変換中の文字がそこに出る）
- 一覧のキー: `↑↓`（`j` `k`）で行、`←→`（`h` `l`・`Tab`）か `1`〜`4` でタブ、`x` で選んでいる行の thread の画面を `pj hide` で隠す（Tern ではタブから外す。隠せなければ `pj hide` の理由を一覧の上に一言で出す。hc の project では「この host（hc）では thread の画面を隠しません」）、`q` か `Ctrl+C` で終わる
- 読み方: `pj ls <project> --json --watch` を子のプロセスとして 1 本流し、届いた一覧の行を描く（変わったときだけ届くので、何も起きていない間は何もしない。監視の仕組みは [pj.md](pj.md) の「local projects の入口 `pj`」の節）。`pj ls` の stderr の最後の 1 行を画面の上にエラーとして出し、次の一覧の行を受けたら消す。`pj ls` が終わったら、理由を出して 2 秒後につなぎ直す。経過時間の表示は 30 秒ごとに描き直して進める
- mod にあって、まだ無いもの: タブで開く・停止、最後の報告のファイルを開く（質問が回答済みになった後は報告の要約だけを出す）、方針（自律的にやってよいこと・確認すること）の欄
- テスト: `pnpm -C tui test`（`node --test tui/tests/*.test.ts`）
- 型の検査: `pnpm -C tui typecheck`（`tsc --noEmit`。対象は `tui/tsconfig.json` の `include`）

## local projects の一覧をブラウザで開く（web）

`web/` は、thread の一覧をブラウザで開く画面。ローカルで http のサーバーを動かし、一覧を WebSocket でブラウザへ流す。TUI・Herdr アプリの一覧の mod・Tern のプラグインと並ぶ、もう 1 つの画面で、coordinator と thread の動かし方は変えない。

```
pnpm -C web install
node web/src/main.ts <project のフォルダ>... [--port <番号>] [--host <アドレス>] [--allow-host <Host の値>]...
```

- 起動すると、合言葉つきの URL を stdout に 1 行出す（`http://127.0.0.1:4310/?token=…`）。この URL をブラウザで開く
- node は 22.18 以上（`.ts` をそのまま動かす）。依存は `web/package.json` で版を固定し、`web/pnpm-lock.yaml` を git に入れている
- project のフォルダは 1 つ以上渡す。2 つ以上渡すと、1 つの画面に project ごとの見出しで並べる（下の「複数の project を並べる」）
- 一覧と thread の状態は、TUI と同じく中核の `pj ls <project のフォルダ> --json --watch` を、project ごとに子のプロセスとして 1 本流して受ける（`web/src/server/list-stream.ts`）。hc・Herdr・Tern の CLI と、thread のファイル・`project.json` の置き場所の決まりには直接触らない（入口が、渡されたフォルダに `project.json` があるかを 1 回見るだけ。`web/tests/boundaries.test.ts` がコードを検索して守る）
- `pj ls` の stderr の最後の 1 行を画面に出し、次の一覧の行を受けたら消す。`pj ls` が終わったら、理由を出して 2 秒後につなぎ直す。ブラウザとサーバーのつながりが切れたときも、ブラウザが 2 秒後につなぎ直す
- 画面（`web/src/client/`）は React で書き、Vite で build する。成果物（`web/dist/`）は git に入れず、起動のときに、無いか元より古ければ作る（`web/src/server/build.ts`）。部品は `React.createElement` で書き（JSX を使わない）、node のテストがそのまま描いて確かめる
- どの thread をどのタブ・見出しに入れるかは、`pj ls --json` が決めた値（`tabs`・`tab`・`group`）をそのまま使う。色・ラベル・経過時間などの表示の関数は、中核の `core/src/state.js` をブラウザでもそのまま読み込む（写しを作らない。画面のコードにタブと見出しの名前が無いことを `web/tests/boundaries.test.ts` が守る）
- 画面は、左に一覧、右に選んだ行の詳細
  - 上に、project の名前（4 つ以上なら数）・未回答の質問の数（`質問 N`）・thread の数。サーバーとつながらない理由もここに出す。`pj ls` の理由は、その project の見出しに出す
  - 左の一覧は、4 つのタブ（要対応・作業中・待ち・対応完了）と数、その下に project の見出し（umbrella があれば添える）、見出し（`group`）ごとの行。開いたときは要対応を選ぶ。数は全部の project の合計
  - 行に出すものは TUI と同じ。1 行目に id・印（「質問」「回答を送信済み」「質問を準備中」）・題名・モデル・最後の報告の時点の context の大きさ・経過時間、2 行目に質問の一言（無ければ報告の要約）。見出しの印（●）の色は、その見出しのタブの色
  - 右の詳細は、選んだ行の題名と、質問の判断カード（下の「判断カードと回答欄」）。質問が無ければ最後の報告の要約
- キー: `↑` `↓`（`k` `j`）で行（端で止まる）、`←` `→`（`h` `l`）でタブ（端でつながる）、`1`〜`4` でタブ。TUI と同じ割り当てだが、`Tab` は取らない（ブラウザでは、ボタンや入力欄へフォーカスを移すキーのままにする）。入力欄で打っている間と、修飾キーを押している間は、一覧を動かさない
- 選んでいた行が一覧から消えるか、ほかのタブへ移ると、いまのタブの先頭の行を選ぶ（TUI と同じ）。行は project のフォルダと id の組で見分ける（id は project をまたぐと重なる）
- 経過時間の表示は 30 秒ごとに描き直して進める
- 幅が狭い画面（720px 未満）では、一覧を上、詳細を下に置く

### 複数の project を並べる

- 起動の引数で project のフォルダを 2 つ以上渡す。渡した順に並び、同じフォルダを 2 回渡しても 1 つになる。project を自分で探すことはしない（起動した後に開いた project は、起動し直して渡す）
- project ごとに `pj ls --json --watch` を 1 本ずつ流す。一覧に変化が無い間、周期的に `pj` を呼ぶことはしない（子のプロセスは project ごとに 1 本のまま）
- 1 つの project の `pj ls` が終わっても、ほかの project の一覧は流れ続ける。終わった理由は、その project の見出しに出し、2 秒後にその project だけつなぎ直す
- 並べ方は「タブ → project の見出し → 見出し（`group`）→ 行」。タブの数は全部の project の合計。いまのタブに行の無い project は出さない（一覧をまだ読めていない project と、理由が出ている project は、見出しを出す）
- 行は project のフォルダと id の組で見分ける。thread の id は project ごとの番号なので、2 つの project に同じ id があっても、選ぶ行と答えの送り先を取り違えない（答えは、その行の project の `pj answer` に渡す）
- 見出しに出す名前は project のフォルダの名前。名前が重なる project には、フォルダを上へたどって最初に違う所の名前を添える（2 つの repo の `main` は「main（yado）」「main（shop）」）。フォルダの置き方の決まりは見ず、パスの違いだけを見る

### 判断カードと回答欄

質問のある行を選ぶと、右に質問（`question.md`）を判断カードとして出し、下に回答欄を出す。

- **カード**: 題名の下に「聞きたいこと」と「推奨」を先に出し、「選択肢」を案ごとの枠で並べる（推奨の案に印）。残りの節（決めないと何がいつ起きるか・元の計画との食い違い・事実と根拠・推奨が成り立つ条件）は畳んで置き、開けば読める。節は順番ではなく見出しの名前で読むので、古い順番で書いた質問も同じ形になる。質問の書き方（coordinator の prompt）は変えていない
- 節の分け方・選択肢・推奨の読み方は、中核の `question-view.js`（`sectionsOf`・`recommendedOf`）と `answer.js`（`choicesOf`）をブラウザでもそのまま使う（`web/src/client/card.ts`）
- **Markdown**: 見出し・段落・箇条書き・表・コード・引用・区切り線と、文の中のコード・太字・リンクを描く（`web/src/client/markdown.ts`）。HTML は解釈せず文字のまま出す（agent が書いた文を、タグとして画面に入れない）。リンクにするのは `http`・`https` だけで、別のタブで開く
- **回答欄**: 案ごとのボタンと、自由に書く入力欄。ボタンを押すと、入力欄の先頭にその記号（`A。`）が入り、補足を続けて書ける。先頭に別の記号があれば置き換える（`answer.js` の `withChoice`）。書きかけは行ごとに持ち、行を替えても残る
- **キー**: 質問のある行を選んでいるとき、選択肢の記号（`A`〜`Z`）を押すと、その記号を入れて回答欄へ移る。一覧を動かす字（`h` `j` `k` `l`）は、大文字のときだけ選択肢として受ける。`Enter` は、推奨の案が 1 つならその記号を入れて回答欄へ移る。**送るのは回答欄の `⌘Enter` か `Ctrl+Enter`、または「送る」のボタン**（`Enter` だけでは送らない）。`Esc` で回答欄から一覧へ戻る
- **送る**: ブラウザが WebSocket で答えを送り、サーバーが `pj answer <project のフォルダ> <id> --value <回答欄の文>` を呼ぶ（`web/src/server/answer.ts`）。1 行に組むのは中核（`answer.js` の `answerLine`）。待ちの上限は TUI と同じ 150 秒
  - サーバーは、project がいま開いているものか、id が一覧にあるか、文が空でないか・20000 文字以内かを確かめ、外れていれば `pj` を起こさずに断る
  - 送っている間は入力欄と案のボタンを打てなくし、「送信中…」を出す。送れたら入力欄を空にして「<id> への答えを coordinator に送りました…」を出し、行の印を「回答を送信済み」にする。この印は、質問が回答済みになるか、次の問いに書き直されると消える（`answer.js` の `answerStateFor` の決まり）
  - 送れなかったら、文を残して `pj answer` の理由を出す。送っている間にサーバーとのつながりが切れたら、届いたかは分からないので、文を残してその旨を出す
- 質問の無い行には回答欄を出さない。「質問を準備中」の行は、その旨を出す
- 目指す画面の「承認・非承認・返信」との対応: ボタンは案ごとに出す。「承認」に当たるのは、`Enter`（推奨の案の記号を入れて回答欄へ）の後の `⌘Enter`。「非承認」に当たるボタンは無く、どの案でもないときは入力欄に書く

### 添付を開く

thread が `attachments/` に置いたファイル（[thread](threads.md)）を、選んだ行の詳細に「添付」として並べ、押すと同じ画面で開く。

- 添付の一覧は `pj ls --json` の `attachments` をそのまま使う。`web/` は添付の置き場所を知らない
- 開いている間は、カードの場所に添付を出し、回答欄は下に残る（レポートを読みながら答えられる）。`Esc` か「← 戻る」で閉じる（枠の中をクリックした後は、キーが枠の中に届くので、「← 戻る」で閉じる）。行を替えたときと、その添付が一覧から消えたときも閉じる。「別のタブで開く」のリンクも出す
- HTML は枠（iframe）の中に、画像は画像として出す。そのほかのファイルはこの画面では開かず、リンクだけ出す（文字のファイルは別のタブで文字として開き、ほかは保存になる）
- 同じ名前で書き直されると、`modifiedAt` が変わって、開いている枠が読み直す
- **添付は agent が書いたファイルなので、信頼しない**
  - **配るもの**: ブラウザからはパスを受けない。project の番号（起動の引数での位置）・thread の id・添付の名前を受け、いまの一覧から引いた `path` だけを配る（`/attachment?project=<番号>&thread=<id>&name=<名前>`）。名前が symlink のファイルは配らない（添付のフォルダの外を指されても、外を配らない）。合言葉の cookie と Host の確かめは、画面のファイルと同じ
  - **HTML の中のスクリプト**: 動かす（グラフを描くのに要る）が、枠は `sandbox="allow-scripts"` で、`allow-same-origin` を付けない。枠の中は、この画面とも、このサーバーとも別の origin になり、cookie・この画面の中身・ブラウザの保存領域に触れない
  - **通信**: 配るときの `Content-Security-Policy` でも止める（`web/src/server/attachments.ts` の `HTML_CSP`）。`connect-src 'none'` で fetch・WebSocket を止めるので、答えを送る口にも、一覧を流す口にも、外のサーバーにもつなげない。スクリプト・スタイルは中に書いたものだけ、画像・フォントは中に埋め込んだものだけで、外の URL は読み込めない。ヘッダにも `sandbox` を入れてあるので、別のタブで直接開いても同じ
  - 仮に枠の中から WebSocket をつなごうとしても、枠の Origin は `null` なので、つなぐときの Origin の確かめで断る
- thread には、HTML を 1 ファイルで完結させる（外の URL やほかのファイルを読み込まない）よう prompt で伝えている。外を読み込む HTML は、読み込みだけが止まって崩れて出る

### 待ち受け方と、受けるリクエスト

この Web サーバーは、coordinator の入力欄に文を送る口を持つことになる（#217）。届く相手はコマンドを実行できるのと同じで、herdr-core の API には認証が無いので、関門はこのサーバーだけになる。確かめは `web/src/server/guard.ts` にある。

- **待ち受けるアドレス**: 既定は `127.0.0.1` だけ。`--host` を渡したときだけ、そのアドレスで待ち受ける。どのアドレスでも受ける形（`0.0.0.0`・`::`）は、受ける Host を決められないので断る
- **Host**: 待ち受けたアドレスとポートの名前（`127.0.0.1:4310`。手元のアドレスは `localhost:4310` も）で届いたリクエストだけを受ける。ほかのサイトが自分の名前をこのアドレスに付け替えて読むのを断るため。手前に proxy を置くときは、proxy が付ける Host の値を `--allow-host` で足す
- **合言葉**: 起動ごとに作る。起動のときに出した URL で開くと、サーバーが合言葉を cookie（`HttpOnly`・`SameSite=Strict`。名前にポートを入れる）に移して、合言葉の無い URL へ送り直す。この cookie が無いリクエストには、画面のファイルも配らない。サーバーを起動し直すと合言葉が変わるので、新しく出た URL から開き直す
- **Origin**: WebSocket は、Origin が届いた Host と同じであること（このサーバーのページから出たこと）を確かめてからつなぐ。ページの読み込みは Origin が無くても通すが、付いていて違えば断る
- **配るもの**: build の成果物のフォルダの中だけを、GET で配る。`Content-Security-Policy` で、スクリプトと通信の先をこのサーバーだけにし、ほかのサイトの枠の中に出させない

### サーバーとブラウザのやり取り

WebSocket（`/ws`）で JSON を 1 通ずつ送る。形は `web/src/shared/protocol.ts` にある。

| 向き | `type` | 中身 |
|---|---|---|
| サーバー → ブラウザ | `projects` | 一覧に出す project のフォルダの並び（`projects`。起動の引数の順）。つないだ時点で最初に送る |
| サーバー → ブラウザ | `listing` | `pj ls --json --watch` が出した 1 行（`listing`）と、project のフォルダ（`project`）。つないだ時点の最新の 1 行をすぐ送る |
| サーバー → ブラウザ | `listError` | `pj ls` の stderr の最後の 1 行か、`pj ls` が終わった理由（`message`）。空なら消す |
| ブラウザ → サーバー | `answer` | 回答欄の文（`value`）を、`project` の thread（`id`）への答えとして送る。`requestId` は結果と突き合わせる値 |
| サーバー → ブラウザ | `answerResult` | 答えを送った結果（`requestId`・`ok`。送れなければ `error` に理由） |

答えを送る口は WebSocket の中にあり、つなぐときに Host・Origin・合言葉を確かめた相手だけが使える。ページを配る口（GET）は、状態を変えない。

- テスト: `pnpm -C web test`（`node --test web/tests/*.test.ts`。偽の `pj` は `web/tests/fixtures/fake-pj`）
- 型の検査: `pnpm -C web typecheck`（サーバーとテストは `web/tsconfig.json`、ブラウザの側は `web/tsconfig.client.json`）
