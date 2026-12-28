# MetaTrader 5 (MT5) Live Integration Guide — TradeZella Pro

Connect any real or demo **MetaTrader 5** account (IC Markets, Pepperstone, FTMO, FundingPips, FundedNext, Exness, RoboForex, Eightcap, etc.) to TradeZella Pro using one of three methods:

| Method | Best For | Live Auto-Sync | OS Support |
| --- | --- | --- | --- |
| **1. EA Auto-Sync (`TradeZellaBridge.mq5`)** | Best overall — zero external dependencies, instant trade updates | Yes (real-time + heartbeat) | Windows, macOS (Wine), VPS |
| **2. HTML / CSV Report Upload** | Instant historical backfill with zero installation | Manual upload | All (browser-based) |
| **3. Python Bridge (`mt5_local_sync.py`)** | Automated headless polling from Windows / VPS | Yes (interval polling) | 64-bit Windows |

---

## Security Notice — Never Share Your MT5 Passwords

- **Never** enter your MetaTrader 5 **master password** or **investor (read-only) password** into TradeZella Pro or any third-party website.
- Both the MQL5 Expert Advisor and the Python bridge read trade history **locally inside your own MT5 terminal** and push trade data outward over HTTP/HTTPS using a revocable **TradeZella Sync API Key** (`tz_mt5_...`).
- Sync API keys are hashed with **SHA-256** on the server and compared in constant time (`timingSafeEqual`). Raw keys are shown **only once** upon creation or rotation and are never stored in browser `localStorage` or state backups.
- If you suspect a key was exposed, rotate it immediately in **Settings → MT5 Live Sync → Rotate Key**.
- If you choose to use `MT5_PASSWORD` for unattended headless restarts with `mt5_local_sync.py`, prefer your broker's **Investor (read-only)** password and store it only as a local environment variable—never hardcode it in scripts.

---

## Method 1: EA Auto-Sync (`TradeZellaBridge.mq5`) — Recommended

Zero DLLs. Uses MT5's native `WebRequest()` to push your account snapshot, open positions, and closed deals in real time.

### Step 1 — Generate a Sync API Key in TradeZella
1. Open TradeZella Pro and click **+ Add Trade / Import → Real MT5** (or **Settings → MT5 Live Sync → + Connect Real MT5 Account**).
2. Enter your **Account Name** and **Broker / Prop Firm** and click **Generate Sync Key**.
3. Copy and save:
   - **Sync Endpoint URL** (for example `http://127.0.0.1:8080/api/mt5/sync` or your hosted `https://...cloud.run/api/mt5/sync`)
   - **Sync API Key** (`tz_mt5_...`) — shown once!

### Step 2 — Install & Compile the EA in MetaEditor
1. In MetaTrader 5, go to **File → Open Data Folder**.
2. Open `MQL5/Experts/` and copy `TradeZellaBridge.mq5` into it (optionally inside a `TradeZella/` subfolder).
3. Press **F4** in MT5 to open **MetaEditor**, open `TradeZellaBridge.mq5`, and press **F7** (Compile).
4. Verify the **Errors** tab shows `0 errors, 0 warnings`.
5. Back in MT5, open **Navigator (Ctrl+N)**, right-click **Expert Advisors → Refresh**.

### Step 3 — Whitelist the Endpoint URL (`Allow WebRequest`)
1. In MT5, go to **Tools → Options → Expert Advisors**.
2. Check **Allow WebRequest for listed URL**.
3. Double-click **+ add new URL** and enter the **origin** of your TradeZella server (scheme + host + optional port, no path):
   - Local server: `http://127.0.0.1:8080`
   - Cloud Run / remote server: `https://your-app.cloud.run`
4. Click **OK**. (Without this step, MT5 will return `Error 4014`.)

### Step 4 — Attach to Any Chart
1. Drag **TradeZellaBridge** onto any open chart (e.g., `EURUSD` H1 — symbol and timeframe do not matter).
2. In the **Inputs** tab, set:
   - `InpServerUrl`: your exact Sync Endpoint URL ending in `/api/mt5/sync`
   - `InpApiKey`: your `tz_mt5_...` Sync Key
   - `InpSyncIntervalSec`: `15` (heartbeat + open positions update interval in seconds)
   - `InpLookbackDays`: `365` (`0` = sync full account history)
   - `InpSendOpenPositions`: `true`
   - `InpBatchSize`: `150` (deals per HTTP request chunk)
   - `InpDebugLog`: `false` (enable when troubleshooting)
3. Click **OK**. The chart comment updates immediately to show:
   - Bridge Status (`Connected (HTTP 200)`)
   - Server URL & masked API Key
   - Account Login & Mode (`real` / `demo` / `contest`)
   - Last Sync Time
   - Deals Synced (`+imported / upd / skip`)
   - Open Positions count

