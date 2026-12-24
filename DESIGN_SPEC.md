# TradeZella Pro (2025–2026) — Design & Feature Specification

> **Purpose:** Authoritative visual design system, layout blueprint, and interactive workflow specification modeled on TradeZella's real 2025/2026 Essential & Pro web application (`app.tradezella.com`). Grounded in official `help.tradezella.com` documentation (updated through Dec 2026) and `tradezella.com` product/pricing/blog pages. Where our target build expands beyond currently live capabilities (e.g., simulated DOM/T&S in Replay 2.0, 4-agent builder, Indian broker CSV templates), both the **real 2026 product status** and the **target spec** are explicitly noted.

---

## 0. Product Tier & Platform Context (2026)

| Capability | Essential ($35/mo, $26/mo annual) | Pro ($59/mo, $44.25/mo annual) |
|---|---|---|
| Active trading accounts | 1 (unlimited archived) | Up to 50 (unlimited archived) |
| Broker imports | Auto-sync, CSV upload, manual (500+ marketed) | Same |
| Zella AI credits / mo | 500 *(Help Center also lists Ultra: 3,000)* | 1,500 *(Help Center lists 1,000 on older doc)* |
| Zella Agents | Not included | Included (Auto-Tagger, Session Review, Sentiment) |
| Manual Backtesting | 10 strategies, unlimited sessions, min-level speed | Unlimited strategies, 1s/2s/10s/30s playback |
| Automated AI Backtesting | 1 free run | 10 plain-English runs / mo |
| Trade Replay 2.0 | Not included | Unlimited, 1-sec chart + AI insights |
| Reporting | 50+ core reports (300+ drilled-down combos) | Full suite + custom & cross-analysis |
| PropFirm Sync | Included (free, Plaid + manual) | Included |
| Spaces & Mentor Mode | Join only | Join, create & invite |

*Sources: `tradezella.com/pricing`, `help.tradezella.com/en/articles/11201153`, `tradezella.com/blog/fx-replay-alternatives` (June 2026).*

---

## 1. Visual Design System

TradeZella Pro's 2025/2026 aesthetic is **clean, crisp institutional light-mode first** with a **high-contrast dark indigo/slate dual-rail left sidebar**, airy white cards floating over a cool off-white canvas, vibrant royal indigo brand accents (`#5B4AF6`), and disciplined semantic emerald/coral P&L coding. Optional dark mode uses refined deep slate neutrals (no neon glow outlines).

### 1.1 Color Tokens — Light Mode (Primary) & Dark Mode (`[data-theme="dark"]`)

| Token | Light Mode Hex | Dark Mode Hex | Usage |
|---|---|---|---|
| `--bg-app` | `#F6F7FB` | `#0D1017` | Main workspace canvas behind cards |
| `--bg-surface` | `#FFFFFF` | `#151923` | Primary cards, modals, tables, topbar |
| `--bg-subtle` | `#F1F3F9` | `#1D2230` | Input fills, segmented controls, hover rows, inner panels |
| `--bg-elevated` | `#FFFFFF` | `#1D2230` | Dropdowns, popovers, tooltips, drawers |
| `--bg-sidebar-rail` | `#10121A` | `#0B0D13` | Slim 60px primary icon rail (stays dark in both modes) |
| `--bg-sidebar` | `#161822` | `#11141E` | 220px collapsible sub-navigation panel |
| `--bg-sidebar-hover` | `rgba(255, 255, 255, 0.07)` | `rgba(255, 255, 255, 0.07)` | Inactive nav hover fill |
| `--bg-sidebar-active` | `rgba(91, 74, 246, 0.18)` | `rgba(91, 74, 246, 0.22)` | Active nav item background tint |
| `--border` | `#E5E7EB` | `#262C3D` | Default card, input, divider borders (1px solid) |
| `--border-subtle` | `#F0F2F5` | `#1E2433` | Table row separators, internal card hairlines |
| `--text-primary` | `#111827` | `#F3F4F6` | Headings, KPI figures, table primary values |
| `--text-secondary` | `#4B5563` | `#B5BDCB` | Body text, descriptions, labels |
| `--text-muted` | `#6B7280` | `#8A94A6` | Card subtitles, axis ticks, secondary metadata |
| `--text-subtle` | `#9CA3AF` | `#647084` | Placeholders, disabled labels, micro-hints |
| `--text-on-dark` | `#F9FAFB` | `#F9FAFB` | Active sidebar rail/submenu items |
| `--text-on-dark-muted` | `#94A3B8` | `#94A3B8` | Inactive sidebar labels |
| `--brand` | `#5B4AF6` | `#6F60FF` | Primary CTA, active rings, Zella AI, equity focus |
| `--brand-hover` | `#4A39E2` | `#5B4AF6` | Button hover state |
| `--brand-soft` | `#EEF0FF` | `rgba(91, 74, 246, 0.16)` | Brand badge fill, selected filter chip, active tab |
| `--brand-text` | `#4338CA` | `#A5B4FC` | Text inside `--brand-soft` pills |
| `--profit` | `#10B981` | `#22C55E` | Winning trades, positive P&L curves/bars, Buy markers |
| `--profit-strong` | `#059669` | `#16A34A` | High-contrast positive numbers/text on light bg |
| `--profit-bg` | `#ECFDF5` | `rgba(16, 185, 129, 0.14)` | Green calendar day fill, Win badge fill |
| `--profit-border` | `#A7F3D0` | `rgba(16, 185, 129, 0.32)` | Green day card & Win pill border |
| `--loss` | `#EF4444` | `#F87171` | Losing trades, negative P&L, drawdown, Sell markers |
| `--loss-strong` | `#DC2626` | `#EF4444` | High-contrast negative numbers/text |
| `--loss-bg` | `#FEF2F2` | `rgba(239, 68, 68, 0.14)` | Red calendar day fill, Loss badge fill |
| `--loss-border` | `#FECACA` | `rgba(239, 68, 68, 0.32)` | Red day card & Loss pill border |
| `--warning` | `#F59E0B` | `#FBBF24` | Breach warnings, caution zones, mid Zella Score |
| `--warning-bg` | `#FFFBEB` | `rgba(245, 158, 11, 0.14)` | Amber badge / alert banner |
| `--info` | `#3B82F6` | `#60A5FA` | Open positions, neutral metrics, economic Medium impact |
| `--info-bg` | `#EFF6FF` | `rgba(59, 130, 246, 0.14)` | Info callout / Open pill fill |

**Chart-Specific Palette:**
- Cumulative Equity / Area line: `#5B4AF6` (stroke 2px) with vertical linear gradient fill `rgba(91, 74, 246, 0.18)` → `rgba(91, 74, 246, 0.00)`.
- Profit bars / positive intraday area: `#10B981` (gradient `rgba(16, 185, 129, 0.24)` → `0.00`).
- Loss bars / drawdown area: `#EF4444` (gradient `rgba(239, 68, 68, 0.22)` → `0.00`).
- Breakeven / neutral bars & calendar cells: `#9CA3AF` (bg `#F3F4F6` light / `#1E2433` dark).
- Zella Score Hex Radar polygon: stroke `#5B4AF6` (2px), fill `rgba(91, 74, 246, 0.20)`, grid rings `#E5E7EB` (dark `#262C3D`).
- Zella Score Gauge Arc gradient stops: `0–39` `#EF4444` (Needs Work), `40–59` `#F59E0B` (Developing), `60–74` `#3B82F6` (Consistent), `75–84` `#10B981` (Strong), `85–100` `#5B4AF6`→`#10B981` (Elite).
- Candlestick chart colors (Trade Detail / Replay / Backtesting): Bullish body & wick `#10B981` (or TradingView teal `#089981`), Bearish body & wick `#EF4444` (or `#F23645`), gridlines subtle dashed `rgba(148, 163, 184, 0.14)`.
- Multi-series palette (Cross-tab / Comparison / Mentor overlay up to 5 students): `["#5B4AF6", "#10B981", "#F59E0B", "#3B82F6", "#EC4899"]`.
- Progress Tracker & Yearly Heatmap intensity ramp (5 steps): `0%` `#EBEDF0` (dark `#1D2230`), `1–39%` `#C7D2FE` / `#FEE2E2`, `40–69%` `#A5B4FC`, `70–99%` `#6EE7B7`, `100%` `#10B981`.

