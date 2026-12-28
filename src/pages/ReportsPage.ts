/* ==========================================================================
   TradeZella Pro — Comprehensive 50+/Drilled-Down Reporting Suite
   19 dimensions • Interactive charts • Sortable tables • Cross-Analysis Matrix
   ========================================================================== */

import {
  renderAreaChart,
  renderBarChart,
  renderComboBarAreaChart,
  renderDualBarComparison,
  renderHorizontalBarChart,
  renderScatterChart,
  type ChartHandle,
  type ScatterPoint,
} from '../lib/charts';
import { clsx, downloadFile, h, mountModal, toast } from '../lib/dom';
import { icon } from '../lib/icons';
import {
  getActiveAccountInitialBalance,
  getFilteredTrades,
  getState,
  getUI,
  setRoute,
} from '../lib/store';
import type {
  CrossTabMetric,
  ReportDimension,
  ReportRow,
  Trade,
} from '../types/trading';
import {
  computeCrossTab,
  computeDashboardMetrics,
  computeReportBreakdown,
  computeWinLossComparison,
  getMarketSession,
  groupByDate,
} from '../utils/analytics';
import {
  formatCurrency,
  formatDate,
  formatDateTime,
  formatDuration,
  formatNumber,
  formatPercent,
  formatProfitFactor,
  formatR,
} from '../utils/formatters';

/* -------------------------------------------------------------------------- */
/*                           Categories & Metadata                            */
/* -------------------------------------------------------------------------- */

type ReportCategoryId =
  | 'overview'
  | 'datetime'
  | 'priceqty'
  | 'risk'
  | 'winloss'
  | 'instruments'
  | 'setups'
  | 'options_accounts'
  | 'cross';

type SubViewId = ReportDimension | 'drawdown' | 'maeMfe';
type QuickMetric = 'netPnl' | 'winRate' | 'profitFactor' | 'avgR' | 'trades' | 'totalVolume';
type ChartKind = 'bar' | 'horizontal' | 'area';
type SortField =
  | 'label'
  | 'netPnl'
  | 'trades'
  | 'winRate'
  | 'profitFactor'
  | 'avgPnl'
  | 'avgWin'
  | 'avgLoss'
  | 'avgR'
  | 'avgHoldMinutes'
  | 'totalVolume'
  | 'shareOfPnlPct'
  | 'avgExitEfficiency';

interface SubViewMeta {
  id: SubViewId;
  label: string;
  description: string;
  defaultChart: ChartKind;
}

interface CategoryMeta {
  id: ReportCategoryId;
  label: string;
  iconName: string;
  subViews?: SubViewMeta[];
}

const CATEGORIES: CategoryMeta[] = [
  { id: 'overview', label: 'Overview', iconName: 'layout-grid' },
  {
    id: 'datetime',
    label: 'Date & Time',
    iconName: 'clock',
    subViews: [
      { id: 'dayOfWeek', label: 'Day of Week', description: 'Compare weekday profitability, win rate, and trade frequency (ET).', defaultChart: 'bar' },
      { id: 'hourOfDay', label: 'Hour of Day', description: 'Spot golden entry hours vs midday chop across the trading session.', defaultChart: 'bar' },
      { id: 'month', label: 'Month', description: 'Track month-over-month P&L consistency, volume, and profit factor.', defaultChart: 'bar' },
      { id: 'session', label: 'Trading Session', description: 'Asian, London, NY Open, NY Midday, NY Close, and After Hours breakdown.', defaultChart: 'bar' },
      { id: 'duration', label: 'Hold Duration', description: 'Identify your optimal holding window from scalps to multi-day swings.', defaultChart: 'bar' },
    ],
  },
  {
    id: 'priceqty',
    label: 'Price & Quantity',
    iconName: 'sliders',
    subViews: [
      { id: 'volume', label: 'Volume Buckets', description: 'Analyze edge by contract/share size bucket to spot oversizing leaks.', defaultChart: 'bar' },
      { id: 'priceRange', label: 'Price Range', description: 'Evaluate performance across underlying entry price tiers.', defaultChart: 'bar' },
    ],
  },
  {
    id: 'risk',
    label: 'Risk',
    iconName: 'shield',
    subViews: [
      { id: 'rMultipleBucket', label: 'R-Multiple Distribution', description: 'Histogram of realized R outcomes revealing tail winners and cut losses.', defaultChart: 'bar' },
      { id: 'drawdown', label: 'Drawdown & Recovery', description: 'Peak-to-trough daily equity drawdown depth and recovery progression.', defaultChart: 'area' },
      { id: 'maeMfe', label: 'MAE vs MFE Scatter', description: 'Compare heat taken (MAE) vs peak opportunity (MFE) on winners vs losers.', defaultChart: 'bar' },
    ],
  },
  { id: 'winloss', label: 'Wins vs Losses', iconName: 'bar-chart-3' },
  {
    id: 'instruments',
    label: 'Instruments',
    iconName: 'globe',
    subViews: [
      { id: 'symbol', label: 'Symbols', description: 'Rank every traded ticker by net edge, win rate, and expectancy.', defaultChart: 'horizontal' },
      { id: 'assetClass', label: 'Asset Classes', description: 'Compare Futures, Stocks, Options, Forex, and Crypto returns.', defaultChart: 'bar' },
      { id: 'side', label: 'Long vs Short', description: 'Spot directional bias comparing Long and Short execution quality.', defaultChart: 'bar' },
    ],
  },
  {
    id: 'setups',
    label: 'Setups & Tags',
    iconName: 'tag',
    subViews: [
      { id: 'playbook', label: 'Playbooks', description: 'Measure expectancy and profit factor for each defined strategy.', defaultChart: 'horizontal' },
      { id: 'setup', label: 'Setups', description: 'Granular breakdown by named setup label across executions.', defaultChart: 'horizontal' },
      { id: 'mistake', label: 'Mistakes Cost Analysis', description: 'Quantify the exact dollar drag caused by each mistake tag vs clean trades.', defaultChart: 'horizontal' },
      { id: 'emotion', label: 'Emotions', description: 'Correlate emotional state with realized P&L and rule adherence.', defaultChart: 'horizontal' },
      { id: 'rating', label: 'Star Ratings', description: 'Verify whether A+ (5-star) setups outperform lower-conviction trades.', defaultChart: 'bar' },
      { id: 'tag', label: 'Custom Tags', description: 'Slice results across all custom tags and trade labels.', defaultChart: 'horizontal' },
    ],
  },
  {
    id: 'options_accounts',
    label: 'Options & Accounts',
    iconName: 'wallet',
    subViews: [
      { id: 'optionExpiry', label: 'Options Expiration', description: 'Analyze Options P&L grouped by contract expiration date.', defaultChart: 'bar' },
      { id: 'account', label: 'Trading Accounts', description: 'Compare performance across live, funded, and evaluation accounts.', defaultChart: 'horizontal' },
    ],
  },
  { id: 'cross', label: 'Cross-Analysis', iconName: 'columns' },
];

const ALL_DIMENSIONS: { value: ReportDimension; label: string }[] = [
  { value: 'dayOfWeek', label: 'Day of Week' },
  { value: 'hourOfDay', label: 'Hour of Day' },
  { value: 'month', label: 'Month' },
  { value: 'session', label: 'Trading Session' },
  { value: 'duration', label: 'Hold Duration' },
  { value: 'volume', label: 'Volume Bucket' },
  { value: 'priceRange', label: 'Price Range' },
  { value: 'rMultipleBucket', label: 'R-Multiple Bucket' },
  { value: 'assetClass', label: 'Asset Class' },
  { value: 'symbol', label: 'Symbol' },
  { value: 'side', label: 'Side (Long/Short)' },
  { value: 'playbook', label: 'Playbook' },
  { value: 'setup', label: 'Setup' },
  { value: 'mistake', label: 'Mistake' },
  { value: 'emotion', label: 'Emotion' },
  { value: 'rating', label: 'Star Rating' },
  { value: 'tag', label: 'Custom Tag' },
  { value: 'optionExpiry', label: 'Options Expiration' },
  { value: 'account', label: 'Trading Account' },
];

const QUICK_METRICS: { id: QuickMetric; label: string }[] = [
  { id: 'netPnl', label: 'Net P&L' },
  { id: 'winRate', label: 'Win %' },
  { id: 'profitFactor', label: 'Profit Factor' },
  { id: 'avgR', label: 'Avg R' },
  { id: 'trades', label: 'Trade Count' },
  { id: 'totalVolume', label: 'Volume' },
];

/* -------------------------------------------------------------------------- */
/*                      Persistent Module View State                          */
/* -------------------------------------------------------------------------- */

let activeCategory: ReportCategoryId = 'overview';
let activeSubView: Record<string, SubViewId> = {
  datetime: 'dayOfWeek',
  priceqty: 'volume',
  risk: 'rMultipleBucket',
  instruments: 'symbol',
  setups: 'playbook',
  options_accounts: 'account',
};
let activeQuickMetric: QuickMetric = 'netPnl';
let overviewChartMode: 'area' | 'combo' = 'area';
let chartKindOverride: ChartKind | null = null;
let sortField: SortField = 'netPnl';
let sortDir: 'asc' | 'desc' = 'desc';
let maeMode: 'usd' | 'r' = 'usd';

let crossRowDim: ReportDimension = 'dayOfWeek';
let crossColDim: ReportDimension = 'playbook';
let crossMetric: CrossTabMetric = 'netPnl';

let activeHandles: ChartHandle[] = [];

function destroyCharts(): void {
  while (activeHandles.length > 0) {
    const handle = activeHandles.pop();
    try {
      handle?.destroy();
    } catch {
      // Ignore cleanup errors on detached nodes
    }
  }
}

function trackChart(handle: ChartHandle): void {
  activeHandles.push(handle);
}

/* -------------------------------------------------------------------------- */
/*                               Formatting                                   */
/* -------------------------------------------------------------------------- */

function getFmtCtx() {
  const s = getState().settings;
  const privacy = s.privacyMode || s.defaultViewMode === 'privacy';
  return { currency: s.currency, privacy };
}

function fmtMoney(val: number, opts: { compact?: boolean; signed?: boolean; decimals?: number } = {}): string {
  const { currency, privacy } = getFmtCtx();
  return formatCurrency(val, currency, { ...opts, privacy });
}

function fmtVolume(v: number): string {
  if (!Number.isFinite(v)) return '—';
  if (v % 1 === 0) return formatNumber(v, 0);
  const abs1 = Math.round(Math.abs(v) * 10) / 10;
  return formatNumber(v, Math.abs(Math.abs(v) - abs1) < 1e-9 ? 1 : 2);
}

function fmtQuickMetric(row: ReportRow, metric: QuickMetric, compact = false): string {
  switch (metric) {
    case 'netPnl':
      return fmtMoney(row.netPnl, { compact, signed: true });
    case 'winRate':
      return formatPercent(row.winRate, 1);
    case 'profitFactor':
      return formatProfitFactor(row.profitFactor);
    case 'avgR':
      return formatR(row.avgR, 2, true);
    case 'trades':
      return String(row.trades);
    case 'totalVolume':
      return fmtVolume(row.totalVolume);
  }
}

function metricValue(row: ReportRow, metric: QuickMetric): number {
  switch (metric) {
    case 'netPnl':
      return row.netPnl;
    case 'winRate':
      return row.winRate;
    case 'profitFactor':
      return row.profitFactor;
    case 'avgR':
      return row.avgR;
    case 'trades':
      return row.trades;
    case 'totalVolume':
      return row.totalVolume;
  }
}

function metricColor(row: ReportRow, metric: QuickMetric): string {
  if (metric === 'netPnl') return row.netPnl >= 0 ? 'var(--profit, #10b981)' : 'var(--loss, #ef4444)';
  if (metric === 'avgR') return row.avgR >= 0 ? 'var(--profit, #10b981)' : 'var(--loss, #ef4444)';
  if (metric === 'winRate') {
    if (row.winRate >= 55) return 'var(--profit, #10b981)';
    if (row.winRate < 42) return 'var(--loss, #ef4444)';
    return 'var(--warning, #f59e0b)';
  }
  if (metric === 'profitFactor') {
    if (row.profitFactor >= 1.75) return 'var(--profit, #10b981)';
    if (row.profitFactor < 1.0) return 'var(--loss, #ef4444)';
    return 'var(--brand, #5b4af6)';
  }
  return 'var(--brand, #5b4af6)';
}

function metricLabel(metric: QuickMetric): string {
  return QUICK_METRICS.find((m) => m.id === metric)?.label ?? 'Net P&L';
}

