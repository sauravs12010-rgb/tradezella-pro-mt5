/* ==========================================================================
   TradeZella Pro — Start My Day / Home Command Center
   Integrates daily discipline loop (Prepare -> Trade -> Reflect), interactive
   date-synced Pre-Market Game Plan & Checklist, Economic Calendar, Zella AI
   Morning Briefing, Active Agent Alerts, Recent Trades, and Prop Guardrails.
   ========================================================================== */

import { renderMiniSparkline } from '../lib/charts';
import { clsx, h, setHtml, toast } from '../lib/dom';
import { icon } from '../lib/icons';
import {
  formatDisplayMetric,
  getActiveAccountInitialBalance,
  getState,
  openImportModal,
  setRoute,
  updateState,
} from '../lib/store';
import type {
  AppState,
  DailyJournalEntry,
  DashboardViewMode,
  EconomicEvent,
  JournalChecklistItem,
  MarketBias,
  Trade,
} from '../types/trading';
import {
  buildProgressTracker,
  computeDashboardMetrics,
  computeReportBreakdown,
  generateZellaAIResponse,
} from '../utils/analytics';
import {
  formatCurrency,
  formatDate,
  formatPercent,
  formatProfitFactor,
  formatR,
  toDateKey,
} from '../utils/formatters';

/* ---------------------- Module-Level Local UI State ----------------------- */

function getTodayKey(): string {
  return toDateKey(new Date().toISOString());
}

const DEFAULT_CHECKLIST_LABELS = [
  'Check high-impact economic calendar (ET)',
  'Mark HTF key levels & daily bias',
  'Verify prop daily loss limit & max risk/trade',
  'Review yesterday’s mistakes & top lesson',
  'Commit to max 3 A+ playbook setups only',
  'Confirm stop loss before clicking execute',
];

const BIAS_OPTIONS: Array<{ value: MarketBias; label: string; color: string; bg: string; border: string }> = [
  { value: 'Bullish', label: 'Bullish', color: 'var(--profit-strong)', bg: 'var(--profit-bg)', border: 'var(--profit-border)' },
  { value: 'Bearish', label: 'Bearish', color: 'var(--loss-strong)', bg: 'var(--loss-bg)', border: 'var(--loss-border)' },
  { value: 'Neutral', label: 'Neutral', color: 'var(--text-secondary)', bg: 'var(--bg-subtle)', border: 'var(--border)' },
  { value: 'Volatile', label: 'Volatile', color: 'var(--warning-strong)', bg: 'var(--warning-bg)', border: 'var(--warning-border)' },
  { value: 'Rangebound', label: 'Rangebound', color: 'var(--info-strong)', bg: 'var(--info-bg)', border: 'var(--info-border)' },
];

const MOOD_OPTIONS = ['Focused', 'Calm', 'Confident', 'Cautious', 'Anxious', 'Impatient'];

const homeState = {
  selectedDate: getTodayKey(),
  econHighOnly: false,
  lastSavedLabel: 'Synced',
};

/* ----------------------------- Pure Helpers ------------------------------- */

