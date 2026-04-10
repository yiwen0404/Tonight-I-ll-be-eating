# 今晚我想來點...點餐工具實作計畫

本計畫將建立一個無後端的純前端網頁應用程式，以 Google Sheets 試算表作為資料庫，並使用 Google OAuth 進行登入身分驗證，為使用者提供黑夜性感風格的點餐與管理體驗。

## 使用者確認需求 (User Review Required)

> [!WARNING]
> **API 金鑰與 Spreadsheet ID**
> 由於直接串接 Google API，您需要在 `all.js` 中填寫您的 `CLIENT_ID` 以及 `SPREADSHEET_ID`。開發時我會先留下設定變數供您後續填寫。

> [!IMPORTANT]
> **「今日食機」欄位儲存格式設計**
> 試算表 `[today special]` 的原本結構為 `[今日開放餐點, 今日食機]`。因為需求中提到需要將「今日食機」標示在行事曆上（對應不同日期），我計畫在「今日食機」欄位中以 `YYYY-MM-DD:狀態` 的格式來儲存這份陣列（例如：`2026-04-10:危險期`），這樣前端載入時就能解析並正確渲染在行事曆上。

> [!IMPORTANT]
> **刪除個人訂單的識別**
> 需求提及「饕客可以自行刪除自己新增的餐點」。為了能夠辨識哪筆訂單屬於該名饕客，送出訂單時，我會直接在 `[Orders]` 第一欄位紀錄點餐時間，並強烈建議試算表的 `[Orders]` 新增一欄 `Email` 作為第 6 欄。若未新增，我會將 Email 併入「備註」欄位或是利用其它方式以利系統過濾該饕客的資料，並支援刪除功能。

## 提議的變更

---

### 前端介面與樣式設計 (HTML / CSS)

#### [NEW] [index.html](file:///c:/Users/User/Desktop/vibe%20coding%20camp/Tonight%20I'll%20be%20eating/index.html)
- 載入 Google Identity Services 與 Google API Client。
- **身分驗證區塊**：首頁置中 Google 登入按鈕，並於下次進入時檢查 `localStorage`（30 天效期）。
- **管理者介面 (Admin)**：
  - 開放餐點設定區塊（從 Menu 讀取，以 Checkbox 顯示供複選）。
  - 「今日食機」設定行事曆：點擊日期可設定「危險期/安全期/可以無套套」。
- **饕客介面 (Gourmand)**：
  - 瀏覽今日開放餐點。
  - 互動式行事曆：查看「今日食機」，點擊日期可開啟預約點餐表單。
  - 個人訂單列表，並包含刪除按鈕。

#### [NEW] [all.css](file:///c:/Users/User/Desktop/vibe%20coding%20camp/Tonight%20I'll%20be%20eating/all.css)
- 實作「黑夜性感」風格：以深色系（純黑、深紅、深紫）為主色調。
- 使用 Glassmorphism (毛玻璃) 效果，以及圓角、漸層。
- 行事曆樣式（以響應式 Grid 排版）：
  - 紅色代表危險期。
  - 橘色代表安全期。
  - 綠色代表可以無套套。
- 確保所有元件適配手機螢幕寬度。

---

### 前端邏輯與 API 整合 (JavaScript)

#### [NEW] [all.js](file:///c:/Users/User/Desktop/vibe%20coding%20camp/Tonight%20I'll%20be%20eating/all.js)
- **Google Sheets API 與 Auth 邏輯**：
  - 初始化 Token Flow (Google Identity Services) 以獲取 Access Token。
  - 實作直接操作 Sheet API `values.get`, `values.append`, `values.update` 與 `values.clear` 的 fetch 呼叫。
- **權限判斷**：
  - 登入成功後，拉取 `[users]` 工作表並尋找使用者的 Email。
  - 根據權限切換畫面（切換 Admin 區塊或 Gourmand 區塊），並儲存於 localStorage 中。
- **Admin 邏輯**：
  - 更新 `[today special]` 表單。先清除原本的範圍 (`A2:B`)，再寫入新的勾選餐點以及行事曆儲存的「今日食機」陣列。
- **Gourmand 邏輯**：
  - 點擊行事曆時，預填所選日期至預約欄位，過濾出開放的餐點選項，並呈現在表單。
  - 對 `[Orders]` 表進行 `append` 操作。
  - 撈取 `[Orders]` 資料，找出 Email 一致的行數，並提供依據 Row Index 進行清空資料的功能，以此達成「刪除」。

## 驗證計畫

### 手動驗證流程
1. **設定金鑰**：於 `all.js` 填入您的 `CLIENT_ID` 以及 `SPREADSHEET_ID` 後，以 Live Server 或本機伺服器開啟。
2. **載入與登入**：載入頁面，測試 Google 登入功能並驗證 localStorage 之 30 天機制。
3. **權限路由**：比對您的使用者 Email 和 `[users]` 表的權限，確認介面是否正確顯示及隱藏。
4. **管理者設定**：操作管理員帳號勾選今日餐點並在行事曆上設定狀態，寫回至 Sheet；重新整理確認讀取正確。
5. **饕客點餐與刪除**：切換饕客身分，於行事曆上操作點餐並寫入 Sheet；檢視清單，點擊刪除按鈕測試是否成功移除了該筆紀錄。