function pnlTextClass(val: number): string {
  if (val > 0) return 'text-profit';
  if (val < 0) return 'text-loss';
  return 'text-muted';
}

function getBucketTrades(
  trades: Trade[],
  dim: ReportDimension,
  key: string,
): Trade[] {
  return trades.filter((t) => tradeMatchesBucket(t, dim, key));
}

const NY_PARTS_FMT = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  weekday: 'short',
  hourCycle: 'h23',
});

const WEEKDAY_INDEX: Record<string, string> = {
  Sun: '0',
  Mon: '1',
  Tue: '2',
  Wed: '3',
  Thu: '4',
  Fri: '5',
  Sat: '6',
};

function getNyBucketParts(iso: string): { year: string; month: string; hour: string; dow: string } | null {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const parts = NY_PARTS_FMT.formatToParts(d);
  let year = '';
  let month = '';
  let hour = '00';
  let dow = '';
  for (const part of parts) {
    if (part.type === 'year') year = part.value;
    else if (part.type === 'month') month = part.value;
    else if (part.type === 'hour') {
      const h = Number(part.value);
      hour = String(h === 24 ? 0 : h).padStart(2, '0');
    } else if (part.type === 'weekday') {
      dow = WEEKDAY_INDEX[part.value] ?? '';
    }
  }
  return { year, month, hour, dow };
}

function tradeMatchesBucket(trade: Trade, dim: ReportDimension, key: string): boolean {
  switch (dim) {
    case 'dayOfWeek': {
      const ny = getNyBucketParts(trade.openTime);
      return ny ? ny.dow === key : key === 'unknown';
    }
    case 'hourOfDay': {
      const ny = getNyBucketParts(trade.openTime);
      return ny ? ny.hour === key : key === 'unknown';
    }
    case 'month': {
      const ny = getNyBucketParts(trade.openTime);
      return ny ? `${ny.year}-${ny.month}` === key : key === 'unknown';
    }
    case 'duration': {
      const m = trade.durationMinutes;
      const b = m < 5 ? '1' : m < 15 ? '2' : m < 30 ? '3' : m < 60 ? '4' : m < 240 ? '5' : m < 1440 ? '6' : '7';
      return b === key;
    }
    case 'volume': {
      const q = trade.quantity;
      const b =
        q < 0.1 ? '0.1' : q < 0.5 ? '0.5' : q < 1 ? '0.9' : q <= 1 ? '1' : q <= 2 ? '2' : q <= 5 ? '3' : q <= 20 ? '4' : q <= 100 ? '5' : '6';
      return b === key;
    }
    case 'priceRange': {
      const p = trade.avgEntry;
      const b = p < 5 ? '1' : p < 50 ? '2' : p < 200 ? '3' : p < 1000 ? '4' : p < 10000 ? '5' : '6';
      return b === key;
    }
    case 'assetClass':
      return trade.assetClass === key;
    case 'symbol':
      return trade.symbol === key;
    case 'side':
      return trade.side === key;
    case 'setup':
      return (trade.setup || 'Unassigned') === key;
    case 'playbook':
      return (trade.playbookId || 'none') === key;
    case 'mistake':
      return key === '__clean__' ? trade.mistakes.length === 0 : trade.mistakes.includes(key);
    case 'tag': {
      const tags = [...new Set([...trade.tags, ...Object.values(trade.customTags).flat()])];
      return key === '__untagged__' ? tags.length === 0 : tags.includes(key);
    }
    case 'rMultipleBucket': {
      const r = trade.realizedR;
      const b = r < -1.5 ? '1' : r < -0.75 ? '2' : r < 0 ? '3' : r < 1 ? '4' : r < 2 ? '5' : r < 3 ? '6' : '7';
      return b === key;
    }
    case 'rating':
      return String(trade.rating) === key;
    case 'emotion':
      return (trade.emotion || 'Neutral') === key;
    case 'optionExpiry':
      return key === 'non_option' ? !trade.optionDetails : trade.optionDetails?.expiration === key;
    case 'account':
      return trade.accountId === key;
    case 'session':
      return (trade.session ?? getMarketSession(trade.openTime)) === key;
    default:
      return false;
  }
}

/* -------------------------------------------------------------------------- */
/*                               CSV Export                                   */
/* -------------------------------------------------------------------------- */

