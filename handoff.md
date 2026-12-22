# 交接檔（handoff.md）

> 任何 Agent、任何電腦接手前**必讀**；收工時**必更新**。本檔只放交接必需的精簡資訊，詳細脈絡放 Obsidian（若有 L3）。

## ⏯️ 目前做到哪
已完成專案初始化（L1＋L3）、RDQ 需求探索與確認，以及階段二純前端線上剪紙模擬與斷裂檢測網站核心開發（含 5 項核心單元測試通過與本地瀏覽器互動驗證）。

## 🚦 目前狀態
可運行之純靜態網頁已完成（不需建置步驟即可啟動），但尚未部署至 HTTPS 網址進行 iPad 實機鏡頭拍照實測。

## ➡️ 下一步
1. 在桌面瀏覽器以手機／平板手拍實體鉛筆摺紙照片測試「自動判讀剪除區」與「亮度／對比／靈敏度」預設參數是否需微調
2. 若要給班級 iPad 開即時鏡頭使用，可登入 `gh auth login` 補建私有 repo（L2）並開啟 GitHub Pages（HTTPS）進行 iPad Safari 實機測試

## ⚠️ 注意事項
- 本機 `gh` CLI 尚未登入，L2 GitHub 暫未建立；若要啟用雲端版控與 GitHub Pages，請先執行 `gh auth login`，並在 GDrive 專案資料夾設定 `git config windows.appendAtomically false`。
- 本資料夾位於 Google 雲端硬碟，請確認桌面版同步圖示已打勾。
- iPad Safari 即時鏡頭（`getUserMedia`）需於 HTTPS 或 `localhost` 執行；非 HTTPS 時頁面會提示改用「從相機／相簿選圖」按鈕。

## 🕐 最後更新
- 時間：2026-12-22 21:26
- 更新者：Antigravity @ LAPTOP-1GVU5E7H
- Git push：—（本專案尚未啟用 git）
