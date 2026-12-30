# 視覺藝術-線上剪紙模擬工具（專案藍圖）

> 本檔為跨 Agent 通用的專案藍圖（AGENTS.md 開放標準）。任何 Agent 的每個 session 都應先讀本檔＋`handoff.md`。

## 專案簡介
這是一個協助視覺藝術課程學生進行剪紙創作的線上模擬工具。讓學生在摺紙、構圖後，實際動刀切割前，能先檢查草圖的可行性（割完後圖像是否會斷裂分離），並預覽剪完展開後的成品樣貌，以便及早發現問題並修改。

## 關鍵時程
<!-- 格式：- 事件名稱：日期（說明）；沒有就留白 -->

## 目標與路線圖
<!-- 用 checklist 追蹤，收工技能會更新這裡 -->
- [x] 階段一：完成 RDQ 需求探索與規格確認
- [x] 階段二：核心摺紙／切割模擬與斷裂分離偵測開發
- [ ] 階段三：介面優化與教學現場實測

## 資料夾結構
<!-- 初始化時自動掃描生成，之後新增檔案要更新 -->
- `.gitignore`：GDrive 與敏感檔忽略清單
- `AGENTS.md`：專案藍圖
- `handoff.md`：跨 session / 跨 Agent 交接檔
- `index.html`、`styles.css`、`manifest.webmanifest`、`sw.js`：平板／手機觸控主頁面與 PWA 離線快取
- `assets/icon.svg`：應用圖示
- `src/app.js`：主應用流程與相機／觸控互動控制
- `src/core/folds.js`：2／4／6／8／12 折對稱幾何與摺軸定義
- `src/core/unfold.js`：展開運算與 4 連通元件斷裂分離偵測
- `src/core/brush.js`：圓頭與毛筆（速度／筆壓粗細變化）筆刷幾何引擎
- `src/core/vision.js`：四點透視校正與純前端鉛筆剪除推測演算法
- `src/core/render.js`：摺疊草圖與展開預覽渲染（含斷塊標記與摺痕軸線）
- `src/core/export.js`：展開圖 PNG、單側／展開對照 PNG 與向量 SVG 匯出
- `tests/core.test.mjs`：核心演算法單元測試（`node --test`）
- `tutorials/`：操作說明影片（`.mp4` 由 `.gitignore` 排除不上傳 GitHub）、`線上剪紙模擬-操作說明字幕.srt` 與 `線上剪紙模擬-分鏡與字幕腳本.md`
- `rdq/RDQ-spec-paper-cutting-sim-20261222.md`：已確認之 RDQ 需求規格卡（`status: confirmed`）

## 同步層級（本專案已建置 L1 ＋ L2 ＋ L3）

| 層級 | 平台 | 位置 | 讀取時機 |
|------|------|------|---------|
| L1 | 本地（GDrive） | `AGENTS.md`＋`handoff.md` | 每個 session |
| L2 | GitHub | `https://github.com/b1983912-oss/paper-cutting-sim`（Public，Pages：`https://b1983912-oss.github.io/paper-cutting-sim/`） | 指定時 |
| L3 | Obsidian | `視覺藝術-線上剪紙模擬工具/專案工作流程.md` | 有需要時 |

## 工作約定
- 任何 Agent、任何電腦：**開工先讀 `handoff.md`，收工必更新 `handoff.md`**
- 修改共用檔案前先讀最新內容，避免覆蓋其他 Agent 的變更
- 所有回應與文件使用繁體中文
- 修改前先確認計畫，優先保留原有資料結構