function csvEscape(v: string | number | undefined): string {
  let s = String(v ?? '');
  if (typeof v !== 'number' && /^[=+\-@\t\r]/.test(s) && !/^-?\d+(?:\.\d+)?$/.test(s)) {
    s = `'${s}`;
  }
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function getCrossGrandTotalValue(trades: Trade[], metric: CrossTabMetric): number {
  const m = computeDashboardMetrics(trades, getActiveAccountInitialBalance());
  switch (metric) {
    case 'netPnl':
      return m.netPnl;
    case 'winRate':
      return m.winRate;
    case 'avgR':
      return m.avgRealizedR;
    case 'profitFactor':
      return m.profitFactor;
    case 'trades':
      return m.totalTrades;
  }
}

function exportCurrentReportCsv(trades: Trade[]): void {
  const state = getState();
  const stamp = new Date().toISOString().slice(0, 10);

  if (activeCategory === 'overview') {
    const daily = groupByDate(trades, getActiveAccountInitialBalance());
    const header = ['Date', 'Trades', 'Wins', 'Losses', 'BE', 'Win %', 'Net P&L', 'Cumulative P&L', 'Drawdown', 'Total R', 'Commissions', 'Volume'];
    const lines = daily.map((d) =>
      [d.date, d.tradeCount, d.winCount, d.lossCount, d.breakevenCount, d.winRate, d.netPnl, d.cumulativePnl, d.drawdown, d.totalR, d.totalCommissions, d.totalVolume]
        .map(csvEscape)
        .join(','),
    );
    downloadFile(`tradezella-report-overview-${stamp}.csv`, [header.join(','), ...lines].join('\n'), 'text/csv;charset=utf-8');
    toast(`Exported Overview report (${daily.length} days)`, 'success');
    return;
  }

  if (activeCategory === 'winloss') {
    const comp = computeWinLossComparison(trades);
    const header = ['Metric', 'Winners', 'Losses', 'Breakevens'];
    const rows: [string, number | string, number | string, number | string][] = [
      ['Trade Count', comp.wins.count, comp.losses.count, comp.breakevens.count],
      ['Total P&L', comp.wins.totalPnl, comp.losses.totalPnl, comp.breakevens.totalPnl],
      ['Average P&L', comp.wins.avgPnl, comp.losses.avgPnl, comp.breakevens.avgPnl],
      ['Median P&L', comp.wins.medianPnl, comp.losses.medianPnl, comp.breakevens.medianPnl],
      ['Largest Trade', comp.wins.largestPnl, comp.losses.largestPnl, comp.breakevens.largestPnl],
      ['Avg Hold (min)', comp.wins.avgHoldMinutes, comp.losses.avgHoldMinutes, comp.breakevens.avgHoldMinutes],
      ['Avg Volume', comp.wins.avgVolume, comp.losses.avgVolume, comp.breakevens.avgVolume],
      ['Avg Realized R', comp.wins.avgRealizedR, comp.losses.avgRealizedR, comp.breakevens.avgRealizedR],
      ['Avg MAE', comp.wins.avgMAE, comp.losses.avgMAE, comp.breakevens.avgMAE],
      ['Avg MFE', comp.wins.avgMFE, comp.losses.avgMFE, comp.breakevens.avgMFE],
      ['Avg Exit Efficiency %', comp.wins.avgExitEfficiency, comp.losses.avgExitEfficiency, comp.breakevens.avgExitEfficiency],
      ['Avg Commissions', comp.wins.avgCommissions, comp.losses.avgCommissions, comp.breakevens.avgCommissions],
      ['Max Streak', comp.wins.maxStreak, comp.losses.maxStreak, comp.breakevens.maxStreak],
      ['Best / Worst Day', comp.wins.bestDayPnl, comp.losses.bestDayPnl, comp.breakevens.bestDayPnl],
    ];
    downloadFile(
      `tradezella-report-wins-vs-losses-${stamp}.csv`,
      [header.join(','), ...rows.map((r) => r.map(csvEscape).join(','))].join('\n'),
      'text/csv;charset=utf-8',
    );
    toast('Exported Wins vs Losses report', 'success');
    return;
  }

  if (activeCategory === 'cross') {
    const ct = computeCrossTab(trades, crossRowDim, crossColDim, crossMetric, state.accounts, state.playbooks);
    const header = [`${crossRowDim} \\ ${crossColDim}`, ...ct.cols.map((c) => c.label), 'Total'].map(csvEscape);
    const lines = ct.rows.map((r) => {
      const vals = ct.cols.map((c) => {
        const cell = ct.matrix[r.key]?.[c.key];
        return cell && cell.trades > 0 ? cell.value : '';
      });
      const tot = ct.rowTotals[r.key];
      return [r.label, ...vals, tot && tot.trades > 0 ? tot.value : ''].map(csvEscape).join(',');
    });
    const colTotalVals = ct.cols.map((c) => {
      const tot = ct.colTotals[c.key];
      return tot && tot.trades > 0 ? tot.value : '';
    });
    const grandTotalVal = trades.length > 0 ? getCrossGrandTotalValue(trades, crossMetric) : '';
    lines.push(['Column Total', ...colTotalVals, grandTotalVal].map(csvEscape).join(','));
    downloadFile(`tradezella-crosstab-${crossRowDim}-x-${crossColDim}-${stamp}.csv`, [header.join(','), ...lines].join('\n'), 'text/csv;charset=utf-8');
    toast('Exported Cross-Analysis matrix CSV', 'success');
    return;
  }

  const subId = getActiveSubView();
  if (subId === 'drawdown') {
    const daily = groupByDate(trades, getActiveAccountInitialBalance());
    const header = ['Date', 'Daily P&L', 'Cumulative P&L', 'Equity', 'Drawdown ($)', 'Drawdown (%)'];
    const lines = daily.map((d) => [d.date, d.netPnl, d.cumulativePnl, d.equity, d.drawdown, d.drawdownPct].map(csvEscape).join(','));
    downloadFile(`tradezella-report-drawdown-${stamp}.csv`, [header.join(','), ...lines].join('\n'), 'text/csv;charset=utf-8');
    toast('Exported Drawdown & Recovery CSV', 'success');
    return;
  }

  if (subId === 'maeMfe') {
    const header = ['Date', 'Symbol', 'Side', 'Status', 'Net P&L', 'Realized R', 'MAE ($)', 'MFE ($)', 'Best Exit P&L', 'Exit Efficiency %'];
    const lines = trades.map((t) =>
      [t.openTime.slice(0, 10), t.symbol, t.side, t.status, t.netPnl, t.realizedR, t.mae, t.mfe, t.bestExitPnl, t.zellaScale]
        .map(csvEscape)
        .join(','),
    );
    downloadFile(`tradezella-report-mae-mfe-${stamp}.csv`, [header.join(','), ...lines].join('\n'), 'text/csv;charset=utf-8');
    toast('Exported MAE vs MFE scatter CSV', 'success');
    return;
  }

  const rows = computeReportBreakdown(trades, subId as ReportDimension, state.accounts, state.playbooks);
  const header = ['Category', 'Trades', 'Wins', 'Losses', 'BE', 'Win %', 'Net P&L', 'Avg P&L', 'Avg Win', 'Avg Loss', 'Profit Factor', 'Avg R', 'Avg Hold (min)', 'Total Volume', 'Share of P&L %', 'Exit Efficiency %'];
  const lines = rows.map((r) =>
    [r.label, r.trades, r.winCount, r.lossCount, r.breakevenCount, r.winRate, r.netPnl, r.avgPnl, r.avgWin, r.avgLoss, r.profitFactor, r.avgR, r.avgHoldMinutes, r.totalVolume, r.shareOfPnlPct, r.avgExitEfficiency]
      .map(csvEscape)
      .join(','),
  );
  downloadFile(`tradezella-report-${subId}-${stamp}.csv`, [header.join(','), ...lines].join('\n'), 'text/csv;charset=utf-8');
  toast(`Exported ${subId} report (${rows.length} rows)`, 'success');
}

/* -------------------------------------------------------------------------- */
/*                         Drill-Down Trades Modal                            */
/* -------------------------------------------------------------------------- */

function openTradesDrilldownModal(title: string, subtitle: string, trades: Trade[]): void {
  const sorted = [...trades].sort((a, b) => (b.closeTime ?? b.openTime).localeCompare(a.closeTime ?? a.openTime));
  const m = computeDashboardMetrics(sorted, getActiveAccountInitialBalance());

  const handle = mountModal({
    title,
    subtitle: `${subtitle} • ${sorted.length} closed trades`,
    size: 'xl',
    body: h(
      'div',
      { className: 'flex-col gap-4' },
      h(
        'div',
        { className: 'grid grid-cols-4 gap-3' },
        miniStatTile('Net P&L', fmtMoney(m.netPnl, { signed: true }), pnlTextClass(m.netPnl)),
        miniStatTile('Win Rate', formatPercent(m.winRate, 1), m.winRate >= 50 ? 'text-profit' : 'text-loss'),
        miniStatTile('Profit Factor', formatProfitFactor(m.profitFactor), 'text-primary'),
        miniStatTile('Avg R', formatR(m.avgRealizedR, 2, true), pnlTextClass(m.avgRealizedR)),
      ),
      sorted.length === 0
        ? h('div', { className: 'tz-empty' }, h('p', { className: 'tz-empty-desc' }, 'No trades match this selection.'))
        : h(
            'div',
            { className: 'tz-table-wrap', style: { maxHeight: '420px', overflowY: 'auto' } },
            h(
              'table',
              { className: 'tz-table tz-table-compact tz-table-sticky' },
              h(
                'thead',
                null,
                h(
                  'tr',
                  null,
                  h('th', null, 'Date'),
                  h('th', null, 'Symbol'),
                  h('th', null, 'Side'),
                  h('th', null, 'Status'),
                  h('th', { className: 'text-right' }, 'Qty'),
                  h('th', { className: 'text-right' }, 'Duration'),
                  h('th', { className: 'text-right' }, 'Realized R'),
                  h('th', { className: 'text-right' }, 'Net P&L'),
                ),
              ),
              h(
                'tbody',
                null,
                sorted.map((t) =>
                  h(
                    'tr',
                    {
                      className: 'tz-table-row-clickable',
                      onClick: () => {
                        handle.close();
                        setRoute('trade-detail', { tradeId: t.id });
                      },
                    },
                    h('td', { className: 'nowrap text-muted' }, formatDateTime(t.openTime)),
                    h(
                      'td',
                      null,
                      h(
                        'div',
                        { className: 'flex items-center gap-2' },
                        h('span', { className: 'font-semibold text-primary' }, t.symbol),
                        h('span', { className: 'tz-pill-asset' }, t.assetClass),
                      ),
                    ),
                    h('td', null, h('span', { className: t.side === 'Long' ? 'tz-pill-long' : 'tz-pill-short' }, t.side)),
                    h('td', null, statusBadge(t.status)),
                    h('td', { className: 'text-right num' }, String(t.quantity)),
                    h('td', { className: 'text-right num text-muted' }, formatDuration(t.durationMinutes)),
                    h('td', { className: clsx('text-right num font-semibold', pnlTextClass(t.realizedR)) }, formatR(t.realizedR, 2, true)),
                    h('td', { className: clsx('text-right num font-bold', pnlTextClass(t.netPnl)) }, fmtMoney(t.netPnl, { signed: true })),
                  ),
                ),
              ),
            ),
          ),
    ),
    footer: h(
      'button',
      { type: 'button', className: 'tz-btn tz-btn-secondary', onClick: () => handle.close() },
      'Close',
    ),
  });
}

function statusBadge(status: Trade['status']): HTMLElement {
  const cls =
    status === 'Win'
      ? 'tz-badge tz-badge-win'
      : status === 'Loss'
        ? 'tz-badge tz-badge-loss'
        : status === 'Open'
          ? 'tz-badge tz-badge-open'
          : 'tz-badge tz-badge-be';
  return h('span', { className: cls }, status.toUpperCase());
}

function miniStatTile(label: string, value: string, valueCls = ''): HTMLElement {
  return h(
    'div',
    {
      style: {
        background: 'var(--bg-subtle)',
        border: '1px solid var(--border-subtle)',
        borderRadius: 'var(--radius-md)',
        padding: '10px 12px',
      },
    },
    h('div', { className: 'text-2xs text-muted font-medium uppercase' }, label),
    h('div', { className: clsx('font-display font-bold num', valueCls), style: { fontSize: '1.05rem', marginTop: '3px' } }, value),
  );
}

/* -------------------------------------------------------------------------- */
/*                               Helpers                                      */
/* -------------------------------------------------------------------------- */

function getActiveSubView(): SubViewId {
  const cat = CATEGORIES.find((c) => c.id === activeCategory);
  const existing = activeSubView[activeCategory];
  if (cat?.subViews && cat.subViews.some((s) => s.id === existing)) return existing;
  return cat?.subViews?.[0]?.id ?? 'dayOfWeek';
}

function getCurrentSubViewMeta(): SubViewMeta | undefined {
  const cat = CATEGORIES.find((c) => c.id === activeCategory);
  if (!cat?.subViews) return undefined;
  const subId = getActiveSubView();
  return cat.subViews.find((s) => s.id === subId);
}

let lastConsumedReportTab: string | null = null;

function resolveIncomingTab(): void {
  const tab = getUI().activeReportTab;
  if (!tab) {
    lastConsumedReportTab = null;
    return;
  }
  if (tab === lastConsumedReportTab) return;
  lastConsumedReportTab = tab;

  // Match category directly
  const catMatch = CATEGORIES.find((c) => c.id === tab);
  if (catMatch) {
    activeCategory = catMatch.id;
    chartKindOverride = null;
    return;
  }
  // Match any sub-view id
  for (const cat of CATEGORIES) {
    if (cat.subViews?.some((sv) => sv.id === tab)) {
      activeCategory = cat.id;
      activeSubView[cat.id] = tab as SubViewId;
      chartKindOverride = null;
      return;
    }
  }
  // Friendly aliases
  if (tab === 'mistakes') {
    activeCategory = 'setups';
    activeSubView.setups = 'mistake';
    chartKindOverride = null;
  } else if (tab === 'playbooks') {
    activeCategory = 'setups';
    activeSubView.setups = 'playbook';
    chartKindOverride = null;
  } else if (tab === 'time') {
    activeCategory = 'datetime';
    chartKindOverride = null;
  } else if (tab === 'cross-tab' || tab === 'crosstab') {
    activeCategory = 'cross';
    chartKindOverride = null;
  }
}

/* -------------------------------------------------------------------------- */
/*                            1. Overview Section                             */
/* -------------------------------------------------------------------------- */

function renderOverviewSection(
  trades: Trade[],
  rerender: () => void,
): HTMLElement {
  const state = getState();
  const initialBal = getActiveAccountInitialBalance();
  const m = computeDashboardMetrics(trades, initialBal);
  const daily = groupByDate(trades, initialBal);

  const equityHost = h('div', { style: { minHeight: '260px' } });
  const dailyHost = h('div', { style: { minHeight: '260px' } });

  const bySymbol = computeReportBreakdown(trades, 'symbol', state.accounts, state.playbooks);
  const byPlaybook = computeReportBreakdown(trades, 'playbook', state.accounts, state.playbooks);
  const byDow = computeReportBreakdown(trades, 'dayOfWeek', state.accounts, state.playbooks);
  const bySession = computeReportBreakdown(trades, 'session', state.accounts, state.playbooks);

  const topSym = [...bySymbol].sort((a, b) => b.netPnl - a.netPnl)[0];
  const worstSym = [...bySymbol].sort((a, b) => a.netPnl - b.netPnl)[0];
  const topPb = [...byPlaybook].sort((a, b) => b.netPnl - a.netPnl)[0];
  const bestDay = [...byDow].sort((a, b) => b.netPnl - a.netPnl)[0];
  const bestSess = [...bySession].sort((a, b) => b.netPnl - a.netPnl)[0];
  const worstSess = [...bySession].sort((a, b) => a.netPnl - b.netPnl)[0];

  const section = h(
    'div',
    { className: 'flex-col gap-4 animate-fade-in' },

    // Executive KPI Row
    h(
      'div',
      { className: 'dashboard-kpi-grid-5' },
      kpiCard('Net P&L', fmtMoney(m.netPnl, { signed: true }), `${m.totalTrades} closed • ${m.totalTradingDays} days`, 'dollar-sign', pnlTextClass(m.netPnl)),
      kpiCard('Win Rate', formatPercent(m.winRate, 1), `${m.winningTrades}W • ${m.losingTrades}L • ${m.breakevenTrades}BE`, 'target', m.winRate >= 50 ? 'text-profit' : 'text-loss'),
      kpiCard('Profit Factor', formatProfitFactor(m.profitFactor), `GP ${fmtMoney(m.grossProfit, { compact: true })} / GL ${fmtMoney(m.grossLoss, { compact: true })}`, 'trending-up', m.profitFactor >= 1.5 ? 'text-profit' : 'text-primary'),
      kpiCard('Expectancy / Trade', fmtMoney(m.expectancy, { signed: true }), `Avg R: ${formatR(m.avgRealizedR, 2, true)} • SQN ${m.sqn.toFixed(2)}`, 'zap', pnlTextClass(m.expectancy)),
      kpiCard('Max Drawdown', fmtMoney(-m.maxDrawdown, { signed: true }), `${formatPercent(m.maxDrawdownPct, 2)} • Rec ${m.recoveryFactor.toFixed(2)}x`, 'alert-triangle', 'text-loss'),
    ),

    // Main charts row
    h(
      'div',
      { className: 'dashboard-main-grid' },
      h(
        'div',
        { className: 'tz-card col-span-7' },
        h(
          'div',
          { className: 'tz-card-header' },
          h(
            'div',
            null,
            h('div', { className: 'tz-card-title' }, 'Cumulative Net P&L & Equity Trajectory'),
            h('div', { className: 'tz-card-subtitle' }, `ROI ${formatPercent(m.roiPct, 2, true)} • Best Day ${fmtMoney(m.bestDayPnl, { signed: true })}`),
          ),
          h(
            'div',
            { className: 'tz-segmented' },
            h(
              'button',
              {
                type: 'button',
                className: overviewChartMode === 'area' ? 'active' : '',
                onClick: () => { overviewChartMode = 'area'; rerender(); },
              },
              'Area',
            ),
            h(
              'button',
              {
                type: 'button',
                className: overviewChartMode === 'combo' ? 'active' : '',
                onClick: () => { overviewChartMode = 'combo'; rerender(); },
              },
              'Combo',
            ),
          ),
        ),
        h('div', { className: 'tz-card-body' }, equityHost),
      ),
      h(
        'div',
        { className: 'tz-card col-span-5' },
        h(
          'div',
          { className: 'tz-card-header' },
          h(
            'div',
            null,
            h('div', { className: 'tz-card-title' }, 'Daily Net P&L'),
            h('div', { className: 'tz-card-subtitle' }, `Day Win Rate ${formatPercent(m.dayWinRate, 1)} (${m.winningDays}W / ${m.losingDays}L)`),
          ),
          h('span', { className: 'tz-badge tz-badge-brand' }, `Zella ${m.zellaScore.score}`),
        ),
        h('div', { className: 'tz-card-body' }, dailyHost),
      ),
    ),

    // Top / Bottom Highlights Grid
    h(
      'div',
      { className: 'grid grid-cols-3 gap-4' },
      highlightCard(
        'Top Symbol',
        topSym?.label ?? '—',
        topSym ? `${fmtMoney(topSym.netPnl, { signed: true })} • ${formatPercent(topSym.winRate, 0)} WR • ${topSym.trades} trades` : 'No data',
        'profit',
        () => { activeCategory = 'instruments'; activeSubView.instruments = 'symbol'; rerender(); },
      ),
      highlightCard(
        'Weakest Symbol',
        worstSym?.label ?? '—',
        worstSym ? `${fmtMoney(worstSym.netPnl, { signed: true })} • ${formatPercent(worstSym.winRate, 0)} WR • ${worstSym.trades} trades` : 'No data',
        worstSym && worstSym.netPnl < 0 ? 'loss' : 'neutral',
        () => { activeCategory = 'instruments'; activeSubView.instruments = 'symbol'; rerender(); },
      ),
      highlightCard(
        'Top Playbook',
        topPb?.label ?? '—',
        topPb ? `${fmtMoney(topPb.netPnl, { signed: true })} • PF ${formatProfitFactor(topPb.profitFactor)} • ${formatR(topPb.avgR, 2, true)}` : 'No data',
        'brand',
        () => { activeCategory = 'setups'; activeSubView.setups = 'playbook'; rerender(); },
      ),
      highlightCard(
        'Best Weekday',
        bestDay?.label ?? '—',
        bestDay ? `${fmtMoney(bestDay.netPnl, { signed: true })} • ${formatPercent(bestDay.winRate, 0)} WR` : 'No data',
        'profit',
        () => { activeCategory = 'datetime'; activeSubView.datetime = 'dayOfWeek'; rerender(); },
      ),
      highlightCard(
        'Best Market Session',
        bestSess?.label ?? '—',
        bestSess ? `${fmtMoney(bestSess.netPnl, { signed: true })} • ${bestSess.trades} trades` : 'No data',
        'profit',
        () => { activeCategory = 'datetime'; activeSubView.datetime = 'session'; rerender(); },
      ),
      highlightCard(
        'Weakest Session',
        worstSess?.label ?? '—',
        worstSess ? `${fmtMoney(worstSess.netPnl, { signed: true })} • ${worstSess.trades} trades` : 'No data',
        worstSess && worstSess.netPnl < 0 ? 'loss' : 'neutral',
        () => { activeCategory = 'datetime'; activeSubView.datetime = 'session'; rerender(); },
      ),
    ),

    // Quick Explore Matrix Banner
    h(
      'div',
      { className: 'tz-card' },
      h(
        'div',
        { className: 'tz-card-header' },
        h(
          'div',
          null,
          h('div', { className: 'tz-card-title' }, 'Quick Jump — All 19 Reporting Dimensions'),
          h('div', { className: 'tz-card-subtitle' }, 'Click any dimension to drill into charts, insight cards, and sortable summary tables'),
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'tz-btn tz-btn-primary tz-btn-sm',
            onClick: () => { activeCategory = 'cross'; rerender(); },
          },
          icon('columns', 14),
          'Open Cross-Analysis Matrix',
        ),
      ),
      h(
        'div',
        { className: 'tz-card-body flex flex-wrap gap-2' },
        ALL_DIMENSIONS.map((d) =>
          h(
            'button',
            {
              type: 'button',
              className: 'tz-chip',
              onClick: () => {
                for (const cat of CATEGORIES) {
                  if (cat.subViews?.some((s) => s.id === d.value)) {
                    activeCategory = cat.id;
                    activeSubView[cat.id] = d.value;
                    chartKindOverride = null;
                    rerender();
                    return;
                  }
                }
              },
            },
            d.label,
          ),
        ),
      ),
    ),
  );

  // Render charts after attaching
  requestAnimationFrame(() => {
    if (!section.isConnected) return;
    if (overviewChartMode === 'combo') {
      trackChart(
        renderComboBarAreaChart(
          equityHost,
          daily.map((d) => ({
            label: formatDate(d.date, 'short'),
            barValue: d.netPnl,
            lineValue: d.cumulativePnl,
            tooltipLines: [
              `${d.tradeCount} trades • ${d.winRate.toFixed(0)}% WR`,
              `Total R: ${formatR(d.totalR, 2, true)}`,
            ],
          })),
          {
            height: 260,
            barFormatter: (v) => fmtMoney(v, { signed: true }),
            lineFormatter: (v) => fmtMoney(v, { signed: true }),
            barTickFormatter: (v) => fmtMoney(v, { compact: true, signed: true }),
            lineTickFormatter: (v) => fmtMoney(v, { compact: true, signed: true }),
          },
        ),
      );
    } else {
      trackChart(
        renderAreaChart(
          equityHost,
          daily.map((d) => ({
            label: formatDate(d.date, 'short'),
            value: d.cumulativePnl,
            tooltipLines: [
              `Daily: ${fmtMoney(d.netPnl, { signed: true })}`,
              `${d.tradeCount} trades • ${d.winRate.toFixed(0)}% WR`,
            ],
          })),
          {
            height: 260,
            valueFormatter: (v) => fmtMoney(v, { compact: true, signed: true }),
          },
        ),
      );
    }

    trackChart(
      renderBarChart(
        dailyHost,
        daily.slice(-24).map((d) => ({
          label: formatDate(d.date, 'short'),
          value: d.netPnl,
          tooltipLines: [
            `${d.tradeCount} trades (${d.winCount}W / ${d.lossCount}L)`,
            `Win %: ${d.winRate.toFixed(1)}% • R: ${formatR(d.totalR, 2, true)}`,
          ],
        })),
        {
          height: 260,
          valueFormatter: (v) => fmtMoney(v, { compact: true, signed: true }),
        },
      ),
    );
  });

  return section;
}

