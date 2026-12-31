// ブラウザの画面（src/client/）の build。成果物は dist/ に出し、Web サーバー（src/server/server.ts）がそのまま配る。
// 画面は React.createElement で書く（JSX を使わない）ので、node のテストが部品をそのまま import できる
import { defineConfig } from "vite";

export default defineConfig({
  build: {
    outDir: "dist",
    emptyOutDir: true,
    // 画面のスクリプトを Content-Security-Policy の 'self' だけで動かす（inline の読み込み補助を出さない）
    modulePreload: { polyfill: false },
  },
});
