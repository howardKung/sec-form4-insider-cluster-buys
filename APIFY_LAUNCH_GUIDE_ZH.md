# 🚀 大 Boss 2 分鐘極速上架指南（Apify Store — 第 5 台印鈔機）

**「金流一部 × 股市二部」跨部門一魚兩吃作品**：`SEC Form 4 Insider Cluster-Buy Radar`（`howardKung/sec-form4-insider-cluster-buys`）所有程式碼、Apify 四件套（含 `output_schema.json`）、Code `P` 公開市場買進過濾器、地址個資剝離器、Cluster-Buy 聚類評級、Zero-Charge 防死補丁、每日 Canary CI 與英文商品頁皆已 100% 實測通過並推送至 GitHub！

現在只需 **2 分鐘** 即可上架第 5 台 Apify 印鈔機：

---

## Step 1：在 Apify Console 連結 GitHub 倉庫（30 秒）

1. 登入 [Apify Console](https://console.apify.com/)。
2. 左側選單點選 **Actors** → 右上角 **Develop new** → **Link Git repository**。
3. 貼上 GitHub URL：
   `https://github.com/howardKung/sec-form4-insider-cluster-buys`
4. Branch 保持預設 `main`，點選 **Create**。

---

## Step 2：一鍵 Build 並試跑驗證（45 秒）

1. 切到 **Source** 分頁，點選 **Build**（純 `apify/actor-node:22` 零瀏覽器，約 25~30 秒亮綠燈）。
2. 點選 **Start**（預設 `daysBack: 7`, `prefill maxFilingsToScan: 30`, `minPurchaseValueUsd: 25000`）。
3. 約 **5~8 秒** 即跑完，確認 **Output** 表格呈現乾淨的股票代號（如 `KDK`, `GLXY`）、高管職稱（CEO/CFO）、買進股數、加權均價、買進總金額、`isClusterBuy` 與 `signalConviction`（且 100% 剔除個人住址）！

---

## Step 3：開啟 Pay-Per-Event (PPE) 定價（30 秒）

1. 切到 **Publication** → **Monetization** 分頁，選擇 **Pay per event (PPE)**。
2. 新增計費事件（**事件名稱請完全一致**）：
   - **Event name**: `insider-buy-extracted`
   - **Event title**: `Insider Open-Market Buy Extracted (Code P)`
   - **Event description**: `Charged per verified SEC Form 4 Code 'P' open-market insider purchase meeting your USD threshold. $0 charge if 0 buys match.`
   - **Price per event**: 設定 **`$0.01`**（即 **`$10.00 / 1,000 筆`**，純 HTTP/XML 解析零瀏覽器成本，毛利率 > 97%！）。

---

## Step 4：設定商店分類與一鍵 Publish（15 秒）

1. 切到 **Publication** 分頁：
   - **Title**: `SEC Form 4 Insider Cluster-Buy Radar — Open-Market Purchases API`
   - **Categories**: 勾選 `Finance`, `Business`, `Developer tools`
   - **README**: 自動同步倉庫內建的英文 `README.md`。
2. 將 **Visibility** 設為 **Public**，點選 **Save & Publish** 即完成上線！
