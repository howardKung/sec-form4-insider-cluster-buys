# SEC Form 4 Insider Cluster-Buy Radar — Open-Market Purchases API (Zero-PII)

Detect **high-conviction US equity insider open-market purchases (`Transaction Code = P`)** directly from official **SEC EDGAR Form 4 XML filings** in real time — **before** retail insider trackers and paid financial terminals catch up.

Built specifically for **quant trading bots, AI equity research pipelines, n8n/Make alert workflows, hedge fund analyst desks, and FinTech apps** with **0-Browser speed**, **90% Form 4 Noise Removal**, **Strict Address-Stripping Privacy**, **Cluster-Buy Conviction Scoring**, and **Zero-Charge Protection**.

---

## Why Quants & Traders Use This Engine

1. **Kills 90% of Form 4 Noise (`transactionCode === 'P'` Only)**  
   Most daily Form 4 filings are **not** real buys — they are RSU grants (`A`), option exercises (`M`), automatic tax withholdings (`F`), gifts (`G`), or pre-scheduled `10b5-1` sales (`S`). This parser inspects `<nonDerivativeTransaction>` and isolates **exclusively `Code P` (Open-Market Purchases)** where insiders spend their own cash on the open market.
2. **Cross-Filing Cluster-Buy & C-Suite Conviction Scoring**  
   - **`isClusterBuy: true`**: Triggered automatically when multiple officers/directors buy the same ticker or multiple open-market purchase legs occur within the scan window.
   - **`signalConviction` (`HIGH` | `MEDIUM` | `STANDARD`)**: Deterministic scoring based on C-suite seniority (`CEO`, `CFO`, `COO`, `President`, `Chairman`), cluster-buy confirmation, and dollar size (`>= $100K`, `>= $500K`).
3. **Strict Privacy & Address Stripping (Zero Residential PII)**  
   Strips `<reportingOwnerAddress>`, `<rptOwnerStreet1>`, `<rptOwnerStreet2>`, `<rptOwnerCity>`, `<rptOwnerState>`, `<rptOwnerZipCode>`, and `<ownerSignature>` *before* field extraction — keeping only corporate issuer metadata and governance roles (`isOfficer`, `isDirector`, `officerTitle`).
4. **Zero-Charge Protection (`$0.00` on Empty Scans)**  
   Uses Apify Pay-Per-Event (`insider-buy-extracted`, suggested `$0.01 / signal = $10.00 / 1,000`). If `0` qualifying Code `P` purchases meet your filters, **`Actor.charge()` is never called ($0.00)**.

---

## Output Example

```json
{
  "ticker": "KDK",
  "companyName": "Kodiak AI, Inc.",
  "issuerCik": "0001853138",
  "documentType": "4",
  "filingDate": "2026-11-25",
  "periodOfReport": "2026-11-24",
  "transactionDate": "2026-11-24",
  "transactionCode": "P",
  "transactionType": "Open-Market Purchase",
  "isDirector": true,
  "isOfficer": true,
  "isTenPercentOwner": true,
  "isOther": false,
  "officerTitle": "Chief Executive Officer",
  "roleSummary": "Officer (Chief Executive Officer) | Director | 10% Owner",
  "reportingOwnerCount": 1,
  "purchaseTransactionCount": 1,
  "sharesPurchased": 2000000,
  "weightedAvgPriceUsd": 1.1067,
  "totalPurchaseValueUsd": 2213400,
  "postTransactionShares": 29083818,
  "isAff10b5OnePlan": false,
  "isClusterBuy": false,
  "clusterInsiderCount": 1,
  "clusterTotalValueUsd": 2213400,
  "signalConviction": "HIGH",
  "accessionNumber": "0002080471-26-000003",
  "secFilingUrl": "https://www.sec.gov/Archives/edgar/data/2080471/000208047126000003/form4-11252026_081102.xml",
  "charged": true
}
```

---

## Input Parameters

| Parameter | Type | Default | Description |
| :--- | :---: | :---: | :--- |
| `daysBack` | `integer` | `7` | Lookback window in calendar days (`1`–`365`). |
| `maxFilingsToScan` | `integer` | `40` | Maximum latest SEC Form 4 XML filings to inspect (`prefill: 30` runs in ~5–8s). |
| `minPurchaseValueUsd` | `number` | `25000` | Minimum total USD open-market purchase (`shares * price`) to qualify. |
| `tickers` | `string[]` | `[]` | Optional US stock tickers (e.g. `["NVDA", "AAPL", "MSFT"]`). Leave empty to scan the full US market. |
| `onlyOfficersAndDirectors` | `boolean` | `true` | Restricts to Officers & Board Directors, filtering out passive >10% funds. |

---

## Automated Trading & Research Workflow (n8n / Python / Slack)