*Dark Mode note (verified on `help.tradezella.com/en/articles/8470697`, Oct 2026):* Theme switches between **Light Mode** (Sun icon) and **Dark Mode** (Moon icon) from the profile menu (and optionally a topbar quick toggle).

### 1.2 Typography

| Role | Font Family | Size / Line Height | Weight | Features |
|---|---|---|---|---|
| Display / Page Title | `'Plus Jakarta Sans', 'Inter', sans-serif` | `22–24px / 1.25` | `700` | `-0.02em` tracking |
| Section Heading | `'Plus Jakarta Sans', 'Inter', sans-serif` | `16–18px / 1.35` | `600–700` | `-0.015em` |
| KPI Hero Value | `'Plus Jakarta Sans', 'Inter', sans-serif` | `22–26px / 1.15` | `700` | `tabular-nums lining-nums` |
| Card Title | `'Inter', sans-serif` | `13–14px / 1.4` | `600` | Color `--text-primary` |
| Body / Table Cell | `'Inter', sans-serif` | `13px / 1.45` | `400–500` | `tabular-nums` on numbers |
| Micro Label / Badge / Header | `'Inter', sans-serif` | `11–12px / 1.3` | `500–600` | Uppercase `+0.04em` for table headers |
| Monospace / Prices / DOM / Code | `'JetBrains Mono', monospace` | `12px / 1.4` | `500` | `tabular-nums` |

Rule: **Every financial value, percentage, R-multiple, price, quantity, timestamp, and DOM level MUST use `font-variant-numeric: tabular-nums`.**

### 1.3 Spacing, Radii, Elevation & Borders

- **Grid base:** `4px` (`4, 8, 12, 16, 20, 24, 32`). Card padding: `16px–20px` (`14px–16px` compact KPI cards). Page gutter: `20px–24px`. Gap between cards: `16px`.
- **Border radii:**
  - `--radius-xs`: `4px` (heatmap squares, tiny checkboxes, spark bars)
  - `--radius-sm`: `6px` (inputs, compact pills, table badges)
  - `--radius-md`: `8px` (buttons, dropdown items, calendar cells)
  - `--radius-lg`: `12px` (standard cards, widgets, panels)
  - `--radius-xl`: `16px` (modals, floating Zella AI panel, share card)
  - `--radius-full`: `9999px` (avatars, status pills, toggle switches)
- **Shadows (light mode — crisp, diffused, low contrast; dark mode relies on 1px borders):**
  - `--shadow-xs`: `0 1px 2px rgba(17, 24, 39, 0.04)` (inputs, secondary buttons)
  - `--shadow-sm`: `0 1px 3px rgba(17, 24, 39, 0.06), 0 1px 2px rgba(17, 24, 39, 0.03)` (standard `.tz-card`)
  - `--shadow-md`: `0 4px 12px rgba(17, 24, 39, 0.08)` (hover elevation, floating toolbars)
  - `--shadow-lg`: `0 12px 28px rgba(17, 24, 39, 0.12)` (dropdown menus, popovers, drawers)
  - `--shadow-modal`: `0 20px 50px rgba(15, 23, 42, 0.22)` (centered modals)
- **Transitions:** `150ms cubic-bezier(0.4, 0, 0.2, 1)` for hovers/focus/tabs; `220ms ease` for sidebar collapse and drawers.

### 1.4 Badge, Pill & Execution Marker Styles

| Pill Type | Background | Border | Text Color | Example |
|---|---|---|---|---|
| Win / Profit | `--profit-bg` | `--profit-border` | `--profit-strong` | `WIN`, `+$1,240`, `PASSED` |
| Loss / Mistake | `--loss-bg` | `--loss-border` | `--loss-strong` | `LOSS`, `-$420`, `FOMO`, `BREACHED` |
| Breakeven | `#F3F4F6` (dark `#1E2433`) | `--border` | `--text-muted` | `BE`, `$0.00` |
| Open Position | `--info-bg` | `#BFDBFE` | `#1D4ED8` | `OPEN` |
| Long Side | `rgba(16, 185, 129, 0.12)` | `rgba(16, 185, 129, 0.28)` | `#047857` | `LONG` / `▲ LONG` |
| Short Side | `rgba(239, 68, 68, 0.12)` | `rgba(239, 68, 68, 0.28)` | `#B91C1C` | `SHORT` / `▼ SHORT` |
| Setup / Playbook / Brand | `--brand-soft` | `rgba(91, 74, 246, 0.25)` | `--brand-text` | `ORB`, `Silver Bullet`, `PRO` |
| Warning / Rule Alert | `--warning-bg` | `#FDE68A` | `#B45309` | `WARNING`, `NEAR DLL` |
| Asset Class Tag | `--bg-subtle` | `--border` | `--text-secondary` | `Futures`, `Stocks`, `Options`, `Forex`, `Crypto` |
| Reviewed Check | `--profit-bg` | `--profit-border` | `--profit-strong` | `✓ Reviewed` |

### 1.5 Application Shell Architecture (Dual-Rail Sidebar + Sticky Topbar)

Verified from official Help Center (`13863136-getting-started`, `18316774-how-to-customize-and-reorder-your-sidebar`, updated Nov 2026):

```
┌──────┬─────────────────┬─────────────────────────────────────────────────────────┐
│ Rail │ Sub-Nav (220px) │ Topbar (60px sticky): Title | View | Template | +Add | ◑│
│ 60px │ Collapsible     ├─────────────────────────────────────────────────────────┤
│      │                 │ Filter Bar (48px sticky/inline): Date | Acct | Filters  │
│  TZ  │ + Add Trade     ├─────────────────────────────────────────────────────────┤
│      │                 │                                                         │
│ Home │ ── Tracking ──  │                                                         │
│ Jrnl │  Dashboard      │              Main Page Content Canvas                   │
│ Back │  Daily Journal  │              (`--bg-app`: #F6F7FB)                      │
│ Rply │  Trades         │              Max width flexible, padding 20px-24px      │
│ AI   │  Notebook       │                                                         │
│ Prop │  Reports        │                                                         │
│ Spcs │  Playbooks      │                                                         │
│ Mntr │  Progress Trkr  │                                                         │
│      │ ──────────────  │                                                         │
│ Univ │  Settings       │                                                         │
│ Gear │                 │                                                   [Z]   │
│ User │                 │                                           (Float AI FAB)│
└──────┴─────────────────┴─────────────────────────────────────────────────────────┘
```