function kpiCard(
  label: string,
  value: string,
  meta: string,
  iconName: string,
  valueCls = '',
): HTMLElement {
  return h(
    'div',
    { className: 'tz-kpi-card' },
    h(
      'div',
      { className: 'tz-kpi-header' },
      h('span', { className: 'tz-kpi-label' }, label),
      h('span', { className: 'tz-kpi-icon' }, icon(iconName, 16)),
    ),
    h('div', { className: clsx('tz-kpi-value', valueCls) }, value),
    h('div', { className: 'tz-kpi-meta truncate' }, h('span', { className: 'truncate' }, meta)),
  );
}

function highlightCard(
  label: string,
  title: string,
  meta: string,
  tone: 'profit' | 'loss' | 'brand' | 'neutral',
  onClick: () => void,
): HTMLElement {
  const badgeCls =
    tone === 'profit'
      ? 'tz-badge tz-badge-win'
      : tone === 'loss'
        ? 'tz-badge tz-badge-loss'
        : tone === 'brand'
          ? 'tz-badge tz-badge-brand'
          : 'tz-badge tz-badge-neutral';
  return h(
    'button',
    {
      type: 'button',
      className: 'tz-card tz-card-interactive',
      style: {
        padding: '14px 16px',
        textAlign: 'left',
        gap: '6px',
        background: 'var(--bg-surface)',
      },
      onClick,
    },
    h(
      'div',
      { className: 'flex items-center justify-between w-full' },
      h('span', { className: badgeCls }, label),
      h('span', { className: 'text-subtle' }, icon('chevron-right', 14)),
    ),
    h('div', { className: 'font-display font-bold text-primary truncate', style: { fontSize: '1.05rem', marginTop: '2px' } }, title),
    h('div', { className: 'text-xs text-muted num truncate' }, meta),
  );
}

/* -------------------------------------------------------------------------- */
/*                      2. Standard Dimension Breakdown                       */
/* -------------------------------------------------------------------------- */

function renderDimensionBreakdown(
  trades: Trade[],
  dim: ReportDimension,
  meta: SubViewMeta,
  rerender: () => void,
): HTMLElement {
  const state = getState();
  const rawRows = computeReportBreakdown(trades, dim, state.accounts, state.playbooks);

  // Clean sorting for table
  const sortedRows = [...rawRows].sort((a, b) => {
    const dir = sortDir === 'asc' ? 1 : -1;
    if (sortField === 'label') return a.label.localeCompare(b.label) * dir;
    return ((a[sortField] as number) - (b[sortField] as number)) * dir;
  });

  // Chart order keeps natural order for chronological/bucket dimensions when metric is default
  const chronologicalDims: ReportDimension[] = [
    'dayOfWeek', 'hourOfDay', 'month', 'session', 'duration', 'volume', 'priceRange', 'rMultipleBucket', 'rating',
  ];
  const chartRows = chronologicalDims.includes(dim)
    ? rawRows
    : [...rawRows].sort((a, b) => metricValue(b, activeQuickMetric) - metricValue(a, activeQuickMetric));

  const effectiveChartKind: ChartKind = chartKindOverride ?? meta.defaultChart;

  // Insights
  const bestRow = [...rawRows].sort((a, b) => b.netPnl - a.netPnl)[0];
  const worstRow = [...rawRows].sort((a, b) => a.netPnl - b.netPnl)[0];
  const eligibleWinRate = rawRows.filter((r) => r.trades >= 2);
  const highestWrRow = (eligibleWinRate.length > 0 ? eligibleWinRate : [...rawRows])
    .sort((a, b) => b.winRate - a.winRate || b.trades - a.trades)[0];
  const totalVolume = trades.reduce((acc, t) => acc + t.quantity, 0);
  const maxAbsPnl = Math.max(1, ...rawRows.map((r) => Math.abs(r.netPnl)));

  // Optional Mistake summary callout
  const mistakeBanner =
    dim === 'mistake'
      ? buildMistakeBanner(rawRows, trades)
      : null;

  const chartHost = h('div', { style: { minHeight: effectiveChartKind === 'horizontal' ? '220px' : '270px' } });

  const container = h(
    'div',
    { className: 'flex-col gap-4 animate-fade-in' },

    mistakeBanner,

    // 4 Insight Cards
    h(
      'div',
      { className: 'dashboard-kpi-grid' },
      kpiCard(
        'Best Performer',
        bestRow ? bestRow.label : '—',
        bestRow ? `${fmtMoney(bestRow.netPnl, { signed: true })} • ${bestRow.trades} trades` : 'No trades',
        'trending-up',
        bestRow && bestRow.netPnl >= 0 ? 'text-profit' : 'text-loss',
      ),
      kpiCard(
        'Worst Performer',
        worstRow ? worstRow.label : '—',
        worstRow ? `${fmtMoney(worstRow.netPnl, { signed: true })} • ${worstRow.trades} trades` : 'No trades',
        'trending-down',
        worstRow && worstRow.netPnl < 0 ? 'text-loss' : 'text-profit',
      ),
      kpiCard(
        'Highest Win %',
        highestWrRow ? formatPercent(highestWrRow.winRate, 1) : '—',
        highestWrRow ? `${highestWrRow.label} (${highestWrRow.winCount}W / ${highestWrRow.lossCount}L)` : 'No trades',
        'award',
        'text-profit',
      ),
      kpiCard(
        'Total Volume',
        fmtVolume(totalVolume),
        `${rawRows.length} buckets • ${trades.length} unique trades`,
        'layers',
        'text-brand',
      ),
    ),

    // Main Interactive Chart Card
    h(
      'div',
      { className: 'tz-card' },
      h(
        'div',
        { className: 'tz-card-header flex-wrap' },
        h(
          'div',
          null,
          h('div', { className: 'tz-card-title' }, `${meta.label} — ${metricLabel(activeQuickMetric)}`),
          h('div', { className: 'tz-card-subtitle' }, meta.description),
        ),
        h(
          'div',
          { className: 'flex items-center gap-2' },
          h(
            'div',
            { className: 'tz-segmented' },
            (['bar', 'horizontal', 'area'] as ChartKind[]).map((kind) =>
              h(
                'button',
                {
                  type: 'button',
                  className: effectiveChartKind === kind ? 'active' : '',
                  onClick: () => {
                    chartKindOverride = kind;
                    rerender();
                  },
                },
                kind === 'bar' ? 'Bars' : kind === 'horizontal' ? 'Horizontal' : 'Area',
              ),
            ),
          ),
        ),
      ),
      h('div', { className: 'tz-card-body' }, chartHost),
    ),

    // Sortable Data Table
    h(
      'div',
      { className: 'tz-card' },
      h(
        'div',
        { className: 'tz-card-header' },
        h(
          'div',
          null,
          h('div', { className: 'tz-card-title' }, `Detailed Breakdown Table (${sortedRows.length})`),
          h('div', { className: 'tz-card-subtitle' }, 'Click any column header to sort • Click any row to drill down into individual trades'),
        ),
        h('span', { className: 'tz-badge tz-badge-neutral' }, `Sorted by ${sortField} (${sortDir})`),
      ),
      h(
        'div',
        { className: 'tz-table-wrap', style: { border: '0', borderRadius: '0 0 var(--radius-lg) var(--radius-lg)' } },
        h(
          'table',
          { className: 'tz-table tz-table-compact' },
          h(
            'thead',
            null,
            h(
              'tr',
              null,
              sortableTh(meta.label, 'label', 'left', rerender),
              sortableTh('Trades', 'trades', 'right', rerender),
              sortableTh('Win %', 'winRate', 'right', rerender),
              sortableTh('Net P&L', 'netPnl', 'right', rerender),
              h('th', { style: { minWidth: '120px' } }, 'P&L Bar'),
              sortableTh('PF', 'profitFactor', 'right', rerender),
              sortableTh('Avg Win', 'avgWin', 'right', rerender),
              sortableTh('Avg Loss', 'avgLoss', 'right', rerender),
              sortableTh('Expectancy', 'avgPnl', 'right', rerender),
              sortableTh('Avg R', 'avgR', 'right', rerender),
              sortableTh('Avg Hold', 'avgHoldMinutes', 'right', rerender),
              sortableTh('Vol Share', 'totalVolume', 'right', rerender),
            ),
          ),
          h(
            'tbody',
            null,
            sortedRows.map((row) => {
              const barPct = Math.min(100, (Math.abs(row.netPnl) / maxAbsPnl) * 100);
              const volShare = totalVolume > 0 ? (row.totalVolume / totalVolume) * 100 : 0;
              return h(
                'tr',
                {
                  className: 'tz-table-row-clickable',
                  onClick: () => {
                    const matched = getBucketTrades(trades, dim, row.key);
                    openTradesDrilldownModal(`${meta.label}: ${row.label}`, 'Bucket drill-down', matched);
                  },
                },
                h(
                  'td',
                  null,
                  h(
                    'div',
                    { className: 'flex-col' },
                    h('span', { className: 'font-semibold text-primary' }, row.label),
                    h('span', { className: 'text-2xs text-muted num' }, `${row.winCount}W • ${row.lossCount}L • ${row.breakevenCount}BE`),
                  ),
                ),
                h('td', { className: 'text-right num font-medium' }, String(row.trades)),
                h(
                  'td',
                  { className: 'text-right num' },
                  h(
                    'span',
                    { className: clsx('tz-badge', row.winRate >= 55 ? 'tz-badge-win' : row.winRate < 40 ? 'tz-badge-loss' : 'tz-badge-be') },
                    formatPercent(row.winRate, 1),
                  ),
                ),
                h('td', { className: clsx('text-right num font-bold', pnlTextClass(row.netPnl)) }, fmtMoney(row.netPnl, { signed: true })),
                h(
                  'td',
                  null,
                  h(
                    'div',
                    {
                      style: {
                        width: '100%',
                        height: '8px',
                        borderRadius: '9999px',
                        background: 'var(--bg-subtle)',
                        overflow: 'hidden',
                      },
                    },
                    h('div', {
                      style: {
                        width: `${barPct.toFixed(1)}%`,
                        height: '100%',
                        borderRadius: '9999px',
                        background: row.netPnl >= 0 ? 'var(--profit)' : 'var(--loss)',
                      },
                    }),
                  ),
                ),
                h('td', { className: 'text-right num font-medium' }, formatProfitFactor(row.profitFactor)),
                h('td', { className: 'text-right num text-profit' }, row.winCount > 0 ? fmtMoney(row.avgWin, { compact: true }) : '—'),
                h('td', { className: 'text-right num text-loss' }, row.lossCount > 0 ? fmtMoney(-row.avgLoss, { compact: true, signed: true }) : '—'),
                h('td', { className: clsx('text-right num font-medium', pnlTextClass(row.avgPnl)) }, fmtMoney(row.avgPnl, { compact: true, signed: true })),
                h('td', { className: clsx('text-right num font-semibold', pnlTextClass(row.avgR)) }, formatR(row.avgR, 2, true)),
                h('td', { className: 'text-right num text-muted' }, formatDuration(row.avgHoldMinutes)),
                h(
                  'td',
                  { className: 'text-right num text-muted' },
                  `${fmtVolume(row.totalVolume)} (${volShare.toFixed(0)}%)`,
                ),
              );
            }),
          ),
        ),
      ),
    ),
  );

  // Mount chart on next frame so layout width is measured accurately
  requestAnimationFrame(() => {
    if (!container.isConnected) return;
    const fmtVal = (v: number) => {
      if (activeQuickMetric === 'netPnl') return fmtMoney(v, { compact: true, signed: true });
      if (activeQuickMetric === 'winRate') return `${v.toFixed(1)}%`;
      if (activeQuickMetric === 'profitFactor') return formatProfitFactor(v);
      if (activeQuickMetric === 'avgR') return formatR(v, 2, true);
      if (activeQuickMetric === 'totalVolume') return fmtVolume(v);
      return String(Math.round(v));
    };

    if (effectiveChartKind === 'horizontal') {
      trackChart(
        renderHorizontalBarChart(
          chartHost,
          chartRows.map((r) => ({
            label: r.label,
            value: metricValue(r, activeQuickMetric),
            secondary: `${r.trades} trades • ${r.winRate.toFixed(0)}% WR • PF ${formatProfitFactor(r.profitFactor)}`,
            color: metricColor(r, activeQuickMetric),
            tooltipLines: [
              `Net P&L: ${fmtMoney(r.netPnl, { signed: true })}`,
              `Avg R: ${formatR(r.avgR, 2, true)} • Expectancy: ${fmtMoney(r.avgPnl, { signed: true })}`,
              `Avg Hold: ${formatDuration(r.avgHoldMinutes)} • Vol: ${fmtVolume(r.totalVolume)}`,
            ],
          })),
          {
            valueFormatter: (v) => fmtVal(v),
            maxItems: 18,
            onItemClick: (_item, idx) => {
              const target = chartRows[idx];
              if (target) {
                openTradesDrilldownModal(`${meta.label}: ${target.label}`, 'Bucket drill-down', getBucketTrades(trades, dim, target.key));
              }
            },
          },
        ),
      );
    } else if (effectiveChartKind === 'area') {
      trackChart(
        renderAreaChart(
          chartHost,
          chartRows.map((r) => ({
            label: r.label,
            value: metricValue(r, activeQuickMetric),
            tooltipLines: [
              `${r.trades} trades • Win %: ${r.winRate.toFixed(1)}%`,
              `PF: ${formatProfitFactor(r.profitFactor)} • Avg R: ${formatR(r.avgR, 2, true)}`,
            ],
          })),
          {
            height: 270,
            valueFormatter: fmtVal,
            strokeColor: activeQuickMetric === 'netPnl' || activeQuickMetric === 'avgR' ? undefined : 'var(--brand)',
          },
        ),
      );
    } else {
      trackChart(
        renderBarChart(
          chartHost,
          chartRows.map((r) => ({
            label: r.label,
            value: metricValue(r, activeQuickMetric),
            color: metricColor(r, activeQuickMetric),
            tooltipLines: [
              `Net P&L: ${fmtMoney(r.netPnl, { signed: true })}`,
              `${r.trades} trades • ${r.winRate.toFixed(1)}% WR • PF ${formatProfitFactor(r.profitFactor)}`,
              `Avg R: ${formatR(r.avgR, 2, true)}`,
            ],
          })),
          {
            height: 270,
            valueFormatter: fmtVal,
          },
        ),
      );
    }
  });

  return container;
}