1. **Run Every Trading Day at 16:30 & 18:00 EST** (peak SEC Form 4 filing window):
   `daysBack: 1`, `maxFilingsToScan: 60`, `minPurchaseValueUsd: 50000`, `onlyOfficersAndDirectors: true`.
2. **Filter for `signalConviction === "HIGH"` or `isClusterBuy === true`**:
   Push real-time Slack/Discord/Telegram alerts or feed directly into your quantitative factor backtester.
3. **Combine with Private-Market Capital Flows**:
   Pair with [**`howardkung/sec-form-d-funding-signals`**](https://apify.com/howardkung/sec-form-d-funding-signals) to track both **public-market C-suite insider buys (Form 4)** and **private-market VC/startup raises (Form D)** straight from SEC EDGAR.

---

## SEC EDGAR Fair Access & Legal Compliance

- **Data Source**: Public-domain US Federal filings via official SEC EDGAR (`efts.sec.gov` & `www.sec.gov/Archives/edgar/data`), fetching raw `.xml` filings directly (bypassing XSLT HTML views).
- **Rate Limiting**: Built-in serialized token-bucket rate limiter strictly enforces `<= 4 req/sec` (well below SEC EDGAR's `10 req/sec` Fair Access cap) with compliant `User-Agent` headers and automatic exponential backoff on `429`/`5xx`.
- **Privacy Guarantee**: All residential street addresses, cities, ZIP codes, and owner signatures are stripped at the raw XML layer prior to parsing and verified via recursive runtime assertions.

---

## ⚡ Ready-to-Import n8n Automation Workflow

Receive post-market Telegram and Google Sheets alerts whenever CEOs, CFOs, or insider clusters buy stock on the open market (`Code P`):

1. Download or copy [`examples/n8n-workflow.json`](./examples/n8n-workflow.json) from this repository.
2. In **n8n**, click **Workflows → Import from File** (or paste the JSON directly onto the canvas).
3. Set `APIFY_API_TOKEN`, `TELEGRAM_BOT_TOKEN`, and `TELEGRAM_CHAT_ID` (or Google Sheets credential) and activate!

### 🔗 Complete `howardkung` Zero-PII Signal Suite (Cross-Actor Matrix)

| Signal Engine | Best Used For | Apify Store | Ready n8n JSON |
| :--- | :--- | :--- | :--- |
| **SEC Form 4 Insider Cluster Buys** *(This Actor)* | Open-market C-suite stock purchases (`Code P` only) & cluster alerts | [Apify](https://apify.com/howardkung/sec-form4-insider-cluster-buys-api-zero-pii) | [`examples/n8n-workflow.json`](./examples/n8n-workflow.json) |
| **US Startup Funding (SEC Form D)** | Newly funded US operating startups (pooled funds filtered out) | [Apify](https://apify.com/howardkung/sec-form-d-funding-signals) | [GitHub](https://github.com/howardKung/sec-form-d-funding-signals/blob/main/examples/n8n-workflow.json) |
| **Multi-ATS Hiring Signals** | Open roles, 30d velocity & GTM buying signals across 8 ATS APIs | [Apify](https://apify.com/howardkung/multi-ats-hiring-signals-api-zero-pii) | [GitHub](https://github.com/howardKung/multi-ats-hiring-signals/blob/main/examples/n8n-workflow.json) |
| **DNS, Email-Auth & Tech Stack** | MX/SPF/DMARC cold-email safety, Proofpoint/Mimecast & 85+ DNS tools | [Apify](https://apify.com/howardkung/company-dns-email-auth-tech-stack-signals-zero-pii) | [GitHub](https://github.com/howardKung/domain-dns-tech-trust-signals/blob/main/examples/n8n-workflow.json) |
| **Shopify & WooCommerce Store Intel** | DTC platform, 30+ paid apps (Klaviyo, Recharge, Yotpo) & pricing | [Apify](https://apify.com/howardkung/ecommerce-store-app-intel-api-zero-pii) | [GitHub](https://github.com/howardKung/ecommerce-store-app-intel/blob/main/examples/n8n-workflow.json) |

---

### 🛡️ Stop Runaway n8n & LLM Bills — AgentGuard Pro Kit
Running automated B2B / SEC enrichment pipelines in **n8n**? Protect your OpenAI/Anthropic budget with PostgreSQL atomic `FOR UPDATE` spend caps, exponential-backoff webhook DLQ recovery, and a **1-click White-Label Client ROI Dashboard**:
👉 **[Get AgentGuard Pro Kit on Gumroad ($49 Solo / $89 Agency Unlimited) ↗](https://howardk1.gumroad.com/l/agentguard-pro-kit)** | **[Free n8n Starter Workflows ↗](https://github.com/howardKung/agentguard-kit)**
