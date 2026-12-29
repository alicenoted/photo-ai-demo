# 我的項目（個人小工具集合）

使用者用繁體中文（台灣用語）溝通，通常不會先講是哪個工具。**由你判斷，不要要求使用者先指名。**

## 怎麼判斷在講哪個工具

1. 依序看：訊息裡的線索（下表的說法、畫面文字、截圖、網址）→ 這次對話正在處理的工具 → 只有一個工具有的功能（搜尋程式碼確認）。
2. 判斷得出來就直接做，回覆開頭用一句話帶過，例如「我當作是『專案優先順序』」，讓使用者能馬上糾正。
3. 話題延續時沿用同一個工具，直到線索明顯指向別的。
4. 真的分不出來，而且猜錯會改到別的工具時才問：只問一次，並列出最可能的 2～3 個選項讓使用者點選。
5. 不要只因為 git 紀錄裡最近改過某個工具，就認定是它。

## 工具對照表

| 工具 | 使用者可能的說法／畫面線索 | 檔案 |
|---|---|---|
| 照片 AI 辨識 `/photo` | 照片、商品、分組、上架、二手拍、賣東西、查價、行情、商品圖、上架包、同步密語 | `app/(embed)/embed/photo/`、`app/api/{group,recognize,price,sync}/`、`lib/` 其餘非 todo、非 projects 的檔案 |
| 我的 Todo `/todo` | 收件匣、主清單、子項目、提醒通知 | `app/(embed)/embed/todo/`、`lib/todo-*.ts` |
| 我的待辦（舊版）`/todo-classic` | 舊版待辦、重要程度、重複事項、進行中／已完成分頁 | `public/apps/todo-classic/` |
| 專案優先順序 `/priority` | 優先順序、排序、類別、分欄、拖曳、卡片 | `public/apps/priority/`、`app/api/priority/` |
| 離職 Checklist `/exit-checklist` | 離職、通關密語、鎖定 | `public/apps/exit-checklist/`、`app/api/exit-checklist/` |
| LINE Bot | LINE、機器人、傳照片給 Bot | `app/api/line/webhook/`（辨識與照片工具共用 `lib/recognize.ts`） |
| 外層殼與首頁 | 側邊欄、選單、首頁、切換、收合 | `app/(shell)/`、`lib/projects.ts` |

- 只說「待辦」或「todo」：預設是「我的 Todo」，提到上面舊版的線索才是舊版。
- 說「全部」「每個工具」「整體風格」：指所有站內工具；設計規則見 `docs/design-system.md`。

不在這個 repo：塔羅（`alicenoted/tarot-app-advance`）、開發筆記 Chrome 擴充功能（`alicenoted/dev-journal-extension`）。講到這兩個時，直接說明並協助切換到該 repo。

## 維護

新增、改名或移除工具時，同時更新 `lib/projects.ts`、`README.md` 和上面的對照表。
