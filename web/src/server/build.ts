// ブラウザの画面（src/client/）の build。成果物（dist/）は git に入れず、起動のときに、無いか元より古ければ作る

import { readdir, stat } from "node:fs/promises";
import path from "node:path";

// build の元になるもの（web/ からの相対パス）。フォルダは中まで見る
const SOURCES = ["index.html", "vite.config.ts", "package.json", "src/client", "src/shared"];

async function newestIn(target: string): Promise<number> {
  const info = await stat(target);
  if (!info.isDirectory()) return info.mtimeMs;
  let newest = 0;
  for (const name of await readdir(target)) newest = Math.max(newest, await newestIn(path.join(target, name)));
  return newest;
}

// dist/index.html が無いか、元のどれかより古ければ真
export async function needsBuild(webDir: string): Promise<boolean> {
  let built: number;
  try {
    built = (await stat(path.join(webDir, "dist/index.html"))).mtimeMs;
  } catch {
    return true;
  }
  for (const source of SOURCES) {
    if ((await newestIn(path.join(webDir, source))) > built) return true;
  }
  return false;
}

// 要るときだけ build する。build したら真。vite は要るときにだけ読み込む
export async function buildIfNeeded(webDir: string): Promise<boolean> {
  if (!(await needsBuild(webDir))) return false;
  const { build } = await import("vite");
  await build({ root: webDir, logLevel: "warn" });
  return true;
}