function buildMistakeBanner(rows: ReportRow[], trades: Trade[]): HTMLElement {
  const cleanRow = rows.find((r) => r.key === '__clean__');
  const mistakeRows = rows.filter((r) => r.key !== '__clean__');
  const totalMistakeDrag = trades
    .filter((t) => t.mistakes.length > 0 && t.netPnl < 0)
    .reduce((acc, t) => acc + t.netPnl, 0);
  const costliest = [...mistakeRows]
    .filter((r) => r.netPnl < 0)
    .sort((a, b) => a.netPnl - b.netPnl)[0];
  return h(
    'div',
    { className: 'tz-alert tz-alert-warn', style: { alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' } },
    h(
      'div',
      { className: 'flex items-center gap-3' },
      icon('alert-triangle', 18),
      h(
        'div',
        null,
        h(
          'div',
          { className: 'font-semibold text-sm' },
          costliest
            ? `Costliest Mistake: ${costliest.label} (${fmtMoney(costliest.netPnl, { signed: true })} across ${costliest.trades} ${costliest.trades === 1 ? 'trade' : 'trades'})`
            : mistakeRows.length === 0
              ? 'Zero mistake tags logged in the current filter scope!'
              : 'No net-losing mistake tags in the current filter scope',
        ),
        h(
          'div',
          { className: 'text-xs' },
          `Clean rule-abiding trades: ${fmtMoney(cleanRow?.netPnl ?? 0, { signed: true })} (${formatPercent(cleanRow?.winRate ?? 0, 1)} WR) • Cumulative losing mistake drag: ${fmtMoney(totalMistakeDrag, { signed: true })}`,
        ),
      ),
    ),
  );
}

function sortableTh(
  label: string,
  field: SortField,
  align: 'left' | 'right',
  rerender: () => void,
): HTMLElement {
  const active = sortField === field;
  return h(
    'th',
    {
      className: clsx('tz-table-sortable', align === 'right' ? 'text-right' : 'text-left'),
      onClick: () => {
        if (sortField === field) sortDir = sortDir === 'desc' ? 'asc' : 'desc';
        else {
          sortField = field;
          sortDir = field === 'label' ? 'asc' : 'desc';
        }
        rerender();
      },
    },
    `${label}${active ? (sortDir === 'desc' ? ' ↓' : ' ↑') : ''}`,
  );
}

/* -------------------------------------------------------------------------- */
/*                     3. Special Risk Views (DD & MAE/MFE)                   */
/* -------------------------------------------------------------------------- */

function renderDrawdownSection(trades: Trade[]): HTMLElement {
  const initialBal = getActiveAccountInitialBalance();
  const daily = groupByDate(trades, initialBal);
  const m = computeDashboardMetrics(trades, initialBal);

  const ddHost = h('div', { style: { minHeight: '280px' } });
  const eqHost = h('div', { style: { minHeight: '220px' } });

  const ddDays = [...daily].filter((d) => d.drawdown > 0).sort((a, b) => b.drawdown - a.drawdown);
  const avgDd = ddDays.length > 0 ? ddDays.reduce((s, d) => s + d.drawdown, 0) / ddDays.length : 0;
  const worstDdDay = ddDays[0];

  const section = h(
    'div',
    { className: 'flex-col gap-4 animate-fade-in' },
    h(
      'div',
      { className: 'dashboard-kpi-grid' },
      kpiCard(
        'Max Drawdown (Trade-by-Trade)',
        fmtMoney(-m.maxDrawdown, { signed: true }),
        `${formatPercent(m.maxDrawdownPct, 2)} peak-to-trough • Daily close max: ${fmtMoney(-(worstDdDay?.drawdown ?? 0), { signed: true })}`,
        'trending-down',
        'text-loss',
      ),
      kpiCard(
        'Current Drawdown',
        fmtMoney(-m.currentDrawdown, { signed: true }),
        m.currentDrawdown === 0 ? 'At high-water mark (trade-by-trade)' : `${formatPercent(m.currentDrawdownPct, 2)} below peak (trade-by-trade)`,
        'shield',
        m.currentDrawdown === 0 ? 'text-profit' : 'text-warn',
      ),
      kpiCard(
        'Recovery Factor',
        `${m.recoveryFactor.toFixed(2)}x`,
        'Net Profit / |Trade-by-Trade Max DD|',
        'refresh-cw',
        m.recoveryFactor >= 2 ? 'text-profit' : 'text-primary',
      ),
      kpiCard(
        'Avg Drawdown Day',
        fmtMoney(-avgDd, { signed: true }),
        `${ddDays.length} of ${daily.length} days underwater (daily close)`,
        'activity',
        'text-muted',
      ),
    ),
    h(
      'div',
      { className: 'tz-card' },
      h(
        'div',
        { className: 'tz-card-header' },
        h(
          'div',
          null,
          h('div', { className: 'tz-card-title' }, 'Daily Underwater Drawdown Curve'),
          h('div', { className: 'tz-card-subtitle' }, worstDdDay ? `Deepest daily-close trough: ${formatDate(worstDdDay.date, 'medium')} (${fmtMoney(-worstDdDay.drawdown, { signed: true })} / -${worstDdDay.drawdownPct.toFixed(2)}%)` : 'No daily-close drawdown recorded'),
        ),
        h('span', { className: 'tz-badge tz-badge-loss' }, 'Daily Close Basis'),
      ),
      h('div', { className: 'tz-card-body' }, ddHost),
    ),
    h(
      'div',
      { className: 'tz-card' },
      h(
        'div',
        { className: 'tz-card-header' },
        h('div', { className: 'tz-card-title' }, 'Account Equity & Recovery Curve'),
      ),
      h('div', { className: 'tz-card-body' }, eqHost),
    ),
  );

  requestAnimationFrame(() => {
    if (!section.isConnected) return;
    trackChart(
      renderAreaChart(
        ddHost,
        daily.map((d) => ({
          label: formatDate(d.date, 'short'),
          value: -d.drawdown,
          tooltipLines: [
            `DD %: -${d.drawdownPct.toFixed(2)}%`,
            `Daily P&L: ${fmtMoney(d.netPnl, { signed: true })}`,
            `Equity: ${fmtMoney(d.equity)}`,
          ],
        })),
        {
          height: 280,
          drawdownMode: true,
          valueFormatter: (v) => fmtMoney(v, { compact: true, signed: true }),
        },
      ),
    );
    trackChart(
      renderAreaChart(
        eqHost,
        daily.map((d) => ({
          label: formatDate(d.date, 'short'),
          value: d.equity,
          tooltipLines: [`Cum P&L: ${fmtMoney(d.cumulativePnl, { signed: true })}`],
        })),
        {
          height: 220,
          strokeColor: 'var(--brand)',
          valueFormatter: (v) => fmtMoney(v, { compact: true }),
        },
      ),
    );
  });

  return section;
}

function renderMaeMfeSection(trades: Trade[], rerender: () => void): HTMLElement {
  const m = computeDashboardMetrics(trades, getActiveAccountInitialBalance());
  const wins = trades.filter((t) => t.status === 'Win');
  const losses = trades.filter((t) => t.status === 'Loss');
  const avgWinMae = wins.length > 0 ? wins.reduce((s, t) => s + t.mae, 0) / wins.length : 0;
  const avgWinMfe = wins.length > 0 ? wins.reduce((s, t) => s + t.mfe, 0) / wins.length : 0;
  const avgLossMae = losses.length > 0 ? losses.reduce((s, t) => s + t.mae, 0) / losses.length : 0;

  const scatterHost = h('div', { style: { minHeight: '340px' } });

  const scatterPoints: ScatterPoint[] = [];
  const tradeRefIds: string[] = [];
  let omittedNoRisk = 0;
  let plottedWins = 0;
  let plottedLosses = 0;

  for (const t of trades) {
    if (maeMode === 'r' && !(t.initialRisk > 0)) {
      omittedNoRisk += 1;
      continue;
    }
    const xVal = maeMode === 'r' ? Math.abs(t.mae) / t.initialRisk : Math.abs(t.mae);
    const yVal = maeMode === 'r' ? t.mfe / t.initialRisk : t.mfe;
    const color =
      t.status === 'Win'
        ? '#10b981'
        : t.status === 'Loss'
          ? '#ef4444'
          : '#9ca3af';
    if (t.status === 'Win') plottedWins += 1;
    else if (t.status === 'Loss') plottedLosses += 1;
    scatterPoints.push({
      x: Number(xVal.toFixed(2)),
      y: Number(yVal.toFixed(2)),
      label: `${t.symbol} (${t.side})`,
      color,
      r: t.status === 'Win' ? 5.5 : 5,
      tooltipLines: [
        `${formatDate(t.openTime, 'short')} • ${t.status}`,
        `Net P&L: ${fmtMoney(t.netPnl, { signed: true })} (${formatR(t.realizedR, 2, true)})`,
        `MAE: ${fmtMoney(t.mae, { signed: true })} • MFE: ${fmtMoney(t.mfe, { signed: true })}`,
        `Exit Efficiency: ${t.zellaScale.toFixed(0)}% (click to open trade)`,
      ],
    });
    tradeRefIds.push(t.id);
  }

  const scatterSubtitle =
    maeMode === 'r' && omittedNoRisk > 0
      ? `Top-left cluster = sniper entries with high reward and minimal heat. ${omittedNoRisk} trade${omittedNoRisk === 1 ? '' : 's'} without initial risk omitted in R-Multiple mode. Click any dot to open Trade Detail.`
      : 'Top-left cluster = sniper entries with high reward and minimal heat. Click any dot to open Trade Detail.';

  const section = h(
    'div',
    { className: 'flex-col gap-4 animate-fade-in' },
    h(
      'div',
      { className: 'dashboard-kpi-grid' },
      kpiCard('Avg Winner MAE', fmtMoney(avgWinMae, { signed: true }), 'Heat taken on winning entries', 'shield', 'text-loss'),
      kpiCard('Avg Winner MFE', fmtMoney(avgWinMfe, { signed: true }), 'Avg peak open profit on wins', 'trending-up', 'text-profit'),
      kpiCard('Avg Exit Efficiency', formatPercent(m.avgExitEfficiency, 1), 'Mean Zella Scale capture score', 'target', 'text-brand'),
      kpiCard('Left on Table', fmtMoney(m.totalMoneyLeftOnTable, { compact: true }), `Avg Loser MAE: ${fmtMoney(avgLossMae, { compact: true, signed: true })}`, 'zap', 'text-warn'),
    ),
    h(
      'div',
      { className: 'tz-card' },
      h(
        'div',
        { className: 'tz-card-header flex-wrap' },
        h(
          'div',
          null,
          h('div', { className: 'tz-card-title' }, 'MAE vs MFE Excursion Scatter (Winners vs Losers)'),
          h('div', { className: 'tz-card-subtitle' }, scatterSubtitle),
        ),
        h(
          'div',
          { className: 'flex items-center gap-3' },
          h(
            'div',
            { className: 'flex items-center gap-2 text-xs text-muted' },
            h('span', { style: { width: '9px', height: '9px', borderRadius: '9999px', background: '#10b981', display: 'inline-block' } }),
            `Wins (${plottedWins})`,
            h('span', { style: { width: '9px', height: '9px', borderRadius: '9999px', background: '#ef4444', display: 'inline-block', marginLeft: '6px' } }),
            `Losses (${plottedLosses})`,
          ),
          h(
            'div',
            { className: 'tz-segmented' },
            h('button', { type: 'button', className: maeMode === 'usd' ? 'active' : '', onClick: () => { maeMode = 'usd'; rerender(); } }, '$ Amount'),
            h('button', { type: 'button', className: maeMode === 'r' ? 'active' : '', onClick: () => { maeMode = 'r'; rerender(); } }, 'R-Multiple'),
          ),
        ),
      ),
      h('div', { className: 'tz-card-body' }, scatterHost),
    ),
  );

  requestAnimationFrame(() => {
    if (!section.isConnected) return;
    trackChart(
      renderScatterChart(scatterHost, scatterPoints, {
        height: 340,
        xMin: 0,
        xLabel: maeMode === 'r' ? 'Max Adverse Excursion (|MAE| in R)' : 'Max Adverse Excursion (|MAE|)',
        yLabel: maeMode === 'r' ? 'Max Favorable Excursion (MFE in R)' : 'Max Favorable Excursion (MFE)',
        xFormatter: (v) => (maeMode === 'r' ? `${v.toFixed(1)}R` : fmtMoney(v, { compact: true })),
        yFormatter: (v) => (maeMode === 'r' ? `${v.toFixed(1)}R` : fmtMoney(v, { compact: true })),
        showXZeroLine: false,
        showYZeroLine: true,
        onPointClick: (_pt, idx) => {
          const id = tradeRefIds[idx];
          if (id) setRoute('trade-detail', { tradeId: id });
        },
      }),
    );
  });

  return section;
}

/* -------------------------------------------------------------------------- */
/*                       4. Wins vs Losses Side-by-Side                       */
/* -------------------------------------------------------------------------- */

function renderWinsVsLossesSection(trades: Trade[]): HTMLElement {
  const c = computeWinLossComparison(trades);
  const dualHost = h('div', { style: { minHeight: '220px' } });

  const tableRows: { label: string; win: string; loss: string; be: string; note?: string }[] = [
    { label: 'Trade Count', win: String(c.wins.count), loss: String(c.losses.count), be: String(c.breakevens.count) },
    { label: 'Total Net P&L', win: fmtMoney(c.wins.totalPnl, { signed: true }), loss: fmtMoney(c.losses.totalPnl, { signed: true }), be: fmtMoney(c.breakevens.totalPnl, { signed: true }) },
    { label: 'Average P&L', win: fmtMoney(c.wins.avgPnl, { signed: true }), loss: fmtMoney(c.losses.avgPnl, { signed: true }), be: fmtMoney(c.breakevens.avgPnl, { signed: true }) },
    { label: 'Median P&L', win: fmtMoney(c.wins.medianPnl, { signed: true }), loss: fmtMoney(c.losses.medianPnl, { signed: true }), be: fmtMoney(c.breakevens.medianPnl, { signed: true }) },
    { label: 'Largest Single Trade', win: fmtMoney(c.wins.largestPnl, { signed: true }), loss: fmtMoney(c.losses.largestPnl, { signed: true }), be: fmtMoney(c.breakevens.largestPnl, { signed: true }) },
    { label: 'Avg Hold Time', win: formatDuration(c.wins.avgHoldMinutes), loss: formatDuration(c.losses.avgHoldMinutes), be: formatDuration(c.breakevens.avgHoldMinutes) },
    { label: 'Avg Volume (Qty)', win: formatNumber(c.wins.avgVolume, 2), loss: formatNumber(c.losses.avgVolume, 2), be: formatNumber(c.breakevens.avgVolume, 2) },
    { label: 'Avg Realized R', win: formatR(c.wins.avgRealizedR, 2, true), loss: formatR(c.losses.avgRealizedR, 2, true), be: formatR(c.breakevens.avgRealizedR, 2, true) },
    { label: 'Avg MAE (Heat)', win: fmtMoney(c.wins.avgMAE, { signed: true }), loss: fmtMoney(c.losses.avgMAE, { signed: true }), be: fmtMoney(c.breakevens.avgMAE, { signed: true }) },
    { label: 'Avg MFE (Peak)', win: fmtMoney(c.wins.avgMFE, { signed: true }), loss: fmtMoney(c.losses.avgMFE, { signed: true }), be: fmtMoney(c.breakevens.avgMFE, { signed: true }) },
    { label: 'Avg Exit Efficiency', win: formatPercent(c.wins.avgExitEfficiency, 1), loss: formatPercent(c.losses.avgExitEfficiency, 1), be: formatPercent(c.breakevens.avgExitEfficiency, 1) },
    { label: 'Avg Commissions & Fees', win: fmtMoney(c.wins.avgCommissions), loss: fmtMoney(c.losses.avgCommissions), be: fmtMoney(c.breakevens.avgCommissions) },
    { label: 'Max Consecutive Streak', win: `${c.wins.maxStreak} wins`, loss: `${c.losses.maxStreak} losses`, be: `${c.breakevens.maxStreak} BE` },
    { label: 'Avg Star Rating', win: `${c.wins.avgRating.toFixed(2)} ★`, loss: `${c.losses.avgRating.toFixed(2)} ★`, be: `${c.breakevens.avgRating.toFixed(2)} ★` },
    { label: 'Avg Mistakes / Trade', win: c.wins.avgMistakesPerTrade.toFixed(2), loss: c.losses.avgMistakesPerTrade.toFixed(2), be: c.breakevens.avgMistakesPerTrade.toFixed(2) },
    {
      label: 'Best / Worst Day',
      win: `${fmtMoney(c.wins.bestDayPnl, { signed: true })}${c.wins.bestDayDate ? ` (${formatDate(c.wins.bestDayDate, 'short')})` : ''}`,
      loss: `${fmtMoney(c.losses.bestDayPnl, { signed: true })}${c.losses.bestDayDate ? ` (${formatDate(c.losses.bestDayDate, 'short')})` : ''}`,
      be: fmtMoney(c.breakevens.bestDayPnl, { signed: true }),
    },
  ];

  const payoffText =
    c.losses.count === 0
      ? c.wins.count > 0 && c.wins.avgPnl > 0
        ? '∞'
        : '—'
      : `${c.payoffRatio.toFixed(2)}x`;
  const payoffMeta =
    c.losses.count === 0
      ? c.wins.count > 0
        ? 'No losing trades in active filter'
        : 'No closed trades'
      : 'Higher than 1.5x fuels strong expectancy';
  const payoffTone =
    c.losses.count === 0
      ? c.wins.count > 0
        ? 'text-profit'
        : 'text-muted'
      : c.payoffRatio >= 1.5
        ? 'text-profit'
        : 'text-warn';

  const holdRatioText =
    c.losses.count === 0
      ? c.wins.count > 0 && c.wins.avgHoldMinutes > 0
        ? '∞'
        : '—'
      : `${Number.isFinite(c.holdTimeRatio) ? c.holdTimeRatio.toFixed(2) : '∞'}x`;
  const holdRatioMeta =
    c.losses.count === 0
      ? c.wins.count > 0
        ? 'No losing trades in active filter'
        : 'No closed trades'
      : c.holdTimeRatio >= 1
        ? 'Holding winners longer than losers ✓'
        : 'Cutting winners earlier than losers';
  const holdRatioTone =
    c.losses.count === 0
      ? c.wins.count > 0
        ? 'text-profit'
        : 'text-muted'
      : c.holdTimeRatio >= 1
        ? 'text-profit'
        : 'text-loss';

  const section = h(
    'div',
    { className: 'flex-col gap-4 animate-fade-in' },
    h(
      'div',
      { className: 'dashboard-kpi-grid' },
      kpiCard('Payoff Ratio (Avg W/L)', payoffText, payoffMeta, 'trending-up', payoffTone),
      kpiCard('Hold Time Ratio', holdRatioText, holdRatioMeta, 'clock', holdRatioTone),
      kpiCard('MFE Capture % (Wins)', formatPercent(c.riskRewardCapturePct, 1), 'Share of max favorable move captured', 'target', 'text-brand'),
      kpiCard('Total Win / Loss Split', `${c.wins.count} / ${c.losses.count}`, `${c.breakevens.count} breakeven trades excluded from streaks`, 'bar-chart-3', 'text-primary'),
    ),
    h(
      'div',
      { className: 'tz-card' },
      h(
        'div',
        { className: 'tz-card-header' },
        h(
          'div',
          null,
          h('div', { className: 'tz-card-title' }, 'Wins vs Losses Butterfly Comparison'),
          h('div', { className: 'tz-card-subtitle' }, 'Visual symmetry of payoff, holding patience, excursion, and discipline'),
        ),
      ),
      h('div', { className: 'tz-card-body' }, dualHost),
    ),
    h(
      'div',
      { className: 'tz-card' },
      h(
        'div',
        { className: 'tz-card-header' },
        h('div', { className: 'tz-card-title' }, 'Complete Wins vs Losses Statistical Table'),
      ),
      h(
        'div',
        { className: 'tz-table-wrap', style: { border: '0', borderRadius: '0 0 var(--radius-lg) var(--radius-lg)' } },
        h(
          'table',
          { className: 'tz-table tz-table-compact' },
          h(
            'thead',
            null,
            h(
              'tr',
              null,
              h('th', null, 'Metric'),
              h('th', { className: 'text-right', style: { color: 'var(--profit-strong)' } }, 'Winning Trades'),
              h('th', { className: 'text-right', style: { color: 'var(--loss-strong)' } }, 'Losing Trades'),
              h('th', { className: 'text-right' }, 'Breakeven Trades'),
            ),
          ),
          h(
            'tbody',
            null,
            tableRows.map((r) =>
              h(
                'tr',
                null,
                h('td', { className: 'font-medium text-secondary' }, r.label),
                h('td', { className: 'text-right num font-semibold text-profit' }, r.win),
                h('td', { className: 'text-right num font-semibold text-loss' }, r.loss),
                h('td', { className: 'text-right num text-muted' }, r.be),
              ),
            ),
          ),
        ),
      ),
    ),
  );

  requestAnimationFrame(() => {
    if (!section.isConnected) return;
    trackChart(
      renderDualBarComparison(
        dualHost,
        [
          {
            label: 'Total P&L',
            lossVal: Math.abs(c.losses.totalPnl),
            winVal: Math.abs(c.wins.totalPnl),
            lossLabel: fmtMoney(c.losses.totalPnl, { compact: true, signed: true }),
            winLabel: fmtMoney(c.wins.totalPnl, { compact: true, signed: true }),
          },
          {
            label: 'Average P&L',
            lossVal: Math.abs(c.losses.avgPnl),
            winVal: Math.abs(c.wins.avgPnl),
            lossLabel: fmtMoney(c.losses.avgPnl, { signed: true }),
            winLabel: fmtMoney(c.wins.avgPnl, { signed: true }),
          },
          {
            label: 'Largest Trade',
            lossVal: Math.abs(c.losses.largestPnl),
            winVal: Math.abs(c.wins.largestPnl),
            lossLabel: fmtMoney(c.losses.largestPnl, { compact: true, signed: true }),
            winLabel: fmtMoney(c.wins.largestPnl, { compact: true, signed: true }),
          },
          {
            label: 'Avg Hold Time',
            lossVal: c.losses.avgHoldMinutes,
            winVal: c.wins.avgHoldMinutes,
            lossLabel: formatDuration(c.losses.avgHoldMinutes),
            winLabel: formatDuration(c.wins.avgHoldMinutes),
          },
          {
            label: 'Avg |R| Multiple',
            lossVal: Math.abs(c.losses.avgRealizedR),
            winVal: Math.abs(c.wins.avgRealizedR),
            lossLabel: formatR(c.losses.avgRealizedR, 2, true),
            winLabel: formatR(c.wins.avgRealizedR, 2, true),
          },
          {
            label: 'Avg Volume',
            lossVal: c.losses.avgVolume,
            winVal: c.wins.avgVolume,
            lossLabel: c.losses.avgVolume.toFixed(1),
            winLabel: c.wins.avgVolume.toFixed(1),
          },
          {
            label: 'Exit Efficiency',
            lossVal: c.losses.avgExitEfficiency,
            winVal: c.wins.avgExitEfficiency,
            lossLabel: `${c.losses.avgExitEfficiency.toFixed(0)}%`,
            winLabel: `${c.wins.avgExitEfficiency.toFixed(0)}%`,
          },
          {
            label: 'Max Streak',
            lossVal: c.losses.maxStreak,
            winVal: c.wins.maxStreak,
            lossLabel: `${c.losses.maxStreak}`,
            winLabel: `${c.wins.maxStreak}`,
          },
        ],
        { lossHeader: 'Losses', winHeader: 'Wins', barHeight: 10 },
      ),
    );
  });

  return section;
}

/* -------------------------------------------------------------------------- */
/*                     5. Cross-Analysis Comparison Matrix                    */
/* -------------------------------------------------------------------------- */

function renderCrossAnalysisSection(trades: Trade[], rerender: () => void): HTMLElement {
  const state = getState();
  const ct = computeCrossTab(trades, crossRowDim, crossColDim, crossMetric, state.accounts, state.playbooks);

  const rowSelect = h(
    'select',
    {
      className: 'tz-select tz-select-sm',
      style: { minWidth: '160px' },
      value: crossRowDim,
      onChange: (e: Event) => {
        crossRowDim = (e.target as HTMLSelectElement).value as ReportDimension;
        rerender();
      },
    },
    ALL_DIMENSIONS.map((d) => h('option', { value: d.value, selected: d.value === crossRowDim }, d.label)),
  );

  const colSelect = h(
    'select',
    {
      className: 'tz-select tz-select-sm',
      style: { minWidth: '160px' },
      value: crossColDim,
      onChange: (e: Event) => {
        crossColDim = (e.target as HTMLSelectElement).value as ReportDimension;
        rerender();
      },
    },
    ALL_DIMENSIONS.map((d) => h('option', { value: d.value, selected: d.value === crossColDim }, d.label)),
  );

  const metricSelect = h(
    'select',
    {
      className: 'tz-select tz-select-sm',
      style: { minWidth: '140px' },
      value: crossMetric,
      onChange: (e: Event) => {
        crossMetric = (e.target as HTMLSelectElement).value as CrossTabMetric;
        rerender();
      },
    },
    [
      { value: 'netPnl', label: 'Net P&L' },
      { value: 'winRate', label: 'Win %' },
      { value: 'trades', label: 'Trade Count' },
      { value: 'profitFactor', label: 'Profit Factor' },
      { value: 'avgR', label: 'Avg R' },
    ].map((opt) => h('option', { value: opt.value, selected: opt.value === crossMetric }, opt.label)),
  );

  const formatCell = (val: number, metric: CrossTabMetric): string => {
    if (metric === 'netPnl') return fmtMoney(val, { compact: true, signed: true });
    if (metric === 'winRate') return `${val.toFixed(0)}%`;
    if (metric === 'avgR') return formatR(val, 2, true);
    if (metric === 'profitFactor') return formatProfitFactor(val);
    return String(Math.round(val));
  };

  const maxAbs = Math.max(
    1e-4,
    Math.abs(ct.minValue),
    Math.abs(ct.maxValue),
  );

  const cellStyle = (val: number, hasTrades: boolean): Record<string, string> => {
    if (!hasTrades) {
      return { background: 'transparent', color: 'var(--text-subtle)' };
    }
    if (crossMetric === 'netPnl' || crossMetric === 'avgR') {
      const strength = Math.min(1, Math.abs(val) / maxAbs);
      const alpha = (0.09 + strength * 0.34).toFixed(2);
      if (val > 0) return { background: `rgba(16, 185, 129, ${alpha})`, color: 'var(--profit-strong)' };
      if (val < 0) return { background: `rgba(239, 68, 68, ${alpha})`, color: 'var(--loss-strong)' };
      return { background: 'var(--bg-subtle)', color: 'var(--text-muted)' };
    }
    if (crossMetric === 'winRate') {
      if (val >= 55) {
        const a = (0.1 + Math.min(1, (val - 50) / 50) * 0.3).toFixed(2);
        return { background: `rgba(16, 185, 129, ${a})`, color: 'var(--profit-strong)' };
      }
      if (val < 45) {
        const a = (0.1 + Math.min(1, (50 - val) / 50) * 0.3).toFixed(2);
        return { background: `rgba(239, 68, 68, ${a})`, color: 'var(--loss-strong)' };
      }
      return { background: 'rgba(245, 158, 11, 0.14)', color: 'var(--warning-strong)' };
    }
    if (crossMetric === 'profitFactor') {
      const capped = Math.min(val, 4);
      if (capped >= 1.5) return { background: `rgba(16, 185, 129, ${(0.1 + (capped / 4) * 0.3).toFixed(2)})`, color: 'var(--profit-strong)' };
      if (capped < 1) return { background: `rgba(239, 68, 68, 0.2)`, color: 'var(--loss-strong)' };
      return { background: 'rgba(91, 74, 246, 0.12)', color: 'var(--brand-text)' };
    }
    const alpha = (0.08 + Math.min(1, val / maxAbs) * 0.32).toFixed(2);
    return { background: `rgba(91, 74, 246, ${alpha})`, color: 'var(--brand-text)' };
  };

  return h(
    'div',
    { className: 'flex-col gap-4 animate-fade-in' },
    h(
      'div',
      { className: 'tz-card' },
      h(
        'div',
        { className: 'tz-card-header flex-wrap gap-3' },
        h(
          'div',
          null,
          h('div', { className: 'tz-card-title' }, 'Cross-Analysis Heatmap Matrix'),
          h('div', { className: 'tz-card-subtitle' }, 'Combine any 2 of the 19 dimensions to uncover hidden intersections. Click any cell to inspect exact trades.'),
        ),
        h(
          'div',
          { className: 'flex items-center flex-wrap gap-2' },
          h(
            'div',
            { className: 'flex items-center gap-2' },
            h('span', { className: 'text-xs font-semibold text-muted' }, 'Rows:'),
            rowSelect,
          ),
          h(
            'button',
            {
              type: 'button',
              className: 'tz-btn tz-btn-secondary tz-btn-icon tz-btn-sm',
              title: 'Swap row and column dimensions',
              onClick: () => {
                const tmp = crossRowDim;
                crossRowDim = crossColDim;
                crossColDim = tmp;
                rerender();
              },
            },
            '⇄',
          ),
          h(
            'div',
            { className: 'flex items-center gap-2' },
            h('span', { className: 'text-xs font-semibold text-muted' }, 'Cols:'),
            colSelect,
          ),
          h(
            'div',
            { className: 'flex items-center gap-2' },
            h('span', { className: 'text-xs font-semibold text-muted' }, 'Metric:'),
            metricSelect,
          ),
        ),
      ),
      ct.rows.length === 0 || ct.cols.length === 0
        ? h('div', { className: 'tz-empty' }, h('p', { className: 'tz-empty-desc' }, 'Not enough trade data to populate this matrix.'))
        : h(
            'div',
            { className: 'tz-table-wrap', style: { border: '0', borderRadius: '0 0 var(--radius-lg) var(--radius-lg)', overflowX: 'auto' } },
            h(
              'table',
              { className: 'tz-table tz-table-compact', style: { borderCollapse: 'separate', borderSpacing: '0' } },
              h(
                'thead',
                null,
                h(
                  'tr',
                  null,
                  h(
                    'th',
                    {
                      style: {
                        position: 'sticky',
                        left: '0',
                        zIndex: '4',
                        background: 'var(--bg-table-header)',
                        lineHeight: '1.25',
                        minWidth: '112px',
                        padding: '8px 8px',
                        verticalAlign: 'bottom',
                        borderRight: '1px solid var(--border-subtle)',
                      },
                    },
                    h(
                      'div',
                      { style: { display: 'flex', flexDirection: 'column', gap: '2px' } },
                      h('span', { className: 'nowrap' }, `${ALL_DIMENSIONS.find((d) => d.value === crossRowDim)?.label} ↓`),
                      h('span', { className: 'nowrap', style: { opacity: '0.78' } }, `${ALL_DIMENSIONS.find((d) => d.value === crossColDim)?.label} →`),
                    ),
                  ),
                  ct.cols.map((col) =>
                    h(
                      'th',
                      {
                        className: 'text-center',
                        title: col.label,
                        style: {
                          whiteSpace: 'normal',
                          lineHeight: '1.2',
                          maxWidth: '110px',
                          padding: '8px 6px',
                          verticalAlign: 'bottom',
                        },
                      },
                      shortCrossHeader(col.label),
                    ),
                  ),
                  h(
                    'th',
                    {
                      className: 'text-center',
                      style: {
                        position: 'sticky',
                        right: '0',
                        zIndex: '4',
                        background: 'var(--bg-table-header)',
                        borderLeft: '1px solid var(--border)',
                        boxShadow: '-2px 0 6px rgba(0, 0, 0, 0.05)',
                        whiteSpace: 'nowrap',
                        padding: '8px 8px',
                      },
                    },
                    'Total',
                  ),
                ),
              ),
              h(
                'tbody',
                null,
                ct.rows.map((row) =>
                  h(
                    'tr',
                    null,
                    h(
                      'td',
                      {
                        className: 'font-semibold text-primary',
                        title: row.label,
                        style: {
                          position: 'sticky',
                          left: '0',
                          background: 'var(--bg-surface)',
                          borderRight: '1px solid var(--border-subtle)',
                          zIndex: '2',
                          whiteSpace: 'normal',
                          lineHeight: '1.25',
                          maxWidth: '124px',
                          padding: '7px 8px',
                        },
                      },
                      shortCrossHeader(row.label),
                    ),
                    ct.cols.map((col) => {
                      const cell = ct.matrix[row.key]?.[col.key];
                      const hasTrades = Boolean(cell && cell.trades > 0);
                      const sty = cellStyle(cell?.value ?? 0, hasTrades);
                      return h(
                        'td',
                        {
                          className: clsx('text-center num', hasTrades && 'tz-table-row-clickable'),
                          style: {
                            ...sty,
                            borderLeft: '1px solid var(--border-subtle)',
                            minWidth: '78px',
                            cursor: hasTrades ? 'pointer' : 'default',
                            padding: '7px 6px',
                          },
                          title: hasTrades
                            ? `${row.label} × ${col.label}: ${cell!.trades} ${cell!.trades === 1 ? 'trade' : 'trades'} | ${fmtMoney(cell!.netPnl, { signed: true })} | ${cell!.winRate.toFixed(1)}% WR | PF ${formatProfitFactor(cell!.profitFactor)}`
                            : 'No trades',
                          onClick: hasTrades
                            ? () => {
                                const matched = trades.filter(
                                  (t) =>
                                    tradeMatchesBucket(t, crossRowDim, row.key) &&
                                    tradeMatchesBucket(t, crossColDim, col.key),
                                );
                                openTradesDrilldownModal(`${row.label} × ${col.label}`, 'Cross-Analysis drill-down', matched);
                              }
                            : undefined,
                        },
                        hasTrades
                          ? h(
                              'div',
                              { className: 'flex-col items-center' },
                              h('span', { className: 'font-bold', style: { fontSize: '11.5px', lineHeight: '1.25' } }, formatCell(cell!.value, crossMetric)),
                              h('span', { style: { fontSize: '10px', opacity: '0.78', lineHeight: '1.2' } }, `${cell!.trades}t • ${cell!.winRate.toFixed(0)}%`),
                            )
                          : h('span', { style: { fontSize: '11px' } }, '—'),
                      );
                    }),
                    (() => {
                      const tot = ct.rowTotals[row.key];
                      const has = Boolean(tot && tot.trades > 0);
                      return h(
                        'td',
                        {
                          className: 'text-center num font-bold nowrap',
                          style: {
                            position: 'sticky',
                            right: '0',
                            zIndex: '2',
                            borderLeft: '1px solid var(--border)',
                            background: 'var(--bg-subtle)',
                            boxShadow: '-2px 0 6px rgba(0, 0, 0, 0.05)',
                            padding: '7px 8px',
                            fontSize: '11.5px',
                            color: has && (crossMetric === 'netPnl' || crossMetric === 'avgR')
                              ? (tot!.value >= 0 ? 'var(--profit-strong)' : 'var(--loss-strong)')
                              : 'var(--text-primary)',
                          },
                        },
                        has ? `${formatCell(tot!.value, crossMetric)} (${tot!.trades})` : '—',
                      );
                    })(),
                  ),
                ),
                // Column totals footer row
                h(
                  'tr',
                  { style: { background: 'var(--bg-subtle)', borderTop: '2px solid var(--border)' } },
                  h(
                    'td',
                    {
                      className: 'font-bold text-primary uppercase text-2xs',
                      style: {
                        position: 'sticky',
                        left: '0',
                        background: 'var(--bg-subtle)',
                        borderRight: '1px solid var(--border-subtle)',
                        zIndex: '2',
                        padding: '8px 8px',
                      },
                    },
                    'Column Total',
                  ),
                  ct.cols.map((col) => {
                    const tot = ct.colTotals[col.key];
                    const has = Boolean(tot && tot.trades > 0);
                    return h(
                      'td',
                      {
                        className: 'text-center num font-bold',
                        style: {
                          borderLeft: '1px solid var(--border-subtle)',
                          padding: '8px 6px',
                          fontSize: '11px',
                          color: has && (crossMetric === 'netPnl' || crossMetric === 'avgR')
                            ? (tot!.value >= 0 ? 'var(--profit-strong)' : 'var(--loss-strong)')
                            : 'var(--text-primary)',
                        },
                      },
                      has ? `${formatCell(tot!.value, crossMetric)} (${tot!.trades})` : '—',
                    );
                  }),
                  (() => {
                    const grandVal = getCrossGrandTotalValue(trades, crossMetric);
                    const has = trades.length > 0;
                    const color =
                      has && (crossMetric === 'netPnl' || crossMetric === 'avgR')
                        ? (grandVal >= 0 ? 'var(--profit-strong)' : 'var(--loss-strong)')
                        : 'var(--text-primary)';
                    const metricLabelMap: Record<CrossTabMetric, string> = {
                      netPnl: 'Net P&L',
                      winRate: 'Win %',
                      trades: 'Trade Count',
                      profitFactor: 'Profit Factor',
                      avgR: 'Avg R',
                    };
                    return h(
                      'td',
                      {
                        className: 'text-center num font-bold nowrap',
                        title: `Overall ${metricLabelMap[crossMetric]} across ${trades.length} unique closed ${trades.length === 1 ? 'trade' : 'trades'}`,
                        style: {
                          position: 'sticky',
                          right: '0',
                          zIndex: '2',
                          background: 'var(--bg-subtle)',
                          borderLeft: '1px solid var(--border)',
                          boxShadow: '-2px 0 6px rgba(0, 0, 0, 0.05)',
                          padding: '8px 8px',
                          fontSize: '11.5px',
                          color,
                        },
                      },
                      has
                        ? crossMetric === 'trades'
                          ? `${trades.length} total`
                          : `${formatCell(grandVal, crossMetric)} (${trades.length})`
                        : '—',
                    );
                  })(),
                ),
              ),
            ),
          ),
    ),
  );
}

function shortCrossHeader(label: string): string {
  const map: Record<string, string> = {
    'Opening Range Breakout (ORB)': 'ORB',
    'ICT Silver Bullet FVG': 'Silver Bullet',
    'VWAP Pullback Continuation': 'VWAP Pullback',
    'Absorption Reversal': 'Absorption',
    'Gamma Squeeze Momentum': 'Gamma Squeeze',
    'No Mistakes (Clean)': 'Clean',
    'Non-Option Trades': 'Non-Option',
  };
  return map[label] ?? label;
}

/* -------------------------------------------------------------------------- */
/*                             Main Page Export                               */
/* -------------------------------------------------------------------------- */

export function renderReportsPage(container: HTMLElement): () => void {
  destroyCharts();
  resolveIncomingTab();

  const render = () => {
    destroyCharts();
    const trades = getFilteredTrades(false).filter((t) => t.status !== 'Open');
    const activeCatMeta = CATEGORIES.find((c) => c.id === activeCategory) ?? CATEGORIES[0];
    const activeSubId = getActiveSubView();

    const header = h(
      'div',
      { className: 'page-header' },
      h(
        'div',
        null,
        h(
          'div',
          { className: 'flex items-center flex-wrap gap-3' },
          h('h1', { className: 'page-title' }, 'Reports'),
          h('span', { className: 'tz-badge tz-badge-brand' }, '19 dimensions • 50+ report views'),
        ),
        h(
          'p',
          { className: 'page-subtitle' },
          `Deep analytical drill-downs across ${trades.length} closed trades in your active filter scope.`,
        ),
      ),
      h(
        'div',
        { className: 'page-actions' },
        h(
          'button',
          {
            type: 'button',
            className: 'tz-btn tz-btn-secondary',
            disabled: trades.length === 0,
            onClick: () => exportCurrentReportCsv(trades),
          },
          icon('download', 15),
          'Export Current Report CSV',
        ),
      ),
    );

    // Quick Metric Switcher (shown for breakdown tabs)
    const showQuickMetrics =
      activeCategory !== 'overview' &&
      activeCategory !== 'winloss' &&
      activeCategory !== 'cross' &&
      !(activeCategory === 'risk' && (activeSubId === 'drawdown' || activeSubId === 'maeMfe'));

    const controlsRow = h(
      'div',
      { className: 'flex items-center justify-between flex-wrap gap-3' },
      activeCatMeta.subViews
        ? h(
            'div',
            { className: 'flex items-center flex-wrap gap-2' },
            activeCatMeta.subViews.map((sv) =>
              h(
                'button',
                {
                  type: 'button',
                  className: clsx('tz-chip', sv.id === activeSubId && 'tz-chip-active'),
                  onClick: () => {
                    activeSubView[activeCategory] = sv.id;
                    chartKindOverride = null;
                    render();
                  },
                },
                sv.label,
              ),
            ),
          )
        : h('div'),
      showQuickMetrics
        ? h(
            'div',
            { className: 'tz-segmented', role: 'group', 'aria-label': 'Quick report metric switcher' },
            QUICK_METRICS.map((qm) =>
              h(
                'button',
                {
                  type: 'button',
                  className: activeQuickMetric === qm.id ? 'active' : '',
                  onClick: () => {
                    activeQuickMetric = qm.id;
                    render();
                  },
                },
                qm.label,
              ),
            ),
          )
        : null,
    );

    // Category Tabs Bar
    const tabsBar = h(
      'div',
      {
        className: 'tz-tabs',
        role: 'tablist',
        'aria-label': 'Report categories',
        style: { flexWrap: 'wrap', overflowX: 'visible', rowGap: '2px', columnGap: '2px' },
      },
      CATEGORIES.map((cat) =>
        h(
          'button',
          {
            type: 'button',
            role: 'tab',
            'aria-selected': activeCategory === cat.id ? 'true' : 'false',
            className: clsx('tz-tab', activeCategory === cat.id && 'tz-tab-active'),
            style: { padding: '8px 8px', fontSize: '12px', gap: '4px' },
            onClick: () => {
              activeCategory = cat.id;
              chartKindOverride = null;
              render();
            },
          },
          icon(cat.iconName, 13),
          cat.label,
        ),
      ),
    );

    let content: HTMLElement;
    if (trades.length === 0) {
      content = h(
        'div',
        { className: 'tz-card' },
        h(
          'div',
          { className: 'tz-empty' },
          h('div', { className: 'tz-empty-icon' }, icon('bar-chart-3', 24)),
          h('h3', { className: 'tz-empty-title' }, 'No Closed Trades in Active Filter'),
          h('p', { className: 'tz-empty-desc' }, 'Expand your date range or clear account/asset filters to unlock all 19 report dimensions and the cross-analysis matrix.'),
        ),
      );
    } else if (activeCategory === 'overview') {
      content = renderOverviewSection(trades, render);
    } else if (activeCategory === 'winloss') {
      content = renderWinsVsLossesSection(trades);
    } else if (activeCategory === 'cross') {
      content = renderCrossAnalysisSection(trades, render);
    } else if (activeCategory === 'risk' && activeSubId === 'drawdown') {
      content = renderDrawdownSection(trades);
    } else if (activeCategory === 'risk' && activeSubId === 'maeMfe') {
      content = renderMaeMfeSection(trades, render);
    } else {
      const svMeta = getCurrentSubViewMeta()!;
      content = renderDimensionBreakdown(trades, svMeta.id as ReportDimension, svMeta, render);
    }

    container.innerHTML = '';
    const page = h(
      'div',
      { className: 'page-container' },
      header,
      tabsBar,
      activeCatMeta.subViews || showQuickMetrics ? controlsRow : null,
      content,
    );
    container.appendChild(page);
  };

  render();

  return () => {
    destroyCharts();
  };
}