function shiftDateKey(dateKey: string, deltaDays: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function makeDefaultChecklist(): JournalChecklistItem[] {
  return DEFAULT_CHECKLIST_LABELS.map((label, i) => ({
    id: `chk-def-${i}`,
    label,
    checked: false,
  }));
}

function ensureJournalEntry(state: AppState, dateKey: string): DailyJournalEntry {
  let entry = state.journalEntries.find((j) => j.date === dateKey);
  if (!entry) {
    entry = {
      date: dateKey,
      preMarketPlan: '',
      postMarketReview: '',
      rating: 4,
      mood: 'Focused',
      rulesFollowed: [],
      rulesBroken: [],
      lessons: '',
      attachments: [],
      reviewed: false,
      marketBias: 'Neutral',
      checklist: makeDefaultChecklist(),
      energyLevel: 4,
    };
    state.journalEntries.push(entry);
  } else if (entry.checklist === undefined) {
    entry.checklist = makeDefaultChecklist();
  }
  return entry;
}

function readJournalPreview(state: AppState, dateKey: string): DailyJournalEntry {
  const found = state.journalEntries.find((j) => j.date === dateKey);
  if (found) {
    return {
      ...found,
      checklist: found.checklist !== undefined ? found.checklist : makeDefaultChecklist(),
    };
  }
  return {
    date: dateKey,
    preMarketPlan: '',
    postMarketReview: '',
    rating: 4,
    mood: 'Focused',
    rulesFollowed: [],
    rulesBroken: [],
    lessons: '',
    attachments: [],
    reviewed: false,
    marketBias: 'Neutral',
    checklist: makeDefaultChecklist(),
    energyLevel: 4,
  };
}

function fmtMoney(
  usd: number,
  mode: DashboardViewMode,
  currency: AppState['settings']['currency'],
  opts?: { signed?: boolean; compact?: boolean; trade?: Trade; initialBalance?: number },
): string {
  if (mode === 'privacy') return '••••';
  if (mode === 'percentage' && opts?.trade) return formatPercent(opts.trade.roiPct, 2, opts.signed ?? true);
  if (mode === 'r_multiple' && opts?.trade) return formatR(opts.trade.realizedR, 2, opts.signed ?? true);
  if (
    mode === 'dollars' ||
    (!opts?.trade && (mode === 'ticks' || mode === 'pips' || mode === 'points'))
  ) {
    return formatCurrency(usd, currency, { signed: opts?.signed ?? true, compact: opts?.compact });
  }
  return formatDisplayMetric(usd, mode, {
    trade: opts?.trade,
    initialBalance: opts?.initialBalance,
    signed: opts?.signed ?? true,
    compact: opts?.compact,
  });
}

function buildTradeSparkValues(t: Trade): number[] {
  if (t.status === 'Open') {
    const raw = (t.marketPrice ?? t.avgEntry) - t.avgEntry;
    const d = t.side === 'Short' ? -raw : raw;
    return [0, d * 0.25, d * -0.1, d * 0.5, d];
  }
  return t.netPnl >= 0
    ? [0, Math.min(0, t.mae) * 0.5, Math.max(0, t.mfe) * 0.6, Math.max(0, t.mfe), t.netPnl]
    : [0, Math.max(0, t.mfe) * 0.35, Math.min(0, t.mae) * 0.6, Math.min(0, t.mae), t.netPnl];
}

function buildAIGamePlanDraft(state: AppState): string {
  const liveClosed = state.trades.filter((t) => !t.isBacktest && t.status !== 'Open');
  const byPlaybook = computeReportBreakdown(liveClosed, 'playbook', state.accounts, state.playbooks);
  const bySession = computeReportBreakdown(liveClosed, 'session', state.accounts, state.playbooks);
  const byMistake = computeReportBreakdown(liveClosed, 'mistake', state.accounts, state.playbooks).filter(
    (r) => r.key !== '__clean__',
  );
  const topPb = byPlaybook[0];
  const topSession = [...bySession].sort((a, b) => b.netPnl - a.netPnl)[0];
  const topLeak = [...byMistake].sort((a, b) => a.netPnl - b.netPnl)[0];
  const warnProp = state.propAccounts.find((p) => p.status === 'Warning');

  const lines = [
    `# Session Game Plan — ${formatDate(homeState.selectedDate, 'long')}`,
    '',
    '## Key Levels & Focus',
    '- NQ / ES: Mark Prior Day High/Low, Overnight High/Low & London session midpoint.',
    '- Execute strictly around liquidity sweeps + 5m displacement.',
    '',
    '## Data-Backed Edge Reminders',
    topPb
      ? `- Primary Setup: ${topPb.label} (${formatProfitFactor(topPb.profitFactor)} PF, ${topPb.winRate.toFixed(0)}% WR across ${topPb.trades} trades)`
      : '- Stick to A+ playbook setups only.',
    topSession
      ? `- Peak Session: ${topSession.label} (${formatCurrency(topSession.netPnl, state.settings.currency, { signed: true, compact: true })})`
      : '- Focus on NY Open killzone (09:30–11:30 ET).',
    topLeak
      ? `- Top Leak to Avoid: "${topLeak.label}" (${formatCurrency(topLeak.netPnl, state.settings.currency, { signed: true, compact: true })} drag)`
      : '- Zero unplanned entries.',
    warnProp
      ? `- Prop Guardrail Alert: ${warnProp.firm} ${warnProp.program} is in Warning status — cap risk at 0.5R.`
      : '- All prop firm accounts healthy; maintain disciplined 0.5%–1.0% risk per trade.',
    '',
    '## Hard Risk Rules',
    '- Max 3 trades today · Stop immediately after 2 consecutive losses.',
  ];
  return lines.join('\n');
}

/* ----------------------------- Main Renderer ------------------------------ */

export function renderHomePage(container: HTMLElement): () => void {
  let disposed = false;
  let planSaveTimer: ReturnType<typeof setTimeout> | null = null;
  let pendingPlanSave: { dateKey: string; text: string } | null = null;
  let activeSaveStatusEl: HTMLElement | null = null;

  const commitPlanSave = (dateKey: string, text: string) => {
    updateState(
      (s) => {
        const target = ensureJournalEntry(s, dateKey);
        target.preMarketPlan = text;
      },
      { skipNotify: true },
    );
    homeState.lastSavedLabel = 'Saved ✓';
    if (!disposed && activeSaveStatusEl?.isConnected) {
      activeSaveStatusEl.textContent = 'Saved ✓';
    }
  };

  const cancelPlanSave = () => {
    if (planSaveTimer !== null) {
      clearTimeout(planSaveTimer);
      planSaveTimer = null;
    }
    pendingPlanSave = null;
  };

  const flushPlanSave = () => {
    if (planSaveTimer !== null) {
      clearTimeout(planSaveTimer);
      planSaveTimer = null;
    }
    if (pendingPlanSave) {
      const { dateKey, text } = pendingPlanSave;
      pendingPlanSave = null;
      commitPlanSave(dateKey, text);
    }
  };

  const schedulePlanSave = (dateKey: string, text: string) => {
    if (pendingPlanSave && pendingPlanSave.dateKey !== dateKey) {
      flushPlanSave();
    }
    if (planSaveTimer !== null) clearTimeout(planSaveTimer);
    pendingPlanSave = { dateKey, text };
    planSaveTimer = setTimeout(() => {
      planSaveTimer = null;
      if (disposed || !pendingPlanSave) {
        pendingPlanSave = null;
        return;
      }
      const { dateKey: dk, text: txt } = pendingPlanSave;
      pendingPlanSave = null;
      commitPlanSave(dk, txt);
    }, 320);
  };

  const rerenderLocal = () => {
    if (disposed || !container.isConnected) return;
    renderInternal();
  };

  const renderInternal = () => {
    const state = getState();
    const todayKey = getTodayKey();
    const currentMonthKey = todayKey.slice(0, 7);
    const monthShortLabel = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/New_York',
      month: 'short',
    }).format(new Date());
    const mode = state.settings.privacyMode ? 'privacy' : state.settings.defaultViewMode;
    const currency = state.settings.currency;
    const initialBalance = getActiveAccountInitialBalance();
    const firstName = state.userProfile.name.split(' ')[0] || 'Trader';

    const selectedAccountIds = state.filters.accountIds;
    const allLive = state.trades.filter(
      (t) =>
        !t.isBacktest &&
        (selectedAccountIds.length === 0 || selectedAccountIds.includes(t.accountId)),
    );
    const allClosed = allLive.filter((t) => t.status !== 'Open');
    const monthTrades = allLive.filter((t) => toDateKey(t.closeTime ?? t.openTime).startsWith(currentMonthKey));
    const monthMetrics = computeDashboardMetrics(monthTrades, initialBalance);
    const overallMetrics = computeDashboardMetrics(allLive, initialBalance);
    const progress = buildProgressTracker(allLive, state.journalEntries, state.playbooks, 60, todayKey);

    const entry = readJournalPreview(state, homeState.selectedDate);
    const checklist = entry.checklist ?? [];
    const checkedCount = checklist.filter((c) => c.checked).length;
    const checklistPct = checklist.length > 0 ? Math.round((checkedCount / checklist.length) * 100) : 0;

    const todayHasTrades = allLive.some((t) => toDateKey(t.closeTime ?? t.openTime) === homeState.selectedDate);
    const prepareDone = entry.preMarketPlan.trim().length > 0 || checklistPct >= 50;
    const tradeDone = todayHasTrades;
    const reflectDone = entry.reviewed || entry.postMarketReview.trim().length > 0;

    const totalPropCount = state.propAccounts.length;
    const healthyPropCount = state.propAccounts.filter((p) => p.status === 'Active' || p.status === 'Passed').length;
    const breachedPropCount = state.propAccounts.filter((p) => p.status === 'Breached').length;
    const warnPropCount = state.propAccounts.filter((p) => p.status === 'Warning' || p.status === 'Breached').length;
    const maxPropDdPct = state.propAccounts.reduce(
      (max, p) => Math.max(max, p.maxDrawdown > 0 ? (p.currentDrawdown / p.maxDrawdown) * 100 : 0),
      0,
    );

    const saveStatusEl = h(
      'span',
      { className: 'text-2xs text-muted', style: { fontWeight: '500' } },
      homeState.lastSavedLabel,
    );
    activeSaveStatusEl = saveStatusEl;

    /* ---- 1. Greeting Header & Quick Actions ---- */
    const stepperPill = (num: string, label: string, done: boolean, active: boolean) =>
      h(
        'div',
        {
          style: {
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            padding: '4px 10px',
            borderRadius: 'var(--radius-full)',
            fontSize: '11px',
            fontWeight: '600',
            background: done ? 'var(--profit-bg)' : active ? 'var(--brand-soft)' : 'var(--bg-subtle)',
            color: done ? 'var(--profit-strong)' : active ? 'var(--brand-text)' : 'var(--text-muted)',
            border: `1px solid ${done ? 'var(--profit-border)' : active ? 'var(--brand-border)' : 'var(--border)'}`,
          },
        },
        done ? icon('check-circle', 12) : h('span', { className: 'num' }, num),
        label,
      );

    const greetingHeader = h(
      'div',
      { className: 'tz-card tz-card-padded', style: { gap: '14px' } },
      h(
        'div',
        { className: 'flex items-start justify-between flex-wrap gap-3' },
        h(
          'div',
          { className: 'flex-col gap-1' },
          h(
            'div',
            { className: 'flex items-center gap-2 flex-wrap' },
            h('h1', { className: 'page-title', style: { fontSize: '1.45rem' } }, `Good morning, ${firstName}`),
            h(
              'span',
              { className: 'tz-badge tz-badge-brand' },
              icon('calendar', 11),
              formatDate(todayKey, 'long'),
            ),
            h(
              'span',
              { className: 'tz-badge tz-badge-warn', style: { gap: '4px' } },
              icon('flame', 11),
              `${progress.currentStreak}-day streak`,
            ),
          ),
          h(
            'p',
            { className: 'page-subtitle', style: { fontSize: '13px' } },
            'Your daily command center — lock in your bias, check catalysts, and protect your rules before the opening bell.',
          ),
        ),
        h(
          'div',
          { className: 'flex items-center gap-2 flex-wrap' },
          stepperPill('1', 'Prepare', prepareDone, !prepareDone),
          h('span', { className: 'text-subtle text-xs' }, '→'),
          stepperPill('2', 'Trade', tradeDone, prepareDone && !tradeDone),
          h('span', { className: 'text-subtle text-xs' }, '→'),
          stepperPill('3', 'Reflect', reflectDone, tradeDone && !reflectDone),
        ),
      ),
      h(
        'div',
        { className: 'flex items-center gap-2 flex-wrap', style: { paddingTop: '4px', borderTop: '1px solid var(--border-subtle)' } },
        h(
          'button',
          { type: 'button', className: 'tz-btn tz-btn-primary tz-btn-sm', onClick: () => openImportModal('manual') },
          icon('plus', 14),
          'Add Trade',
        ),
        h(
          'button',
          { type: 'button', className: 'tz-btn tz-btn-secondary tz-btn-sm', onClick: () => setRoute('trade-replay') },
          icon('replay', 14),
          'Start Replay',
        ),
        h(
          'button',
          { type: 'button', className: 'tz-btn tz-btn-secondary tz-btn-sm', onClick: () => setRoute('backtesting') },
          icon('candlestick', 14),
          'Open Backtester',
        ),
        h(
          'button',
          { type: 'button', className: 'tz-btn tz-btn-secondary tz-btn-sm', onClick: () => setRoute('ai-coach') },
          icon('sparkles', 14, 'text-brand'),
          'Ask Zella AI',
        ),
        h(
          'button',
          { type: 'button', className: 'tz-btn tz-btn-secondary tz-btn-sm', onClick: () => setRoute('notebook') },
          icon('file-text', 14),
          'New Journal Note',
        ),
      ),
    );

    /* ---- 2. Top Snapshot Strip (5 Cards) ---- */
    const snapshotStrip = h(
      'div',
      { className: 'dashboard-kpi-grid-5' },
      // Card 1: Month P&L
      h(
        'button',
        {
          type: 'button',
          className: 'tz-kpi-card',
          style: { textAlign: 'left', cursor: 'pointer', gap: '6px' },
          onClick: () => setRoute('dashboard'),
        },
        h(
          'div',
          { className: 'tz-kpi-header' },
          h('span', { className: 'tz-kpi-label' }, `Month P&L (${monthShortLabel})`),
          h('span', { className: 'tz-badge tz-badge-neutral num', style: { fontSize: '10px' } }, `${monthMetrics.totalTrades}t`),
        ),
        h(
          'div',
          {
            className: clsx(
              'tz-kpi-value',
              mode === 'privacy' ? 'text-primary' : monthMetrics.netPnl >= 0 ? 'text-profit' : 'text-loss',
            ),
            style: { fontSize: '1.35rem' },
          },
          fmtMoney(monthMetrics.netPnl, mode, currency, {
            signed: true,
            compact: false,
            initialBalance,
          }),
        ),
        h(
          'div',
          { className: 'tz-kpi-meta' },
          h('span', { className: 'num' }, `${monthMetrics.totalTradingDays} trading days`),
          h(
            'span',
            { className: monthMetrics.dayWinRate >= 50 ? 'text-profit font-semibold' : 'text-loss font-semibold' },
            `Day WR ${monthMetrics.dayWinRate.toFixed(0)}%`,
          ),
        ),
      ),
      // Card 2: Zella Score
      h(
        'button',
        {
          type: 'button',
          className: 'tz-kpi-card',
          style: { textAlign: 'left', cursor: 'pointer', gap: '6px' },
          onClick: () => setRoute('dashboard'),
        },
        h(
          'div',
          { className: 'tz-kpi-header' },
          h('span', { className: 'tz-kpi-label' }, 'Zella Score'),
          h('span', { className: 'tz-badge tz-badge-brand' }, overallMetrics.zellaScore.grade),
        ),
        h(
          'div',
          { className: 'flex items-baseline gap-1' },
          h('span', { className: 'tz-kpi-value', style: { fontSize: '1.35rem', color: 'var(--brand)' } }, String(overallMetrics.zellaScore.score)),
          h('span', { className: 'text-xs text-muted font-semibold' }, '/ 100'),
        ),
        h(
          'div',
          { className: 'tz-zella-score-bar', style: { margin: '4px 0 0', height: '6px' } },
          h('div', {
            className: 'tz-zella-score-marker',
            style: { left: `${overallMetrics.zellaScore.score}%`, width: '11px', height: '11px', borderWidth: '2px' },
          }),
        ),
      ),
      // Card 3: Win Rate
      h(
        'button',
        {
          type: 'button',
          className: 'tz-kpi-card',
          style: { textAlign: 'left', cursor: 'pointer', gap: '6px' },
          onClick: () => setRoute('reports'),
        },
        h(
          'div',
          { className: 'tz-kpi-header' },
          h('span', { className: 'tz-kpi-label' }, 'Win Rate'),
          h('span', { className: 'text-2xs text-muted num' }, `PF ${formatProfitFactor(overallMetrics.profitFactor)}`),
        ),
        h('div', { className: 'tz-kpi-value', style: { fontSize: '1.35rem' } }, `${overallMetrics.winRate.toFixed(1)}%`),
        h(
          'div',
          { className: 'tz-ratio-bar', style: { height: '5px' } },
          h('div', { className: 'tz-ratio-bar-win', style: { width: `${overallMetrics.winRate}%` } }),
          h('div', { className: 'tz-ratio-bar-loss', style: { width: `${overallMetrics.lossRate}%` } }),
        ),
        h(
          'div',
          { className: 'text-2xs text-muted num' },
          `${overallMetrics.winningTrades}W · ${overallMetrics.breakevenTrades}BE · ${overallMetrics.losingTrades}L`,
        ),
      ),
      // Card 4: Rule Streak
      h(
        'button',
        {
          type: 'button',
          className: 'tz-kpi-card',
          style: { textAlign: 'left', cursor: 'pointer', gap: '6px' },
          onClick: () => setRoute('daily-journal', { date: todayKey }),
        },
        h(
          'div',
          { className: 'tz-kpi-header' },
          h('span', { className: 'tz-kpi-label' }, 'Rule Streak'),
          h('span', { className: 'text-warn' }, icon('flame', 15)),
        ),
        h('div', { className: 'tz-kpi-value', style: { fontSize: '1.35rem' } }, `${progress.currentStreak} days`),
        h(
          'div',
          { className: 'tz-kpi-meta' },
          h('span', { className: 'num' }, `Avg ${progress.averageScore.toFixed(0)}%`),
          h('span', { className: 'num text-subtle' }, `Best ${progress.longestStreak}d`),
        ),
      ),
      // Card 5: Active Prop Health
      h(
        'button',
        {
          type: 'button',
          className: 'tz-kpi-card',
          style: { textAlign: 'left', cursor: 'pointer', gap: '6px' },
          onClick: () => setRoute('prop-firm'),
        },
        h(
          'div',
          { className: 'tz-kpi-header' },
          h('span', { className: 'tz-kpi-label' }, 'Prop Health'),
          h(
            'span',
            {
              className: clsx(
                'tz-badge',
                totalPropCount === 0
                  ? 'tz-badge-neutral'
                  : breachedPropCount > 0
                    ? 'tz-badge-loss'
                    : warnPropCount > 0
                      ? 'tz-badge-warn'
                      : 'tz-badge-win',
              ),
              style: { fontSize: '10px' },
            },
            totalPropCount === 0
              ? 'No accounts'
              : breachedPropCount > 0
                ? `${breachedPropCount} Breached`
                : warnPropCount > 0
                  ? `${warnPropCount} Alert`
                  : 'Healthy',
          ),
        ),
        h(
          'div',
          { className: 'tz-kpi-value', style: { fontSize: '1.35rem' } },
          totalPropCount === 0 ? 'No accounts' : `${totalPropCount} account${totalPropCount === 1 ? '' : 's'}`,
        ),
        h(
          'div',
          { className: 'tz-progress', style: { height: '5px' } },
          h('div', {
            className: clsx(
              'tz-progress-bar',
              breachedPropCount > 0 || maxPropDdPct >= 75
                ? 'tz-progress-loss'
                : warnPropCount > 0 || maxPropDdPct >= 50
                  ? 'tz-progress-warn'
                  : 'tz-progress-profit',
            ),
            style: { width: `${totalPropCount === 0 ? 0 : Math.min(100, Math.max(0, maxPropDdPct))}%` },
          }),
        ),
        h(
          'div',
          { className: 'text-2xs text-muted num' },
          totalPropCount === 0
            ? 'No prop accounts connected'
            : `${healthyPropCount} healthy · Peak DD ${maxPropDdPct.toFixed(0)}%`,
        ),
      ),
    );

    /* ---- 3. Left Column: Pre-Market Game Plan + Recent Activity ---- */
    const planTextarea = h('textarea', {
      className: 'tz-textarea',
      rows: 6,
      placeholder: 'Define key levels (PDH/PDL, VWAP, overnight range), your A+ triggers, and invalidation rules...',
      value: entry.preMarketPlan,
      style: { minHeight: '140px', fontSize: '13px', fontFamily: 'var(--font-sans)' },
      onInput: (e: Event) => {
        const val = (e.target as HTMLTextAreaElement).value;
        homeState.lastSavedLabel = 'Saving...';
        saveStatusEl.textContent = 'Saving...';
        schedulePlanSave(homeState.selectedDate, val);
      },
    }) as HTMLTextAreaElement;

    const newCheckInput = h('input', {
      type: 'text',
      className: 'tz-input tz-input-sm',
      placeholder: 'Add a custom discipline rule or check...',
    }) as HTMLInputElement;

    const addChecklistItem = () => {
      const text = newCheckInput.value.trim();
      if (!text) return;
      updateState((s) => {
        const target = ensureJournalEntry(s, homeState.selectedDate);
        target.checklist = target.checklist ?? [];
        target.checklist.push({
          id: `chk-${Date.now().toString(36)}`,
          label: text,
          checked: false,
        });
      });
      newCheckInput.value = '';
      toast('Checklist rule added', 'success');
      rerenderLocal();
    };

    newCheckInput.addEventListener('keydown', (e: KeyboardEvent) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        addChecklistItem();
      }
    });

    const gamePlanCard = h(
      'div',
      { className: 'tz-card' },
      h(
        'div',
        { className: 'tz-card-header', style: { flexWrap: 'wrap' } },
        h(
          'div',
          { className: 'flex items-center gap-2 flex-wrap' },
          h('div', { className: 'tz-card-title' }, icon('compass', 16, 'text-brand'), 'Pre-Market Game Plan'),
          h(
            'div',
            { className: 'tz-btn-group' },
            h(
              'button',
              {
                type: 'button',
                className: 'tz-btn tz-btn-ghost tz-btn-icon tz-btn-sm',
                title: 'Previous day',
                onClick: () => {
                  flushPlanSave();
                  homeState.selectedDate = shiftDateKey(homeState.selectedDate, -1);
                  rerenderLocal();
                },
              },
              icon('chevron-left', 13),
            ),
            h(
              'span',
              { className: 'text-xs font-semibold num', style: { padding: '0 8px' } },
              homeState.selectedDate === todayKey ? `Today · ${formatDate(todayKey, 'short')}` : formatDate(homeState.selectedDate, 'weekday'),
            ),
            h(
              'button',
              {
                type: 'button',
                className: 'tz-btn tz-btn-ghost tz-btn-icon tz-btn-sm',
                title: 'Next day',
                onClick: () => {
                  flushPlanSave();
                  homeState.selectedDate = shiftDateKey(homeState.selectedDate, 1);
                  rerenderLocal();
                },
              },
              icon('chevron-right', 13),
            ),
          ),
        ),
        h(
          'div',
          { className: 'flex items-center gap-2' },
          saveStatusEl,
          h(
            'button',
            {
              type: 'button',
              className: 'tz-btn tz-btn-secondary tz-btn-sm',
              onClick: () => {
                cancelPlanSave();
                const draft = buildAIGamePlanDraft(state);
                planTextarea.value = draft;
                updateState(
                  (s) => {
                    const target = ensureJournalEntry(s, homeState.selectedDate);
                    target.preMarketPlan = draft;
                  },
                  { skipNotify: true },
                );
                homeState.lastSavedLabel = 'Saved ✓';
                saveStatusEl.textContent = 'Saved ✓';
                toast('Drafted plan from your live performance data', 'success');
              },
            },
            icon('sparkles', 13, 'text-brand'),
            'Draft with Zella AI',
          ),
        ),
      ),
      h(
        'div',
        { className: 'tz-card-body flex-col gap-4' },
        // Market Bias Selector
        h(
          'div',
          { className: 'flex-col gap-2' },
          h(
            'div',
            { className: 'flex items-center justify-between' },
            h('span', { className: 'tz-label' }, 'Session Market Bias'),
            h('span', { className: 'text-2xs text-muted' }, `Mood: ${entry.mood || 'Focused'}`),
          ),
          h(
            'div',
            { className: 'flex items-center gap-2 flex-wrap' },
            ...BIAS_OPTIONS.map((b) => {
              const active = entry.marketBias === b.value;
              return h(
                'button',
                {
                  type: 'button',
                  onClick: () => {
                    updateState((s) => {
                      const target = ensureJournalEntry(s, homeState.selectedDate);
                      target.marketBias = b.value;
                    });
                  },
                  style: {
                    padding: '5px 12px',
                    borderRadius: 'var(--radius-full)',
                    fontSize: '12px',
                    fontWeight: active ? '700' : '500',
                    cursor: 'pointer',
                    background: active ? b.bg : 'var(--bg-surface)',
                    color: active ? b.color : 'var(--text-secondary)',
                    border: `1px solid ${active ? b.border : 'var(--border)'}`,
                    transition: 'all 140ms ease',
                  },
                },
                b.label,
              );
            }),
          ),
        ),
        // Quick Mood Check-in
        h(
          'div',
          { className: 'flex items-center gap-2 flex-wrap' },
          h('span', { className: 'text-2xs font-semibold text-muted uppercase' }, 'Mindset:'),
          ...MOOD_OPTIONS.map((mood) =>
            h(
              'button',
              {
                type: 'button',
                className: clsx('tz-chip', entry.mood === mood && 'tz-chip-active'),
                style: { height: '24px', fontSize: '11px', padding: '0 9px' },
                onClick: () => {
                  updateState((s) => {
                    const target = ensureJournalEntry(s, homeState.selectedDate);
                    target.mood = mood;
                  });
                },
              },
              mood,
            ),
          ),
        ),
        // Key Levels / Notes Editor
        h(
          'div',
          { className: 'tz-field' },
          h(
            'div',
            { className: 'flex items-center justify-between flex-wrap gap-2' },
            h('label', { className: 'tz-label' }, 'Key Levels & Execution Notes'),
            h(
              'div',
              { className: 'flex items-center gap-1' },
              h(
                'button',
                {
                  type: 'button',
                  className: 'tz-btn tz-btn-ghost tz-btn-sm',
                  style: { height: '22px', fontSize: '11px', padding: '0 7px' },
                  onClick: () => {
                    const snippet = '\n- Key Levels: PDH / PDL / ONH / ONL / VWAP\n- Invalidation: ';
                    planTextarea.value = `${planTextarea.value.trim()}${snippet}`;
                    homeState.lastSavedLabel = 'Saving...';
                    saveStatusEl.textContent = 'Saving...';
                    schedulePlanSave(homeState.selectedDate, planTextarea.value);
                    planTextarea.focus();
                  },
                },
                '+ Key Levels',
              ),
              h(
                'button',
                {
                  type: 'button',
                  className: 'tz-btn tz-btn-ghost tz-btn-sm',
                  style: { height: '22px', fontSize: '11px', padding: '0 7px' },
                  onClick: () => {
                    const snippet = '\n- IF price sweeps prior low + 5m FVG retest -> THEN Long 0.75R.\n- IF 2 losses -> THEN stop for the session.';
                    planTextarea.value = `${planTextarea.value.trim()}${snippet}`;
                    homeState.lastSavedLabel = 'Saving...';
                    saveStatusEl.textContent = 'Saving...';
                    schedulePlanSave(homeState.selectedDate, planTextarea.value);
                    planTextarea.focus();
                  },
                },
                '+ If/Then Rule',
              ),
            ),
          ),
          planTextarea,
        ),
        // Pre-Market Checklist
        h(
          'div',
          {
            style: {
              padding: '12px 14px',
              borderRadius: 'var(--radius-md)',
              background: 'var(--bg-subtle)',
              border: '1px solid var(--border-subtle)',
              display: 'flex',
              flexDirection: 'column',
              gap: '10px',
            },
          },
          h(
            'div',
            { className: 'flex items-center justify-between gap-2' },
            h(
              'div',
              { className: 'flex items-center gap-2' },
              icon('check-circle', 15, checklistPct === 100 ? 'text-profit' : 'text-brand'),
              h('span', { className: 'text-sm font-semibold text-primary' }, 'Pre-Market Checklist'),
            ),
            h(
              'span',
              { className: clsx('tz-badge num', checklistPct === 100 ? 'tz-badge-win' : 'tz-badge-brand') },
              `${checkedCount}/${checklist.length} · ${checklistPct}%`,
            ),
          ),
          h(
            'div',
            { className: 'tz-progress', style: { height: '6px' } },
            h('div', {
              className: clsx('tz-progress-bar', checklistPct === 100 ? 'tz-progress-profit' : 'tz-progress-brand'),
              style: { width: `${checklistPct}%` },
            }),
          ),
          h(
            'div',
            { className: 'flex-col', style: { gap: '6px' } },
            ...checklist.map((item) =>
              h(
                'div',
                {
                  style: {
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '8px',
                    padding: '6px 8px',
                    borderRadius: 'var(--radius-sm)',
                    background: 'var(--bg-surface)',
                    border: `1px solid ${item.checked ? 'var(--profit-border)' : 'var(--border-subtle)'}`,
                  },
                },
                h(
                  'label',
                  {
                    style: {
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      cursor: 'pointer',
                      flex: '1',
                      minWidth: '0',
                    },
                  },
                  h('input', {
                    type: 'checkbox',
                    className: 'tz-checkbox',
                    checked: item.checked,
                    onChange: (e: Event) => {
                      const next = (e.target as HTMLInputElement).checked;
                      updateState((s) => {
                        const target = ensureJournalEntry(s, homeState.selectedDate);
                        const found = target.checklist?.find((c) => c.id === item.id);
                        if (found) found.checked = next;
                      });
                    },
                  }),
                  h(
                    'span',
                    {
                      className: 'text-xs truncate',
                      style: {
                        color: item.checked ? 'var(--text-muted)' : 'var(--text-primary)',
                        textDecoration: item.checked ? 'line-through' : 'none',
                      },
                    },
                    item.label,
                  ),
                ),
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'tz-btn tz-btn-ghost tz-btn-icon',
                    title: 'Remove item',
                    style: { width: '20px', height: '20px', color: 'var(--text-subtle)' },
                    onClick: () => {
                      updateState((s) => {
                        const target = ensureJournalEntry(s, homeState.selectedDate);
                        target.checklist = (target.checklist ?? []).filter((c) => c.id !== item.id);
                      });
                    },
                  },
                  icon('x', 12),
                ),
              ),
            ),
          ),
          h(
            'div',
            { className: 'flex items-center gap-2' },
            newCheckInput,
            h(
              'button',
              { type: 'button', className: 'tz-btn tz-btn-secondary tz-btn-sm shrink-0', onClick: addChecklistItem },
              icon('plus', 13),
              'Add',
            ),
          ),
        ),
      ),
      h(
        'div',
        { className: 'tz-card-footer flex items-center justify-between flex-wrap gap-2' },
        h(
          'button',
          {
            type: 'button',
            className: clsx('tz-btn tz-btn-sm', entry.reviewed ? 'tz-btn-success' : 'tz-btn-secondary'),
            onClick: () => {
              const next = !entry.reviewed;
              updateState((s) => {
                const target = ensureJournalEntry(s, homeState.selectedDate);
                target.reviewed = next;
              });
              toast(next ? 'Marked day as reviewed!' : 'Day marked unreviewed', 'info');
            },
          },
          icon('check-circle', 13),
          entry.reviewed ? 'Day Reviewed' : 'Mark Day Reviewed',
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'tz-btn tz-btn-ghost tz-btn-sm text-brand',
            onClick: () => setRoute('daily-journal', { date: homeState.selectedDate }),
          },
          'Open Full Daily Journal',
          icon('arrow-right', 13),
        ),
      ),
    );

    /* ---- Recent Activity & Trades Card ---- */
    const openFirst = [...allLive.filter((t) => t.status === 'Open')].sort(
      (a, b) => new Date(b.openTime).getTime() - new Date(a.openTime).getTime(),
    );
    const recentClosed = [...allClosed]
      .sort((a, b) => new Date(b.closeTime ?? b.openTime).getTime() - new Date(a.closeTime ?? a.openTime).getTime())
      .slice(0, 6);
    const combinedRecent = [...openFirst.slice(0, 3), ...recentClosed].slice(0, 7);

    const recentTradesCard = h(
      'div',
      { className: 'tz-card' },
      h(
        'div',
        { className: 'tz-card-header' },
        h(
          'div',
          { className: 'flex-col' },
          h('div', { className: 'tz-card-title' }, 'Recent Activity & Open Positions'),
          h('div', { className: 'tz-card-subtitle' }, `${openFirst.length} open · ${allClosed.length} closed trades tracked`),
        ),
        h(
          'button',
          { type: 'button', className: 'tz-btn tz-btn-ghost tz-btn-sm text-brand', onClick: () => setRoute('trades') },
          'View All Trades',
          icon('arrow-right', 13),
        ),
      ),
      h(
        'div',
        { className: 'tz-card-body', style: { padding: '8px 14px 12px' } },
        combinedRecent.length === 0
          ? h(
              'div',
              {
                className: 'flex-col items-center gap-2 text-center',
                style: { padding: '24px 12px' },
              },
              h('div', { className: 'text-sm font-semibold text-primary' }, 'No trades logged yet'),
              h('div', { className: 'text-xs text-muted' }, 'Add a trade manually or import broker/MT5 history to track recent activity here.'),
              h(
                'button',
                {
                  type: 'button',
                  className: 'tz-btn tz-btn-primary tz-btn-sm',
                  style: { marginTop: '4px' },
                  onClick: () => openImportModal('manual'),
                },
                icon('plus', 13),
                'Add Trade',
              ),
            )
          : h(
              'div',
              { className: 'tz-table-wrap', style: { border: '0' } },
              h(
                'table',
                { className: 'tz-table tz-table-compact' },
                h(
                  'thead',
                  null,
                  h(
                    'tr',
                    null,
                    h('th', null, 'Symbol'),
                    h('th', null, 'Date'),
                    h('th', null, 'Setup'),
                    h('th', null, 'Trend'),
                    h('th', { style: { textAlign: 'right' } }, 'Net P&L'),
                    h('th', { style: { textAlign: 'right' } }, 'R'),
                  ),
                ),
                h(
                  'tbody',
                  null,
                  ...combinedRecent.map((t) => {
                    const sparkHost = h('div', { style: { width: '56px' } });
                    setHtml(
                      sparkHost,
                      renderMiniSparkline(
                        buildTradeSparkValues(t),
                        56,
                        20,
                        t.status === 'Open' ? 'var(--info)' : t.netPnl >= 0 ? 'var(--profit)' : 'var(--loss)',
                      ),
                    );
                    return h(
                      'tr',
                      {
                        className: 'tz-table-row-clickable',
                        onClick: () => setRoute('trade-detail', { tradeId: t.id }),
                      },
                      h(
                        'td',
                        null,
                        h(
                          'div',
                          { className: 'flex items-center gap-2' },
                          h('span', { className: t.side === 'Long' ? 'tz-pill-long' : 'tz-pill-short' }, t.side === 'Long' ? 'L' : 'S'),
                          h('span', { className: 'font-semibold text-primary' }, t.symbol),
                          t.status === 'Open' ? h('span', { className: 'tz-badge tz-badge-open', style: { fontSize: '9px', padding: '0 5px' } }, 'OPEN') : null,
                        ),
                      ),
                      h('td', { className: 'text-muted nowrap' }, formatDate(t.closeTime ?? t.openTime, 'short')),
                      h('td', { className: 'text-secondary truncate', style: { maxWidth: '150px' } }, t.setup ?? t.assetClass),
                      h('td', null, sparkHost),
                      h(
                        'td',
                        {
                          className: clsx(
                            'font-bold num',
                            mode === 'privacy' ? 'text-primary' : t.netPnl > 0 ? 'text-profit' : t.netPnl < 0 ? 'text-loss' : 'text-muted',
                          ),
                          style: { textAlign: 'right' },
                        },
                        fmtMoney(t.netPnl, mode, currency, { trade: t, signed: true }),
                      ),
                      h(
                        'td',
                        {
                          className: clsx('num text-muted', t.realizedR > 0 ? 'text-profit' : t.realizedR < 0 ? 'text-loss' : ''),
                          style: { textAlign: 'right' },
                        },
                        t.status === 'Open' ? '—' : formatR(t.realizedR, 2, true),
                      ),
                    );
                  }),
                ),
              ),
            ),
      ),
    );

    /* ---- 4. Right Column: Economic Calendar, Zella AI Briefing, Prop Guardrails ---- */
    const upcomingEvents = state.economicEvents
      .filter((e) => e.date >= todayKey)
      .filter((e) => (!homeState.econHighOnly ? true : e.impact === 'High'))
      .sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`))
      .slice(0, 7);

    const impactBadgeClass = (impact: EconomicEvent['impact']) =>
      impact === 'High' ? 'tz-badge-loss' : impact === 'Medium' ? 'tz-badge-warn' : 'tz-badge-neutral';

    const econCard = h(
      'div',
      { className: 'tz-card' },
      h(
        'div',
        { className: 'tz-card-header' },
        h(
          'div',
          { className: 'flex-col' },
          h('div', { className: 'tz-card-title' }, icon('globe', 15, 'text-brand'), 'Economic Calendar'),
          h('div', { className: 'tz-card-subtitle' }, 'Today & upcoming market catalysts'),
        ),
        h(
          'div',
          { className: 'tz-segmented' },
          h(
            'button',
            {
              type: 'button',
              className: !homeState.econHighOnly ? 'active' : '',
              onClick: () => {
                homeState.econHighOnly = false;
                rerenderLocal();
              },
            },
            'All',
          ),
          h(
            'button',
            {
              type: 'button',
              className: homeState.econHighOnly ? 'active' : '',
              onClick: () => {
                homeState.econHighOnly = true;
                rerenderLocal();
              },
            },
            'High Impact',
          ),
        ),
      ),
      h(
        'div',
        { className: 'tz-card-body flex-col', style: { gap: '8px', padding: '12px 14px' } },
        upcomingEvents.length === 0
          ? h('div', { className: 'text-xs text-muted text-center', style: { padding: '18px' } }, 'No matching upcoming economic events.')
          : upcomingEvents.map((ev) =>
              h(
                'div',
                {
                  style: {
                    padding: '9px 11px',
                    borderRadius: 'var(--radius-md)',
                    border: `1px solid ${ev.date === todayKey ? 'var(--brand-border)' : 'var(--border-subtle)'}`,
                    background: ev.date === todayKey ? 'var(--brand-soft)' : 'var(--bg-subtle)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '4px',
                  },
                },
                h(
                  'div',
                  { className: 'flex items-center justify-between gap-2' },
                  h(
                    'div',
                    { className: 'flex items-center gap-2 min-w-0' },
                    h('span', { className: clsx('tz-badge', impactBadgeClass(ev.impact)), style: { fontSize: '9px', padding: '1px 6px' } }, ev.impact.toUpperCase()),
                    h('span', { className: 'text-2xs font-bold text-primary' }, ev.currency),
                    h('span', { className: 'text-2xs text-muted num' }, `${ev.date === todayKey ? 'TODAY' : formatDate(ev.date, 'short')} · ${ev.time}`),
                  ),
                ),
                h('div', { className: 'text-xs font-semibold text-primary' }, ev.title),
                h(
                  'div',
                  { className: 'flex items-center gap-3 text-2xs text-muted num' },
                  h('span', null, `Fcst: ${ev.forecast}`),
                  h('span', null, `Prev: ${ev.previous}`),
                  ev.actual ? h('span', { className: 'font-semibold text-primary' }, `Act: ${ev.actual}`) : null,
                ),
              ),
            ),
      ),
    );

    /* ---- Zella AI Morning Briefing & Active Agent Alerts ---- */
    const briefing = generateZellaAIResponse(
      'Give me a weekly performance digest',
      allLive,
      state.journalEntries,
      state.playbooks,
      state.propAccounts,
      { currency, privacy: mode === 'privacy', initialBalance },
    );

    const rawBriefingSummary = briefing.summary.replace(/\*\*/g, '');
    const briefingSummary =
      mode === 'privacy'
        ? rawBriefingSummary.replace(
            /[+-]?\s*(?:[$₹€£]\s*[\d,.]+(?:[KMB]|Cr|L)?|[\d,.]+(?:[KMB]|Cr|L)?\s*[$₹€£])/g,
            '••••',
          )
        : rawBriefingSummary;

    const allActiveAlerts = state.aiAgents
      .filter((agent) => agent.active)
      .flatMap((agent) =>
        agent.alerts
          .filter((a) => !a.dismissed)
          .map((alert) => ({ agent, alert })),
      )
      .sort((a, b) => new Date(b.alert.timestamp).getTime() - new Date(a.alert.timestamp).getTime());
    const totalUnreadAlerts = allActiveAlerts.length;
    const activeAlerts = allActiveAlerts.slice(0, 3);

    const aiBriefingCard = h(
      'div',
      { className: 'tz-card' },
      h(
        'div',
        { className: 'tz-card-header' },
        h(
          'div',
          { className: 'flex-col' },
          h('div', { className: 'tz-card-title' }, icon('sparkles', 15, 'text-brand'), 'Zella AI Morning Briefing'),
          h('div', { className: 'tz-card-subtitle' }, 'Live digest + active agent guardrails'),
        ),
        h(
          'button',
          { type: 'button', className: 'tz-btn tz-btn-ghost tz-btn-sm text-brand', onClick: () => setRoute('ai-coach') },
          'AI Coach',
          icon('arrow-right', 13),
        ),
      ),
      h(
        'div',
        { className: 'tz-card-body flex-col gap-3', style: { padding: '14px' } },
        h(
          'div',
          {
            style: {
              padding: '10px 12px',
              borderRadius: 'var(--radius-md)',
              background: 'var(--brand-soft)',
              border: '1px solid var(--brand-border)',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
            },
          },
          h('div', { className: 'text-xs font-semibold text-brand' }, briefing.title),
          h(
            'div',
            { className: 'text-xs text-secondary', style: { lineHeight: '1.5' } },
            briefingSummary,
          ),
          h(
            'div',
            { className: 'flex items-center gap-2 flex-wrap' },
            ...briefing.kpis.slice(0, 3).map((k) =>
              h(
                'span',
                {
                  className: clsx(
                    'tz-badge num',
                    k.tone === 'profit'
                      ? 'tz-badge-win'
                      : k.tone === 'loss'
                        ? 'tz-badge-loss'
                        : k.tone === 'warning'
                          ? 'tz-badge-warn'
                          : 'tz-badge-brand',
                  ),
                },
                `${k.label}: ${mode === 'privacy' ? '••••' : k.value}`,
              ),
            ),
          ),
        ),
        h(
          'div',
          { className: 'flex items-center justify-between' },
          h('span', { className: 'text-2xs font-bold uppercase text-muted' }, `Active Agent Alerts (${totalUnreadAlerts})`),
          h(
            'button',
            {
              type: 'button',
              className: 'tz-btn tz-btn-ghost tz-btn-sm',
              style: { height: '22px', fontSize: '11px', padding: '0 6px' },
              onClick: () => setRoute('agents'),
            },
            'Manage Agents',
          ),
        ),
        activeAlerts.length === 0
          ? h('div', { className: 'text-xs text-muted' }, 'No unread agent alerts — discipline is dialed in.')
          : h(
              'div',
              { className: 'flex-col', style: { gap: '6px' } },
              ...activeAlerts.map(({ agent, alert }) => {
                const sevClass =
                  alert.severity === 'critical'
                    ? 'tz-alert-danger'
                    : alert.severity === 'warning'
                      ? 'tz-alert-warn'
                      : 'tz-alert-info';
                return h(
                  'div',
                  {
                    className: clsx('tz-alert', sevClass),
                    style: { padding: '8px 10px', fontSize: '12px', alignItems: 'center' },
                  },
                  icon(alert.severity === 'critical' ? 'alert-triangle' : 'bot', 14),
                  h(
                    'div',
                    { className: 'flex-col flex-1 min-w-0' },
                    h('span', { className: 'font-semibold text-2xs' }, agent.name),
                    h('span', { className: 'text-2xs', style: { lineHeight: '1.35' } }, alert.message),
                  ),
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'tz-btn tz-btn-ghost tz-btn-icon',
                      title: 'Dismiss alert',
                      style: { width: '22px', height: '22px' },
                      onClick: () => {
                        updateState((s) => {
                          const targetAgent = s.aiAgents.find((a) => a.id === agent.id);
                          const targetAlert = targetAgent?.alerts.find((x) => x.id === alert.id);
                          if (targetAlert) targetAlert.dismissed = true;
                        });
                      },
                    },
                    icon('x', 12),
                  ),
                );
              }),
            ),
      ),
    );

    /* ---- Prop Firm Guardrails Summary Card ---- */
    const propCard = h(
      'div',
      { className: 'tz-card' },
      h(
        'div',
        { className: 'tz-card-header' },
        h(
          'div',
          { className: 'flex-col' },
          h('div', { className: 'tz-card-title' }, icon('shield-check', 15, 'text-profit'), 'Prop Firm Guardrails'),
          h('div', { className: 'tz-card-subtitle' }, 'FTMO · TopStep · Apex · FundedNext'),
        ),
        h(
          'button',
          { type: 'button', className: 'tz-btn tz-btn-ghost tz-btn-sm text-brand', onClick: () => setRoute('prop-firm') },
          'View Sync',
          icon('arrow-right', 13),
        ),
      ),
      h(
        'div',
        { className: 'tz-card-body flex-col', style: { gap: '10px', padding: '12px 14px' } },
        state.propAccounts.length === 0
          ? h(
              'div',
              {
                className: 'flex-col items-center gap-2 text-center',
                style: { padding: '18px 10px' },
              },
              h('div', { className: 'text-xs font-semibold text-primary' }, 'No prop firm accounts connected'),
              h('div', { className: 'text-2xs text-muted' }, 'Connect an evaluation or funded account to monitor daily loss and drawdown guardrails.'),
              h(
                'button',
                {
                  type: 'button',
                  className: 'tz-btn tz-btn-secondary tz-btn-sm',
                  style: { marginTop: '4px' },
                  onClick: () => setRoute('prop-firm'),
                },
                icon('plus', 13),
                'Connect Prop Account',
              ),
            )
          : state.propAccounts.map((p) => {
              const targetPct = p.profitTarget > 0 ? Math.max(0, Math.min(100, (p.currentProfit / p.profitTarget) * 100)) : 100;
              const ddPct = p.maxDrawdown > 0 ? Math.max(0, Math.min(100, (p.currentDrawdown / p.maxDrawdown) * 100)) : 0;
              const dllPct = p.dailyLossLimit > 0 ? Math.max(0, Math.min(100, (p.currentDailyLoss / p.dailyLossLimit) * 100)) : 0;
              const badge =
                p.status === 'Passed'
                  ? 'tz-badge-win'
                  : p.status === 'Warning'
                    ? 'tz-badge-warn'
                    : p.status === 'Breached'
                      ? 'tz-badge-loss'
                      : 'tz-badge-info';
              return h(
                'button',
                {
                  type: 'button',
                  onClick: () => setRoute('prop-firm'),
                  style: {
                    textAlign: 'left',
                    padding: '10px 12px',
                    borderRadius: 'var(--radius-md)',
                    border: '1px solid var(--border)',
                    background: 'var(--bg-subtle)',
                    cursor: 'pointer',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '6px',
                  },
                },
                h(
                  'div',
                  { className: 'flex items-center justify-between gap-2' },
                  h('span', { className: 'text-xs font-semibold text-primary truncate' }, `${p.firm} — ${p.program}`),
                  h('span', { className: clsx('tz-badge', badge), style: { fontSize: '9px', padding: '1px 6px' } }, p.status),
                ),
                h(
                  'div',
                  { className: 'flex items-center justify-between text-2xs text-muted num' },
                  h('span', null, `Target ${targetPct.toFixed(0)}%`),
                  h('span', null, `DLL ${dllPct.toFixed(0)}% · DD ${ddPct.toFixed(0)}%`),
                ),
                h(
                  'div',
                  { className: 'grid grid-cols-2 gap-2' },
                  h(
                    'div',
                    { className: 'tz-progress', style: { height: '5px' } },
                    h('div', { className: 'tz-progress-bar tz-progress-profit', style: { width: `${targetPct}%` } }),
                  ),
                  h(
                    'div',
                    { className: 'tz-progress', style: { height: '5px' } },
                    h('div', {
                      className: clsx(
                        'tz-progress-bar',
                        p.status === 'Breached' || ddPct >= 75
                          ? 'tz-progress-loss'
                          : ddPct >= 50
                            ? 'tz-progress-warn'
                            : 'tz-progress-brand',
                      ),
                      style: { width: `${ddPct}%` },
                    }),
                  ),
                ),
              );
            }),
      ),
    );

    const workspaceGrid = h(
      'div',
      { className: 'dashboard-main-grid' },
      h('div', { className: 'col-span-7 flex-col gap-4' }, gamePlanCard, recentTradesCard),
      h('div', { className: 'col-span-5 flex-col gap-4' }, econCard, aiBriefingCard, propCard),
    );

    const pageEl = h(
      'div',
      { className: 'page-container animate-fade-in' },
      greetingHeader,
      snapshotStrip,
      workspaceGrid,
    );

    container.innerHTML = '';
    container.appendChild(pageEl);
  };

  renderInternal();

  return () => {
    disposed = true;
    cancelPlanSave();
  };
}
