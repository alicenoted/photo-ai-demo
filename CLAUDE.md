# 二手拍上架

使用者用繁體中文（台灣用語）溝通。這個 repo 只有一個網頁工具（照片 → 分組 → AI 填上架資料 → 查價 → 商品圖 → 上架）和共用辨識程式的 LINE Bot，不用問是哪個工具；只有提到 LINE、Bot、機器人時才是指 LINE Bot。

- 畫面：`app/page.tsx`、`app/components/`；跨裝置同步：`app/useSync.ts`、`lib/sync-*.ts`、`app/api/sync/`
- AI prompt：分組在 `app/api/group/route.ts`，上架欄位與 LINE 辨識在 `lib/recognize.ts`，查價在 `app/api/price/route.ts`
- LINE Bot：`app/api/line/webhook/route.ts`，設定見 `docs/line-bot.md`
- 使用者的照片與商品存在瀏覽器 IndexedDB（`lib/photo-store.ts`）和 Vercel Blob。改資料格式時要能讀舊資料。
- 功能說明、設計取捨、疑難排解在 `README.md`，改功能時一起更新。

不在這個 repo：待辦、專案優先順序、離職 Checklist（`alicenoted/my-tools`）。講到這些時，直接說明並協助切換到該 repo。
