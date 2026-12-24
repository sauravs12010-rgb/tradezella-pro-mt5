# TradeZella Pro — AI Trading Journal, Analytics, Replay & Backtesting Platform (with Real MT5 Sync)

A full-featured, **zero-dependency** TypeScript trading journal, analytics suite, backtesting studio, trade replay player, prop-firm tracker, and **real MetaTrader 5 (MT5) integration** powered by `bun build`, custom SVG/HTML5 Canvas chart engines, and a pure `node:http` server.

## Quick Start

**Requirements:**
- Node.js `>= 20.0.0`
- [Bun](https://bun.sh) (used by `build.mjs` to bundle & minify `src/main.ts` cleanly with zero `npm install` required)

```bash
npm run dev
# or separately:
npm run build   # runs node build.mjs -> dist/
npm start       # runs node server.js -> http://localhost:8080
```

Open `http://localhost:8080`. All data persists locally in `data/store.json` (excluded from Git) with a `localStorage` fallback.

---

## Real MetaTrader 5 (MT5) Integration

Never asks for your MT5 master or investor password. Supports three real ingestion paths:

1. **EA Auto-Sync (Recommended, Real-Time):**
   - Click the **`DEMO DATA`** pill in the topbar (or **`+ Import` → `Real MT5` → `EA Auto-Sync`**) and click **Generate Sync Key**.
   - Download `integrations/mt5/TradeZellaBridge.mq5` (also served at `/api/mt5/downloads/TradeZellaBridge.mq5`), copy it to `MQL5/Experts/`, compile with `F7` in MetaEditor.
   - Enable **Allow WebRequest for listed URL** in MT5 (**Tools → Options → Expert Advisors**) and add your app origin (e.g., `http://127.0.0.1:8080`).
   - Attach the EA to any chart with `InpServerUrl` + your Sync API Key and enable **Algo Trading**.
2. **HTML / CSV / TSV History Report Upload:**
   - Export from MT5 (**Toolbox → History → Right-click → Report → HTML**) and drop into **`+ Import` → `Real MT5` → `Upload Report`**.
   - Decodes **Windows UTF-16 LE/BE** and UTF-8 reports automatically via `src/utils/mt5Core.mjs`, strips broker suffixes (`.raw`, `.pro`, `.m`, `.ecn`, etc.), groups deals by `positionId` (partial closes & `inout` reversals), excludes deposits/withdrawals from trading stats, pulls SL/TP fallback from Orders/Positions, and deduplicates idempotently on re-import.
3. **Windows Python Bridge:**
   - Run `integrations/mt5/mt5_local_sync.py` alongside an open Windows MT5 terminal using `pip install MetaTrader5` (stdlib HTTP only).

See [`integrations/mt5/README.md`](./integrations/mt5/README.md) for detailed setup and troubleshooting.

### Run the Automated MT5 End-to-End Test Suite

```bash
# Start server on an isolated test port
PORT=18089 node server.js &
SRV_PID=$!
TEST_PORT=18089 node integrations/mt5/test_mt5_sync.mjs
kill $SRV_PID
```

*(Covers UTF-16 LE HTML reports, TSV/CSV deals, partial closes, `inout` reversals, JPY/Gold/Indices multipliers, deposit exclusion, Open→Closed transitions, SHA-256 auth rejections, live SSE `mt5_sync` broadcasts, allowlisted downloads, and path traversal checks.)*

---

## Modules Included (15 Pages)

- **Dashboard** — 5 hero KPIs + secondary metrics, 6-axis hexagonal **Zella Score** radar (PF 25%, Avg W/L 20%, Max DD 20%, Win% 15%, Recovery 10%, Consistency 10%), Cumulative & Daily/Combo P&L, **Advanced Calendar** with weekly summaries, Progress Tracker heatmap, Recent/Open Trades feed, Time & Duration scatter charts, Prop Firm & Breakdown snapshots, Yearly heatmap, and Template Editor.
- **Start My Day (`Home`)** — Pre-Market Game Plan, checklist, Economic Calendar, AI Morning Briefing, Prop Guardrails.
- **Daily Journal** — Date-grouped cards, intraday cumulative P&L curve, reflection editor, review toggles.
- **Trades Log & Trade Detail** — Column customizer, bulk actions, CSV export, sparklines, anchored Candlestick chart with markers & dynamic Long/Short legend, Running P&L, Executions, Notes/Attachments, Zella Scale (MAE/MFE), and Zella Insights.
- **Notebook** — 3-pane workspace with folders, templates, safe Markdown preview, and linked trades.
- **Reports** — 9 category tabs, 19 breakdown dimensions, Wins vs Losses butterfly, MAE/MFE scatter, and Cross-Analysis heatmap matrix with sticky `Total`.
- **Playbooks / Strategies** — Strategy cards, 5-tab detail, editable rule checklists, and missed trades log.
- **Backtesting Studio** — Multi-timeframe HTML5 Canvas OHLCV chart, indicators (`EMA 20/50/200`, `SMA 20`, `VWAP`, `BB`, `RSI 14`, `ICT FVG`), 10 drawing tools (incl. Fib & Long/Short R:R boxes), simulated order ticket with SL/TP auto-triggers, and saved sessions.
- **Trade Replay 2.0** — Dual-chart synchronized replay, Eastern Time X-axis/clock/tape alignment, live Level II DOM & Time & Sales tape, AI milestone insights, and inline tagging.
- **Prop Firm Sync** — FTMO, TopStep, Apex, FundedNext rule meters, Payout Ledger, and Monte Carlo Challenge Pass Simulator.
- **Zella AI Coach & Agents** — Real-data AI coach chat (9 analytical intents) + 2×2 AI Agents hub & custom agent builder.
- **Spaces & Mentor Mode** — Community rooms, trade sharing, reactions/comments, leaderboard, and Mentor review queue.
- **Resources & Tools** — Position Size Calculator, 12-month Compounding Simulator, Zella University.
- **Settings** — Accounts, **MT5 Live Sync** (connection cards, key rotation, downloads, Real-Only switch), Commissions & Breakeven rules, Custom Tags/Mistakes, Theme & Sidebar reorder, JSON/CSV Backup & Reset.

## Security Notes

- API sync keys for MT5 bridges are stored **SHA-256 hashed** (`data/mt5_connections.json`) and verified with `crypto.timingSafeEqual`.
- Never commit `data/` or `.env*` files. Both are excluded in `.gitignore`.
- See [`DESIGN_SPEC.md`](./DESIGN_SPEC.md) for the full design tokens and UI specification.