- **Primary Icon Rail (`60px`, `--bg-sidebar-rail: #10121A`):**
  - Top: TradeZella logo mark (`32×32`, rounded-md indigo gradient `#5B4AF6`→`#7C3AED` with crisp white `Z` slash mark). Clicking jumps to Home / Start My Day.
  - Primary items (draggable/reorderable via right-click → *Customize sidebar* or Profile → *Customize sidebar*):
    1. **Home** (`Start My Day`)
    2. **Journal / Tracking** (default active group)
    3. **Backtesting** (switches sub-nav to Backtesting's own scoped menu: Sessions, Dashboard, Day View, Trade View, Notebook, Reports, Strategies)
    4. **Trade Replay** (launches full-width Replay 2.0)
    5. **Zella AI & Agents** (Sparkles/Bot icon — full AI Coach + My Agents)
    6. **Prop Firm Sync** (Shield/Trophy icon)
    7. **Spaces** (Users/Community icon)
    8. **Mentor Mode** (Graduation/Coaching icon)
  - Bottom pinned utilities:
    - **Resources / Zella University** (BookOpen icon)
    - **Settings / Accounts** (Settings gear icon)
    - **Collapse Sub-nav toggle** + **User Avatar** (opens profile, theme switch, Customize Sidebar, Subscription/AI credits)
- **Secondary Sub-Navigation Panel (`220px`, `--bg-sidebar: #161822`, collapsible to `0px` on desktop or drawer on mobile):**
  - Pinned top primary CTA button (**doesn't move during reorder**): **`+ Add Trade`** (in Journal context) or **`+ Create Session`** (in Backtesting context), indigo `--brand` fill.
  - Section group label (`11px`, uppercase, `#647084`).
  - Journal/Tracking submenu items: `Dashboard`, `Daily Journal`, `Trades`, `Notebook`, `Reports`, `Playbooks`, `Progress Tracker`.
  - Divider (items may drag across divider; each side must keep ≥1 item per TradeZella Nov 2026 spec).
  - Compact bottom account health snippet: Active accounts count, Sync status dot (emerald pulsing), AI Credits bar (`e.g. 1,140 / 1,500 credits`).
- **Top Header Bar (`60px`, sticky, `--bg-surface`, `1px solid --border` bottom):**
  - **Left:** Mobile menu button (`<=1024px`), current page title + contextual breadcrumb (e.g., `Journal / Dashboard` or `Trades / NQ Dec 18`), optional `Start My Day` quick button pill.
  - **Center/Right Global Controls:**
    - **Date Range Picker** (presets: Today, Yesterday, This Week, Last 7D, Last 30D, This Month, Last Month, QTD, YTD, All Time, Custom range).
    - **Account Selector Dropdown** (Multi-select checkboxes: All Accounts, Apex PA $50K, FTMO $100K Swing, IBKR Personal Margin, TopStep $150K Combine, Crypto Perps Bybit; grouped by Live / Funded / Eval / Archived).
    - **Filters Popover Button** (badge showing active filter count; opens categorized filter panel: Instrument/Asset Class, Side [Long/Short], Status [Win/Loss/BE/Open], Symbol, Playbook/Strategy, Setup, Mistakes, Custom Tags, Trade Rating, Day & Time, Reviewed/Unreviewed, Zella Insights trigger, Include Backtest toggle).
    - **Dashboard View Switcher** (`View: $ Dollars ▾`) with all 7 official modes:
      1. `Dollars ($)` — Default currency display
      2. `Percentage (%)` — Account return / trade ROI %
      3. `R-Multiple (R)` — Normalized to Initial Risk (e.g., `+2.40R`)
      4. `Ticks` — Futures price tick movement
      5. `Pips` — Forex pip movement
      6. `Points` — Futures/index point movement
      7. `Privacy (••••)` — Masks all dollar amounts & balances with `••••` for screen-sharing/streaming
    - **Template Button** (Dashboard only: opens dropdown to switch templates, `Edit` pencil mode, or `Create New Template`).
    - **`+ Add Trade` / Import button** (opens Broker Auto-Sync / CSV Upload / Manual Entry modal).
    - **Theme Toggle** (Sun / Moon icon).
    - **Notifications Bell** (with unread dot — AI tilt alerts, prop drawdown warnings, mentor comments).
    - **Profile Avatar Dropdown** (Account, Settings, Currency selector USD/INR/EUR/GBP, Customize Sidebar, Dark Mode switch, AI Credits usage).
- **Floating Bottom-Right Zella AI Trigger:** `48×48px` circular `--brand` button with Sparkles icon (`box-shadow: 0 8px 24px rgba(91,74,246,0.38)`). Opens contextual slide-over AI chat drawer from any screen; shortcut **`⌘ + Z`** (or `Ctrl + K` command palette).
- **Responsive Breakpoints:**
  - `> 1280px`: Rail (`60px`) + Sub-nav (`220px`) + 5-col KPI row + 3-col / 2-col widget grids.
  - `<= 1280px`: Sub-nav stays toggleable, KPI row wraps to 3–4 cols, wide charts stack gracefully.
  - `<= 1024px`: Sub-nav collapses into overlay drawer; filter bar wraps horizontally with scroll-x chips.
  - `<= 768px`: Rail moves to mobile drawer/bottom nav bar; KPI grid 2-col (1-col `<480px`); tables scroll horizontally with sticky `Symbol` column.

---

## 2. Dashboard Page — Exact Layout & Widgets

Official TradeZella Dashboard splits into **Upper Section** (key performance metrics, **up to 5 widgets visible simultaneously** by default, expandable via template editing) and **Lower Section** (rich visual analytics, calendar, radar, lists). Every widget displays an **`(i)` info tooltip icon** explaining its formula.

### 2.1 Upper Section — KPI Stat Cards

Height `~112px–124px`, 12px radius, subtle 1px border, right-aligned mini graphic/gauge/ratio bar:

1. **Net P&L** — Large hero figure (`+$14,820.50` / `+$14.8K`, respects View Switcher & Currency), trade count badge (`140 trades`), sub-label showing Gross P&L / Commissions or period delta chip (`+12.4% vs prev`). Small icon badge top-right (`Wallet` / `TrendingUp`).
2. **Trade Win %** — Percentage value (`57.1%`) with **semi-circle arc gauge / donut mini-chart** (`--profit` green wins / `--loss` red losses / `#9CA3AF` BE) and 3 pill counts beneath (`80W · 52L · 8BE`).
3. **Profit Factor** — Numeric value (`2.18`) with **circular ring gauge** showing green Gross Profit vs red Gross Loss proportion; sub-label shows exact GP / GL amounts.
4. **Day Win %** — Percentage of profitable trading days (`64.3%`) with mini donut/arc + day counts (`27W · 13L · 2BE`).
5. **Avg Win / Loss Trade** — Ratio (`1.64x`) with **TradeZella's signature horizontal dual-color visual ratio bar** (emerald left segment showing Avg Win `+$528`, coral right segment showing Avg Loss `-$322`, midpoint indicator).
6. **Additional Swappable Upper KPI Widgets (Template Add/Remove):**
   - **Account Balance & P&L** — Initial + Realized Net P&L + mini sparkline.
   - **Current / Max Drawdown** — Peak-to-trough `$` & `%` drop with date occurred.
   - **Average Drawdown** — Mean drawdown across selected range.
   - **Trade Expectancy** — `(Win% × Avg Win) − (Loss% × Avg Loss)` in `$` or `R`.
   - **Recovery Factor** — `Net Profit / |Max Drawdown|`.
   - **Current Day Streak / Current Trade Streak / Combined Streak** — Consecutive win/loss counter badges.

### 2.2 Lower Section — Visual & Analytical Widgets

Arranged in a crisp 12-column responsive CSS grid (default TradeZella Pro layout shown):

#### Row 1 (3-column asymmetric: `4 cols | 4 cols | 4 cols`)
1. **Zella Score Widget (Hexagonal 6-Axis Radar)** — Official TradeZella formula (`help.tradezella.com/en/articles/10305642`, Oct 2025):
   - **6 Axes & Official Weights:**
     | Metric | Weight | Scoring Rule (0–100) |
     |---|---|---|
     | Profit Factor | **25%** | `≥2.6 → 100`, `2.4–2.59 → 90–99`, `2.2–2.39 → 80–89`, `2.0–2.19 → 70–79`, `1.9–1.99 → 60–69`, `1.8–1.89 → 50–59`, `<1.8 → scaled down / 20` |
     | Avg Win/Loss Ratio | **20%** | Same bands as Profit Factor (`≥2.6 → 100` down to `<1.8 → 20`) |
     | Max Drawdown | **20%** | `100 − ((Peak-to-Trough Drop / Max Cumulative P&L before drop) × 100)` (clamped 0–100) |
     | Trade Win % | **15%** | `min(100, (Win% / 60) × 100)` (capped at 100 once ≥60%) |
     | Recovery Factor | **10%** | `≥3.5 → 100`, `3.0–3.49 → 70–89`, `2.5–2.99 → 60–69`, `2.0–2.49 → 50–59`, `1.5–1.99 → 30–49`, `1.0–1.49 → 1–29`, `<1.0 → 0` |
     | Consistency Score | **10%** | `0` if avg profit `<0`, else `max(0, 100 − (StdDev(DailyProfit) / TotalProfit × 100))` |
   - **Visual layout:** Recharts `RadarChart` hexagonal polygon on top (`~210px`), below it a horizontal **gradient score progress bar / arc** with marker pointer and bold **`Your Zella Score: 81.4 / 100`** badge (`Strong`), plus subtle axis breakdown tooltip on hover.
2. **Daily Net Cumulative P&L (Area Chart)** — Smooth/stepped curve across trading dates with dynamic zero-baseline split coloring (emerald above `$0`, coral below `$0` or brand indigo `#5B4AF6` stroke + soft vertical gradient). Interactive tooltip shows date, daily net, cumulative net, trade count.
3. **Net Daily P&L (Bar Chart)** — Vertical rounded-top bars per trading date; green `#10B981` for profit days, red `#EF4444` for loss days, grey for breakeven. Includes toggle inside header to switch to **Daily & Cumulative Combo** overlay.

#### Row 2 (2-column asymmetric: `8 cols | 4 cols`)
4. **Advanced Calendar Widget** (`help.tradezella.com/en/articles/9689020`):
   - **Header:** Month/Year switcher (`‹ December 2026 ›`), `Today` pill, **Monthly Stats Banner** (`Monthly P&L: +$8,420.00`, `20 days traded`, optional Win Rate), metric display toggles (show `$`, `R`, `Trades`, `Win %` inside each cell — user-selectable!).
   - **8-Column Grid:** `Sun | Mon | Tue | Wed | Thu | Fri | Sat | Weekly` (rightmost summary column!).
   - **Day Cell:** Rounded `--radius-md` tile with color fill:
     - Win day: `--profit-bg` (`#ECFDF5`), border `--profit-border`
     - Loss day: `--loss-bg` (`#FEF2F2`), border `--loss-border`
     - Breakeven day: `--bg-subtle`, border `--border`
     - Empty/no-trade day: `--bg-surface`, muted date number
     - Contains: day number top-left, **Notebook note icon** top-right if journaled, bold P&L center, trade count & win % micro-label bottom (e.g., `4 trades · 75%`).
     - **Interaction:** Clicking any traded day opens **Daily Journal** pre-scrolled/filtered to that date (or quick day preview drawer).
   - **Weekly Summary Column (`Week 1`–`Week 5`):** Shows weekly total net P&L (colored emerald/coral), `X days`, mini win/loss tint card.
5. **Recent Trades & Open Positions Widget** — Segmented tab header (`Recent Trades` | `Open Positions (3)`):
   - Compact rows showing Date, Symbol pill + Side dot, Setup tag, and Net P&L (or live unrealized P&L for Open). Clicking a row opens the **Trade Detail Page**. Footer link `View All Trades →`.

#### Row 3 (Optional/Customizable Lower Widgets — visible in default or added via Template Edit)
6. **Progress Tracker Heatmap Widget** — Shows today's daily adherence score ring (`e.g. 83%`), active streak flame badge (`9-day streak`), GitHub-style weekly/monthly rule adherence square heatmap across **Prepare / Trade / Reflect** stages, plus quick `Start My Day →` button.
7. **Trade Time Performance (Scatter / Bar Chart)** — Hourly / 30m bucket profitability (`09:30`, `10:00`, `10:30`, ... `16:00`) showing P&L dots/bars + win % overlay so traders spot golden hours vs midday chop.
8. **Trade Duration Performance** — Horizontal or vertical bar chart bucketed by hold time (`<1m`, `1–5m`, `5–15m`, `15–30m`, `30–60m`, `1–2h`, `2–4h`, `Intraday 4h+`, `Multi-day`).
9. **Account Balance Curve** — Area line plotting `Initial Balance + Cumulative Closed P&L`.
10. **Drawdown Curve** — Inverted red area chart below `0` showing daily net P&L drawdown (explicitly non-intraday per TradeZella doc) in `$` or `%`, highlighting max drawdown trough annotation.
11. **Challenge Widget** — Prop Firm target progress mini-card (profit target %, DLL remaining, max DD buffer).
12. **Yearly Calendar Heatmap** — 12-month × day compact heatmap grid of entire year's P&L intensity with hover tooltips.
13. **Win % – Avg Win – Avg Loss Evolution** — Combined line/bar chart tracking how metrics evolve across the period.
14. **Report Widget** — User-configurable mini report displaying up to 3 chosen metrics by selected dimension (e.g., Playbook or Symbol).

### 2.3 Template Edit Mode (`Template` Button)

Exact TradeZella workflow (`help.tradezella.com/en/articles/9718410`):
- Clicking **`Template`** in topbar opens popover: saved template list (`Default Pro`, `Prop Firm Focus`, `Execution & Risk`, etc.), **`Edit` (pencil icon)**, **`+ Create New Template`**.
- In **Edit Mode**: subtle dashed indigo border wraps upper & lower grids; banner appears (`Editing "Default Pro" — Add, remove, or reorder widgets`); each widget shows drag-handle (`GripVertical`), size toggle (`SM / MD / LG / FULL`), and remove (`×`) button.
- Bottom/side **Widget Catalog Drawer** lists all available widgets grouped into *Upper KPIs* (max 5 active cap note or overflow warning) and *Lower Analytics*.
- Clicking **`Save / Done`** persists template to state store; **`Cancel`** discards changes.

---

## 3. Page-by-Page Layout & Interactive Workflows

### 3.1 Start My Day / Home
- **Role:** Morning command center & daily discipline loop integrating `Progress Tracker` + `Zella AI` (`help.tradezella.com/en/articles/10352042`, `11201153`).
- **Layout:** Clean 3-stage top stepper (**`1. Prepare` → `2. Trade` → `3. Reflect`**) + greeting header (`Good morning — Tue, Dec 22, 2026`), current streak flame, quick stats strip (Yesterday P&L, MTD P&L, Zella Score, Open Risk / Active Prop Accounts).
- **2-Column Body (`7 cols | 5 cols`):**
  - **Left:**
    - **Pre-Market Game Plan Card** (rich textarea/markdown with template picker: *If/Then Game Plan*, *Intraday Check-In*, *Key Levels*, plus **`Draft with Zella AI`** button pulling recent performance & open setups).
    - **Market Sentiment Briefing Card** (Bullish / Bearish / Neutral bias selector chips per traded ticker e.g. `NQ`, `ES`, `NVDA`, `EURUSD` + AI-generated concise market briefing).
    - **Stage-Based Daily Checklists** grouped into **Prepare** (e.g., *Start day by 9:00 AM*, *Check economic calendar*, *Define A+ levels*), **Trade** (*Follow max 3 trades/day*, *Respect daily loss limit*, *No revenge trading*), and **Reflect** (*Tag mistakes*, *EOD journal review*). Interactive checkboxes immediately update daily adherence `%` and `Finish My Day` button locks today into the streak heatmap.
  - **Right:**
    - **Today's Economic Calendar** (time, currency flag, High/Medium/Low impact pill, event title, Forecast / Previous / Actual — high impact highlighted coral).
    - **Quick Mood Check-In** (5-state selector: Very Negative → Very Positive).
    - **Active Prop Firm Guardrail Card** (quick DLL/Max DD proximity alert).

### 3.2 Daily Journal (`Day` View)
- Verified on `help.tradezella.com/en/articles/5829446` (Oct 2026).
- **Layout:** `Main Feed (8.5–9 cols)` + `Sticky Right Sidebar (3–3.5 cols)`.
- **Right Sidebar:** Compact **Mini Calendar** (green/red/grey day dots; hover previews P&L & trade count; click jumps straight to that day's card) + quick monthly win/loss summary card + `Start My Day` date jump CTA.
- **Date-Grouped Daily Cards (Vertical Scroll Feed, newest first):**
  - **Collapsed Card Header:** Date (`Fri, Dec 18, 2026`), net P&L badge (`+$1,840.50` emerald / `-$620.00` coral), trade count, win/loss/BE pill, quick action icon row:
    - Mood check-in (`+` or mood emoji)
    - **Zella Insights** sparkle badge (opens Daily Insights popup: e.g., *"6 trades today vs 2 avg on green days"*)
    - **Review with Zella AI** (triggers Session Review agent summary)
    - **Replay Day** (launches Trade Replay 2.0 with all trades from that day)
    - **`+ Add note` / `View note`** toggle
    - **`Mark Reviewed`** toggle pill
    - Expand/Collapse chevron
  - **Expanded Card Body:**
    - **Left mini chart (`4 cols`):** **Intraday Cumulative Net P&L Area Chart** (hover points highlight corresponding trade, emerald/coral fill).
    - **Right Day Stats Grid (`8 cols`):** 8 compact cells (`Total Trades`, `Win Rate`, `Winners / Losers`, `Volume`, `Profit Factor`, `Commissions`, `Gross P&L`, `Net P&L`).
    - **Collapsible Trades Sub-Table:** Columns `Open Time`, `Ticker`, `Side`, `Instrument`, `Net P&L`, `Net ROI`, `Realized R`, `Strategy`, `Tags` — clicking any row opens **Trade Detail Page**.
    - **Inline Daily Note Editor:** Synced live with Notebook's *Daily Notes* folder; auto-saves edits.

### 3.3 Trades Log Table (`All` View)
- Verified on `help.tradezella.com/en/articles/7143872` & `6387251` (Nov 2026).
- **Top 4 Toggleable KPI Widgets** (with **`Hide stats` / `Show stats`** toggle button next to columns icon): `Net Cumulative P&L`, `Profit Factor`, `Trade Win %`, `Avg Win/Loss per Trade`.
- **Table Toolbar:** Search ticker/notes/tags input, active filter chips, View mode switcher inheritance (`$/%/R/Ticks/Pips/Points/Privacy`), **`Columns`** popover (checklist with search + `Select All` + `Select Default` + `Update`), **`Export CSV`** button, **Bulk Actions floating bar** (appears when ≥1 checkbox checked):
  - `Mark Reviewed / Unreviewed`, `Add Tag`, `Add to Strategy`, `Transfer Account`, `Merge / Split`, `Export Selected CSV`, `Delete Trades`.
- **Default 10 Columns (sortable ascending/descending, plus optional sparkline/Asset/Side/Mistake/R-Multiple/MAE/MFE/Playbook):**
  1. Checkbox
  2. `Open Date`
  3. `Symbol` (with mini ticker badge + Asset Class tag + inline `LONG`/`SHORT` pill)
  4. `Status` (`WIN` / `LOSS` / `BE` / `OPEN` pill)
  5. `Close Date`
  6. `Volume` (contracts/shares)
  7. `Net P&L` (tabular bold emerald/coral)
  8. `Net ROI` (`%` or `R`)
  9. `Mini Trend Sparkline` (optional toggleable inline P&L trajectory)
  10. `Setup / Mistake Pills` (indigo setup tags, coral mistake tags)
  11. `Zella Insights` (count icon badge)
  12. `Zella Scale` (tiny horizontal execution efficiency bar)
  13. `Reviewed` (check toggle)
- **Pagination / density:** Compact `44px` rows, sticky header, hover row tint `--bg-subtle`, clicking row navigates directly to **Trade Detail Page**.

### 3.4 Trade Detail Page
- Verified on `help.tradezella.com/en/articles/5860216` (Oct 2026).
- **3-Column Analytical Workspace:**
  1. **Left Collapsible Daily Trades Sidebar (`230px`, hamburger collapse):** Date dropdown switcher, day performance mini-summary (`Net P&L`, `Trades`, `Win Rate`, `PF`), scrollable list of every trade from that session for instant one-click switching without leaving the page.
  2. **Middle Trade Tab Sidebar (`300px`, 4 tabs):**
     - **`Stats`:** Hero `Net P&L` + gear icon (`Customize Info`), editable `Stop Loss`, `Profit Target`, `Initial Risk ($)`, `Planned R`, `Realized R`, `Gross P&L`, `Commissions & Fees`, `Volume`, `Avg Entry / Avg Exit`, `Duration`, `Ticks / Pips / Points`, **MAE / MFE & Best Exit** readouts, **Zella Scale horizontal bar** (visualizing Potential Loss ↔ Entry ↔ Exit ↔ Potential Max Profit so traders see money left on table), **Trade Rating (1–5 stars)**, **Emotion picker**, **Setup / Playbook selector**, **Mistake tags** (red removable chips + `+`), **Custom Tag Categories** (Sleep, Timeframe, Market Regime, etc.).
     - **`Playbook`:** Link strategy & interactively check off each Entry/Exit/Risk rule followed → live adherence score `%`.
     - **`Executions`:** Chronological Buy/Sell fill table (timestamp, action badge, qty, price, fee) with `+ Add Execution` / edit.
     - **`Attachments`:** Drag-and-drop screenshot gallery with lightbox zoom preview.
  3. **Right Main Canvas (Fluid):**
     - **Top Action Bar:** Back link, Symbol + Side + Date header, **`Mark as Reviewed`** toggle button, **`Zella Insights (n)`** pill opening drawer/panel, **`Replay`** button (links straight to Trade Replay 2.0 loaded with this trade!), **`Share`** button (opens styled PNG/card preview modal with privacy toggle & copy link).
     - **Chart Card (`~400px`):** `lightweight-charts` v4 candlestick chart with volume histogram, **Entry (`▲` green) & Exit (`▼` red) arrow markers** (toggleable exact price level vs candle top), timeframe pills (`1m`, `5m`, `15m`, `1h`), indicators quick toggle (EMA 20/50, VWAP), chart settings gear (**Show ETH pre-market**, **Smooth candles**, **Economic events filter**, **Delete trade**). Includes **`Options Chart`** tab when `assetClass === 'Options'`.
     - **Lower Split (`6 cols | 6 cols`):**
       - **Running P&L Curve** (trade intraday P&L excursion area chart marking entry, MAE trough, MFE peak, Best Exit marker, actual exit).
       - **Notes Panel** with segmented toggle: **`Trade Note`** (specific to this trade) | **`Daily Journal`** (synced across entire trading day & Notebook). Includes template picker + auto-save indicator.
     - **Zella Insights & Best Exit Panel:** Card listing rule-based/AI behavioral insights (e.g., *"Clean entry — never dipped red"*, *"Spent 72% of duration negative"*, *"Left $340 on table vs Best Exit"*, *"Revenge entry 35s after prior loss"*).

### 3.5 Notebook (3-Pane Notion-Like Workspace)
- Verified on `help.tradezella.com` Notebook collection (`6191674`, updated Aug 2026).
- **3-Pane Split Layout:**
  1. **Folders Sidebar (`220px`):** Default folders (`All Notes`, `Daily Notes`, `Pre-Market Plans`, `Trade Reviews`, `Sessions`, `Mistakes`, `Weekly Recaps`) + `+ New Folder` + custom folders. Each folder has a `...` menu (`Set Default Template`, `Rename`, `Delete`). Note counts pill on right.
  2. **Note List Pane (`270px`):** Search bar, filter by tag/pinned, `+ New Note` primary CTA, scrollable note cards showing pinned star icon, title, 2-line preview, updated date, linked trade badges (`NQ`, `NVDA`), and tag chips.
  3. **Rich Block / Markdown Editor (Fluid):**
     - Header toolbar: editable title, **Template Picker dropdown** (e.g. *Daily Pre-Market Plan*, *Post-Trade Review*, *Weekly Audit*, *Mistake Breakdown*, *ICT Session Prep*), **Link Trades** picker modal (attaches clickable trade pills below header showing P&L), tags input, **Font size** toggle (`S / M / L`), **Version History** drawer, **Export PDF / Print**, **Share**, Pin/Delete, subtle `Auto-saved` status indicator.
     - Formatting toolbar: H1/H2/H3, Bold, Italic, Strike, Bullet/Numbered list, Checklist (`- [ ]`), Quote, Code block, Divider, Image embed, Edit / Split / Preview Markdown toggle.

### 3.6 Reports (50+ / 300+ Drill-Down Analytics)
- Verified on `help.tradezella.com/en/articles/11391581`, `11391905`, `6509413`, `14072699`.
- **Layout:** Secondary horizontal category tab bar (or left report sub-sidebar) + right analytical workspace containing the **4 canonical TradeZella report blocks** in every category:
  1. **Performance Summary Strip** (Best Performing, Worst Performing, Most Active, Best Win Rate callout cards).
  2. **Customizable Multi-Metric Chart** (plot up to **3 metrics side-by-side**, toggle Bar / Line / Composed chart — e.g., `Net P&L` + `Win %` + `Trade Count`).
  3. **Sortable Detailed Summary Table** (columns: Category, Net P&L, Trades, Win %, W/L/BE, Profit Factor, Expectancy, Avg Win, Avg Loss, Avg Hold Time, Avg Realized R, Max DD, Volume, Long/Short split).
  4. **Cross-Analysis Matrix (Cross-Tab Comparison)** — Pick **Row Dimension × Column Dimension** (e.g., *Day of Week × Setup*, *Hour of Day × Symbol*, *Position Size × Playbook*, *Mistake × Emotion*) rendering a color-intensity heatmap grid with exact Net P&L / Win % / Trade count per cell!
- **Report Categories & Sub-Reports:**
  - `Overview` (Executive summary, Monthly/Weekly performance digest, Equity & Drawdown)
  - `Date & Time` (`Day of Week`, `Hour of Day / Entry Time`, `Month`, `Trade Duration / Hold Time`, `Session` [Asia/London/NY Open/NY Midday/NY Close])
  - `Price & Quantity` (`Volume`, `Price Range`, `Position Size`)
  - `Risk` (`R-Multiple Buckets`, `MAE / MFE Scatter`, `Drawdown`, `Initial Risk`)
  - `Wins vs Losses` (Side-by-side comparative metrics table & butterfly bar chart: Avg P&L, Hold Time, Volume, R, MAE/MFE, Commissions, Streaks, Best/Worst Day)
  - `Instruments & Symbols` (`Symbols` [Top 10 / Bottom 10 filter], `Asset Class`, `Side` [Long vs Short])
  - `Setups & Playbooks` (By Playbook & Setup rule adherence correlation)
  - `Mistakes` (Dollar cost of each mistake tag ranked by drag on equity curve!)
  - `Custom Tags` (User-defined categories: Sleep, Emotion, Rating, Market Condition)
  - `Options Expiration` (Expiry DTE / Call vs Put breakdown — shows options stats)
  - `Compare` (Side-by-side account, strategy, or date-period comparator).

### 3.7 Playbooks / Strategies
- Verified on `help.tradezella.com/en/articles/6986848` & `9737204` (Jan 2026).
- **Main Grid View:** Header (`My Strategies`, `Shared Playbooks` gallery tab, `+ Create Strategy` button). Cards grid (2–3 cols):
  - Strategy Emoji + Name + Asset Class pills (`Futures`, `Stocks`).
  - Hero Net P&L + **Mini Equity Curve Sparkline**.
  - 4 mini-stats: `Win %`, `Profit Factor`, `Trades` (+ `Missed Trades` count pill), `Target R:R`.
  - Rule Adherence avg bar + `Shared` badge if public.
- **Playbook Detail View (5 Tabs):**
  1. `Overview` — KPI row, Strategy Equity Curve, Long vs Short split, Best/Worst Symbol, **Backtest vs Live comparison card** (key TradeZella differentiator!).
  2. `Rules` — Interactive rule groups (**Market Conditions**, **Entry Rules**, **Exit Rules**, **Risk Rules**, plus custom groups). Each rule displays individual **win rate & P&L when followed vs skipped**. `+ Add Rule Group`, `+ Add Rule`, `⋮` edit/delete menu.
  3. `Executed Trades` — Filtered Trade Log linked to this playbook.
  4. `Missed Trades` — Dedicated missed-setup log (kept *separate* from Dashboard/Calendar/Reports P&L per official doc!) with `+ Log Missed Trade` modal tracking hypothetical R:R & reason missed.
  5. `Analytics` — Hourly/Day/Symbol breakdown scoped strictly to this playbook.
- **Create / Edit Playbook Modal:** Name, Emoji, Color swatch, Description, Target R:R, Asset classes, dynamic Rule Group builder (drag/reorder rules).

### 3.8 Trade Replay (Replay 2.0)
- Verified on `help.tradezella.com/en/articles/7898284` (Nov 23, 2026).
- **Layout:** Full-viewport studio canvas (dark-chart crisp workspace or theme-respecting) — minimal topbar (`Back`, Trade/Day multi-trade selector, **`Dual-Chart Toggle`**, **`Settings`** [arrows, orders, economic events], **`Fullscreen`**).
- **Left/Center Main Stage (`~72%` width):**
  - **Candlestick + Volume Chart** (`lightweight-charts` v4) revealing bars progressively up to `currentTickIndex`! Plots **Buy (`▲` emerald)** and **Sell (`▼` coral)** execution markers + horizontal dashed avg entry line + SL/TP markers.
  - **Floating Live Position & P&L HUD** overlaid top-left on chart (Position qty/side, Avg Entry, Current Price, **Live Floating Unrealized P&L**, Realized P&L, Current R, MAE/MFE watermark).
  - **Bottom Playback Control Bar:**
    - `Step Back` (`⏪`), **`Play / Pause`** (indigo round button, `Space`), `Step Forward` (`⏩`)
    - **Speed selector:** `0.5x | 1x | 2x | 5x | 10x`
    - **Interval selector:** `1s | 2s | 10s | 30s | 1m | 5m`
    - **Timeline Scrubber Slider** with **green (entry) and red (exit) tick markers** pinned directly along the scrub track so users can jump straight to fills!
    - Replay clock timestamp (`09:34:18 EST`) + Jump-to-Entry / Jump-to-Exit buttons.
- **Right Docked Panel (`~28%` width, tabbed):**
  - `Trade` / `Day` (live stats, progress, Executions jump list — click any fill to seek immediately)
  - `DOM / Tape` (*Note: Temporarily removed in real TradeZella Replay 2.0 revamp and flagged as planned to return; included in our target Pro spec as simulated Level II Order Book depth ladder with bid/ask size bars + live scrolling Time & Sales tape!*)
  - `AI Insights` (live contextual commentary syncing as executions fire — e.g., entry slippage, MAE heat, exit efficiency)
  - `Tag & Notes` (quick Mistake / Setup pills, rating stars, and replay journal notes).

### 3.9 Backtesting Studio
- Verified on `help.tradezella.com/en/articles/8800482`, `10502927`, `10396341`, `16140728`.
- **Dual Mode:** Dedicated **Backtesting sub-navigation** inside workspace (`Sessions`, `Dashboard`, `Day View`, `Trade View`, `Notebook`, `Reports`, `Strategies`, `Economic Calendar`) — keeping simulated backtest trades **100% isolated** from live journal P&L!
- **Studio Workspace Layout (Active Session):**
  - **Top Chart Toolbar:** Session selector, Symbol switcher (`NQ`, `ES`, `EURUSD`, `NVDA`, `BTCUSD`, `NIFTY`, etc.), Timeframe pills (`1m | 5m | 15m | 1h | 4h | 1D`), **`Indicators` modal/popover** (`EMA 20/50/200`, `SMA`, `VWAP`, `Bollinger Bands`, `RSI`, plus TradeZella custom `ICT Fair Value Gap (FVG)`, `Order Blocks`, `Sessions`, `Key Levels`, `HTF Bias`, `PO3`), Bar Replay speed/Go-To Date controls, Save/Reset Session, Balance readout.
  - **Far-Left Vertical Drawing Tool Rail (`44px`):** Cursor/Crosshair, Trendline, Ray, Horizontal Line, Fibonacci Retracement, **Long Position Sizing Tool**, **Short Position Sizing Tool** (displays R:R box visually!), Rectangle/Zone, Brush, Text, Magnet toggle, Clear Drawings.
  - **Center Chart Stage:** Multi-timeframe TradingView-style `lightweight-charts` candlestick chart + volume + active indicator overlays + interactive drawing canvas layer.
  - **Right Simulated Order Ticket (`260px`, collapsible):** Market / Limit / Stop tabs, Buy (Long) / Sell (Short) toggle, Lot/Qty input + `% Risk` auto-size calculator, Entry / Stop Loss / Take Profit inputs, live **`R:R Ratio`** badge (`1:2.5`) & `$ Risk` vs `$ Reward` readout, `Place Order` button, Open Simulated Positions list with live floating P&L & `Close` button.
  - **Bottom Playback Bar:** `Step Back`, `Play/Pause`, `Step Forward`, Speed (`1x–10x`), bar progress scrubber, current simulated date/time.
- **Sessions Manager & Automated AI Backtest View:** Cards/table of saved sessions (`NQ 5m ORB`, `EURUSD 15m Silver Bullet`, `NVDA 5m VWAP`) with symbol, strategy, balance, net P&L, win %, PF, `Resume`, `Session Results` (displays **Zella's Verdict** one-line assessment, **Equity / Monthly P&L toggle** curve, and **Zella AI Analysis** cards: Edge Assessment, Direction Comparison, Temporal Patterns, Risk Assessment, One Actionable Suggestion).

### 3.10 Prop Firm Sync
- Verified on `tradezella.com/prop-firm-sync` & `help.tradezella.com/en/articles/14499729` (Nov 2026).
- **Top Summary Hero KPIs:** `Total Spent (Evals + Resets + Activation)`, `Total Payouts Earned`, `Net Prop Firm P&L`, `Overall ROI %`, `Active Funded / Evals`, `Best Performing Firm` highlight card (`e.g. Apex Trader Funding`).
- **3 Primary Tabs:** `Dashboard` | `Accounts` | `Transactions` (+ optional `Simulator` beta tab).
- **Prop Firm Account Cards Grid (FTMO, TopStep, Apex, MyFundedFutures, FundedNext):**
  - Firm badge, Program name (`$50K PA`, `$100K Swing`), Phase pill (`Evaluation`, `Phase 1`, `Phase 2`, `Combine`, `Funded`, `Warning`, `Breached`).
  - Current Balance & Start/Linked Account link.
  - **Color-coded Rule Meters:**
    - **Profit Target Progress Bar** (`$2,460 / $3,000` — `82%`)
    - **Daily Loss Limit Meter** (`$310 / $1,100 used` — turns amber `>65%`, coral `>85%`)
    - **Max Trailing / Static Drawdown Meter** (`$1,260 / $2,500 remaining`) with `Trailing` or `Static` badge
    - **Consistency Rule %** (`Best day = 31% of profit / 40% max rule`)
    - **Min Trading Days** (`6 / 7 days completed`)
  - **Breach Warnings Banner** if close to limit + Failure Reason tags (`Daily Loss Limit`, `Revenge Trading`, `News Blowup`, `Consistency Violation`).
  - **Payout Tracker Drawer / Button:** Log payout (amount, date, method: Wise/WorkMarket/Bank) & view payout history.
- **Transactions Tab:** Ledger table of every eval fee, reset, activation, and payout (simulated Plaid auto-detected badge + manual `+ Add Transaction`).
- **Pass-Rate Forecast / Challenge Simulator Card:** Inputs strategy metrics (Win %, Avg R, Avg Trades/Day, Risk %) → outputs simulated **Pass Probability %** ring and breakdown of **Why Runs Fail** (Daily Loss Limit %, Max DD %, Consistency Rule %).

### 3.11 Zella AI & Agents
- Verified on `help.tradezella.com/en/articles/11201153` (Dec 14, 2026) & `tradezella.com/blog/zella-ai-your-ai-trading-partner`.
- **Two Views (Segmented Tabs or Sub-views):** `AI Coach Chat` | `My Agents` *(+ accessible anywhere via floating `⌘+Z` drawer)*.
- **AI Coach Chat Layout:**
  - **Left Rail (`240px`):** `+ New Chat`, Conversation history, **AI Memory Panel** ("What Zella remembers about you" — style, goals, recurring leaks), **Credits Usage Meter** (`1,140 / 1,500 credits`, resets 1st of month).
  - **Center Conversational Stream:** Empty state greeting with **6 clickable Suggested Prompts** grounded in live data:
    - *"What is my worst time of day and day of week?"*
    - *"Which setup makes me the most money?"*
    - *"How much are mistakes costing me this month?"*
    - *"Analyze my revenge trading and tilt patterns"*
    - *"Give me a weekly performance digest"*
    - *"Am I on track to pass my prop firm evaluations?"*
  - **Data-Grounded AI Response Card Format:** Narrative answer computed **live from the user's filtered trade dataset**, inline **KPI Evidence Chips** (`Win %`, `Net P&L`, `Expectancy`, `Sample Size`), structured bulleted leak breakdown, and **Actionable Next Step** pills (e.g., *Add rule to Progress Tracker*, *Open Trades Filtered*).
  - Bottom sticky composer input (`Ask anything about your trades...`, `⌘+Z` shortcut hint, context badge showing current account/date range).
- **My Agents View:**
  - *Note on real 2026 product:* TradeZella currently ships 3 named agents (**Trade Auto-Tagger**, **Session Review**, **Market Sentiment Briefing**) with more coming. Our target Pro spec renders **4 configurable AI Agent cards**:
    1. **Habit Agent** (Discipline / Tilt & Revenge detector — monitors consecutive losses, rapid re-entries, overtrading vs green-day average).
    2. **Risk Management Agent** (Guardrails — flags oversizing, stop-loss violations, DLL proximity, prop consistency rule drift).
    3. **Sentiment Agent** (Market Sentiment Briefing — primes Start My Day with bias per symbol and high-impact news alerts).
    4. **Custom Agent Builder** (`+ Create Agent`: Name, Category, Trigger condition dropdown e.g. `> 2 losses in a row`, Threshold, Action message/alert, Active toggle).
  - Each agent card shows: Category pill, Active/Paused toggle switch, Trigger Rule summary, `Triggers Count`, `Last Triggered` timestamp, expandable **Recent Alerts feed**, and `Configure` button.

### 3.12 Spaces & Mentor Mode
- Verified on `help.tradezella.com/en/articles/15490894` (Nov 2026) & `tradezella.com/mentor-mode`.
- **Spaces (Community Rooms):**
  - Left room switcher (`Prop Firm Funded Lounge`, `ICT & Futures Orderflow`, `Options Scalp Lab`, `+ Create Space`).
  - Room tabs matching official TradeZella spec: **`Feed`**, **`Chat`**, **`Request Review`**, **`Leaderboard`**, **`Resources`**, **`About`** (plus `Classroom` Beta badge).
  - **Feed:** Composer (`Thought` | `Trade Idea` | `Trade Review` + attach trade card). Shared trade cards show Symbol, Side pill, Net P&L or R-multiple (privacy-safe option), mini equity/price badge, commentary, emoji reactions (`🔥`, `🎯`, `👍`, `💡`), and nested comment thread.
  - **Leaderboard:** Toggle **`Performance`** (`Net P&L`, `Win %`, `Trades`, **Traced Record** verified badge for auto-synced live accounts) vs **`Engagement`** (`Zella Points` from posts, comments, active days).
- **Mentor Mode:**
  - **Master Mentor Dashboard:** Header with `Invite Student / Share Link` button (generates copyable invite URL). Multi-student comparison chart overlaying **up to 5 students' normalized P&L curves** simultaneously with color legend.
  - **Student Roster Table:** Student avatar, shared accounts, Net P&L, Win %, PF, Rule Adherence, Unreviewed Requests count, `View Account ("Play")` & `Review Queue` actions.
  - **Mentor Feedback Review Queue:** List of submitted trades/days awaiting feedback; side-by-side trade stats + comment box that posts feedback straight into the student's journal.
  - **Shareable Trade Link Generator Modal:** Preview card (`TradeZella Verified Trade Card` with Privacy Mode toggle hiding dollar amounts and showing `%` / `R` only) + copy share link button.

### 3.13 Broker Auto-Sync & Import Modal
- Verified on `help.tradezella.com/en/articles/10055421` (Sep 2026).
- **3-Tab Modal (`max-width: 820px`, `--radius-xl`):**
  1. **`Auto-Sync Brokers`** — Searchable directory with category chips (`All`, `Futures`, `Stocks/Options`, `Forex/CFD`, `Crypto`, `India`). Real 2026 auto-sync list includes **Interactive Brokers (IBKR)**, **Tradovate**, **NinjaTrader**, **MetaTrader 4/5**, **Charles Schwab (ThinkorSwim)**, **Robinhood**, **Webull**, **TradeStation**, **cTrader**, **DXtrade**, **TradeLocker**, **Bybit**, **TopstepX**, **Coinbase**, **OANDA**, **Alpaca**; Prop Firm & India CSV-supported/popular entries included: **FTMO**, **Apex**, **MyFundedFutures**, **FundedNext**, **TradingView**, **Zerodha** *(listed "Coming Soon..." for official direct sync on TradeZella)*, **Upstox**, **Angel One**, **Dhan**. Clicking a broker opens account setup step (Sync credentials simulation vs File Upload guidance + Integration Guide tip).
  2. **`CSV Upload`** — Drag-and-drop dropzone (`.csv`), broker template auto-detection badge (`Generic / IBKR / Tradovate / NinjaTrader / MT4-MT5 / Webull / Robinhood / Zerodha`), interactive **Column Mapper** (preview first 5 rows, map CSV columns to `Symbol`, `Side`, `Open Time`, `Close Time`, `Quantity`, `Entry Price`, `Exit Price`, `Commission`, `Fees`), validation summary, `Import Trades` button (with Undo Import support).
  3. **`Manual Entry`** — Clean 2-column form: Account, Symbol, Asset Class, Side (`Long`/`Short`), Open/Close datetime, Qty, Entry Price, Exit Price, Stop Loss, Profit Target, Commissions/Fees, Setup/Playbook, Mistake tags, Notes. Live computed preview strip (`Gross P&L`, `Net P&L`, `Planned/Realized R`, `Status`).

### 3.14 Settings
- Verified on `help.tradezella.com/en/articles/8164984` & `6954498` (Oct 2026) & `18316774` (Nov 2026).
- **Layout:** Left vertical settings sub-nav (`Trading Accounts`, `Trade Settings`, `Tags & Categories`, `Appearance & Sidebar`, `Currency & Locale`, `Subscription & AI`) + right form panels with sticky Save footer.
- **Sections:**
  1. **Trading Accounts:** List of all active & archived accounts (broker badge, type pill `Live/Funded/Eval/Demo/Backtest`, initial balance, current balance, color swatch, sync indicator, `Edit`, `Archive/Restore`, `+ Add Account`).
  2. **Trade Settings:**
     - **Default Commissions & Fees** (per contract / per share / flat fee per trade).
     - **Breakeven Offset** (`$` or `%` segmented toggle, `From` and `To` bounds — e.g. `-$37.50` to `+$0.00` marks tiny scratch losses as grey `BE` on Calendar & Dashboard!).
     - **Auto-Close Expired Options** toggle (`$0` close on expiry).
     - **Default Dashboard View** (`Dollars`, `Percentage`, `R-Multiple`, `Ticks`, `Pips`, `Points`).
  3. **Currency & Display:** Base Currency switcher (**`USD $`**, **`INR ₹`**, **`EUR €`**, **`GBP £`**) with live conversion preview, **Privacy Mode** master toggle (masks balances/P&L globally).
  4. **Custom Tag Categories:** CRUD manager for categories (e.g., *Entry Timeframe*, *Market Condition*, *Sleep Quality*, *Mental State*, *Mistakes*) with color-coded tag pills.
  5. **Appearance & Sidebar Customization:** Light / Dark Mode card selector; interactive **Reorder Sidebar** list (up/down or drag handles matching TradeZella's Nov 2026 feature; `Add Trade` pinned; `Reset Default Order`).
  6. **Subscription & AI Credits:** Current plan badge (`Pro`), monthly AI credit usage bar, billing toggle indicator, active accounts quota (`5 / 50`).

---

## 4. Key Micro-Interactions & UX Polish Checklist

- **Global Shortcuts:** `⌘/Ctrl + K` command palette, `⌘/Ctrl + Z` open Zella AI drawer, `Space` play/pause in Replay & Backtesting, `← / →` step bar, `Esc` close modals/drawers.
- **Tooltips & Definitions:** Every dashboard KPI card and report column header includes `(i)` hover tooltip with exact plain-English formula.
- **Cross-Page Deep Linking:**
  - Dashboard Calendar day cell → Daily Journal scrolled to that date
  - Recent Trades / Daily Journal row / Spaces trade card → Trade Detail Page
  - Trade Detail `Replay` button → Trade Replay 2.0 preloaded with that trade
  - Daily Journal `Replay Day` → Trade Replay 2.0 multi-trade session
  - Trade Detail `Daily Journal` tab ↔ Daily Journal note ↔ Notebook `Daily Notes` folder (single source of truth!)
  - Start My Day checklists → Progress Tracker heatmap widget
  - Backtesting sessions → completely scoped separate stats (never pollute live P&L unless explicitly toggled).
- **Zero-Broken States:** Empty filter states show friendly icon + `Reset Filters` CTA; loading transitions use subtle `--bg-subtle` pulse skeletons; toasts appear top-right or bottom-center confirming saves, imports, exports, and bulk actions.