> **Note:** On startup the EA sends your full lookback history grouped by `positionId` in batches (keeping every position's `in`/`out`/partial/`inout` deals in the same request). On incremental 7-day deal syncs (`TRADE_TRANSACTION_DEAL_ADD`), it automatically fetches full position deal history via `HistorySelectByPosition()` for touched and open positions so trades held longer than 7 days never send orphan exit deals. Syncing is skipped whenever `ACCOUNT_LOGIN <= 0` or the terminal is disconnected.

---

## Method 2: Upload MT5 HTML / CSV / TSV Report

Ideal for quick historical imports or macOS/Linux users without running the EA.

### Export from MT5 Desktop
1. Open the **Toolbox** (`Ctrl+T`) and switch to the **History** tab.
2. Right-click inside the table → **All History** (or **Custom Period...**).
3. Right-click again → **Report → HTML** (recommended — includes Account metadata, Positions, Orders SL/TP, and Deals!).
   - Alternatively export **Deals** as CSV/TSV (`.csv` or `.tsv`).
4. In TradeZella Pro, open **Import → Real MT5 → Upload Real MT5 Report** and drop the file.
   - Windows MT5 HTML reports encoded in **UTF-16 LE** are automatically detected and decoded.
   - Space-separated numbers (`10 450.25`), European decimals, and dot timestamps (`2026.12.22 14:30:00`) are handled cleanly.
   - Balance deposits and withdrawals are extracted to compute initial balance and are **never** logged as trades.
   - Re-uploading the same report is **idempotent** — duplicate positions/tickets are automatically skipped.
   - Optionally check **Switch to Real MT5 Only** to clear sample demo trades while preserving all real MT5 data.

---

## Method 3: Windows Python Bridge (`mt5_local_sync.py`)

Uses the official `MetaTrader5` package plus Python's standard library (`urllib.request`, `json`, `argparse`). Zero extra HTTP libraries required.

### Setup (64-bit Windows)
```powershell
pip install MetaTrader5
```

Make sure **MetaTrader 5 Desktop** is running and logged in on the same Windows machine, then run:

```powershell
python mt5_local_sync.py `
  --url http://127.0.0.1:8080/api/mt5/sync `
  --key tz_mt5_YOUR_SYNC_KEY
```

### Command-Line Flags
| Flag | Default | Description |
| --- | --- | --- |
| `--url` | `http://127.0.0.1:8080/api/mt5/sync` | Sync endpoint URL (or `MT5_SYNC_URL` env var) |
| `--key` | *(required)* | TradeZella Sync API Key (or `MT5_SYNC_KEY` env var) |
| `--lookback-days` | `365` | Initial history lookback window (`0` = all history) |
| `--interval` | `15` | Polling interval in seconds |
| `--batch-size` | `200` | Deals sent per HTTP batch |
| `--once` | `false` | Run one sync cycle and exit |
| `--debug` | `false` | Print verbose HTTP and MT5 init logs |

### Optional Headless Auto-Login (Environment Variables)
Do **not** hardcode credentials in the script. If you want `mt5.initialize()` to log in automatically:

```powershell
$env:MT5_LOGIN = "12345678"
$env:MT5_PASSWORD = "YOUR_INVESTOR_READ_ONLY_PASSWORD"
$env:MT5_SERVER = "ICMarketsSC-Demo"
$env:MT5_PATH = "C:\Program Files\MetaTrader 5\terminal64.exe"  # optional
python mt5_local_sync.py --url https://your-app.cloud.run/api/mt5/sync --key tz_mt5_...
```

> **Note:** Provide **all three** of `MT5_LOGIN`, `MT5_PASSWORD`, and `MT5_SERVER` together, or leave all three unset to attach to the already logged-in terminal (partial credentials fail closed and exit). The official `MetaTrader5` Python package is Windows-only; on Linux/macOS, use **Method 1 (EA)** or **Method 2 (Report Upload)**.

---

## Payload Schema (Reference)

Both `TradeZellaBridge.mq5` and `mt5_local_sync.py` send `POST /api/mt5/sync` with:
- Header `Content-Type: application/json`
- Header `X-MT5-Key: <your-sync-api-key>`

```json
{
  "source": "ea",
  "isFinalBatch": true,
  "account": {
    "login": "12345678",
    "name": "Trader Name",
    "company": "Broker Ltd",
    "server": "Broker-Live",
    "currency": "USD",
    "leverage": 100,
    "balance": 10000.50,
    "equity": 10120.25,
    "margin": 250.00,
    "freeMargin": 9870.25,
    "tradeMode": "real"
  },
  "positions": [],
  "deals": []
}
```

### Account Currency Behavior
TradeZella Pro's trading accounts support **`USD`**, **`INR`**, **`EUR`**, and **`GBP`**. If your MT5 account uses another deposit currency (such as `AUD`, `CAD`, `CHF`, `JPY`, `NZD`, `SGD`, `USC`, etc.):
- The MT5 **connection metadata** preserves the raw broker-reported currency code returned by your terminal/report.
- The synced TradeZella **trading account** falls back to **`USD`** for display/formatting.
- **No automatic FX conversion** is performed — balance, equity, profit, commission, and swap values are stored verbatim in your broker's native account currency units.

### Quick Endpoint Check with `curl`
```bash
curl -X POST http://127.0.0.1:8080/api/mt5/sync \
  -H "Content-Type: application/json" \
  -H "X-MT5-Key: tz_mt5_YOUR_SYNC_KEY" \
  -d '{"source":"ea","isFinalBatch":true,"account":{"login":"12345","currency":"USD","balance":10000,"equity":10000},"positions":[],"deals":[]}'
```

Expected response: `{"ok":true,...}` (HTTP `200`). If the key is wrong or missing, the server returns HTTP `401`.

---

## Troubleshooting

| Issue | Cause | Fix |
| --- | --- | --- |
| **EA logs `ERROR 4014`** | URL not whitelisted in MT5 | **Tools → Options → Expert Advisors → Allow WebRequest for listed URL**, add the base origin (e.g. `http://127.0.0.1:8080` or `https://your-app.cloud.run`), restart EA. |
| **EA / Python returns `HTTP 401` or `403`** | Invalid, empty, or rotated Sync API Key | Re-copy or rotate your key in **Settings → MT5 Live Sync** and update `InpApiKey` / `--key`. The Python bridge stops cleanly after persistent 401/403 errors. |
| **EA logs `ERROR 5200 / 5201 / 5203`** | Server unreachable or firewall/TLS issue | Confirm `server.js` is running, verify port/HTTPS scheme, and test the URL with `curl` above. |
| **Chart shows `Config Needed: Set InpApiKey`** | `InpApiKey` is blank | Press **F7** on the MT5 chart → **Inputs** → paste your `tz_mt5_...` key. Leading/trailing spaces are trimmed automatically. |
| **Dashboard stays on `Waiting for EA`** | No heartbeat received yet | Check the MT5 **Experts** tab (`Ctrl+T`) for `[TradeZellaBridge]` log messages. Ensure the terminal is logged in and connected (`TERMINAL_CONNECTED`), **Algo Trading** is allowed, and the EA shows a live cap icon. |
| **SL / TP or Initial R missing on some deals** | Broker didn't attach SL/TP on closing order, or opening order is older than `InpLookbackDays` | Both bridges cache `ORDER_SL` / `ORDER_TP` from history orders (including per-position history on incremental syncs). If an opening order predates your initial sync window, set `InpLookbackDays = 0` (or `--lookback-days 0`) once to backfill all available history. |
| **Python says `MetaTrader5 package not installed`** | Running on Linux/macOS or missing pip package | Run on 64-bit Windows with `pip install MetaTrader5`, or use `TradeZellaBridge.mq5` / Report Upload. |
| **Python exits with `Partial MT5_LOGIN/MT5_PASSWORD/MT5_SERVER`** | Only 1 or 2 of the optional auto-login env vars were set | Set all three (`MT5_LOGIN`, `MT5_PASSWORD`, `MT5_SERVER`), or unset all three to attach to the logged-in terminal. |
| **Remote browser can't reach `127.0.0.1:8080`** | TradeZella runs on a different machine than MT5 | Use your publicly reachable TradeZella URL (e.g. `https://<service>.cloud.run/api/mt5/sync`) or an HTTPS tunnel, and whitelist that origin in MT5. |
| **Partial closes, reversals, or positions held > 7 days look split** | Missing opening leg from an older import, or broker archived/purged older history | Both bridges automatically fetch full position history (`HistorySelectByPosition` / `history_deals_get(position=...)`) for every touched and open position on incremental 7-day syncs and group all deals for a `positionId` into one HTTP batch. If an opening leg is still missing (e.g. from an earlier partial report or a trade closed long before your initial window), set `InpLookbackDays = 0` (or `--lookback-days 0`) once to backfill full available position history. Duplicate tickets are skipped automatically. |
| **Non-`USD`/`INR`/`EUR`/`GBP` account shows `USD`** | Journal trading accounts only support `USD`, `INR`, `EUR`, and `GBP` | Expected fallback behavior. The MT5 connection retains your broker's currency code, while numeric balances and P&L stay in the broker's native currency units without FX conversion. |
