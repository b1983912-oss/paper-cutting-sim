# 交接檔（handoff.md）

> 任何 Agent、任何電腦接手前**必讀**；收工時**必更新**。本檔只放交接必需的精簡資訊，詳細脈絡放 Obsidian（若有 L3）。

## ⏯️ 目前做到哪
已完成三項主要更新並同步推上 GitHub Pages：
1. 免拍照試畫預設「空白畫布起手＋修補紙張」與「🖌️ 毛筆線條（速度／筆壓粗細變化）」。
2. 拍照模式新增「🖼️ 原圖直接展開（免判讀・精細草圖適用）」與雙線性對稱展開預覽／PNG 對照匯出。
3. 製作完成「六摺摺法教學影片」（`tutorials/六摺摺法-操作說明影片.mp4`／`.srt`／腳本，影片留本機不上傳 GitHub），並於網頁頂部摺法列加入「🎬 六摺摺法教學影片（YouTube）」連結導向 `https://youtu.be/L7F_PRwxZ2A`。

## 🚦 目前狀態
可運行且已上線至 GitHub Pages：`https://b1983912-oss.github.io/paper-cutting-sim/`（`node --test tests/core.test.mjs` 10 / 10 通過）。

## ➡️ 下一步
1. 教學現場實際使用六摺摺法教學影片與「🖼️ 原圖直接展開」預覽精細草圖
2. 依課堂實測回饋微調介面細節（階段三）

## ⚠️ 注意事項
- 所有 `tutorials/*.mp4` 影片檔已由 `.gitignore` 排除，僅留於 Google 雲端硬碟同步，不會推上 GitHub。
- 本資料夾位於 Google 雲端硬碟，已設定 `git config windows.appendAtomically false` 避免 GDrive 寫入異常；請確認桌面版同步圖示已打勾。
- 目前 Repo 為 `Public`（為支援 GitHub Pages HTTPS），嚴禁將任何個人金鑰或學生個資放入專案。

## 🕐 最後更新
- 時間：2026-12-30 18:45
- 更新者：Antigravity @ DESKTOP-JC3Q332
- Git push：✅ 已推（`origin/main`）
