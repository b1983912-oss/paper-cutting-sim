# 交接檔（handoff.md）

> 任何 Agent、任何電腦接手前**必讀**；收工時**必更新**。本檔只放交接必需的精簡資訊，詳細脈絡放 Obsidian（若有 L3）。

## ⏯️ 目前做到哪
已完成「預設空白畫布起手（使用修補紙張畫出造型）」與「🖌️ 毛筆線條（依速度／筆壓自然產生粗細變化與收尖筆鋒）」開發，並通過 9 項單元測試與本機實機瀏覽器驗證，同步推送至 GitHub Pages。

## 🚦 目前狀態
可運行且已上線至 GitHub Pages：`https://b1983912-oss.github.io/paper-cutting-sim/`（`node --test tests/core.test.mjs` 9 / 9 通過）。

## ➡️ 下一步
1. 使用平板／手機開啟 `https://b1983912-oss.github.io/paper-cutting-sim/` 實測「免拍照試畫」空白畫布起手與「毛筆線條」筆觸粗細變化
2. 課堂試播 `tutorials/線上剪紙模擬-操作說明影片.mp4` 並依教學現場回饋微調細節（階段三）

## ⚠️ 注意事項
- `tutorials/線上剪紙模擬-操作說明影片.mp4`（約 22.2 MB）已加入 `.gitignore`，不會進入 GitHub repo，請由 Google 雲端硬碟同步取用。
- 本資料夾位於 Google 雲端硬碟，已設定 `git config windows.appendAtomically false` 避免 GDrive 寫入異常；請確認桌面版同步圖示已打勾。
- 目前 Repo 為 `Public`（為支援 GitHub Pages HTTPS），嚴禁將任何個人金鑰或學生個資放入專案。

## 🕐 最後更新
- 時間：2026-12-30 14:30
- 更新者：Antigravity @ DESKTOP-JC3Q332
- Git push：✅ 已推（`origin/main`）
