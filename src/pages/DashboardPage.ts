/* ==========================================================================
   TradeZella Pro — Flagship Analytics Dashboard Page
   Supports Template Switcher, Edit Mode, 8 KPI Widgets, 13 Lower Analytics
   Widgets, Interactive Calendar, Zella Score Radar, and all 7 View Modes.
   ========================================================================== */

import {
  renderAreaChart,
  renderAvgWinLossBar,
  renderBarChart,
  renderComboBarAreaChart,
  renderHorizontalBarChart,
  renderMiniSparkline,
  renderProgressHeatmap,
  renderScatterChart,
  renderWinRateGauge,
  renderYearlyHeatmap,
  renderZellaRadar,
  type ChartHandle,
} from '../lib/charts';
import { clsx, h, mountModal, setHtml, toast } from '../lib/dom';
import { icon } from '../lib/icons';
import {
  formatDisplayMetric,
  getAccountById,
  getActiveAccountInitialBalance,
  getFilteredTrades,
  getPlaybookById,
  getState,
  openImportModal,
  setRoute,
  updateFilters,
  updateState,
} from '../lib/store';
import type {
  AppState,
  CalendarDayCell,
  DailyAggregate,
  DashboardMetrics,
  DashboardTemplate,
  DashboardViewMode,
  DashboardWidgetConfig,
  DashboardWidgetType,
  Trade,
  WidgetSize,
} from '../types/trading';
import {
  buildCalendarMonth,
  buildProgressTracker,
  buildYearlyCalendar,
  computeDashboardMetrics,
  computeReportBreakdown,
  groupByDate,
  resolveDateBounds,
} from '../utils/analytics';
import {
  formatCurrency,
  formatDate,
  formatDuration,
  formatPercent,
  formatPips,
  formatPoints,
  formatProfitFactor,
  formatR,
  formatTicks,
  toDateKey,
} from '../utils/formatters';

/* ---------------------- Module-Level Local UI State ----------------------- */

const NY_HOUR_MIN_FMT = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  hour: 'numeric',
  minute: 'numeric',
  hour12: false,
});

function getNYHourMinute(dt: Date): { hour: number; minute: number } {
  const parts = NY_HOUR_MIN_FMT.formatToParts(dt);
  const rawHour = Number(parts.find((p) => p.type === 'hour')?.value ?? '0');
  const rawMinute = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
  return {
    hour: Number.isFinite(rawHour) ? rawHour % 24 : 0,
    minute: Number.isFinite(rawMinute) ? rawMinute % 60 : 0,
  };
}

function getReferenceDateKey(trades: Trade[]): string {
  const today = toDateKey(new Date().toISOString());
  let latest = today;
  for (const t of trades) {
    const dk = toDateKey(t.closeTime || t.openTime);
    if (dk && dk > latest) latest = dk;
  }
  return latest;
}

function parseDateKeyYearMonth(dateKey: string): { year: number; month: number } {
  const parts = dateKey.split('-').map(Number);
  const now = new Date();
  const year = Number.isFinite(parts[0]) && parts[0] > 1900 ? parts[0] : now.getFullYear();
  const month = Number.isFinite(parts[1]) && parts[1] >= 1 && parts[1] <= 12 ? parts[1] - 1 : now.getMonth();
  return { year, month };
}

const initialRefYM = parseDateKeyYearMonth(toDateKey(new Date().toISOString()));

interface DashboardLocalState {
  calendarYear: number;
  calendarMonth: number; // 0..11
  yearlyYear: number;
  dailyChartMode: 'bars' | 'combo';
  recentTab: 'recent' | 'open';
  recentTabExplicit: boolean;
  reportDimension: 'playbook' | 'symbol' | 'session';
  calendarShowR: boolean;
  calendarShowWinPct: boolean;
  editMode: boolean;
  draftTemplate: DashboardTemplate | null;
  templateMenuOpen: boolean;
  zellaInfoOpen: boolean;
  catalogOpen: boolean;
}

const uiState: DashboardLocalState = {
  calendarYear: initialRefYM.year,
  calendarMonth: initialRefYM.month,
  yearlyYear: initialRefYM.year,
  dailyChartMode: 'bars',
  recentTab: 'recent',
  recentTabExplicit: false,
  reportDimension: 'playbook',
  calendarShowR: false,
  calendarShowWinPct: true,
  editMode: false,
  draftTemplate: null,
  templateMenuOpen: false,
  zellaInfoOpen: false,
  catalogOpen: true,
};

interface WidgetCatalogMeta {
  type: DashboardWidgetType;
  title: string;
  section: 'kpi' | 'main';
  defaultSize: WidgetSize;
  description: string;
}

const WIDGET_CATALOG: WidgetCatalogMeta[] = [
  // Upper KPI Widgets
  { type: 'kpi_net_pnl', title: 'Net P&L', section: 'kpi', defaultSize: 'sm', description: 'Total net realized P&L after fees, commissions & swaps.' },
  { type: 'kpi_win_rate', title: 'Trade Win %', section: 'kpi', defaultSize: 'sm', description: 'Percentage of closed trades ending profitable with W/BE/L gauge.' },
  { type: 'kpi_profit_factor', title: 'Profit Factor', section: 'kpi', defaultSize: 'sm', description: 'Gross Profit divided by Gross Loss magnitude.' },
  { type: 'kpi_day_win_rate', title: 'Day Win %', section: 'kpi', defaultSize: 'sm', description: 'Share of trading days closing net positive.' },
  { type: 'kpi_avg_win_loss', title: 'Avg Win / Loss', section: 'kpi', defaultSize: 'sm', description: 'Payoff ratio comparing average winner to average loser.' },
  { type: 'kpi_drawdown', title: 'Max Drawdown', section: 'kpi', defaultSize: 'sm', description: 'Peak-to-trough equity pullback across closed trades.' },
  { type: 'kpi_expectancy', title: 'Expectancy', section: 'kpi', defaultSize: 'sm', description: 'Average expected profit per trade (Win% × AvgW − Loss% × AvgL).' },
  { type: 'kpi_recovery_factor', title: 'Recovery Factor', section: 'kpi', defaultSize: 'sm', description: 'Net profit earned per dollar of max drawdown endured.' },
  // Lower Analytical Widgets
  { type: 'zella_score', title: 'Zella Score', section: 'main', defaultSize: 'md', description: 'Official 6-axis hexagonal radar & composite score (0–100).' },
  { type: 'cumulative_pnl', title: 'Daily Net Cumulative P&L', section: 'main', defaultSize: 'md', description: 'Zero-split green/red cumulative equity trajectory.' },
  { type: 'daily_net_pnl', title: 'Net Daily P&L', section: 'main', defaultSize: 'md', description: 'Daily realized P&L columns with Bars / Combo overlay.' },
  { type: 'calendar', title: 'Trading Calendar', section: 'main', defaultSize: 'lg', description: 'Full monthly calendar grid with weekly summaries & journal flags.' },
  { type: 'progress_tracker', title: 'Progress Tracker', section: 'main', defaultSize: 'md', description: 'Rule-adherence heatmap, active streak & daily readiness.' },
  { type: 'recent_trades', title: 'Recent Trades & Open Positions', section: 'main', defaultSize: 'md', description: 'Tabbed live list with mini sparklines & one-click detail jump.' },
  { type: 'time_performance', title: 'Trade Time Performance', section: 'main', defaultSize: 'md', description: 'Scatter plot of trade entry hour (ET) vs realized P&L.' },
  { type: 'duration_performance', title: 'Trade Duration Performance', section: 'main', defaultSize: 'md', description: 'Scatter plot mapping hold time duration to profitability.' },
  { type: 'account_balance', title: 'Account Balance Curve', section: 'main', defaultSize: 'md', description: 'Starting capital plus cumulative closed P&L over time.' },
  { type: 'drawdown_curve', title: 'Drawdown Curve', section: 'main', defaultSize: 'md', description: 'Daily peak-to-trough underwater equity curve.' },
  { type: 'prop_challenge', title: 'Prop Firm Challenges', section: 'main', defaultSize: 'md', description: 'Live target, daily loss limit & trailing DD meters.' },
  { type: 'report_snapshot', title: 'Playbook & Symbol Snapshot', section: 'main', defaultSize: 'md', description: 'Quick ranked bar chart by Playbook, Symbol, or Session.' },
  { type: 'yearly_heatmap', title: 'Yearly Activity Heatmap', section: 'main', defaultSize: 'full', description: 'Full-year diverging emerald/coral P&L calendar grid.' },
];

const VIEW_MODE_LABELS: Record<DashboardViewMode, string> = {
  dollars: '$ Dollars',
  percentage: '% Return',
  r_multiple: 'R-Multiple',
  ticks: 'Ticks',
  pips: 'Pips',
  points: 'Points',
  privacy: 'Privacy ••••',
};

const DATE_PRESET_LABELS: Record<string, string> = {
  '7d': 'Last 7 Days',
  '14d': 'Last 14 Days',
  '30d': 'Last 30 Days',
  '90d': 'Last 90 Days',
  mtd: 'This Month (MTD)',
  ytd: 'Year to Date',
  all: 'All Time',
  custom: 'Custom Range',
};

const KPI_FORMULAS: Partial<Record<DashboardWidgetType, string>> = {
  kpi_net_pnl: 'Gross P&L minus commissions and fees plus financing swaps across closed trades.',
  kpi_win_rate: 'Winning closed trades divided by total closed trades (including breakevens).',
  kpi_profit_factor: 'Total Gross Profit ÷ Total Gross Loss magnitude. > 2.0 is institutional grade.',
  kpi_day_win_rate: 'Profitable trading days divided by total active trading days.',
  kpi_avg_win_loss: 'Average winning trade ÷ absolute average losing trade.',
  kpi_drawdown: 'Largest peak-to-trough drop in cumulative realized equity over the period.',
  kpi_expectancy: 'Net P&L ÷ total closed trades — your expected dollar edge per execution.',
  kpi_recovery_factor: 'Net P&L ÷ Max Drawdown. Measures resilience relative to worst drawdown.',
};

/* ----------------------------- Pure Helpers ------------------------------- */

function sanitizeWidgetList(widgets: unknown): DashboardWidgetConfig[] {
  if (!Array.isArray(widgets)) return [];
  return widgets
    .filter((w): w is DashboardWidgetConfig => {
      if (!w || typeof w !== 'object' || Array.isArray(w)) return false;
      const rec = w as Record<string, unknown>;
      return (
        typeof rec.id === 'string' &&
        typeof rec.type === 'string' &&
        (rec.section === 'kpi' || rec.section === 'main')
      );
    })
    .map((w) => ({
      ...w,
      title: typeof w.title === 'string' ? w.title : w.type,
      visible: Boolean(w.visible),
      order: Number.isFinite(w.order) ? w.order : 0,
      size: w.size === 'sm' || w.size === 'md' || w.size === 'lg' || w.size === 'full' ? w.size : 'md',
    }));
}

function cloneTemplate(tpl: DashboardTemplate): DashboardTemplate {
  return {
    id: typeof tpl?.id === 'string' && tpl.id ? tpl.id : `tpl-${Date.now().toString(36)}`,
    name: typeof tpl?.name === 'string' ? tpl.name : 'Untitled Template',
    description: typeof tpl?.description === 'string' ? tpl.description : undefined,
    widgets: sanitizeWidgetList(tpl?.widgets).map((w) => ({ ...w })),
  };
}

function getActiveTemplate(state: AppState): DashboardTemplate {
  const templates = Array.isArray(state.dashboardTemplates)
    ? state.dashboardTemplates.filter((t): t is DashboardTemplate => Boolean(t && typeof t === 'object' && !Array.isArray(t)))
    : [];
  if (uiState.editMode && uiState.draftTemplate) {
    if (templates.some((t) => t.id === uiState.draftTemplate!.id)) {
      return uiState.draftTemplate;
    }
    uiState.editMode = false;
    uiState.draftTemplate = null;
  }
  const found = templates.find((t) => t.id === state.activeTemplateId);
  return found ?? templates[0] ?? createPresetTemplate('Default Pro', 'default');
}

function createPresetTemplate(
  name: string,
  preset: 'default' | 'execution' | 'risk_prop' | 'minimal' | 'clone',
  source?: DashboardTemplate,
): DashboardTemplate {
  const uid = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  if (preset === 'clone' && source) {
    const cloned = cloneTemplate(source);
    return {
      id: `tpl-${uid}`,
      name,
      description: source.description ?? 'Custom dashboard layout.',
      widgets: cloned.widgets.map((w, idx) => ({ ...w, id: `${w.type}-${uid}-${idx}` })),
    };
  }
  const make = (
    type: DashboardWidgetType,
    title: string,
    section: 'kpi' | 'main',
    size: WidgetSize,
    order: number,
  ): DashboardWidgetConfig => ({
    id: `w-${uid}-${section}-${order}`,
    type,
    title,
    visible: true,
    size,
    order,
    section,
  });

  if (preset === 'execution') {
    return {
      id: `tpl-${uid}`,
      name,
      description: 'Execution timing, hold duration, win rate & rule adherence focus.',
      widgets: [
        make('kpi_win_rate', 'Trade Win %', 'kpi', 'sm', 0),
        make('kpi_avg_win_loss', 'Avg Win / Loss', 'kpi', 'sm', 1),
        make('kpi_expectancy', 'Expectancy', 'kpi', 'sm', 2),
        make('kpi_profit_factor', 'Profit Factor', 'kpi', 'sm', 3),
        make('kpi_net_pnl', 'Net P&L', 'kpi', 'sm', 4),
        make('time_performance', 'Trade Time Performance', 'main', 'md', 0),
        make('duration_performance', 'Trade Duration Performance', 'main', 'md', 1),
        make('progress_tracker', 'Progress Tracker', 'main', 'md', 2),
        make('report_snapshot', 'Playbook & Symbol Snapshot', 'main', 'md', 3),
        make('recent_trades', 'Recent Trades & Open Positions', 'main', 'md', 4),
        make('zella_score', 'Zella Score', 'main', 'md', 5),
        make('calendar', 'Trading Calendar', 'main', 'full', 6),
      ],
    };
  }

  if (preset === 'risk_prop') {
    return {
      id: `tpl-${uid}`,
      name,
      description: 'Risk guardrails, drawdown tracking, recovery factor & prop accounts.',
      widgets: [
        make('kpi_net_pnl', 'Net P&L', 'kpi', 'sm', 0),
        make('kpi_drawdown', 'Max Drawdown', 'kpi', 'sm', 1),
        make('kpi_recovery_factor', 'Recovery Factor', 'kpi', 'sm', 2),
        make('kpi_day_win_rate', 'Day Win %', 'kpi', 'sm', 3),
        make('kpi_profit_factor', 'Profit Factor', 'kpi', 'sm', 4),
        make('prop_challenge', 'Prop Firm Challenges', 'main', 'full', 0),
        make('drawdown_curve', 'Drawdown Curve', 'main', 'md', 1),
        make('account_balance', 'Account Balance Curve', 'main', 'md', 2),
        make('calendar', 'Trading Calendar', 'main', 'lg', 3),
        make('recent_trades', 'Recent Trades & Open Positions', 'main', 'md', 4),
      ],
    };
  }

  if (preset === 'minimal') {
    return {
      id: `tpl-${uid}`,
      name,
      description: 'Streamlined focus on Net P&L, Zella Score, equity curve & calendar.',
      widgets: [
        make('kpi_net_pnl', 'Net P&L', 'kpi', 'sm', 0),
        make('kpi_win_rate', 'Trade Win %', 'kpi', 'sm', 1),
        make('kpi_profit_factor', 'Profit Factor', 'kpi', 'sm', 2),
        make('kpi_avg_win_loss', 'Avg Win / Loss', 'kpi', 'sm', 3),
        make('zella_score', 'Zella Score', 'main', 'md', 0),
        make('cumulative_pnl', 'Daily Net Cumulative P&L', 'main', 'md', 1),
        make('calendar', 'Trading Calendar', 'main', 'full', 2),
      ],
    };
  }

  return {
    id: `tpl-${uid}`,
    name,
    description: 'Complete TradeZella Pro dashboard layout.',
    widgets: [
      make('kpi_net_pnl', 'Net P&L', 'kpi', 'sm', 0),
      make('kpi_win_rate', 'Trade Win %', 'kpi', 'sm', 1),
      make('kpi_profit_factor', 'Profit Factor', 'kpi', 'sm', 2),
      make('kpi_day_win_rate', 'Day Win %', 'kpi', 'sm', 3),
      make('kpi_avg_win_loss', 'Avg Win / Loss', 'kpi', 'sm', 4),
      make('zella_score', 'Zella Score', 'main', 'md', 0),
      make('cumulative_pnl', 'Daily Net Cumulative P&L', 'main', 'md', 1),
      make('daily_net_pnl', 'Net Daily P&L', 'main', 'md', 2),
      make('calendar', 'Trading Calendar', 'main', 'lg', 3),
      make('progress_tracker', 'Progress Tracker', 'main', 'md', 4),
      make('recent_trades', 'Recent Trades & Open Positions', 'main', 'md', 5),
      make('time_performance', 'Trade Time Performance', 'main', 'md', 6),
      make('duration_performance', 'Trade Duration Performance', 'main', 'md', 7),
      make('account_balance', 'Account Balance Curve', 'main', 'md', 8),
      make('drawdown_curve', 'Drawdown Curve', 'main', 'md', 9),
      make('prop_challenge', 'Prop Firm Challenges', 'main', 'md', 10),
      make('report_snapshot', 'Playbook & Symbol Snapshot', 'main', 'md', 11),
      make('yearly_heatmap', 'Yearly Activity Heatmap', 'main', 'full', 12),
    ],
  };
}

