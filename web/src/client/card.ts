// 質問の Markdown（question.md の全文）を、判断カードに出す形に分ける。DOM に触らないので、node のテストから動かせる。
// 節は順番ではなく見出しの名前で読む（古い順番で書いた質問も読める）。節の分け方・選択肢・推奨の読み方は、中核の
// question-view.js と answer.js をそのまま使う

import { choicesOf } from "../../../core/src/answer.js";
import { recommendedOf, sectionsOf } from "../../../core/src/question-view.js";

export type CardChoice = { key: string; name: string; body: string; recommended: boolean };

export type Card = {
  // 題名（最初の「#」の見出し）と、その下の前置き
  title: string;
  intro: string;
  // 「決まっていないこと（聞きたいこと）」の本文
  ask: string;
  // 「推奨」の本文と、勧める選択肢の記号
  recommendation: string;
  recommended: string[];
  // 「選択肢」の前置きと、案ごとの本文
  choicesIntro: string;
  choices: CardChoice[];
  // 残りの節（畳んで置く）。見出しは「##」を除いた文
  rest: { heading: string; body: string }[];
};

const headingText = (heading: string | null) => (heading ?? "").replace(/^#+\s*/, "").replace(/\s*#*\s*$/, "");

// 「選択肢」の節の本文を、案の見出し（### A: <案の名前>）ごとに分ける。見出しの読み方は中核の choicesOf に任せる
function splitChoices(body: string, recommended: string[]): { intro: string; choices: CardChoice[] } {
  const intro: string[] = [];
  const choices: (CardChoice & { lines: string[] })[] = [];
  const seen = new Set<string>();
  let fence: string | null = null;
  for (const line of body.split("\n")) {
    const m = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (fence === null && m !== null) fence = m[1];
    else if (fence !== null && m !== null && m[1][0] === fence[0] && m[1].length >= fence.length && line.trim() === m[1]) fence = null;
    const [choice] = fence === null && /^\s*###\s/.test(line) ? choicesOf(line) : [];
    if (choice !== undefined && !seen.has(choice.key)) {
      seen.add(choice.key);
      choices.push({ ...choice, body: "", recommended: recommended.includes(choice.key), lines: [] });
    } else if (choices.length === 0) intro.push(line);
    else choices[choices.length - 1].lines.push(line);
  }
  return {
    intro: intro.join("\n").trim(),
    choices: choices.map(({ lines, ...choice }) => ({ ...choice, body: lines.join("\n").trim() })),
  };
}

export function cardOf(text: string): Card {
  const card: Card = { title: "", intro: "", ask: "", recommendation: "", recommended: recommendedOf(text), choicesIntro: "", choices: [], rest: [] };
  for (const section of sectionsOf(text)) {
    const heading = headingText(section.heading);
    if (section.heading === null) card.intro = section.body;
    else if (section.level === 1 && card.title === "") {
      card.title = heading;
      card.intro = [card.intro, section.body].filter(Boolean).join("\n\n");
    } else if (/聞きたいこと|^決まっていないこと/.test(heading) && card.ask === "") card.ask = section.body;
    else if (heading === "選択肢" && card.choices.length === 0) {
      const { intro, choices } = splitChoices(section.body, card.recommended);
      card.choicesIntro = intro;
      card.choices = choices;
    } else if (heading === "推奨" && card.recommendation === "") card.recommendation = section.body;
    else card.rest.push({ heading, body: section.body });
  }
  return card;
}