type UnitMode = 'ticks' | 'pips' | 'points';

function isUnitMode(mode: DashboardViewMode): mode is UnitMode {
  return mode === 'ticks' || mode === 'pips' || mode === 'points';
}

function getTradeUnitValue(t: Trade, mode: UnitMode): number | null {
  const raw = mode === 'ticks' ? t.ticks : mode === 'pips' ? t.pips : t.points;
  return Number.isFinite(raw) ? raw : null;
}

function sumTradesUnitValue(trades: Trade[], mode: UnitMode): { total: number; count: number } {
  let total = 0;
  let count = 0;
  for (const t of trades) {
    const v = getTradeUnitValue(t, mode);
    if (v !== null) {
      total += v;
      count += 1;
    }
  }
  return { total, count };
}

function formatUnitValue(val: number, mode: UnitMode, compact = false, signed = true): string {
  if (!Number.isFinite(val)) return '—';
  if (mode === 'ticks') return formatTicks(val, compact ? 0 : 1, signed);
  if (mode === 'pips') return formatPips(val, compact ? 0 : 1, signed);
  return formatPoints(val, compact ? 1 : 2, signed);
}

/**
 * Formats a scalar P&L figure according to global viewMode + privacy + currency.
 */
function fmtPnl(
  usd: number,
  mode: DashboardViewMode,
  currency: AppState['settings']['currency'],
  ctx?: {
    initialBalance?: number;
    totalR?: number;
    unitValue?: number;
    compact?: boolean;
    signed?: boolean;
    trade?: Trade;
    initialRisk?: number;
  },
): string {
  const signed = ctx?.signed ?? true;
  if (mode === 'privacy') return '••••';
  if (mode === 'dollars') {
    return formatCurrency(usd, currency, { signed, compact: ctx?.compact });
  }
  if (mode === 'percentage') {
    const base = ctx?.initialBalance && ctx.initialBalance > 0 ? ctx.initialBalance : 100000;
    const pct = ctx?.trade ? ctx.trade.roiPct : (usd / base) * 100;
    return formatPercent(pct, Math.abs(pct) >= 100 ? 1 : 2, signed);
  }
  if (mode === 'r_multiple') {
    if (ctx?.totalR !== undefined && Number.isFinite(ctx.totalR)) return formatR(ctx.totalR, 2, signed);
    if (ctx?.trade && Number.isFinite(ctx.trade.realizedR)) return formatR(ctx.trade.realizedR, 2, signed);
    return formatDisplayMetric(usd, mode, {
      initialBalance: ctx?.initialBalance,
      initialRisk: ctx?.initialRisk,
      signed,
    });
  }
  if (isUnitMode(mode)) {
    if (ctx?.unitValue !== undefined && Number.isFinite(ctx.unitValue)) {
      return formatUnitValue(ctx.unitValue, mode, Boolean(ctx.compact), signed);
    }
    if (ctx?.trade) {
      const uv = getTradeUnitValue(ctx.trade, mode);
      if (uv !== null) return formatUnitValue(uv, mode, Boolean(ctx.compact), signed);
    }
    return formatCurrency(usd, currency, { signed, compact: ctx?.compact });
  }
  return formatCurrency(usd, currency, { signed, compact: ctx?.compact });
}

function fmtMoneyStrict(
  usd: number,
  mode: DashboardViewMode,
  currency: AppState['settings']['currency'],
  compact = false,
  signed = false,
  initialBalance?: number,
  unitOrRValue?: number,
): string {
  if (mode === 'privacy') return '••••';
  if (mode === 'dollars') {
    return formatCurrency(usd, currency, { compact, signed });
  }
  if (mode === 'percentage') {
    const base = initialBalance && initialBalance > 0 ? initialBalance : 100000;
    const pct = (usd / base) * 100;
    return formatPercent(pct, Math.abs(pct) >= 100 ? 1 : 2, signed);
  }
  if (mode === 'r_multiple') {
    if (unitOrRValue !== undefined && Number.isFinite(unitOrRValue)) {
      return formatR(unitOrRValue, compact ? 1 : 2, signed);
    }
    return formatCurrency(usd, currency, { compact, signed });
  }
  if (isUnitMode(mode)) {
    if (unitOrRValue !== undefined && Number.isFinite(unitOrRValue)) {
      return formatUnitValue(unitOrRValue, mode, compact, signed);
    }
    return formatCurrency(usd, currency, { compact, signed });
  }
  return formatCurrency(usd, currency, { compact, signed });
}

function aggregateUnitValue(
  agg: DailyAggregate,
  mode: DashboardViewMode,
  initialBalance: number,
  useCumulative = false,
): number {
  if (mode === 'percentage') {
    const base = initialBalance > 0 ? initialBalance : 100000;
    const v = useCumulative ? agg.cumulativePnl : agg.netPnl;
    return (v / base) * 100;
  }
  if (mode === 'r_multiple') {
    return agg.totalR;
  }
  if (isUnitMode(mode)) {
    return sumTradesUnitValue(agg.trades, mode).total;
  }
  return useCumulative ? agg.cumulativePnl : agg.netPnl;
}

function buildDailyRSeries(daily: DailyAggregate[]): number[] {
  let run = 0;
  return daily.map((d) => {
    run += d.totalR;
    return Number(run.toFixed(2));
  });
}

function buildDailyUnitSeries(daily: DailyAggregate[], mode: UnitMode): number[] {
  let run = 0;
  return daily.map((d) => {
    run += sumTradesUnitValue(d.trades, mode).total;
    return Number(run.toFixed(2));
  });
}

function buildTradeMiniSpark(t: Trade): number[] {
  if (t.status === 'Open') {
    const base = t.avgEntry;
    const cur = t.marketPrice ?? base;
    const delta = cur - base;
    return [0, delta * 0.2, delta * -0.1, delta * 0.45, delta * 0.72, delta];
  }
  const end = t.netPnl;
  const mae = Math.min(0, t.mae);
  const mfe = Math.max(0, t.mfe);
  if (end >= 0) {
    return [0, mae * 0.45, mae * 0.15, mfe * 0.55, mfe, end];
  }
  return [0, mfe * 0.35, -Math.abs(end) * 0.25, mae * 0.7, mae, end];
}

function pnlToneClass(value: number): string {
  if (value > 0) return 'text-profit';
  if (value < 0) return 'text-loss';
  return 'text-muted';
}

function buildMiniRingSvg(greenPct: number, redPct: number, size = 48): string {
  const r = 18;
  const c = 2 * Math.PI * r;
  const clampedG = Math.max(0, Math.min(100, greenPct));
  const clampedR = Math.max(0, Math.min(100 - clampedG, redPct));
  const gLen = (clampedG / 100) * c;
  const rLen = (clampedR / 100) * c;
  const rOffset = -gLen;
  return `
    <svg width="${size}" height="${size}" viewBox="0 0 46 46" aria-hidden="true" style="display:block;transform:rotate(-90deg);">
      <circle cx="23" cy="23" r="${r}" fill="none" stroke="var(--bg-subtle)" stroke-width="5.5" />
      ${gLen > 0 ? `<circle cx="23" cy="23" r="${r}" fill="none" stroke="var(--profit)" stroke-width="5.5" stroke-dasharray="${gLen.toFixed(2)} ${c.toFixed(2)}" stroke-linecap="butt" />` : ''}
      ${rLen > 0 ? `<circle cx="23" cy="23" r="${r}" fill="none" stroke="var(--loss)" stroke-width="5.5" stroke-dasharray="${rLen.toFixed(2)} ${c.toFixed(2)}" stroke-dashoffset="${rOffset.toFixed(2)}" stroke-linecap="butt" />` : ''}
    </svg>
  `;
}

function getDateRangeLabel(state: AppState, closedTrades: Trade[], refDateKey: string): string {
  const preset = state.filters.dateRangePreset;
  if (preset === 'custom' && (state.filters.startDate || state.filters.endDate)) {
    const s = state.filters.startDate ? formatDate(state.filters.startDate, 'short') : 'Start';
    const e = state.filters.endDate ? formatDate(state.filters.endDate, 'short') : 'Now';
    return `${s} – ${e}`;
  }
  if (closedTrades.length > 0 && preset === 'all') {
    const sorted = [...closedTrades].sort(
      (a, b) => new Date(a.closeTime ?? a.openTime).getTime() - new Date(b.closeTime ?? b.openTime).getTime(),
    );
    const first = sorted[0].closeTime ?? sorted[0].openTime;
    const last = sorted[sorted.length - 1].closeTime ?? sorted[sorted.length - 1].openTime;
    return `${formatDate(first, 'short')} – ${formatDate(last, 'medium')}`;
  }
  const bounds = resolveDateBounds(state.filters, refDateKey);
  if (bounds.start && bounds.end) {
    return `${formatDate(bounds.start, 'short')} – ${formatDate(bounds.end, 'medium')}`;
  }
  return DATE_PRESET_LABELS[preset] ?? 'All Time';
}

/**
 * Smart 12-column row packing so every TradeZella template renders cleanly
 * with balanced rows and zero awkward orphan gaps on desktop.
 */
function resolveMainColSpans(widgets: DashboardWidgetConfig[]): Map<string, number> {
  const spans = new Map<string, number>();
  let mdRun: DashboardWidgetConfig[] = [];

  const flushMdRun = () => {
    const n = mdRun.length;
    if (n === 0) return;
    if (n === 1) {
      spans.set(mdRun[0].id, 12);
    } else if (n === 2) {
      spans.set(mdRun[0].id, 6);
      spans.set(mdRun[1].id, 6);
    } else if (n === 3) {
      mdRun.forEach((w) => spans.set(w.id, 4));
    } else if (n === 4) {
      mdRun.forEach((w) => spans.set(w.id, 6));
    } else {
      // Split into clean rows of 3 (4 cols) and final pair of 2 (6 cols) if rem===1 or 4
      let idx = 0;
      let rem = n;
      while (rem > 0) {
        if (rem === 4) {
          for (let k = 0; k < 4; k += 1) spans.set(mdRun[idx + k].id, 6);
          idx += 4;
          rem = 0;
        } else if (rem === 2) {
          spans.set(mdRun[idx].id, 6);
          spans.set(mdRun[idx + 1].id, 6);
          idx += 2;
          rem = 0;
        } else if (rem === 1) {
          spans.set(mdRun[idx].id, 12);
          idx += 1;
          rem = 0;
        } else {
          for (let k = 0; k < 3; k += 1) spans.set(mdRun[idx + k].id, 4);
          idx += 3;
          rem -= 3;
        }
      }
    }
    mdRun = [];
  };

  for (let i = 0; i < widgets.length; i += 1) {
    const w = widgets[i];
    if (w.size === 'full') {
      flushMdRun();
      spans.set(w.id, 12);
    } else if (w.size === 'lg') {
      flushMdRun();
      spans.set(w.id, 8);
      // Pair a single following md or sm widget right next to the 8-col card!
      const next = widgets[i + 1];
      if (next && (next.size === 'md' || next.size === 'sm')) {
        spans.set(next.id, 4);
        i += 1;
      } else {
        spans.set(w.id, 12);
      }
    } else if (w.size === 'sm') {
      flushMdRun();
      spans.set(w.id, 3);
    } else {
      mdRun.push(w);
    }
  }
  flushMdRun();

  return spans;
}

function getInfoTipButton(text: string): HTMLElement {
  return h(
    'button',
    {
      type: 'button',
      title: text,
      'aria-label': text,
      className: 'tz-btn tz-btn-ghost tz-btn-icon',
      style: {
        width: '18px',
        height: '18px',
        color: 'var(--text-subtle)',
        borderRadius: '9999px',
        padding: '0',
      },
    },
    icon('info', 13),
  );
}

/* -------------------------- Template Create Modal ------------------------- */

function openCreateTemplateModal(onCreated: (newId: string) => void): void {
  const state = getState();
  const active = getActiveTemplate(state);
  let selectedPreset: 'execution' | 'risk_prop' | 'minimal' | 'default' | 'clone' = 'execution';

  const nameInput = h('input', {
    type: 'text',
    className: 'tz-input',
    placeholder: 'e.g., Execution Focus, Morning Prep...',
    value: 'Execution Focus',
  }) as HTMLInputElement;

  const descInput = h('input', {
    type: 'text',
    className: 'tz-input',
    placeholder: 'Short description for this layout',
    value: 'Focused layout tailored to my current trading sprint.',
  }) as HTMLInputElement;

  const presetCardsWrap = h('div', { className: 'grid grid-cols-2 gap-2' });
  const presets: Array<{
    id: typeof selectedPreset;
    label: string;
    desc: string;
  }> = [
    { id: 'execution', label: 'Execution Focus', desc: 'Time/duration scatter, win rate, progress tracker.' },
    { id: 'risk_prop', label: 'Risk & Prop', desc: 'Prop meters, drawdown curve, recovery factor.' },
    { id: 'default', label: 'Default Pro', desc: 'All core KPIs, Zella Score, calendar & analytics.' },
    { id: 'minimal', label: 'Minimalist', desc: 'Net P&L, Zella Score, equity curve & calendar.' },
    { id: 'clone', label: `Clone "${active.name}"`, desc: 'Duplicate your current layout to tweak freely.' },
  ];

  const renderPresets = () => {
    presetCardsWrap.innerHTML = '';
    for (const p of presets) {
      const isSelected = selectedPreset === p.id;
      presetCardsWrap.appendChild(
        h(
          'button',
          {
            type: 'button',
            onClick: () => {
              selectedPreset = p.id;
              if (!nameInput.dataset.touched) {
                nameInput.value = p.id === 'clone' ? `${active.name} Copy` : p.label;
              }
              renderPresets();
            },
            style: {
              textAlign: 'left',
              padding: '10px 12px',
              borderRadius: 'var(--radius-md)',
              border: isSelected ? '1.5px solid var(--brand)' : '1px solid var(--border)',
              background: isSelected ? 'var(--brand-soft)' : 'var(--bg-surface)',
              cursor: 'pointer',
              display: 'flex',
              flexDirection: 'column',
              gap: '3px',
            },
          },
          h(
            'div',
            { className: 'flex items-center justify-between gap-2' },
            h(
              'span',
              {
                className: 'text-sm font-semibold',
                style: { color: isSelected ? 'var(--brand-text)' : 'var(--text-primary)' },
              },
              p.label,
            ),
            isSelected ? icon('check-circle', 14, 'text-brand') : null,
          ),
          h('span', { className: 'text-2xs text-muted' }, p.desc),
        ),
      );
    }
  };
  nameInput.addEventListener('input', () => {
    nameInput.dataset.touched = '1';
  });
  renderPresets();

  const body = h(
    'div',
    { className: 'flex-col gap-4' },
    h(
      'div',
      { className: 'tz-field' },
      h('label', { className: 'tz-label' }, 'Template Name'),
      nameInput,
    ),
    h(
      'div',
      { className: 'tz-field' },
      h('label', { className: 'tz-label' }, 'Description (optional)'),
      descInput,
    ),
    h(
      'div',
      { className: 'tz-field' },
      h('label', { className: 'tz-label' }, 'Starting Layout Preset'),
      presetCardsWrap,
    ),
  );

  const handle = mountModal({
    title: 'Create Dashboard Template',
    subtitle: 'Build a custom arrangement of KPIs and analytical widgets.',
    size: 'md',
    body,
    footer: [
      h(
        'button',
        { type: 'button', className: 'tz-btn tz-btn-secondary', onClick: () => handle.close() },
        'Cancel',
      ),
      h(
        'button',
        {
          type: 'button',
          className: 'tz-btn tz-btn-primary',
          onClick: () => {
            const cleanName = nameInput.value.trim();
            if (!cleanName) {
              toast('Please enter a template name.', 'warning');
              nameInput.focus();
              return;
            }
            const tpl = createPresetTemplate(cleanName, selectedPreset, active);
            if (descInput.value.trim()) tpl.description = descInput.value.trim();
            uiState.editMode = false;
            uiState.draftTemplate = null;
            updateState((s) => {
              s.dashboardTemplates.push(tpl);
              s.activeTemplateId = tpl.id;
            });
            handle.close();
            toast(`Created template "${tpl.name}"`, 'success');
            onCreated(tpl.id);
          },
        },
        icon('plus', 15),
        'Create Template',
      ),
    ],
  });
}

/* ----------------------------- Main Renderer ------------------------------ */

export function renderDashboardPage(container: HTMLElement): () => void {
  let disposed = false;
  let activeCharts: ChartHandle[] = [];
  let docListeners: Array<() => void> = [];

  const cleanupCurrent = () => {
    for (const c of activeCharts) {
      try {
        c.destroy();
      } catch {
        // Ignore teardown errors on detached SVG nodes
      }
    }
    activeCharts = [];
    for (const off of docListeners) off();
    docListeners = [];
  };

  const trackChart = (c: ChartHandle) => {
    activeCharts.push(c);
  };

  const rerenderLocal = () => {
    if (disposed || !container.isConnected) return;
    renderInternal();
  };

  /* -------------------- Edit-Mode Draft Mutations -------------------- */

  const startEditMode = () => {
    const state = getState();
    const active = getActiveTemplate(state);
    uiState.draftTemplate = cloneTemplate(active);
    uiState.editMode = true;
    uiState.templateMenuOpen = false;
    uiState.catalogOpen = true;
    rerenderLocal();
  };

  const cancelEditMode = () => {
    uiState.editMode = false;
    uiState.draftTemplate = null;
    rerenderLocal();
  };

  const saveEditMode = () => {
    if (!uiState.draftTemplate) return;
    const saved = cloneTemplate(uiState.draftTemplate);
    saved.name = (typeof saved.name === 'string' ? saved.name : '').trim() || 'Untitled Template';
    // Re-normalize order integers cleanly per section
    saved.widgets
      .filter((w) => w.section === 'kpi')
      .sort((a, b) => a.order - b.order)
      .forEach((w, i) => {
        w.order = i;
      });
    saved.widgets
      .filter((w) => w.section === 'main')
      .sort((a, b) => a.order - b.order)
      .forEach((w, i) => {
        w.order = i;
      });

    uiState.editMode = false;
    uiState.draftTemplate = null;
    updateState((s) => {
      const idx = s.dashboardTemplates.findIndex((t) => t.id === saved.id);
      if (idx >= 0) s.dashboardTemplates[idx] = saved;
      else s.dashboardTemplates.push(saved);
      s.activeTemplateId = saved.id;
    });
    toast(`Saved dashboard template "${saved.name}"`, 'success');
  };

  const deleteCurrentTemplate = () => {
    const state = getState();
    const targetId = uiState.draftTemplate?.id ?? state.activeTemplateId;
    if (state.dashboardTemplates.length <= 1) {
      toast('You must keep at least one dashboard template.', 'warning');
      return;
    }
    const target = state.dashboardTemplates.find((t) => t.id === targetId);
    if (!target) return;
    uiState.editMode = false;
    uiState.draftTemplate = null;
    updateState((s) => {
      s.dashboardTemplates = s.dashboardTemplates.filter((t) => t.id !== targetId);
      if (s.activeTemplateId === targetId && s.dashboardTemplates[0]) {
        s.activeTemplateId = s.dashboardTemplates[0].id;
      }
    });
    toast(`Deleted template "${target.name}"`, 'info');
  };

  const moveWidget = (widgetId: string, direction: -1 | 1) => {
    const draft = uiState.draftTemplate;
    if (!draft) return;
    const target = draft.widgets.find((w) => w.id === widgetId);
    if (!target) return;
    const sectionItems = draft.widgets
      .filter((w) => w.section === target.section && w.visible)
      .sort((a, b) => a.order - b.order);
    const idx = sectionItems.findIndex((w) => w.id === widgetId);
    const swapIdx = idx + direction;
    if (idx < 0 || swapIdx < 0 || swapIdx >= sectionItems.length) return;
    [sectionItems[idx], sectionItems[swapIdx]] = [sectionItems[swapIdx], sectionItems[idx]];
    sectionItems.forEach((w, i) => {
      w.order = i;
    });
    rerenderLocal();
  };

  const setWidgetSize = (widgetId: string, size: WidgetSize) => {
    const draft = uiState.draftTemplate;
    if (!draft) return;
    const target = draft.widgets.find((w) => w.id === widgetId);
    if (!target) return;
    target.size = size;
    rerenderLocal();
  };

  const toggleWidgetVisibility = (meta: WidgetCatalogMeta, nextVisible?: boolean) => {
    const draft = uiState.draftTemplate;
    if (!draft) return;
    const matching = draft.widgets.filter((w) => w.type === meta.type);
    if (matching.length > 0) {
      const shouldShow = nextVisible !== undefined ? nextVisible : !matching.some((w) => w.visible);
      if (shouldShow) {
        matching[0].visible = true;
      } else {
        for (const w of matching) w.visible = false;
      }
    } else if (nextVisible !== false) {
      const sameSection = draft.widgets.filter((w) => w.section === meta.section);
      const maxOrder = sameSection.reduce((m, w) => Math.max(m, w.order), -1);
      draft.widgets.push({
        id: `w-${Date.now().toString(36)}-${meta.type}`,
        type: meta.type,
        title: meta.title,
        visible: true,
        size: meta.defaultSize,
        order: maxOrder + 1,
        section: meta.section,
      });
    }
    rerenderLocal();
  };

  const hideWidgetById = (widgetId: string) => {
    const draft = uiState.draftTemplate;
    if (!draft) return;
    const target = draft.widgets.find((w) => w.id === widgetId);
    if (!target) return;
    target.visible = false;
    rerenderLocal();
  };

  /* -------------------- Widget Editing Toolbar Helper -------------------- */

  const wrapWithEditChrome = (
    node: HTMLElement,
    widget: DashboardWidgetConfig,
    idx: number,
    total: number,
  ): HTMLElement => {
    if (!uiState.editMode) return node;
    node.classList.add('tz-widget-editing');
    const isMain = widget.section === 'main';
    const sizes: WidgetSize[] = ['sm', 'md', 'lg', 'full'];
    const bar = h(
      'div',
      {
        style: {
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '4px 6px',
          padding: '6px 8px',
          borderBottom: '1px dashed var(--brand-border)',
          background: 'var(--brand-soft)',
          borderTopLeftRadius: 'var(--radius-lg)',
          borderTopRightRadius: 'var(--radius-lg)',
          fontSize: '11px',
        },
      },
      h(
        'div',
        { className: 'flex items-center gap-1', style: { minWidth: '0', flex: '1 1 auto' } },
        h(
          'span',
          {
            className: 'font-semibold text-brand',
            style: { whiteSpace: 'normal', lineHeight: '1.2', wordBreak: 'break-word' },
          },
          widget.title,
        ),
      ),
      h(
        'div',
        { className: 'flex items-center gap-1 shrink-0' },
        isMain
          ? h(
              'div',
              {
                className: 'inline-flex items-center',
                style: {
                  background: 'var(--bg-surface)',
                  borderRadius: '5px',
                  border: '1px solid var(--brand-border)',
                  overflow: 'hidden',
                },
              },
              ...sizes.map((sz) =>
                h(
                  'button',
                  {
                    type: 'button',
                    title: `Set width to ${sz.toUpperCase()}`,
                    onClick: () => setWidgetSize(widget.id, sz),
                    style: {
                      border: 0,
                      padding: '2px 5px',
                      fontSize: '9px',
                      fontWeight: '700',
                      textTransform: 'uppercase',
                      background: widget.size === sz ? 'var(--brand)' : 'transparent',
                      color: widget.size === sz ? '#ffffff' : 'var(--text-muted)',
                      cursor: 'pointer',
                    },
                  },
                  sz,
                ),
              ),
            )
          : null,
        h(
          'button',
          {
            type: 'button',
            className: 'tz-btn tz-btn-ghost tz-btn-icon',
            disabled: idx === 0,
            title: 'Move earlier',
            style: { width: '20px', height: '20px', padding: '0' },
            onClick: () => moveWidget(widget.id, -1),
          },
          icon('chevron-up', 12),
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'tz-btn tz-btn-ghost tz-btn-icon',
            disabled: idx === total - 1,
            title: 'Move later',
            style: { width: '20px', height: '20px', padding: '0' },
            onClick: () => moveWidget(widget.id, 1),
          },
          icon('chevron-down', 12),
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'tz-btn tz-btn-ghost tz-btn-icon',
            title: `Hide ${widget.title}`,
            style: { width: '20px', height: '20px', padding: '0', color: 'var(--loss-strong)' },
            onClick: () => hideWidgetById(widget.id),
          },
          icon('x', 12),
        ),
      ),
    );
    node.insertBefore(bar, node.firstChild);
    return node;
  };

  /* -------------------- KPI Card Builders -------------------- */

  const buildKpiCard = (
    widget: DashboardWidgetConfig,
    metrics: DashboardMetrics,
    mode: DashboardViewMode,
    currency: AppState['settings']['currency'],
    compact = false,
    closedTrades: Trade[] = [],
  ): HTMLElement => {
    const unitSum = isUnitMode(mode) ? sumTradesUnitValue(closedTrades, mode) : null;
    const totalUnits = unitSum && unitSum.count > 0 ? unitSum.total : undefined;
    const avgUnits = unitSum && unitSum.count > 0 ? unitSum.total / unitSum.count : undefined;
    const costMode: DashboardViewMode =
      mode === 'privacy' ? 'privacy' : mode === 'percentage' ? 'percentage' : 'dollars';
    const tip = KPI_FORMULAS[widget.type] ?? widget.title;
    const card = h('div', {
      className: 'tz-kpi-card',
      style: compact
        ? { padding: '12px 16px', gap: '6px' }
        : { minHeight: '126px', justifyContent: 'space-between' },
    });

    const header = h(
      'div',
      { className: 'tz-kpi-header' },
      h('span', { className: 'tz-kpi-label' }, widget.title, getInfoTipButton(tip)),
    );

    if (widget.type === 'kpi_net_pnl') {
      header.appendChild(
        h(
          'span',
          {
            className: clsx('tz-badge', metrics.netPnl >= 0 ? 'tz-badge-win' : 'tz-badge-loss'),
            style: { fontSize: '10px', padding: '1px 7px' },
          },
          `${metrics.totalTrades} trade${metrics.totalTrades === 1 ? '' : 's'}`,
        ),
      );
      const valText = fmtPnl(metrics.netPnl, mode, currency, {
        initialBalance: metrics.initialBalance,
        totalR: metrics.totalR,
        unitValue: totalUnits,
        signed: true,
      });
      const headlineMetric = isUnitMode(mode) && totalUnits !== undefined ? totalUnits : mode === 'r_multiple' ? metrics.totalR : metrics.netPnl;
      const valEl = h(
        'div',
        {
          className: clsx('tz-kpi-value', mode === 'privacy' ? 'text-primary' : pnlToneClass(headlineMetric)),
        },
        valText,
      );
      const roiChip =
        mode === 'privacy'
          ? h('span', { className: 'tz-badge tz-badge-neutral' }, '••••')
          : h(
              'span',
              {
                className: clsx('tz-badge', metrics.roiPct >= 0 ? 'tz-badge-win' : 'tz-badge-loss'),
                style: { fontSize: '10px' },
              },
              metrics.roiPct >= 0 ? '▲ ' : '▼ ',
              formatPercent(metrics.roiPct, 2, true),
            );
      const grossLabel = fmtMoneyStrict(metrics.grossPnl, costMode, currency, true, true, metrics.initialBalance);
      const swapLabel = fmtMoneyStrict(metrics.totalSwap, costMode, currency, true, true, metrics.initialBalance);
      const feesVal = metrics.totalCommissions + metrics.totalFees;
      const feesLabel = fmtMoneyStrict(
        feesVal,
        costMode,
        currency,
        true,
        false,
        metrics.initialBalance,
      );
      const meta = h(
        'div',
        { className: 'tz-kpi-meta', style: { flexWrap: 'wrap', gap: '4px 8px', alignItems: 'center' } },
        h(
          'div',
          { className: 'flex items-center gap-2 flex-wrap num', style: { fontSize: '11px', lineHeight: '1.25' } },
          h('span', { className: 'nowrap' }, `GP ${grossLabel}`),
          h('span', { className: 'text-subtle nowrap' }, `Swap ${swapLabel}`),
          h('span', { className: 'text-subtle nowrap' }, `Fees ${feesLabel}`),
        ),
        roiChip,
      );
      card.append(header, valEl, meta);
      return card;
    }

    if (widget.type === 'kpi_win_rate') {
      const gaugeHost = h('div', { style: { width: '92px', flexShrink: '0' } });
      const bodyRow = h(
        'div',
        { className: 'flex items-center justify-between gap-2' },
        h(
          'div',
          { className: 'flex-col gap-1 min-w-0' },
          h(
            'div',
            { className: 'tz-kpi-value' },
            metrics.totalTrades > 0 ? `${metrics.winRate.toFixed(1)}%` : '0.0%',
          ),
          h(
            'div',
            { className: 'flex items-center gap-1 flex-wrap', style: { marginTop: '2px' } },
            h('span', { className: 'tz-badge tz-badge-win', style: { padding: '1px 6px', fontSize: '10px' } }, `${metrics.winningTrades}W`),
            h('span', { className: 'tz-badge tz-badge-be', style: { padding: '1px 6px', fontSize: '10px' } }, `${metrics.breakevenTrades}BE`),
            h('span', { className: 'tz-badge tz-badge-loss', style: { padding: '1px 6px', fontSize: '10px' } }, `${metrics.losingTrades}L`),
          ),
        ),
        gaugeHost,
      );
      card.append(header, bodyRow);
      trackChart(
        renderWinRateGauge(gaugeHost, metrics.winRate, metrics.lossRate, metrics.breakevenRate, {
          compact: true,
          showLegend: false,
          width: 92,
          height: 54,
          thickness: 8,
          label: '',
        }),
      );
      return card;
    }

    if (widget.type === 'kpi_profit_factor') {
      const gp = Math.max(0, metrics.grossProfit);
      const gl = Math.max(0, metrics.grossLoss);
      const total = gp + gl;
      const gPct = total > 0 ? (gp / total) * 100 : 0;
      const rPct = total > 0 ? (gl / total) * 100 : 0;

      const ringWrap = h('div', { style: { flexShrink: '0' } });
      setHtml(ringWrap, buildMiniRingSvg(gPct, rPct, 46));

      const bodyRow = h(
        'div',
        { className: 'flex items-center justify-between gap-2' },
        h(
          'div',
          { className: 'flex-col gap-1 min-w-0' },
          h(
            'div',
            {
              className: clsx(
                'tz-kpi-value',
                metrics.profitFactor >= 1.5 ? 'text-profit' : metrics.profitFactor >= 1 ? 'text-primary' : 'text-loss',
              ),
            },
            metrics.totalTrades > 0 ? formatProfitFactor(metrics.profitFactor) : '0.00',
          ),
          h(
            'div',
            { className: 'flex items-center gap-1 flex-wrap text-2xs text-muted num', style: { lineHeight: '1.25' } },
            h('span', { className: 'nowrap' }, `GP ${fmtMoneyStrict(gp, mode, currency, true, false, metrics.initialBalance)}`),
            h('span', { className: 'text-subtle' }, '·'),
            h('span', { className: 'nowrap' }, `GL ${fmtMoneyStrict(gl, mode, currency, true, false, metrics.initialBalance)}`),
          ),
        ),
        ringWrap,
      );
      card.append(header, bodyRow);
      return card;
    }

    if (widget.type === 'kpi_day_win_rate') {
      const totalDays = Math.max(1, metrics.totalTradingDays);
      const winPct = metrics.totalTradingDays > 0 ? (metrics.winningDays / totalDays) * 100 : 0;
      const lossPct = metrics.totalTradingDays > 0 ? (metrics.losingDays / totalDays) * 100 : 0;
      const bePct = metrics.totalTradingDays > 0 ? (metrics.breakevenDays / totalDays) * 100 : 0;

      const gaugeHost = h('div', { style: { width: '92px', flexShrink: '0' } });
      const bodyRow = h(
        'div',
        { className: 'flex items-center justify-between gap-2' },
        h(
          'div',
          { className: 'flex-col gap-1 min-w-0' },
          h(
            'div',
            { className: 'tz-kpi-value' },
            metrics.totalTradingDays > 0 ? `${metrics.dayWinRate.toFixed(1)}%` : '0.0%',
          ),
          h(
            'div',
            { className: 'flex items-center gap-1 flex-wrap', style: { marginTop: '2px' } },
            h('span', { className: 'tz-badge tz-badge-win', style: { padding: '1px 6px', fontSize: '10px' } }, `${metrics.winningDays}W`),
            h('span', { className: 'tz-badge tz-badge-be', style: { padding: '1px 6px', fontSize: '10px' } }, `${metrics.breakevenDays}BE`),
            h('span', { className: 'tz-badge tz-badge-loss', style: { padding: '1px 6px', fontSize: '10px' } }, `${metrics.losingDays}L`),
          ),
        ),
        gaugeHost,
      );
      card.append(header, bodyRow);
      trackChart(
        renderWinRateGauge(gaugeHost, winPct, lossPct, bePct, {
          compact: true,
          showLegend: false,
          width: 92,
          height: 54,
          thickness: 8,
          label: '',
        }),
      );
      return card;
    }

    if (widget.type === 'kpi_avg_win_loss') {
      const ratioStr =
        metrics.avgLoss > 0
          ? `${metrics.avgWinLossRatio.toFixed(2)}x`
          : metrics.avgWin > 0
            ? '∞'
            : '0.00x';
      const barHost = h('div', { style: { width: '100%' } });
      header.appendChild(
        h(
          'span',
          { className: 'text-sm font-bold num text-primary' },
          ratioStr,
        ),
      );
      card.append(header, barHost);
      trackChart(
        renderAvgWinLossBar(barHost, metrics.avgWin, metrics.avgLoss, '', {
          compact: true,
          showHeader: false,
          showValues: true,
          valueFormatter: (v) => fmtMoneyStrict(v, mode, currency, true, false, metrics.initialBalance),
        }),
      );
      return card;
    }

    if (widget.type === 'kpi_drawdown') {
      const ddPct = Math.min(100, metrics.maxDrawdownPct);
      const tone = ddPct >= 10 ? 'tz-progress-loss' : ddPct >= 5 ? 'tz-progress-warn' : 'tz-progress-profit';
      header.appendChild(
        h(
          'span',
          { className: clsx('tz-badge', ddPct >= 8 ? 'tz-badge-loss' : ddPct >= 4 ? 'tz-badge-warn' : 'tz-badge-neutral'), style: { fontSize: '10px' } },
          mode === 'privacy' ? '••••' : `${metrics.maxDrawdownPct.toFixed(2)}%`,
        ),
      );
      const val = h(
        'div',
        { className: clsx('tz-kpi-value', compact ? 'text-xl' : '', mode === 'privacy' ? 'text-primary' : metrics.maxDrawdown > 0 ? 'text-loss' : 'text-primary'), style: compact ? { fontSize: '1.2rem' } : undefined },
        mode === 'privacy'
          ? '••••'
          : metrics.maxDrawdown > 0
            ? fmtMoneyStrict(-metrics.maxDrawdown, mode, currency, false, true, metrics.initialBalance)
            : fmtMoneyStrict(0, mode, currency, false, false, metrics.initialBalance),
      );
      const bar = h(
        'div',
        { className: 'tz-progress', style: { height: '5px' } },
        h('div', { className: clsx('tz-progress-bar', tone), style: { width: `${Math.max(4, Math.min(100, ddPct * 5))}%` } }),
      );
      const meta = h(
        'div',
        { className: 'tz-kpi-meta' },
        h(
          'span',
          { className: 'num' },
          mode === 'privacy'
            ? 'Current DD: ••••'
            : `Current DD: ${fmtMoneyStrict(-metrics.currentDrawdown, mode, currency, true, metrics.currentDrawdown > 0, metrics.initialBalance)} (${metrics.currentDrawdownPct.toFixed(1)}%)`,
        ),
        metrics.worstDayDate
          ? h('span', { className: 'text-2xs text-subtle' }, `Worst ${formatDate(metrics.worstDayDate, 'short')}`)
          : null,
      );
      card.append(header, val, bar, meta);
      return card;
    }

    if (widget.type === 'kpi_expectancy') {
      header.appendChild(
        h(
          'span',
          { className: clsx('tz-badge', mode === 'privacy' ? 'tz-badge-neutral' : metrics.avgRealizedR >= 0 ? 'tz-badge-win' : 'tz-badge-loss'), style: { fontSize: '10px' } },
          mode === 'privacy' ? '••••' : `Avg ${formatR(metrics.avgRealizedR)}`,
        ),
      );
      const expHeadline = isUnitMode(mode) && avgUnits !== undefined ? avgUnits : mode === 'r_multiple' ? metrics.avgRealizedR : metrics.expectancy;
      const val = h(
        'div',
        { className: clsx('tz-kpi-value', mode === 'privacy' ? 'text-primary' : pnlToneClass(expHeadline)), style: compact ? { fontSize: '1.2rem' } : undefined },
        fmtPnl(metrics.expectancy, mode, currency, {
          initialBalance: metrics.initialBalance,
          totalR: metrics.avgRealizedR,
          unitValue: avgUnits,
          signed: true,
        }),
      );
      const meta = h(
        'div',
        { className: 'tz-kpi-meta' },
        h('span', { className: 'num' }, mode === 'privacy' ? 'Total R: ••••' : `Total R: ${formatR(metrics.totalR)}`),
        h('span', { className: 'num text-subtle' }, mode === 'privacy' ? 'SQN ••••' : `SQN ${metrics.sqn.toFixed(2)}`),
      );
      card.append(header, val, meta);
      return card;
    }

    // kpi_recovery_factor
    const isInfiniteRecovery = metrics.maxDrawdown <= 0 && metrics.netPnl > 0;
    const recText =
      metrics.maxDrawdown > 0
        ? `${metrics.recoveryFactor.toFixed(2)}x`
        : isInfiniteRecovery
          ? '∞'
          : '0.00x';
    const tierLabel =
      isInfiniteRecovery || metrics.recoveryFactor >= 4 ? 'Elite' : metrics.recoveryFactor >= 2 ? 'Strong' : metrics.recoveryFactor >= 1 ? 'Fair' : 'Watch';
    const tierBadge =
      isInfiniteRecovery || metrics.recoveryFactor >= 4 ? 'tz-badge-brand' : metrics.recoveryFactor >= 2 ? 'tz-badge-win' : metrics.recoveryFactor >= 1 ? 'tz-badge-warn' : 'tz-badge-loss';
    header.appendChild(
      h('span', { className: clsx('tz-badge', tierBadge), style: { fontSize: '10px' } }, tierLabel),
    );
    const val = h(
      'div',
      { className: 'tz-kpi-value', style: compact ? { fontSize: '1.2rem' } : undefined },
      recText,
    );
    const meta = h(
      'div',
      { className: 'tz-kpi-meta' },
      h(
        'span',
        { className: 'num' },
        mode === 'privacy'
          ? 'Balance ••••'
          : mode === 'dollars'
            ? `Balance ${formatCurrency(metrics.currentBalance, currency, { compact: true, signed: false })}`
            : `Net ${fmtPnl(metrics.netPnl, mode, currency, { initialBalance: metrics.initialBalance, totalR: metrics.totalR, unitValue: totalUnits, compact: true, signed: true })}`,
      ),
      h('span', { className: 'num text-subtle' }, `Sharpe ${metrics.sharpeApprox.toFixed(2)}`),
    );
    card.append(header, val, meta);
    return card;
  };

  /* -------------------- Lower Widget Card Builders -------------------- */

  const buildZellaScoreWidget = (metrics: DashboardMetrics): HTMLElement => {
    const zs = metrics.zellaScore;
    const radarHost = h('div', { style: { width: '100%' } });
    const gradeClass =
      zs.score >= 85 ? 'tz-badge-brand' : zs.score >= 70 ? 'tz-badge-win' : zs.score >= 55 ? 'tz-badge-info' : 'tz-badge-warn';

    const infoToggleBtn = h(
      'button',
      {
        type: 'button',
        className: clsx('tz-btn tz-btn-ghost tz-btn-sm', uiState.zellaInfoOpen && 'text-brand'),
        style: { height: '24px', padding: '0 7px', fontSize: '11px', gap: '4px' },
        onClick: (e: Event) => {
          e.stopPropagation();
          uiState.zellaInfoOpen = !uiState.zellaInfoOpen;
          rerenderLocal();
        },
      },
      icon('help-circle', 13),
      'How it works',
    );

    const card = h(
      'div',
      { className: 'tz-card relative' },
      h(
        'div',
        { className: 'tz-card-header' },
        h(
          'div',
          { className: 'flex-col min-w-0' },
          h(
            'div',
            { className: 'tz-card-title' },
            'Zella Score',
            h('span', { className: clsx('tz-badge', gradeClass) }, zs.grade),
          ),
          h('div', { className: 'tz-card-subtitle' }, '6-axis composite trading edge'),
        ),
        h(
          'div',
          { className: 'flex items-center gap-2 shrink-0' },
          h(
            'span',
            { className: 'font-display font-bold text-xl num', style: { color: 'var(--brand)' } },
            String(zs.score),
          ),
          infoToggleBtn,
        ),
      ),
      h(
        'div',
        { className: 'tz-card-body', style: { paddingTop: '10px', paddingBottom: '12px' } },
        radarHost,
        uiState.zellaInfoOpen
          ? h(
              'div',
              {
                className: 'animate-fade-in',
                style: {
                  marginTop: '10px',
                  padding: '10px 12px',
                  borderRadius: 'var(--radius-md)',
                  background: 'var(--bg-subtle)',
                  border: '1px solid var(--border)',
                  fontSize: '11px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '5px',
                },
              },
              h('div', { className: 'font-semibold text-primary' }, 'Official TradeZella Weights'),
              ...[
                ['Profit Factor', '25%', zs.components.profitFactorScore],
                ['Avg Win / Loss Ratio', '20%', zs.components.avgWinLossScore],
                ['Max Drawdown', '20%', zs.components.maxDrawdownScore],
                ['Trade Win %', '15%', zs.components.winRateScore],
                ['Recovery Factor', '10%', zs.components.recoveryFactorScore],
                ['Consistency Score', '10%', zs.components.consistencyScore],
              ].map(([label, wt, val]) =>
                h(
                  'div',
                  { className: 'flex items-center justify-between num' },
                  h('span', { className: 'text-secondary' }, `${label} (${wt})`),
                  h('span', { className: 'font-semibold text-primary' }, `${Number(val).toFixed(0)} / 100`),
                ),
              ),
            )
          : null,
      ),
    );

    trackChart(
      renderZellaRadar(radarHost, zs.score, zs.components, {
        height: 196,
        showBar: true,
        compact: true,
      }),
    );
    return card;
  };

  const buildCumulativePnlWidget = (
    daily: DailyAggregate[],
    metrics: DashboardMetrics,
    mode: DashboardViewMode,
    currency: AppState['settings']['currency'],
    closedTrades: Trade[],
  ): HTMLElement => {
    const chartHost = h('div', { style: { width: '100%', minHeight: '220px' } });
    const rSeries = buildDailyRSeries(daily);
    const unitSeries = isUnitMode(mode) ? buildDailyUnitSeries(daily, mode) : null;
    const totalUnits = isUnitMode(mode) ? sumTradesUnitValue(closedTrades, mode).total : undefined;
    const points = daily.map((d, i) => {
      const y =
        mode === 'r_multiple'
          ? rSeries[i]
          : unitSeries
            ? unitSeries[i]
            : aggregateUnitValue(d, mode, metrics.initialBalance, true);
      const dayUnit = isUnitMode(mode) ? sumTradesUnitValue(d.trades, mode).total : undefined;
      return {
        label: formatDate(d.date, 'short'),
        value: y,
        tooltipLines: [
          `Daily: ${fmtPnl(d.netPnl, mode, currency, { initialBalance: metrics.initialBalance, totalR: d.totalR, unitValue: dayUnit })}`,
          `${d.tradeCount} trades · ${d.winRate.toFixed(0)}% WR`,
        ],
      };
    });

    const card = h(
      'div',
      { className: 'tz-card' },
      h(
        'div',
        { className: 'tz-card-header' },
        h(
          'div',
          { className: 'flex-col min-w-0' },
          h('div', { className: 'tz-card-title' }, 'Daily Net Cumulative P&L', getInfoTipButton('Cumulative net equity curve with dynamic emerald/coral zero-split fill.')),
          h('div', { className: 'tz-card-subtitle' }, `${daily.length} active trading days`),
        ),
        h(
          'span',
          { className: clsx('tz-badge', mode === 'privacy' ? 'tz-badge-neutral' : (isUnitMode(mode) ? (totalUnits ?? 0) : mode === 'r_multiple' ? metrics.totalR : metrics.netPnl) >= 0 ? 'tz-badge-win' : 'tz-badge-loss') },
          fmtPnl(metrics.netPnl, mode, currency, { initialBalance: metrics.initialBalance, totalR: metrics.totalR, unitValue: totalUnits, compact: true }),
        ),
      ),
      h('div', { className: 'tz-card-body', style: { display: 'flex', alignItems: 'center' } }, chartHost),
    );

    trackChart(
      renderAreaChart(chartHost, points, {
        height: 235,
        curve: 'smooth',
        showZeroLine: true,
        valueFormatter: (v) =>
          mode === 'privacy'
            ? '••••'
            : mode === 'percentage'
              ? formatPercent(v, 2, true)
              : mode === 'r_multiple'
                ? formatR(v, 2, true)
                : isUnitMode(mode)
                  ? formatUnitValue(v, mode, false, true)
                  : formatCurrency(v, currency, { signed: true, compact: true }),
        yTickFormatter: (v) =>
          mode === 'privacy'
            ? '••'
            : mode === 'percentage'
              ? `${v.toFixed(1)}%`
              : mode === 'r_multiple'
                ? `${v.toFixed(0)}R`
                : isUnitMode(mode)
                  ? formatUnitValue(v, mode, true, v < 0)
                  : formatCurrency(v, currency, { compact: true, signed: v < 0 }),
      }),
    );
    return card;
  };

  const buildDailyNetPnlWidget = (
    daily: DailyAggregate[],
    metrics: DashboardMetrics,
    mode: DashboardViewMode,
    currency: AppState['settings']['currency'],
    closedTrades: Trade[],
  ): HTMLElement => {
    const chartHost = h('div', { style: { width: '100%', minHeight: '220px' } });
    const rSeries = buildDailyRSeries(daily);
    const unitSeries = isUnitMode(mode) ? buildDailyUnitSeries(daily, mode) : null;
    const totalUnits = isUnitMode(mode) ? sumTradesUnitValue(closedTrades, mode).total : undefined;
    const avgDailyR = metrics.totalTradingDays > 0 ? metrics.totalR / metrics.totalTradingDays : 0;
    const avgDailyUnit =
      totalUnits !== undefined && metrics.totalTradingDays > 0
        ? totalUnits / metrics.totalTradingDays
        : undefined;

    const toggle = h(
      'div',
      { className: 'tz-segmented' },
      h(
        'button',
        {
          type: 'button',
          className: uiState.dailyChartMode === 'bars' ? 'active' : '',
          onClick: () => {
            uiState.dailyChartMode = 'bars';
            rerenderLocal();
          },
        },
        'Bars',
      ),
      h(
        'button',
        {
          type: 'button',
          className: uiState.dailyChartMode === 'combo' ? 'active' : '',
          onClick: () => {
            uiState.dailyChartMode = 'combo';
            rerenderLocal();
          },
        },
        'Combo',
      ),
    );

    const card = h(
      'div',
      { className: 'tz-card' },
      h(
        'div',
        { className: 'tz-card-header' },
        h(
          'div',
          { className: 'flex-col min-w-0' },
          h(
            'div',
            { className: 'tz-card-title' },
            uiState.dailyChartMode === 'combo' ? 'Daily & Cumulative P&L' : 'Net Daily P&L',
          ),
          h(
            'div',
            { className: 'tz-card-subtitle num' },
            `Avg ${fmtPnl(metrics.avgDailyPnl, mode, currency, {
              initialBalance: metrics.initialBalance,
              totalR: avgDailyR,
              unitValue: avgDailyUnit,
              compact: true,
            })} / day`,
          ),
        ),
        toggle,
      ),
      h('div', { className: 'tz-card-body', style: { display: 'flex', alignItems: 'center' } }, chartHost),
    );

    const valFmt = (v: number) =>
      mode === 'privacy'
        ? '••••'
        : mode === 'percentage'
          ? formatPercent(v, 2, true)
          : mode === 'r_multiple'
            ? formatR(v, 2, true)
            : isUnitMode(mode)
              ? formatUnitValue(v, mode, false, true)
              : formatCurrency(v, currency, { signed: true, compact: true });

    const tickFmt = (v: number) =>
      mode === 'privacy'
        ? '••'
        : mode === 'percentage'
          ? `${v.toFixed(1)}%`
          : mode === 'r_multiple'
            ? `${v.toFixed(0)}R`
            : isUnitMode(mode)
              ? formatUnitValue(v, mode, true, v < 0)
              : formatCurrency(v, currency, { compact: true, signed: v < 0 });

    if (uiState.dailyChartMode === 'combo') {
      const comboData = daily.map((d, i) => ({
        label: formatDate(d.date, 'short'),
        barValue:
          mode === 'r_multiple'
            ? d.totalR
            : aggregateUnitValue(d, mode, metrics.initialBalance, false),
        lineValue:
          mode === 'r_multiple'
            ? rSeries[i]
            : unitSeries
              ? unitSeries[i]
              : aggregateUnitValue(d, mode, metrics.initialBalance, true),
        tooltipLines: [`${d.tradeCount} trades · ${d.winRate.toFixed(0)}% WR`],
      }));
      trackChart(
        renderComboBarAreaChart(chartHost, comboData, {
          height: 235,
          barFormatter: valFmt,
          lineFormatter: valFmt,
          barTickFormatter: tickFmt,
          lineTickFormatter: tickFmt,
          barLabel: 'Daily P&L',
          lineLabel: 'Cumulative',
        }),
      );
    } else {
      const bars = daily.map((d) => ({
        label: formatDate(d.date, 'short'),
        value:
          mode === 'r_multiple'
            ? d.totalR
            : aggregateUnitValue(d, mode, metrics.initialBalance, false),
        tooltipLines: [`${d.tradeCount} trades · ${d.winCount}W / ${d.lossCount}L (${d.winRate.toFixed(0)}%)`],
      }));
      trackChart(
        renderBarChart(chartHost, bars, {
          height: 235,
          valueFormatter: valFmt,
          yTickFormatter: tickFmt,
        }),
      );
    }

    return card;
  };

  const buildCalendarWidget = (
    filteredTrades: Trade[],
    state: AppState,
    mode: DashboardViewMode,
    refDateKey: string,
  ): HTMLElement => {
    const currency = state.settings.currency;
    const cal = buildCalendarMonth(
      filteredTrades,
      uiState.calendarYear,
      uiState.calendarMonth,
      state.journalEntries,
      refDateKey,
    );

    const effectiveR = uiState.calendarShowR || mode === 'r_multiple';
    const effectiveUnit = !effectiveR && isUnitMode(mode);

    const cellUnitTotal = (cell: CalendarDayCell): number =>
      effectiveUnit && cell.aggregate ? sumTradesUnitValue(cell.aggregate.trades, mode).total : 0;

    const cellDisplayVal = (cell: CalendarDayCell): number =>
      effectiveR ? cell.totalR : effectiveUnit ? cellUnitTotal(cell) : cell.netPnl;

    const monthTotalR = cal.weeks.reduce(
      (s, w) => s + w.days.filter((d) => d.inCurrentMonth).reduce((a, b) => a + b.totalR, 0),
      0,
    );
    const monthTotalUnits = cal.weeks.reduce(
      (s, w) => s + w.days.filter((d) => d.inCurrentMonth).reduce((a, b) => a + cellUnitTotal(b), 0),
      0,
    );
    const monthDisplayVal = effectiveR ? monthTotalR : effectiveUnit ? monthTotalUnits : cal.monthTotalPnl;

    const fmtCalVal = (usdVal: number, displayVal: number, compact: boolean): string => {
      if (mode === 'privacy') return '••••';
      if (effectiveR) return formatR(displayVal, compact ? 1 : 2, true);
      if (effectiveUnit && isUnitMode(mode)) return formatUnitValue(displayVal, mode, compact, true);
      return fmtMoneyStrict(usdVal, mode, currency, compact, true, undefined, displayVal);
    };

    const maxAbsFloor = effectiveR ? 1 : effectiveUnit ? 10 : 250;
    const maxAbsMonth = Math.max(
      maxAbsFloor,
      ...cal.weeks.flatMap((w) =>
        w.days.filter((d) => d.inCurrentMonth && d.tradeCount > 0).map((d) => Math.abs(cellDisplayVal(d))),
      ),
    );

    const shiftMonth = (delta: number) => {
      const dt = new Date(Date.UTC(uiState.calendarYear, uiState.calendarMonth + delta, 1));
      uiState.calendarYear = dt.getUTCFullYear();
      uiState.calendarMonth = dt.getUTCMonth();
      rerenderLocal();
    };

    const navBar = h(
      'div',
      { className: 'tz-cal-header' },
      h(
        'div',
        { className: 'flex items-center gap-2 flex-wrap' },
        h(
          'div',
          { className: 'tz-btn-group' },
          h(
            'button',
            { type: 'button', className: 'tz-btn tz-btn-ghost tz-btn-icon tz-btn-sm', title: 'Previous month', onClick: () => shiftMonth(-1) },
            icon('chevron-left', 15),
          ),
          h(
            'button',
            { type: 'button', className: 'tz-btn tz-btn-ghost tz-btn-icon tz-btn-sm', title: 'Next month', onClick: () => shiftMonth(1) },
            icon('chevron-right', 15),
          ),
        ),
        h('h3', { className: 'font-display font-bold text-md', style: { minWidth: '132px' } }, cal.monthLabel),
        h(
          'button',
          {
            type: 'button',
            className: 'tz-btn tz-btn-secondary tz-btn-sm',
            onClick: () => {
              const ym = parseDateKeyYearMonth(refDateKey);
              uiState.calendarYear = ym.year;
              uiState.calendarMonth = ym.month;
              rerenderLocal();
            },
          },
          'Today',
        ),
      ),
      h(
        'div',
        { className: 'flex items-center gap-2 flex-wrap' },
        h(
          'span',
          {
            className: 'tz-cal-stats-pill',
            style: {
              background: mode === 'privacy' ? 'var(--bg-subtle)' : monthDisplayVal >= 0 ? 'var(--profit-bg)' : 'var(--loss-bg)',
              borderColor: mode === 'privacy' ? 'var(--border)' : monthDisplayVal >= 0 ? 'var(--profit-border)' : 'var(--loss-border)',
              color: mode === 'privacy' ? 'var(--text-primary)' : monthDisplayVal >= 0 ? 'var(--profit-strong)' : 'var(--loss-strong)',
            },
          },
          `Monthly: ${fmtCalVal(cal.monthTotalPnl, monthDisplayVal, false)}`,
        ),
        h('span', { className: 'tz-cal-stats-pill text-secondary' }, `${cal.monthTradingDays} days`),
        h(
          'span',
          { className: clsx('tz-badge', cal.monthWinRate >= 50 ? 'tz-badge-win' : 'tz-badge-neutral') },
          `WR ${cal.monthWinRate.toFixed(0)}%`,
        ),
        h(
          'button',
          {
            type: 'button',
            className: clsx('tz-chip', uiState.calendarShowR && 'tz-chip-active'),
            style: { height: '26px', fontSize: '11px', padding: '0 9px' },
            onClick: () => {
              uiState.calendarShowR = !uiState.calendarShowR;
              rerenderLocal();
            },
          },
          uiState.calendarShowR ? 'Showing R' : 'Show R',
        ),
        h(
          'button',
          {
            type: 'button',
            className: clsx('tz-chip', uiState.calendarShowWinPct && 'tz-chip-active'),
            style: { height: '26px', fontSize: '11px', padding: '0 9px' },
            onClick: () => {
              uiState.calendarShowWinPct = !uiState.calendarShowWinPct;
              rerenderLocal();
            },
          },
          'Win %',
        ),
      ),
    );

    const grid = h('div', { className: 'tz-cal-grid' });
    ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Weekly'].forEach((wd) => {
      grid.appendChild(h('div', { className: 'tz-cal-weekday' }, wd));
    });

    const cellFillBg = (cell: CalendarDayCell): string | undefined => {
      if (cell.tradeCount === 0 || !cell.inCurrentMonth) return undefined;
      const val = cellDisplayVal(cell);
      const ratio = Math.abs(val) / maxAbsMonth;
      if (val > 0) {
        if (ratio > 0.6) return 'var(--calendar-win-3)';
        if (ratio > 0.28) return 'var(--calendar-win-2)';
        return 'var(--calendar-win-1)';
      }
      if (val < 0) {
        if (ratio > 0.6) return 'var(--calendar-loss-3)';
        if (ratio > 0.28) return 'var(--calendar-loss-2)';
        return 'var(--calendar-loss-1)';
      }
      return 'var(--calendar-be)';
    };

    for (const week of cal.weeks) {
      for (const cell of week.days) {
        const hasTrades = cell.tradeCount > 0;
        const val = cellDisplayVal(cell);
        const toneClass = !hasTrades
          ? ''
          : val > 0
            ? 'tz-cal-cell-win'
            : val < 0
              ? 'tz-cal-cell-loss'
              : 'tz-cal-cell-be';
        const btn = h(
          'button',
          {
            type: 'button',
            className: clsx(
              'tz-cal-cell',
              !cell.inCurrentMonth && 'tz-cal-cell-outside',
              toneClass,
              cell.isToday && 'tz-cal-cell-today',
            ),
            style: cellFillBg(cell) ? { background: cellFillBg(cell) } : undefined,
            title: hasTrades
              ? `${cell.date}: ${fmtCalVal(cell.netPnl, val, false)} · ${cell.tradeCount} trade(s) — Click for Daily Journal`
              : `${cell.date} — Click to open Daily Journal`,
            onClick: () => setRoute('daily-journal', { date: cell.date }),
          },
          h(
            'div',
            { className: 'tz-cal-day-num' },
            h(
              'span',
              {
                style: cell.isToday
                  ? {
                      color: 'var(--brand)',
                      fontWeight: '800',
                    }
                  : undefined,
              },
              cell.isToday ? `${cell.dayOfMonth} •` : String(cell.dayOfMonth),
            ),
            cell.hasJournal
              ? h(
                  'span',
                  {
                    title: cell.journalReviewed ? 'Journal Reviewed' : 'Has Daily Journal Note',
                    style: { color: cell.journalReviewed ? 'var(--profit-strong)' : 'var(--brand)' },
                  },
                  icon('file-text', 11),
                )
              : null,
          ),
          hasTrades
            ? h(
                'div',
                { className: 'flex-col', style: { gap: '2px', marginTop: '4px', minWidth: '0' } },
                h(
                  'div',
                  {
                    className: clsx(
                      'tz-cal-day-pnl truncate',
                      mode === 'privacy' ? 'text-primary' : val > 0 ? 'text-profit' : val < 0 ? 'text-loss' : 'text-secondary',
                    ),
                  },
                  fmtCalVal(cell.netPnl, val, true),
                ),
                h(
                  'div',
                  { className: 'tz-cal-day-meta' },
                  `${cell.tradeCount} ${cell.tradeCount === 1 ? 'tr' : 'trs'}${uiState.calendarShowWinPct ? ` · ${cell.winRate.toFixed(0)}%` : ''}`,
                ),
              )
            : h('div', { style: { height: '14px' } }),
        );
        grid.appendChild(btn);
      }

      // Weekly Summary Column
      const weekR = week.days
        .filter((d) => d.inCurrentMonth)
        .reduce((sum, d) => sum + d.totalR, 0);
      const weekUnits = week.days
        .filter((d) => d.inCurrentMonth)
        .reduce((sum, d) => sum + cellUnitTotal(d), 0);
      const weekVal = effectiveR ? weekR : effectiveUnit ? weekUnits : week.netPnl;
      const weekTint =
        week.tradingDays === 0
          ? 'var(--bg-subtle)'
          : weekVal > 0
            ? 'var(--profit-bg)'
            : weekVal < 0
              ? 'var(--loss-bg)'
              : 'var(--bg-subtle)';
      const weekBorder =
        week.tradingDays === 0
          ? 'var(--border-subtle)'
          : weekVal > 0
            ? 'var(--profit-border)'
            : weekVal < 0
              ? 'var(--loss-border)'
              : 'var(--border)';

      grid.appendChild(
        h(
          'div',
          {
            className: 'tz-cal-week-summary',
            style: { background: weekTint, borderColor: weekBorder },
          },
          h('span', { className: 'text-2xs font-semibold text-muted uppercase' }, week.label),
          h(
            'span',
            {
              className: clsx(
                'font-display font-bold num text-sm',
                week.tradingDays === 0
                  ? 'text-subtle'
                  : mode === 'privacy'
                    ? 'text-primary'
                    : weekVal > 0
                      ? 'text-profit'
                      : weekVal < 0
                        ? 'text-loss'
                        : 'text-secondary',
              ),
            },
            week.tradingDays === 0 ? '—' : fmtCalVal(week.netPnl, weekVal, true),
          ),
          h(
            'span',
            { className: 'text-2xs text-muted num' },
            week.tradingDays > 0 ? `${week.tradingDays}d · ${week.tradeCount}t` : 'No trades',
          ),
        ),
      );
    }

    return h(
      'div',
      { className: 'tz-card' },
      h(
        'div',
        { className: 'tz-card-body' },
        navBar,
        grid,
      ),
    );
  };

  const buildProgressTrackerWidget = (
    state: AppState,
    refDateKey: string,
    initialBalance: number,
  ): HTMLElement => {
    const scopedTrades = state.trades.filter((t) => {
      if (t.status === 'Open') return false;
      if (!state.filters.includeBacktest && t.isBacktest) return false;
      if (state.filters.accountIds.length > 0 && !state.filters.accountIds.includes(t.accountId)) return false;
      return true;
    });
    const summary = buildProgressTracker(scopedTrades, state.journalEntries, state.playbooks, 70, refDateKey, initialBalance);
    const heatmapHost = h('div', { style: { width: '100%', overflowX: 'auto' } });

    const cells = summary.days.map((d) => ({
      date: d.date,
      score: d.score,
      label: `${formatDate(d.date, 'short')} — Adherence ${d.score}%${d.journalDone ? ' · Journaled' : ''}${d.noMistakes ? ' · Clean' : ''}`,
      colorLevel: d.score === 0 ? 0 : d.score < 40 ? 1 : d.score < 65 ? 2 : d.score < 85 ? 3 : 4,
    }));

    const card = h(
      'div',
      { className: 'tz-card' },
      h(
        'div',
        { className: 'tz-card-header' },
        h(
          'div',
          { className: 'flex-col min-w-0' },
          h('div', { className: 'tz-card-title' }, 'Progress Tracker'),
          h('div', { className: 'tz-card-subtitle' }, 'Rule adherence & daily habits'),
        ),
        h(
          'span',
          { className: 'tz-badge tz-badge-warn', style: { gap: '4px' } },
          icon('flame', 12),
          `${summary.currentStreak}d streak`,
        ),
      ),
      h(
        'div',
        { className: 'tz-card-body flex-col gap-3' },
        h(
          'div',
          { className: 'flex items-center justify-between gap-2' },
          h(
            'div',
            { className: 'flex-col' },
            h('span', { className: 'text-2xs text-muted uppercase font-semibold' }, 'Today Score'),
            h('span', { className: 'font-display font-bold text-xl num text-primary' }, `${summary.todayScore}%`),
          ),
          h(
            'div',
            { className: 'flex-col items-end' },
            h('span', { className: 'text-2xs text-muted uppercase font-semibold' }, 'Avg Adherence'),
            h('span', { className: 'font-display font-bold text-lg num text-profit' }, `${summary.averageScore.toFixed(0)}%`),
          ),
        ),
        h(
          'div',
          { className: 'tz-progress' },
          h('div', {
            className: clsx('tz-progress-bar', summary.todayScore >= 70 ? 'tz-progress-profit' : summary.todayScore >= 40 ? 'tz-progress-warn' : 'tz-progress-brand'),
            style: { width: `${Math.max(4, summary.todayScore)}%` },
          }),
        ),
        heatmapHost,
      ),
      h(
        'div',
        { className: 'tz-card-footer flex items-center justify-between gap-2' },
        h('span', { className: 'text-2xs text-muted num' }, `Longest: ${summary.longestStreak} days`),
        h(
          'button',
          {
            type: 'button',
            className: 'tz-btn tz-btn-secondary tz-btn-sm',
            onClick: () => setRoute('daily-journal', { date: refDateKey }),
          },
          'Open Daily Journal',
          icon('arrow-right', 13),
        ),
      ),
    );

    trackChart(
      renderProgressHeatmap(heatmapHost, cells, {
        rows: 7,
        cellSize: 13,
        gap: 3,
        showLegend: true,
        showDayLabels: true,
        onCellClick: (c) => setRoute('daily-journal', { date: c.date }),
      }),
    );
    return card;
  };

  const buildRecentTradesWidget = (
    filteredWithOpen: Trade[],
    mode: DashboardViewMode,
    currency: AppState['settings']['currency'],
  ): HTMLElement => {
    const openTrades = filteredWithOpen
      .filter((t) => t.status === 'Open')
      .sort((a, b) => new Date(b.openTime).getTime() - new Date(a.openTime).getTime());
    const recentClosed = filteredWithOpen
      .filter((t) => t.status !== 'Open')
      .sort((a, b) => new Date(b.closeTime ?? b.openTime).getTime() - new Date(a.closeTime ?? a.openTime).getTime())
      .slice(0, 6);

    const effectiveRecentTab: 'recent' | 'open' =
      !uiState.recentTabExplicit && recentClosed.length === 0 && openTrades.length > 0
        ? 'open'
        : uiState.recentTab;
    const activeList = effectiveRecentTab === 'open' ? openTrades : recentClosed;

    const tabs = h(
      'div',
      { className: 'tz-segmented' },
      h(
        'button',
        {
          type: 'button',
          className: effectiveRecentTab === 'recent' ? 'active' : '',
          onClick: () => {
            uiState.recentTab = 'recent';
            uiState.recentTabExplicit = true;
            rerenderLocal();
          },
        },
        'Recent',
      ),
      h(
        'button',
        {
          type: 'button',
          className: effectiveRecentTab === 'open' ? 'active' : '',
          onClick: () => {
            uiState.recentTab = 'open';
            uiState.recentTabExplicit = true;
            rerenderLocal();
          },
        },
        `Open (${openTrades.length})`,
      ),
    );

    const listEl = h('div', { className: 'flex-col', style: { gap: '6px' } });
    if (activeList.length === 0) {
      listEl.appendChild(
        h(
          'div',
          { className: 'tz-empty', style: { padding: '28px 12px' } },
          h('span', { className: 'text-xs text-muted' }, effectiveRecentTab === 'open' ? 'No open positions in active filter.' : 'No recent closed trades.'),
        ),
      );
    } else {
      for (const t of activeList) {
        const sparkWrap = h('div', { style: { width: '58px', flexShrink: '0' } });
        const sparkColor =
          t.status === 'Open' ? 'var(--info)' : t.netPnl > 0 ? 'var(--profit)' : t.netPnl < 0 ? 'var(--loss)' : '#9ca3af';
        setHtml(sparkWrap, renderMiniSparkline(buildTradeMiniSpark(t), 58, 22, sparkColor));

        listEl.appendChild(
          h(
            'button',
            {
              type: 'button',
              onClick: () => setRoute('trade-detail', { tradeId: t.id }),
              style: {
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '8px',
                padding: '8px 10px',
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--border-subtle)',
                background: 'var(--bg-surface)',
                cursor: 'pointer',
                textAlign: 'left',
                width: '100%',
                transition: 'background-color 140ms ease, border-color 140ms ease',
              },
              onMouseenter: (e: Event) => {
                const el = e.currentTarget as HTMLElement;
                el.style.background = 'var(--bg-table-row-hover)';
                el.style.borderColor = 'var(--border)';
              },
              onMouseleave: (e: Event) => {
                const el = e.currentTarget as HTMLElement;
                el.style.background = 'var(--bg-surface)';
                el.style.borderColor = 'var(--border-subtle)';
              },
            },
            h(
              'div',
              { className: 'flex items-center gap-2 min-w-0 flex-1' },
              h('span', { className: t.side === 'Long' ? 'tz-pill-long' : 'tz-pill-short' }, t.side === 'Long' ? 'L' : 'S'),
              h(
                'div',
                { className: 'flex-col min-w-0' },
                h(
                  'div',
                  { className: 'flex items-center gap-1' },
                  h('span', { className: 'font-semibold text-sm text-primary truncate' }, t.symbol),
                  t.status === 'Open' ? h('span', { className: 'tz-badge tz-badge-open', style: { fontSize: '9px', padding: '0 5px' } }, 'OPEN') : null,
                ),
                h(
                  'span',
                  { className: 'text-2xs text-muted truncate' },
                  `${formatDate(t.closeTime ?? t.openTime, 'short')} · ${t.setup ?? t.assetClass}`,
                ),
              ),
            ),
            sparkWrap,
            h(
              'div',
              { className: 'flex-col items-end shrink-0 num' },
              h(
                'span',
                {
                  className: clsx(
                    'text-sm font-bold',
                    mode === 'privacy' ? 'text-primary' : pnlToneClass(t.netPnl),
                  ),
                },
                fmtPnl(t.netPnl, mode, currency, { trade: t, compact: true }),
              ),
              h(
                'span',
                { className: 'text-2xs text-muted' },
                t.status === 'Open' ? `Qty ${t.quantity}` : formatR(t.realizedR, 2, true),
              ),
            ),
          ),
        );
      }
    }

    return h(
      'div',
      { className: 'tz-card' },
      h(
        'div',
        { className: 'tz-card-header' },
        h('div', { className: 'tz-card-title' }, 'Trades Feed'),
        tabs,
      ),
      h('div', { className: 'tz-card-body', style: { padding: '12px 14px' } }, listEl),
      h(
        'div',
        { className: 'tz-card-footer flex items-center justify-between' },
        h('span', { className: 'text-2xs text-muted' }, 'Click any row for Trade Detail'),
        h(
          'button',
          {
            type: 'button',
            className: 'tz-btn tz-btn-ghost tz-btn-sm text-brand',
            style: { height: '24px', padding: '0 6px' },
            onClick: () => setRoute('trades'),
          },
          'View All',
          icon('arrow-right', 13),
        ),
      ),
    );
  };

  const buildTimePerformanceWidget = (
    closedTrades: Trade[],
    state: AppState,
    mode: DashboardViewMode,
  ): HTMLElement => {
    const currency = state.settings.currency;
    const chartHost = h('div', { style: { width: '100%', minHeight: '220px' } });
    const byHour = computeReportBreakdown(closedTrades, 'hourOfDay', state.accounts, state.playbooks);
    const bestHour =
      byHour.length > 0
        ? [...byHour].sort((a, b) => (mode === 'r_multiple' ? b.totalR - a.totalR : b.netPnl - a.netPnl))[0]
        : undefined;

    const points: Array<{
      x: number;
      y: number;
      label: string;
      color: string;
      r: number;
      tooltipLines: string[];
      __tradeId: string;
    }> = [];
    for (const t of closedTrades) {
      const dt = new Date(t.openTime);
      if (!Number.isFinite(dt.getTime())) continue;
      const unitVal = isUnitMode(mode) ? getTradeUnitValue(t, mode) : null;
      if (isUnitMode(mode) && unitVal === null) continue;
      const { hour, minute } = getNYHourMinute(dt);
      const hourDec = hour + minute / 60;
      const y =
        mode === 'r_multiple'
          ? t.realizedR
          : mode === 'percentage'
            ? t.roiPct
            : isUnitMode(mode)
              ? (unitVal as number)
              : t.netPnl;
      points.push({
        x: hourDec,
        y,
        label: `${t.symbol} · ${formatDate(t.openTime, 'short')}`,
        color: y > 0 ? 'var(--profit)' : y < 0 ? 'var(--loss)' : '#9ca3af',
        r: Math.max(4, Math.min(9, 4 + Math.abs(t.realizedR) * 1.4)),
        tooltipLines: [
          `Entry: ${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')} ET`,
          `Result: ${fmtPnl(t.netPnl, mode, currency, { trade: t, unitValue: unitVal ?? undefined })} (${formatR(t.realizedR)})`,
          `Click to inspect trade`,
        ],
        __tradeId: t.id,
      });
    }

    const card = h(
      'div',
      { className: 'tz-card' },
      h(
        'div',
        { className: 'tz-card-header' },
        h(
          'div',
          { className: 'flex-col min-w-0' },
          h('div', { className: 'tz-card-title' }, 'Trade Time Performance'),
          h('div', { className: 'tz-card-subtitle' }, 'Entry hour (ET) vs outcome'),
        ),
        bestHour
          ? h('span', { className: 'tz-badge tz-badge-win' }, `Best ${bestHour.label}`)
          : null,
      ),
      h('div', { className: 'tz-card-body' }, chartHost),
    );

    trackChart(
      renderScatterChart(chartHost, points, {
        height: 230,
        xMin: 0,
        xMax: 24,
        xTicks: [0, 4, 8, 12, 16, 20, 24],
        xFormatter: (x) => {
          const clamped = Math.max(0, Math.min(24, x));
          if (clamped >= 24) return '24:00';
          const hh = Math.floor(clamped);
          const mm = Math.round((clamped - hh) * 60);
          const adjH = mm === 60 ? hh + 1 : hh;
          const adjM = mm === 60 ? 0 : mm;
          return `${String(adjH).padStart(2, '0')}:${String(adjM).padStart(2, '0')}`;
        },
        yFormatter: (v) =>
          mode === 'privacy'
            ? '••••'
            : mode === 'r_multiple'
              ? formatR(v, 1, true)
              : mode === 'percentage'
                ? formatPercent(v, 1, true)
                : isUnitMode(mode)
                  ? formatUnitValue(v, mode, true, true)
                  : formatCurrency(v, currency, { compact: true, signed: true }),
        xLabel: 'Hour (ET)',
        showYZeroLine: true,
        onPointClick: (_pt, idx) => {
          const id = points[idx]?.__tradeId;
          if (id) setRoute('trade-detail', { tradeId: id });
        },
      }),
    );
    return card;
  };

  const buildDurationPerformanceWidget = (
    closedTrades: Trade[],
    metrics: DashboardMetrics,
    mode: DashboardViewMode,
    currency: AppState['settings']['currency'],
  ): HTMLElement => {
    const chartHost = h('div', { style: { width: '100%', minHeight: '220px' } });
    // Cap plotted visual outlier minutes nicely so intra-day trades remain crisp
    const points: Array<{
      x: number;
      y: number;
      label: string;
      color: string;
      r: number;
      tooltipLines: string[];
      __tradeId: string;
    }> = [];
    for (const t of closedTrades) {
      const unitVal = isUnitMode(mode) ? getTradeUnitValue(t, mode) : null;
      if (isUnitMode(mode) && unitVal === null) continue;
      const mins = Math.max(1, Math.min(480, t.durationMinutes));
      const y =
        mode === 'r_multiple'
          ? t.realizedR
          : mode === 'percentage'
            ? t.roiPct
            : isUnitMode(mode)
              ? (unitVal as number)
              : t.netPnl;
      points.push({
        x: mins,
        y,
        label: `${t.symbol} · ${formatDuration(t.durationMinutes)}`,
        color: y > 0 ? 'var(--profit)' : y < 0 ? 'var(--loss)' : '#9ca3af',
        r: Math.max(4, Math.min(9, 4 + Math.abs(t.realizedR) * 1.4)),
        tooltipLines: [
          `Hold: ${formatDuration(t.durationMinutes)}`,
          `Result: ${fmtPnl(t.netPnl, mode, currency, { trade: t, unitValue: unitVal ?? undefined })} (${formatR(t.realizedR)})`,
        ],
        __tradeId: t.id,
      });
    }

    const maxMins = points.reduce((m, p) => Math.max(m, p.x), 60);
    const durXMax = maxMins <= 120 ? 120 : maxMins <= 240 ? 240 : 480;
    const durXTicks =
      durXMax === 120
        ? [0, 15, 30, 60, 90, 120]
        : durXMax === 240
          ? [0, 30, 60, 120, 180, 240]
          : [0, 60, 120, 240, 360, 480];

    const card = h(
      'div',
      { className: 'tz-card' },
      h(
        'div',
        { className: 'tz-card-header' },
        h(
          'div',
          { className: 'flex-col min-w-0' },
          h('div', { className: 'tz-card-title' }, 'Trade Duration Performance'),
          h('div', { className: 'tz-card-subtitle num' }, `Avg W ${formatDuration(metrics.avgWinHoldMinutes)} · L ${formatDuration(metrics.avgLossHoldMinutes)}`),
        ),
        h('span', { className: 'tz-badge tz-badge-neutral' }, `Avg ${formatDuration(metrics.avgHoldMinutes)}`),
      ),
      h('div', { className: 'tz-card-body' }, chartHost),
    );

    trackChart(
      renderScatterChart(chartHost, points, {
        height: 230,
        xMin: 0,
        xMax: durXMax,
        xTicks: durXTicks,
        xFormatter: (x) => (x <= 0 ? '0m' : formatDuration(x)),
        yFormatter: (v) =>
          mode === 'privacy'
            ? '••••'
            : mode === 'r_multiple'
              ? formatR(v, 1, true)
              : mode === 'percentage'
                ? formatPercent(v, 1, true)
                : isUnitMode(mode)
                  ? formatUnitValue(v, mode, true, true)
                  : formatCurrency(v, currency, { compact: true, signed: true }),
        xLabel: 'Hold Time',
        showYZeroLine: true,
        onPointClick: (_pt, idx) => {
          const id = points[idx]?.__tradeId;
          if (id) setRoute('trade-detail', { tradeId: id });
        },
      }),
    );
    return card;
  };

  const buildAccountBalanceWidget = (
    daily: DailyAggregate[],
    metrics: DashboardMetrics,
    mode: DashboardViewMode,
    currency: AppState['settings']['currency'],
    closedTrades: Trade[],
  ): HTMLElement => {
    const chartHost = h('div', { style: { width: '100%', minHeight: '210px' } });
    const totalUnits = isUnitMode(mode) ? sumTradesUnitValue(closedTrades, mode).total : undefined;
    const points = daily.map((d) => ({
      label: formatDate(d.date, 'short'),
      value: d.equity,
      tooltipLines: [
        `Daily: ${fmtPnl(d.netPnl, mode, currency, {
          initialBalance: metrics.initialBalance,
          totalR: d.totalR,
          unitValue: isUnitMode(mode) ? sumTradesUnitValue(d.trades, mode).total : undefined,
          signed: true,
        })}`,
        `ROI: ${mode === 'privacy' ? '••••' : metrics.initialBalance > 0 ? formatPercent((d.cumulativePnl / metrics.initialBalance) * 100, 2, true) : '0.00%'}`,
      ],
    }));

    const balSub =
      mode === 'privacy'
        ? 'Balance ••••'
        : mode === 'dollars'
          ? `Start ${formatCurrency(metrics.initialBalance, currency, { compact: true })} → Current ${formatCurrency(metrics.currentBalance, currency, { compact: true })}`
          : `Net ${fmtPnl(metrics.netPnl, mode, currency, { initialBalance: metrics.initialBalance, totalR: metrics.totalR, unitValue: totalUnits, compact: true, signed: true })}`;

    const card = h(
      'div',
      { className: 'tz-card' },
      h(
        'div',
        { className: 'tz-card-header' },
        h(
          'div',
          { className: 'flex-col min-w-0' },
          h('div', { className: 'tz-card-title' }, 'Account Balance Curve'),
          h('div', { className: 'tz-card-subtitle num' }, balSub),
        ),
        h(
          'span',
          { className: clsx('tz-badge', metrics.roiPct >= 0 ? 'tz-badge-win' : 'tz-badge-loss') },
          mode === 'privacy' ? '••••' : formatPercent(metrics.roiPct, 2, true),
        ),
      ),
      h('div', { className: 'tz-card-body' }, chartHost),
    );

    trackChart(
      renderAreaChart(chartHost, points, {
        height: 220,
        curve: 'smooth',
        strokeColor: 'var(--brand)',
        fillColor: 'rgba(91, 74, 246, 0.16)',
        showZeroLine: false,
        valueFormatter: (v) => (mode === 'privacy' ? '••••' : formatCurrency(v, currency, { compact: false, signed: false })),
        yTickFormatter: (v) => (mode === 'privacy' ? '••' : formatCurrency(v, currency, { compact: true, signed: false })),
      }),
    );
    return card;
  };

  const buildDrawdownCurveWidget = (
    daily: DailyAggregate[],
    metrics: DashboardMetrics,
    mode: DashboardViewMode,
    currency: AppState['settings']['currency'],
  ): HTMLElement => {
    const chartHost = h('div', { style: { width: '100%', minHeight: '210px' } });
    let eodMaxDD = 0;
    for (const d of daily) {
      if (d.drawdown > eodMaxDD) eodMaxDD = d.drawdown;
    }
    const lastDay = daily[daily.length - 1];
    const eodCurrentDD = lastDay ? lastDay.drawdown : 0;
    const eodCurrentDDPct = lastDay ? lastDay.drawdownPct : 0;

    const points = daily.map((d) => ({
      label: formatDate(d.date, 'short'),
      value: -d.drawdown,
      tooltipLines: [
        `EOD Drawdown: ${mode === 'privacy' ? '••••' : `-${d.drawdownPct.toFixed(2)}%`}`,
        `Equity: ${mode === 'privacy' ? '••••' : formatCurrency(d.equity, currency, { compact: false, signed: false })}`,
      ],
    }));

    const ddMode = mode === 'privacy' ? 'privacy' : mode === 'percentage' ? 'percentage' : 'dollars';
    const card = h(
      'div',
      { className: 'tz-card' },
      h(
        'div',
        { className: 'tz-card-header' },
        h(
          'div',
          { className: 'flex-col min-w-0' },
          h('div', { className: 'tz-card-title' }, 'Drawdown Curve (EOD)'),
          h(
            'div',
            { className: 'tz-card-subtitle num' },
            mode === 'privacy'
              ? 'Current EOD DD: ••••'
              : `Current EOD DD: ${fmtMoneyStrict(-eodCurrentDD, ddMode, currency, true, eodCurrentDD > 0, metrics.initialBalance)} (${eodCurrentDDPct.toFixed(1)}%)`,
          ),
        ),
        h(
          'span',
          { className: 'tz-badge tz-badge-loss' },
          mode === 'privacy'
            ? '••••'
            : `Max EOD ${eodMaxDD > 0 ? fmtMoneyStrict(-eodMaxDD, ddMode, currency, true, true, metrics.initialBalance) : fmtMoneyStrict(0, ddMode, currency, true, false, metrics.initialBalance)}`,
        ),
      ),
      h('div', { className: 'tz-card-body' }, chartHost),
    );

    trackChart(
      renderAreaChart(chartHost, points, {
        height: 220,
        curve: 'smooth',
        drawdownMode: true,
        strokeColor: 'var(--loss)',
        fillColor: 'rgba(239, 68, 68, 0.18)',
        yMax: 0,
        valueFormatter: (v) => fmtMoneyStrict(v, ddMode, currency, false, v < 0, metrics.initialBalance),
        yTickFormatter: (v) => fmtMoneyStrict(v, ddMode, currency, true, v < 0, metrics.initialBalance),
      }),
    );
    return card;
  };

  const buildPropChallengeWidget = (
    state: AppState,
    mode: DashboardViewMode,
    currency: AppState['settings']['currency'],
  ): HTMLElement => {
    const body = h('div', {
      style: {
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
        gap: '12px',
      },
    });

    if (state.propAccounts.length === 0) {
      body.style.display = 'block';
      body.appendChild(
        h(
          'div',
          { className: 'tz-empty', style: { padding: '28px 16px' } },
          h('div', { className: 'tz-empty-icon' }, icon('shield-check', 20)),
          h('div', { className: 'tz-empty-title', style: { fontSize: '0.9rem' } }, 'No prop firm challenges yet'),
          h('div', { className: 'tz-empty-desc', style: { fontSize: '12px' } }, 'Track profit targets, daily loss limits, and trailing drawdowns in one place.'),
          h(
            'button',
            {
              type: 'button',
              className: 'tz-btn tz-btn-secondary tz-btn-sm',
              style: { marginTop: '6px' },
              onClick: () => setRoute('prop-firm'),
            },
            icon('plus', 13),
            'Add Challenge',
          ),
        ),
      );
    }

    for (const p of state.propAccounts) {
      const targetPct = p.profitTarget > 0 ? Math.max(0, Math.min(100, (p.currentProfit / p.profitTarget) * 100)) : 100;
      const dllPct = p.dailyLossLimit > 0 ? Math.max(0, Math.min(100, (p.currentDailyLoss / p.dailyLossLimit) * 100)) : 0;
      const ddPct = p.maxDrawdown > 0 ? Math.max(0, Math.min(100, (p.currentDrawdown / p.maxDrawdown) * 100)) : 0;
      const statusBadge =
        p.status === 'Passed'
          ? 'tz-badge-win'
          : p.status === 'Warning'
            ? 'tz-badge-warn'
            : p.status === 'Breached'
              ? 'tz-badge-loss'
              : 'tz-badge-info';

      const ddBarClass = ddPct >= 80 ? 'tz-progress-loss' : ddPct >= 55 ? 'tz-progress-warn' : 'tz-progress-profit';
      const dllBarClass = dllPct >= 80 ? 'tz-progress-loss' : dllPct >= 55 ? 'tz-progress-warn' : 'tz-progress-brand';

      body.appendChild(
        h(
          'button',
          {
            type: 'button',
            onClick: () => setRoute('prop-firm'),
            style: {
              textAlign: 'left',
              padding: '12px 14px',
              borderRadius: 'var(--radius-md)',
              border: '1px solid var(--border)',
              background: 'var(--bg-subtle)',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
              cursor: 'pointer',
              transition: 'border-color 140ms ease, background-color 140ms ease',
            },
          },
          h(
            'div',
            { className: 'flex items-start justify-between gap-2' },
            h(
              'div',
              { className: 'flex-col', style: { minWidth: '0', flex: '1 1 auto' } },
              h(
                'span',
                {
                  className: 'font-semibold text-sm text-primary',
                  style: { whiteSpace: 'normal', lineHeight: '1.25' },
                },
                `${p.firm} · ${p.program}`,
              ),
              h('span', { className: 'text-2xs text-muted' }, `${p.phase} · ${p.drawdownType} DD`),
            ),
            h('span', { className: clsx('tz-badge shrink-0', statusBadge) }, p.status),
          ),
          h(
            'div',
            { className: 'tz-prop-meter' },
            h(
              'div',
              { className: 'flex items-center justify-between text-2xs num' },
              h('span', { className: 'text-muted' }, 'Target'),
              h('span', { className: 'font-semibold text-primary' }, mode === 'privacy' ? '••••' : `${formatCurrency(p.currentProfit, currency, { compact: true, signed: true })} / ${formatCurrency(p.profitTarget, currency, { compact: true })} (${targetPct.toFixed(0)}%)`),
            ),
            h('div', { className: 'tz-progress', style: { height: '6px' } }, h('div', { className: 'tz-progress-bar tz-progress-profit', style: { width: `${targetPct}%` } })),
          ),
          h(
            'div',
            { className: 'tz-prop-meter' },
            h(
              'div',
              { className: 'flex items-center justify-between text-2xs num' },
              h('span', { className: 'text-muted' }, 'Max DD Used'),
              h('span', { className: 'font-semibold text-primary' }, `${ddPct.toFixed(0)}%`),
            ),
            h('div', { className: 'tz-progress', style: { height: '5px' } }, h('div', { className: clsx('tz-progress-bar', ddBarClass), style: { width: `${ddPct}%` } })),
          ),
          h(
            'div',
            { className: 'tz-prop-meter' },
            h(
              'div',
              { className: 'flex items-center justify-between text-2xs num' },
              h('span', { className: 'text-muted' }, 'Daily Loss Limit'),
              h('span', { className: 'font-semibold text-primary' }, `${dllPct.toFixed(0)}% · Day ${p.tradingDaysCompleted}/${p.minTradingDays}`),
            ),
            h('div', { className: 'tz-progress', style: { height: '5px' } }, h('div', { className: clsx('tz-progress-bar', dllBarClass), style: { width: `${dllPct}%` } })),
          ),
        ),
      );
    }

    return h(
      'div',
      { className: 'tz-card' },
      h(
        'div',
        { className: 'tz-card-header' },
        h(
          'div',
          { className: 'flex-col' },
          h('div', { className: 'tz-card-title' }, 'Prop Firm Challenges'),
          h('div', { className: 'tz-card-subtitle' }, `${state.propAccounts.length} connected accounts`),
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'tz-btn tz-btn-ghost tz-btn-sm text-brand',
            onClick: () => setRoute('prop-firm'),
          },
          'Manage',
          icon('arrow-right', 13),
        ),
      ),
      h('div', { className: 'tz-card-body' }, body),
    );
  };

  const buildReportSnapshotWidget = (
    closedTrades: Trade[],
    state: AppState,
    mode: DashboardViewMode,
  ): HTMLElement => {
    const currency = state.settings.currency;
    const initialBalance = getActiveAccountInitialBalance();
    const host = h('div', { style: { width: '100%', minHeight: '185px' } });
    const rows = [...computeReportBreakdown(closedTrades, uiState.reportDimension, state.accounts, state.playbooks)]
      .sort((a, b) => (mode === 'r_multiple' ? b.totalR - a.totalR : b.netPnl - a.netPnl))
      .slice(0, 6);

    const items = rows.map((r) => ({
      label: r.label,
      value: mode === 'r_multiple' ? r.totalR : r.netPnl,
      secondary: `${r.trades}t · ${r.winRate.toFixed(0)}% WR`,
      tooltipLines: [
        `PF: ${formatProfitFactor(r.profitFactor)} · Avg R: ${mode === 'privacy' ? '••••' : formatR(r.avgR)}`,
        `Wins: ${r.winCount} · Losses: ${r.lossCount}`,
      ],
    }));

    const seg = h(
      'div',
      { className: 'tz-segmented' },
      ...(['playbook', 'symbol', 'session'] as const).map((dim) =>
        h(
          'button',
          {
            type: 'button',
            className: uiState.reportDimension === dim ? 'active' : '',
            onClick: () => {
              uiState.reportDimension = dim;
              rerenderLocal();
            },
          },
          dim === 'playbook' ? 'Playbook' : dim === 'symbol' ? 'Symbol' : 'Session',
        ),
      ),
    );

    const card = h(
      'div',
      { className: 'tz-card' },
      h(
        'div',
        { className: 'tz-card-header' },
        h('div', { className: 'tz-card-title' }, 'Breakdown Snapshot'),
        seg,
      ),
      h('div', { className: 'tz-card-body' }, host),
      h(
        'div',
        { className: 'tz-card-footer flex items-center justify-between' },
        h('span', { className: 'text-2xs text-muted' }, `Top ${rows.length} by ${mode === 'r_multiple' ? 'Total R' : 'Net P&L'}`),
        h(
          'button',
          {
            type: 'button',
            className: 'tz-btn tz-btn-ghost tz-btn-sm text-brand',
            style: { height: '24px', padding: '0 6px' },
            onClick: () =>
              setRoute(
                'reports',
                uiState.reportDimension === 'playbook'
                  ? { reportTab: 'playbooks' }
                  : uiState.reportDimension === 'symbol'
                    ? { reportTab: 'symbol' }
                    : { reportTab: 'session' },
              ),
          },
          'Open Full Reports',
          icon('arrow-right', 13),
        ),
      ),
    );

    trackChart(
      renderHorizontalBarChart(host, items, {
        maxItems: 6,
        barHeight: 10,
        valueFormatter: (v) =>
          mode === 'privacy'
            ? '••••'
            : mode === 'r_multiple'
              ? formatR(v, 2, true)
              : mode === 'percentage'
                ? formatPercent(initialBalance > 0 ? (v / initialBalance) * 100 : 0, 2, true)
                : formatCurrency(v, currency, { compact: true, signed: true }),
        onItemClick: (_item, idx) => {
          const row = rows[idx];
          if (uiState.reportDimension === 'playbook') {
            if (row && row.key && row.key !== 'none') {
              setRoute('playbook-detail', { playbookId: row.key });
            } else {
              setRoute('playbooks');
            }
          } else if (uiState.reportDimension === 'symbol') {
            setRoute('reports', { reportTab: 'symbol' });
          } else {
            setRoute('reports', { reportTab: 'session' });
          }
        },
      }),
    );

    // Allow clean 2-line wrapping on long playbook names so zero labels truncate with ellipsis
    const listWrap = host.firstElementChild;
    if (listWrap) {
      for (const rowEl of Array.from(listWrap.children)) {
        const htmlRow = rowEl as HTMLElement;
        htmlRow.style.gridTemplateColumns = 'minmax(136px, 1.6fr) minmax(80px, 1.45fr) minmax(66px, auto)';
        const labelCol = htmlRow.firstElementChild as HTMLElement | null;
        const primarySpan = labelCol?.firstElementChild as HTMLElement | null;
        if (primarySpan) {
          primarySpan.style.whiteSpace = 'normal';
          primarySpan.style.overflow = 'visible';
          primarySpan.style.textOverflow = 'clip';
          primarySpan.style.lineHeight = '1.25';
        }
      }
    }

    return card;
  };

  const buildYearlyHeatmapWidget = (
    filteredTrades: Trade[],
    mode: DashboardViewMode,
    currency: AppState['settings']['currency'],
    initialBalance: number,
  ): HTMLElement => {
    const host = h('div', { style: { width: '100%', overflowX: 'auto' } });
    const cells = buildYearlyCalendar(filteredTrades, uiState.yearlyYear);
    const activeCells = cells.filter((c) => c.tradeCount > 0);
    const yearPrefix = `${uiState.yearlyYear}-`;
    const byDateMetric = new Map<string, { totalR: number; unitTotal: number }>();
    let yearR = 0;
    let yearUnits = 0;
    for (const t of filteredTrades) {
      const dk = toDateKey(t.closeTime || t.openTime);
      if (!dk || !dk.startsWith(yearPrefix)) continue;
      const entry = byDateMetric.get(dk) ?? { totalR: 0, unitTotal: 0 };
      const rVal = Number.isFinite(t.realizedR) ? t.realizedR : 0;
      entry.totalR += rVal;
      yearR += rVal;
      if (isUnitMode(mode)) {
        const uv = getTradeUnitValue(t, mode);
        if (uv !== null) {
          entry.unitTotal += uv;
          yearUnits += uv;
        }
      }
      byDateMetric.set(dk, entry);
    }

    const mappedCells = cells.map((c) => {
      const m = byDateMetric.get(c.date);
      const val =
        mode === 'r_multiple'
          ? (m?.totalR ?? 0)
          : isUnitMode(mode)
            ? (m?.unitTotal ?? 0)
            : c.netPnl;
      return { date: c.date, pnl: val, trades: c.tradeCount };
    });
    const activeMapped = mappedCells.filter((c) => c.trades > 0);
    const yearMetric =
      mode === 'r_multiple'
        ? yearR
        : isUnitMode(mode)
          ? yearUnits
          : activeCells.reduce((s, c) => s + c.netPnl, 0);
    const greenDays = activeMapped.filter((c) => c.pnl > 0).length;
    const redDays = activeMapped.filter((c) => c.pnl < 0).length;

    const fmtYearVal = (v: number): string => {
      if (mode === 'privacy') return '••••';
      if (mode === 'r_multiple') return formatR(v, 2, true);
      if (isUnitMode(mode)) return formatUnitValue(v, mode, true, true);
      if (mode === 'percentage') {
        const base = initialBalance > 0 ? initialBalance : 100000;
        return formatPercent((v / base) * 100, 2, true);
      }
      return formatCurrency(v, currency, { compact: true, signed: true });
    };

    const card = h(
      'div',
      { className: 'tz-card' },
      h(
        'div',
        { className: 'tz-card-header' },
        h(
          'div',
          { className: 'flex items-center gap-3 flex-wrap' },
          h('div', { className: 'tz-card-title' }, 'Yearly Activity Heatmap'),
          h(
            'div',
            { className: 'tz-btn-group' },
            h(
              'button',
              {
                type: 'button',
                className: 'tz-btn tz-btn-ghost tz-btn-icon tz-btn-sm',
                title: 'Previous year',
                onClick: () => {
                  uiState.yearlyYear -= 1;
                  rerenderLocal();
                },
              },
              icon('chevron-left', 14),
            ),
            h('span', { className: 'text-xs font-bold num', style: { padding: '0 8px' } }, String(uiState.yearlyYear)),
            h(
              'button',
              {
                type: 'button',
                className: 'tz-btn tz-btn-ghost tz-btn-icon tz-btn-sm',
                title: 'Next year',
                onClick: () => {
                  uiState.yearlyYear += 1;
                  rerenderLocal();
                },
              },
              icon('chevron-right', 14),
            ),
          ),
        ),
        h(
          'div',
          { className: 'flex items-center gap-2 flex-wrap' },
          h(
            'span',
            { className: clsx('tz-badge', mode === 'privacy' ? 'tz-badge-neutral' : yearMetric >= 0 ? 'tz-badge-win' : 'tz-badge-loss') },
            fmtYearVal(yearMetric),
          ),
          h('span', { className: 'tz-badge tz-badge-neutral num' }, `${greenDays}W · ${redDays}L days`),
        ),
      ),
      h('div', { className: 'tz-card-body' }, host),
    );

    trackChart(
      renderYearlyHeatmap(
        host,
        mappedCells,
        uiState.yearlyYear,
        {
          cellSize: 12,
          gap: 3,
          showLegend: true,
          valueFormatter: fmtYearVal,
          onDayClick: (d) => setRoute('daily-journal', { date: d.date }),
        },
      ),
    );
    return card;
  };

  /* -------------------- Full Render Pass -------------------- */

  const renderInternal = () => {
    cleanupCurrent();

    const state = getState();
    const mode = state.settings.privacyMode ? 'privacy' : state.settings.defaultViewMode;
    const currency = state.settings.currency;
    const initialBalance = getActiveAccountInitialBalance();

    const filteredWithOpen = getFilteredTrades(true);
    const closedTrades = filteredWithOpen.filter((t) => t.status !== 'Open');
    const metrics = computeDashboardMetrics(filteredWithOpen, initialBalance);
    const daily = groupByDate(closedTrades, initialBalance);
    const refDateKey = getReferenceDateKey(state.trades);

    const safeTemplates = Array.isArray(state.dashboardTemplates)
      ? state.dashboardTemplates.filter((t): t is DashboardTemplate => Boolean(t && typeof t === 'object' && !Array.isArray(t)))
      : [];
    const activeTemplate = getActiveTemplate(state);
    const activeTemplateWidgets = sanitizeWidgetList(activeTemplate?.widgets);
    const kpiWidgets = activeTemplateWidgets
      .filter((w) => w.section === 'kpi' && w.visible)
      .sort((a, b) => a.order - b.order);
    const mainWidgets = activeTemplateWidgets
      .filter((w) => w.section === 'main' && w.visible)
      .sort((a, b) => a.order - b.order);

    const dateRangeLabel = getDateRangeLabel(state, closedTrades, refDateKey);
    const activeAcctNames =
      state.filters.accountIds.length === 0
        ? `All ${state.accounts.filter((a) => !a.archived).length} Accounts`
        : state.filters.accountIds.map((id) => getAccountById(id)?.name ?? id).join(', ');
    const pbBadge =
      state.filters.playbookIds.length === 1
        ? getPlaybookById(state.filters.playbookIds[0])?.name
        : state.filters.playbookIds.length > 1
          ? `${state.filters.playbookIds.length} playbooks`
          : undefined;

    /* ---- Page Header Row with Template Switcher ---- */
    const templateDropdownWrap = h('div', { className: 'tz-dropdown' });
    const templateBtn = h(
      'button',
      {
        type: 'button',
        className: 'tz-btn tz-btn-secondary tz-btn-sm',
        style: { height: '34px', padding: '0 12px' },
        onClick: (e: Event) => {
          e.stopPropagation();
          uiState.templateMenuOpen = !uiState.templateMenuOpen;
          rerenderLocal();
        },
      },
      icon('layout-grid', 14),
      h('span', { className: 'font-semibold' }, typeof activeTemplate.name === 'string' ? activeTemplate.name : 'Untitled Template'),
      icon('chevron-down', 14),
    );
    templateDropdownWrap.appendChild(templateBtn);

    if (uiState.templateMenuOpen) {
      const menu = h(
        'div',
        { className: 'tz-dropdown-menu', style: { minWidth: '250px' }, onClick: (e: Event) => e.stopPropagation() },
        h('div', { className: 'tz-dropdown-label' }, 'Dashboard Templates'),
        ...safeTemplates.map((tpl) => {
          const tplName = typeof tpl.name === 'string' && tpl.name.trim() ? tpl.name : 'Untitled Template';
          const visibleCount = sanitizeWidgetList(tpl.widgets).filter((w) => w.visible).length;
          return h(
            'button',
            {
              type: 'button',
              className: clsx('tz-dropdown-item', tpl.id === state.activeTemplateId && !uiState.editMode && 'active'),
              onClick: () => {
                uiState.templateMenuOpen = false;
                uiState.editMode = false;
                uiState.draftTemplate = null;
                updateState((s) => {
                  s.activeTemplateId = tpl.id;
                });
              },
            },
            h(
              'div',
              { className: 'flex-col min-w-0' },
              h('span', { className: 'font-semibold text-sm truncate' }, tplName),
              h('span', { className: 'text-2xs text-muted truncate' }, `${visibleCount} widgets active`),
            ),
            tpl.id === state.activeTemplateId ? icon('check', 14, 'text-brand') : null,
          );
        }),
        h('div', { className: 'tz-dropdown-divider' }),
        h(
          'button',
          {
            type: 'button',
            className: 'tz-dropdown-item',
            onClick: () => startEditMode(),
          },
          h('span', { className: 'inline-flex items-center gap-2' }, icon('edit-3', 14), 'Edit Current Template'),
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'tz-dropdown-item text-brand',
            onClick: () => {
              uiState.templateMenuOpen = false;
              openCreateTemplateModal(() => {});
              rerenderLocal();
            },
          },
          h('span', { className: 'inline-flex items-center gap-2 font-semibold' }, icon('plus-circle', 14), 'Create New Template'),
        ),
      );
      templateDropdownWrap.appendChild(menu);

      let cancelled = false;
      const onDocClick = () => {
        if (uiState.templateMenuOpen) {
          uiState.templateMenuOpen = false;
          rerenderLocal();
        }
      };
      const timerId = window.setTimeout(() => {
        if (!cancelled && !disposed) {
          document.addEventListener('click', onDocClick);
        }
      }, 0);
      docListeners.push(() => {
        cancelled = true;
        window.clearTimeout(timerId);
        document.removeEventListener('click', onDocClick);
      });
    }

    const headerRow = h(
      'div',
      { className: 'page-header', style: { alignItems: 'center' } },
      h(
        'div',
        { className: 'flex-col gap-1 min-w-0' },
        h(
          'div',
          { className: 'flex items-center gap-2 flex-wrap' },
          h('h1', { className: 'page-title', style: { fontSize: '1.35rem' } }, 'Dashboard'),
          h('span', { className: 'tz-badge tz-badge-neutral num' }, dateRangeLabel),
          h(
            'span',
            { className: 'tz-badge tz-badge-brand num' },
            `${metrics.totalTrades} closed${metrics.openTrades > 0 ? ` · ${metrics.openTrades} open` : ''}`,
          ),
          h('span', { className: 'tz-badge tz-badge-info' }, VIEW_MODE_LABELS[mode]),
          pbBadge ? h('span', { className: 'tz-badge tz-badge-neutral' }, pbBadge) : null,
        ),
        h(
          'p',
          { className: 'page-subtitle', style: { fontSize: '12px', marginTop: '1px' } },
          `${activeAcctNames} · Last updated ${toDateKey(state.lastUpdatedAt) || refDateKey}`,
        ),
      ),
      h(
        'div',
        { className: 'page-actions' },
        templateDropdownWrap,
        h(
          'button',
          {
            type: 'button',
            className: clsx('tz-btn tz-btn-sm', uiState.editMode ? 'tz-btn-primary' : 'tz-btn-secondary'),
            style: { height: '34px', padding: '0 12px' },
            onClick: () => (uiState.editMode ? saveEditMode() : startEditMode()),
          },
          icon(uiState.editMode ? 'check' : 'edit-3', 14),
          uiState.editMode ? 'Done Editing' : 'Edit Template',
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'tz-btn tz-btn-secondary tz-btn-sm',
            style: { height: '34px', padding: '0 12px' },
            onClick: () => openCreateTemplateModal(() => {}),
          },
          icon('plus', 14),
          'New Template',
        ),
      ),
    );

    const pageEl = h('div', { className: 'page-container animate-fade-in' }, headerRow);

    /* ---- Template Edit Mode Banner & Widget Catalog ---- */
    if (uiState.editMode && uiState.draftTemplate) {
      const draftNameInput = h('input', {
        type: 'text',
        className: 'tz-input tz-input-sm',
        value: uiState.draftTemplate.name,
        style: { width: '190px', fontWeight: '600' },
        onInput: (e: Event) => {
          if (uiState.draftTemplate) {
            uiState.draftTemplate.name = (e.target as HTMLInputElement).value;
          }
        },
      });

      pageEl.appendChild(
        h(
          'div',
          { className: 'tz-template-edit-banner' },
          h(
            'div',
            { className: 'flex items-center gap-3 flex-wrap' },
            icon('sliders', 16),
            h('span', { className: 'font-semibold' }, 'Template Edit Mode:'),
            draftNameInput,
            h(
              'span',
              { className: 'text-xs' },
              `${kpiWidgets.length} KPI · ${mainWidgets.length} Lower widgets visible`,
            ),
          ),
          h(
            'div',
            { className: 'flex items-center gap-2 flex-wrap' },
            h(
              'button',
              {
                type: 'button',
                className: 'tz-btn tz-btn-secondary tz-btn-sm',
                onClick: () => {
                  uiState.catalogOpen = !uiState.catalogOpen;
                  rerenderLocal();
                },
              },
              icon('layers', 13),
              uiState.catalogOpen ? 'Hide Catalog' : 'Add / Toggle Widgets',
            ),
            h(
              'button',
              {
                type: 'button',
                className: 'tz-btn tz-btn-danger tz-btn-sm',
                disabled: safeTemplates.length <= 1,
                onClick: () => deleteCurrentTemplate(),
              },
              icon('trash-2', 13),
              'Delete',
            ),
            h(
              'button',
              { type: 'button', className: 'tz-btn tz-btn-secondary tz-btn-sm', onClick: () => cancelEditMode() },
              'Cancel',
            ),
            h(
              'button',
              { type: 'button', className: 'tz-btn tz-btn-primary tz-btn-sm', onClick: () => saveEditMode() },
              icon('save', 13),
              'Save Template',
            ),
          ),
        ),
      );

      if (uiState.catalogOpen) {
        const renderCatalogGroup = (section: 'kpi' | 'main', heading: string) =>
          h(
            'div',
            { className: 'flex-col gap-2' },
            h('div', { className: 'text-2xs font-bold uppercase text-muted' }, heading),
            h(
              'div',
              {
                style: {
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))',
                  gap: '8px',
                },
              },
              ...WIDGET_CATALOG.filter((m) => m.section === section).map((meta) => {
                const active = Boolean(
                  uiState.draftTemplate?.widgets.some((w) => w.type === meta.type && w.visible),
                );
                return h(
                  'label',
                  {
                    style: {
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: '8px',
                      padding: '8px 10px',
                      borderRadius: 'var(--radius-md)',
                      border: active ? '1px solid var(--brand-border)' : '1px solid var(--border)',
                      background: active ? 'var(--brand-soft)' : 'var(--bg-surface)',
                      cursor: 'pointer',
                    },
                  },
                  h('input', {
                    type: 'checkbox',
                    className: 'tz-checkbox',
                    checked: active,
                    style: { marginTop: '2px' },
                    onChange: (e: Event) => {
                      toggleWidgetVisibility(meta, (e.target as HTMLInputElement).checked);
                    },
                  }),
                  h(
                    'div',
                    { className: 'flex-col min-w-0' },
                    h('span', { className: 'text-xs font-semibold text-primary truncate' }, meta.title),
                    h('span', { className: 'text-2xs text-muted' }, meta.description),
                  ),
                );
              }),
            ),
          );

        pageEl.appendChild(
          h(
            'div',
            { className: 'tz-card tz-card-padded flex-col gap-4' },
            renderCatalogGroup('kpi', 'Upper KPI Widgets (5 recommended in hero row)'),
            h('hr', { className: 'divider' }),
            renderCatalogGroup('main', 'Lower Visual & Analytical Widgets'),
          ),
        );
      }
    }

    /* ---- Zero-Trade Empty State ---- */
    if (closedTrades.length === 0 && metrics.openTrades === 0 && !uiState.editMode) {
      pageEl.appendChild(
        h(
          'div',
          { className: 'tz-card' },
          h(
            'div',
            { className: 'tz-empty', style: { padding: '64px 24px' } },
            h('div', { className: 'tz-empty-icon' }, icon('bar-chart-3', 24)),
            h('div', { className: 'tz-empty-title' }, 'No trades match your current filters'),
            h(
              'div',
              { className: 'tz-empty-desc' },
              'Expand your date range, clear active account/playbook filters, or log a new trade to unlock your TradeZella Pro analytics.',
            ),
            h(
              'div',
              { className: 'flex items-center gap-2 flex-wrap', style: { marginTop: '8px' } },
              h(
                'button',
                {
                  type: 'button',
                  className: 'tz-btn tz-btn-secondary',
                  onClick: () =>
                    updateFilters({
                      dateRangePreset: 'all',
                      startDate: undefined,
                      endDate: undefined,
                      accountIds: [],
                      assetClasses: [],
                      sides: [],
                      statuses: [],
                      playbookIds: [],
                      mistakes: [],
                      tags: [],
                      search: '',
                      minRating: undefined,
                    }),
                },
                icon('rotate-ccw', 15),
                'Reset Filters',
              ),
              h(
                'button',
                {
                  type: 'button',
                  className: 'tz-btn tz-btn-primary',
                  onClick: () => openImportModal('manual'),
                },
                icon('plus', 15),
                'Add / Import Trade',
              ),
            ),
          ),
        ),
      );
      container.innerHTML = '';
      container.appendChild(pageEl);
      return;
    }

    /* ---- Upper KPI Row(s) ---- */
    if (kpiWidgets.length > 0) {
      // Showcase TradeZella's iconic 5-card upper KPI row cleanly, with any extras in a balanced secondary strip
      const primaryKpis = kpiWidgets.length > 5 ? kpiWidgets.slice(0, 5) : kpiWidgets;
      const secondaryKpis = kpiWidgets.length > 5 ? kpiWidgets.slice(5) : [];

      const primaryGridClass =
        primaryKpis.length === 5
          ? 'dashboard-kpi-grid-5'
          : primaryKpis.length === 4
            ? 'dashboard-kpi-grid'
            : primaryKpis.length === 3
              ? 'grid grid-cols-3 gap-4'
              : primaryKpis.length === 2
                ? 'grid grid-cols-2 gap-4'
                : 'flex-col';

      const primaryGrid = h('div', { className: primaryGridClass });
      primaryKpis.forEach((w, idx) => {
        const card = buildKpiCard(w, metrics, mode, currency, false, closedTrades);
        primaryGrid.appendChild(wrapWithEditChrome(card, w, idx, kpiWidgets.length));
      });
      pageEl.appendChild(primaryGrid);

      if (secondaryKpis.length > 0) {
        const secCols =
          secondaryKpis.length === 3
            ? 'grid grid-cols-3 gap-4'
            : secondaryKpis.length === 2
              ? 'grid grid-cols-2 gap-4'
              : secondaryKpis.length === 1
                ? 'flex-col'
                : 'dashboard-kpi-grid';
        const secGrid = h('div', { className: secCols });
        secondaryKpis.forEach((w, idx) => {
          const card = buildKpiCard(w, metrics, mode, currency, true, closedTrades);
          secGrid.appendChild(wrapWithEditChrome(card, w, 5 + idx, kpiWidgets.length));
        });
        pageEl.appendChild(secGrid);
      }
    }

    /* ---- Lower 12-Column Analytics Grid ---- */
    if (mainWidgets.length > 0) {
      const colSpans = resolveMainColSpans(mainWidgets);
      const mainGrid = h('div', { className: 'dashboard-main-grid' });

      mainWidgets.forEach((w, idx) => {
        let card: HTMLElement;
        switch (w.type) {
          case 'zella_score':
            card = buildZellaScoreWidget(metrics);
            break;
          case 'cumulative_pnl':
            card = buildCumulativePnlWidget(daily, metrics, mode, currency, closedTrades);
            break;
          case 'daily_net_pnl':
            card = buildDailyNetPnlWidget(daily, metrics, mode, currency, closedTrades);
            break;
          case 'calendar':
            card = buildCalendarWidget(closedTrades, state, mode, refDateKey);
            break;
          case 'progress_tracker':
            card = buildProgressTrackerWidget(state, refDateKey, initialBalance);
            break;
          case 'recent_trades':
            card = buildRecentTradesWidget(filteredWithOpen, mode, currency);
            break;
          case 'time_performance':
            card = buildTimePerformanceWidget(closedTrades, state, mode);
            break;
          case 'duration_performance':
            card = buildDurationPerformanceWidget(closedTrades, metrics, mode, currency);
            break;
          case 'account_balance':
            card = buildAccountBalanceWidget(daily, metrics, mode, currency, closedTrades);
            break;
          case 'drawdown_curve':
            card = buildDrawdownCurveWidget(daily, metrics, mode, currency);
            break;
          case 'prop_challenge':
            card = buildPropChallengeWidget(state, mode, currency);
            break;
          case 'report_snapshot':
            card = buildReportSnapshotWidget(closedTrades, state, mode);
            break;
          case 'yearly_heatmap':
            card = buildYearlyHeatmapWidget(closedTrades, mode, currency, initialBalance);
            break;
          default:
            card = h('div', { className: 'tz-card tz-card-padded' }, h('span', { className: 'text-muted text-sm' }, w.title));
        }

        const span = colSpans.get(w.id) ?? 6;
        card.classList.add(`col-span-${span}`);
        mainGrid.appendChild(wrapWithEditChrome(card, w, idx, mainWidgets.length));
      });

      pageEl.appendChild(mainGrid);
    }

    container.innerHTML = '';
    container.appendChild(pageEl);
  };

  renderInternal();

  return () => {
    disposed = true;
    uiState.editMode = false;
    uiState.draftTemplate = null;
    uiState.templateMenuOpen = false;
    uiState.recentTabExplicit = false;
    cleanupCurrent();
  };
}
