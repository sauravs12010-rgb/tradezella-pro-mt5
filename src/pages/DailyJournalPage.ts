import type {
  DailyAggregate,
  DailyJournalEntry,
  MarketBias,
  Trade,
} from '../types/trading';
import {
  buildCalendarMonth,
  groupByDate,
} from '../utils/analytics';
import {
  formatDate,
  formatDuration,
  formatPercent,
  formatProfitFactor,
  formatR,
  formatTime,
  toDateKey,
} from '../utils/formatters';
import { clsx, debounce, h, mountModal, toast } from '../lib/dom';
import { icon } from '../lib/icons';
import { renderAreaChart, type ChartHandle } from '../lib/charts';
import {
  formatDisplayMetric,
  getActiveAccountInitialBalance,
  getFilteredTrades,
  getPlaybookById,
  getState,
  getUI,
  setRoute,
  updateState,
  updateUI,
} from '../lib/store';

type JournalFilter = 'all' | 'winning' | 'losing' | 'unreviewed';

const MOOD_OPTIONS = [
  'Focused',
  'Confident',
  'Calm',
  'Cautious',
  'Frustrated',
  'Anxious',
  'Tired',
];

const BIAS_OPTIONS: MarketBias[] = [
  'Bullish',
  'Bearish',
  'Neutral',
  'Volatile',
  'Rangebound',
];

const DEFAULT_RULES_FOLLOWED = [
  'Pre-market levels marked',
  'Risk capped per trade',
  'Honored hard stop loss',
  'Zero mistake tags',
  'Waited for candle close',
];

const DEFAULT_RULES_BROKEN = [
  'FOMO Entry',
  'Revenge Trade',
  'Exceeded max daily size',
  'Moved Stop Loss',
  'Traded midday chop',
];

// Persist view controls across route re-renders without polluting AppState
let journalFilter: JournalFilter = 'all';
let searchQuery = '';
const expandedDates = new Set<string>();
const openTradesDates = new Set<string>();
const openEditorDates = new Set<string>();
let defaultsInitialized = false;
let lastConsumedSelectedDate: string | null = null;
function getTodayDateKey(): string {
  return toDateKey(new Date().toISOString());
}
const [initCalYear, initCalMonth] = getTodayDateKey().split('-').map(Number);
let calYear = initCalYear || new Date().getFullYear();
let calMonth = initCalMonth ? initCalMonth - 1 : new Date().getMonth();

function getJournalEntryMap(): Map<string, DailyJournalEntry> {
  const map = new Map<string, DailyJournalEntry>();
  for (const entry of getState().journalEntries) {
    map.set(entry.date, entry);
  }
  return map;
}

function makeBlankEntry(date: string): DailyJournalEntry {
  return {
    date,
    preMarketPlan: '',
    postMarketReview: '',
    rating: 3,
    mood: 'Focused',
    rulesFollowed: [],
    rulesBroken: [],
    lessons: '',
    attachments: [],
    reviewed: false,
    marketBias: 'Neutral',
  };
}

function ensureAndUpdateJournalEntry(
  date: string,
  mutator: (entry: DailyJournalEntry) => void,
): void {
  updateState((s) => {
    let entry = s.journalEntries.find((e) => e.date === date);
    if (!entry) {
      entry = makeBlankEntry(date);
      s.journalEntries.push(entry);
      s.journalEntries.sort((a, b) => (a.date < b.date ? 1 : -1));
    }
    mutator(entry);
  });
}

function getMoodTone(mood: string): string {
  const m = mood.toLowerCase();
  if (m === 'focused' || m === 'confident' || m === 'calm') return 'tz-badge-win';
  if (m === 'frustrated' || m === 'anxious') return 'tz-badge-loss';
  if (m === 'cautious' || m === 'tired') return 'tz-badge-warn';
  return 'tz-badge-neutral';
}

function getBiasTone(bias: MarketBias): string {
  if (bias === 'Bullish') return 'tz-badge-win';
  if (bias === 'Bearish') return 'tz-badge-loss';
  if (bias === 'Volatile') return 'tz-badge-warn';
  return 'tz-badge-neutral';
}

function openOrCreateDailyNotebook(date: string): void {
  const state = getState();
  const existing = state.notebookNotes.find((n) => n.linkedDate === date);
  if (existing) {
    setRoute('notebook', { notebookId: existing.id });
    return;
  }

  const entry = state.journalEntries.find((e) => e.date === date);
  const dailyFolder =
    state.notebookFolders.find((f) => f.id === 'fld-daily') ?? state.notebookFolders[0];
  const dayTrades = getFilteredTrades(false).filter(
    (t) => toDateKey(t.closeTime ?? t.openTime) === date,
  );
  const lines = [
    `# Daily Session — ${formatDate(date, 'long')}`,
    '',
    `## Pre-Market Plan`,
    entry?.preMarketPlan || '_No pre-market plan logged yet._',
    '',
    `## Post-Market Review`,
    entry?.postMarketReview || '_No post-market review logged yet._',
    '',
    `## Key Lessons`,
    entry?.lessons || '- ',
  ];
  if (entry?.rulesFollowed?.length) {
    lines.push('', '## Rules Followed', ...entry.rulesFollowed.map((r) => `- [x] ${r}`));
  }
  if (entry?.rulesBroken?.length) {
    lines.push('', '## Rules Broken', ...entry.rulesBroken.map((r) => `- [ ] ${r}`));
  }

  const nowIso = new Date().toISOString();
  const newId = `note-day-${date}-${Date.now().toString(36)}`;
  updateState((s) => {
    s.notebookNotes.unshift({
      id: newId,
      folderId: dailyFolder?.id ?? 'fld-daily',
      title: `Daily Note — ${formatDate(date, 'weekday')}`,
      templateType: 'daily_plan',
      tags: ['Daily Note', ...(entry?.marketBias ? [entry.marketBias] : [])],
      linkedTradeIds: dayTrades.map((t) => t.id),
      linkedDate: date,
      content: lines.join('\n'),
      createdAt: nowIso,
      updatedAt: nowIso,
      pinned: false,
    });
  });
  toast('Created linked Daily Note in Notebook', 'success');
  setRoute('notebook', { notebookId: newId });
}

interface DayRecord {
  date: string;
  agg?: DailyAggregate;
  entry?: DailyJournalEntry;
  netPnl: number;
  grossPnl: number;
  tradeCount: number;
  winCount: number;
  lossCount: number;
  breakevenCount: number;
  winRate: number;
  commissions: number;
  volume: number;
  profitFactor: number;
  expectancy: number;
  reviewed: boolean;
  trades: Trade[];
}

function buildDayRecords(
  trades: Trade[],
  journalMap: Map<string, DailyJournalEntry>,
  initialBalance: number,
): DayRecord[] {
  const aggregates = groupByDate(trades, initialBalance);
  const aggMap = new Map(aggregates.map((a) => [a.date, a]));
  const allDates = new Set<string>([...aggMap.keys(), ...journalMap.keys()]);

  const records: DayRecord[] = [];
  for (const date of allDates) {
    const agg = aggMap.get(date);
    const entry = journalMap.get(date);
    const netPnl = agg?.netPnl ?? 0;
    const tradeCount = agg?.tradeCount ?? 0;
    const grossProfit = agg?.grossProfit ?? 0;
    const grossLoss = agg?.grossLoss ?? 0;
    const profitFactor =
      grossLoss > 0 ? grossProfit / grossLoss : grossProfit > 0 ? Infinity : 0;
    const expectancy = tradeCount > 0 ? netPnl / tradeCount : 0;

    records.push({
      date,
      agg,
      entry,
      netPnl,
      grossPnl: agg?.grossPnl ?? 0,
      tradeCount,
      winCount: agg?.winCount ?? 0,
      lossCount: agg?.lossCount ?? 0,
      breakevenCount: agg?.breakevenCount ?? 0,
      winRate: agg?.winRate ?? 0,
      commissions: agg?.totalCommissions ?? 0,
      volume: agg?.totalVolume ?? 0,
      profitFactor,
      expectancy,
      reviewed: Boolean(entry?.reviewed),
      trades: agg?.trades ?? [],
    });
  }

  return records.sort((a, b) => (a.date < b.date ? 1 : -1));
}

export function renderDailyJournalPage(container: HTMLElement): () => void {
  const chartHandles: ChartHandle[] = [];
  const pendingTimers = new Set<ReturnType<typeof setTimeout>>();
  let disposed = false;
  let cancelSearchDebounce: (() => void) | null = null;
  let pendingReflectionTimer: ReturnType<typeof setTimeout> | null = null;
  let pendingReflectionDate: string | null = null;
  let flushPendingReflectionFn: (() => void) | null = null;

  const cleanupCharts = () => {
    while (chartHandles.length > 0) {
      chartHandles.pop()?.destroy();
    }
  };

  const cancelPending = (date?: string) => {
    if (date !== undefined && pendingReflectionDate !== date) return;
    if (pendingReflectionTimer !== null) {
      clearTimeout(pendingReflectionTimer);
      pendingReflectionTimer = null;
    }
    pendingReflectionDate = null;
    flushPendingReflectionFn = null;
  };

  const flushPending = () => {
    if (pendingReflectionTimer !== null) {
      clearTimeout(pendingReflectionTimer);
      pendingReflectionTimer = null;
    }
    const fn = flushPendingReflectionFn;
    pendingReflectionDate = null;
    flushPendingReflectionFn = null;
    if (fn) {
      fn();
    }
  };

  const scheduleReflectionSave = (date: string, fn: () => void, ms = 400) => {
    if (pendingReflectionDate && pendingReflectionDate !== date) {
      flushPending();
      if (disposed) return;
    } else {
      cancelPending();
    }
    pendingReflectionDate = date;
    flushPendingReflectionFn = fn;
    pendingReflectionTimer = setTimeout(() => {
      pendingReflectionTimer = null;
      pendingReflectionDate = null;
      flushPendingReflectionFn = null;
      if (!disposed) fn();
    }, ms);
  };

  const trackTimeout = (fn: () => void, ms: number) => {
    const tid = setTimeout(() => {
      pendingTimers.delete(tid);
      if (!disposed) fn();
    }, ms);
    pendingTimers.add(tid);
  };

  const openLogDayNoteModal = (prefillDate?: string) => {
    flushPending();
    if (disposed) return;
    const defaultDate = prefillDate ?? getTodayDateKey();
    const existing = getJournalEntryMap().get(defaultDate);

    const dateInput = h('input', {
      type: 'date',
      className: 'tz-input',
      value: defaultDate,
    }) as HTMLInputElement;
    const moodSelect = h(
      'select',
      { className: 'tz-select' },
      ...MOOD_OPTIONS.map((m) =>
        h('option', { value: m, selected: (existing?.mood ?? 'Focused') === m }, m),
      ),
    ) as HTMLSelectElement;
    const biasSelect = h(
      'select',
      { className: 'tz-select' },
      ...BIAS_OPTIONS.map((b) =>
        h('option', { value: b, selected: (existing?.marketBias ?? 'Neutral') === b }, b),
      ),
    ) as HTMLSelectElement;
    const ratingSelect = h(
      'select',
      { className: 'tz-select' },
      ...[5, 4, 3, 2, 1].map((r) =>
        h(
          'option',
          { value: String(r), selected: (existing?.rating ?? 3) === r },
          `${'★'.repeat(r)}${'☆'.repeat(5 - r)} (${r}/5)`,
        ),
      ),
    ) as HTMLSelectElement;
    const prePlan = h('textarea', {
      className: 'tz-textarea',
      rows: 3,
      placeholder: 'Key levels, macro catalysts, A+ setup plan, daily risk cap...',
      value: existing?.preMarketPlan ?? '',
    }) as HTMLTextAreaElement;
    const postReview = h('textarea', {
      className: 'tz-textarea',
      rows: 3,
      placeholder: 'Execution quality, mistakes caught, emotional highlights...',
      value: existing?.postMarketReview ?? '',
    }) as HTMLTextAreaElement;
    const lessonsInput = h('textarea', {
      className: 'tz-textarea',
      rows: 2,
      placeholder: 'One concrete lesson to carry into the next session...',
      value: existing?.lessons ?? '',
    }) as HTMLTextAreaElement;
    const reviewedCheck = h('input', {
      type: 'checkbox',
      className: 'tz-checkbox',
      checked: existing?.reviewed ?? false,
    }) as HTMLInputElement;

    dateInput.addEventListener('change', () => {
      const e = getJournalEntryMap().get(dateInput.value);
      if (e) {
        moodSelect.value = e.mood;
        biasSelect.value = e.marketBias;
        ratingSelect.value = String(e.rating);
        prePlan.value = e.preMarketPlan;
        postReview.value = e.postMarketReview;
        lessonsInput.value = e.lessons;
        reviewedCheck.checked = e.reviewed;
      } else {
        moodSelect.value = 'Focused';
        biasSelect.value = 'Neutral';
        ratingSelect.value = '3';
        prePlan.value = '';
        postReview.value = '';
        lessonsInput.value = '';
        reviewedCheck.checked = false;
      }
    });

    const handle = mountModal({
      title: 'Log Daily Session Note',
      subtitle: 'Capture pre-market plan, psychology, and post-market reflection.',
      size: 'md',
      body: h(
        'div',
        { className: 'flex-col gap-3' },
        h(
          'div',
          { className: 'grid grid-cols-2 gap-3' },
          h('label', { className: 'tz-field' }, h('span', { className: 'tz-label' }, 'Session Date'), dateInput),
          h('label', { className: 'tz-field' }, h('span', { className: 'tz-label' }, 'Day Rating'), ratingSelect),
          h('label', { className: 'tz-field' }, h('span', { className: 'tz-label' }, 'Mood'), moodSelect),
          h('label', { className: 'tz-field' }, h('span', { className: 'tz-label' }, 'Market Bias'), biasSelect),
        ),
        h('label', { className: 'tz-field' }, h('span', { className: 'tz-label' }, 'Pre-Market Plan'), prePlan),
        h('label', { className: 'tz-field' }, h('span', { className: 'tz-label' }, 'Post-Market Review'), postReview),
        h('label', { className: 'tz-field' }, h('span', { className: 'tz-label' }, 'Lessons Learned'), lessonsInput),
        h(
          'label',
          { className: 'inline-flex items-center gap-2', style: { cursor: 'pointer', marginTop: '4px' } },
          reviewedCheck,
          h('span', { className: 'text-sm font-medium' }, 'Mark this day as Reviewed'),
        ),
      ),
      footer: [
        h('button', { type: 'button', className: 'tz-btn tz-btn-secondary', onClick: () => handle.close() }, 'Cancel'),
        h(
          'button',
          {
            type: 'button',
            className: 'tz-btn tz-btn-primary',
            onClick: () => {
              const targetDate = dateInput.value;
              if (!targetDate) {
                toast('Please select a date.', 'warning');
                return;
              }
              if (pendingReflectionDate === targetDate) {
                cancelPending(targetDate);
              } else {
                flushPending();
              }
              expandedDates.add(targetDate);
              openEditorDates.add(targetDate);
              handle.close();
              ensureAndUpdateJournalEntry(targetDate, (entry) => {
                entry.mood = moodSelect.value;
                entry.marketBias = biasSelect.value as MarketBias;
                entry.rating = Number(ratingSelect.value) as 1 | 2 | 3 | 4 | 5;
                entry.preMarketPlan = prePlan.value;
                entry.postMarketReview = postReview.value;
                entry.lessons = lessonsInput.value;
                entry.reviewed = reviewedCheck.checked;
              });
              toast(`Saved journal note for ${formatDate(targetDate, 'weekday')}`, 'success');
              updateUI({ selectedJournalDate: targetDate });
            },
          },
          icon('save', 15),
          'Save Day Note',
        ),
      ],
    });
  };

  const render = () => {
    if (disposed) return;
    flushPending();
    if (disposed) return;
    cancelSearchDebounce?.();
    cancelSearchDebounce = null;
    cleanupCharts();
    container.innerHTML = '';

    const state = getState();
    const ui = getUI();
    const currency = state.settings.currency;
    const viewMode = state.settings.privacyMode ? 'privacy' : state.settings.defaultViewMode;
    const aggregateViewMode =
      viewMode === 'ticks' || viewMode === 'pips' || viewMode === 'points'
        ? 'dollars'
        : viewMode;
    const initialBalance = getActiveAccountInitialBalance();
    const trades = getFilteredTrades(false);
    const journalMap = getJournalEntryMap();
    const allDays = buildDayRecords(trades, journalMap, initialBalance);

    // Default expand top 2 most recent days once
    if (!defaultsInitialized && allDays.length > 0) {
      defaultsInitialized = true;
      expandedDates.add(allDays[0].date);
      if (allDays[1]) expandedDates.add(allDays[1].date);
      openTradesDates.add(allDays[0].date);
      const [y, m] = allDays[0].date.split('-').map(Number);
      if (y && m) {
        calYear = y;
        calMonth = m - 1;
      }
    }

    // Consume ui.selectedJournalDate for auto-expand + smooth scroll
    let scrollTargetDate: string | null = null;
    if (ui.selectedJournalDate && ui.selectedJournalDate !== lastConsumedSelectedDate) {
      lastConsumedSelectedDate = ui.selectedJournalDate;
      expandedDates.add(ui.selectedJournalDate);
      openTradesDates.add(ui.selectedJournalDate);
      scrollTargetDate = ui.selectedJournalDate;
      const [y, m] = ui.selectedJournalDate.split('-').map(Number);
      if (y && m) {
        calYear = y;
        calMonth = m - 1;
      }
    }

    // Summary stats across traded days (or all days with P&L)
    const tradedDays = allDays.filter((d) => d.tradeCount > 0);
    const greenDays = tradedDays.filter((d) => d.netPnl > 0).length;
    const redDays = tradedDays.filter((d) => d.netPnl < 0).length;
    const totalNetPnl = tradedDays.reduce((acc, d) => acc + d.netPnl, 0);
    const totalDayCount = tradedDays.length;
    const dayWinRate = totalDayCount > 0 ? (greenDays / totalDayCount) * 100 : 0;
    const reviewedCount = allDays.filter((d) => d.reviewed).length;

    // Filter feed
    const q = searchQuery.trim().toLowerCase();
    const visibleDays = allDays.filter((d) => {
      if (journalFilter === 'winning' && !(d.tradeCount > 0 && d.netPnl > 0)) return false;
      if (journalFilter === 'losing' && !(d.tradeCount > 0 && d.netPnl < 0)) return false;
      if (journalFilter === 'unreviewed' && d.reviewed) return false;
      if (q) {
        const hay = [
          d.date,
          formatDate(d.date, 'long'),
          d.entry?.mood ?? '',
          d.entry?.marketBias ?? '',
          d.entry?.preMarketPlan ?? '',
          d.entry?.postMarketReview ?? '',
          d.entry?.lessons ?? '',
          ...(d.entry?.rulesFollowed ?? []),
          ...(d.entry?.rulesBroken ?? []),
          ...d.trades.map((t) => `${t.symbol} ${t.setup ?? ''} ${t.mistakes.join(' ')}`),
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const page = h('div', { className: 'page-container animate-fade-in' });

    // Page header
    page.appendChild(
      h(
        'div',
        { className: 'page-header' },
        h(
          'div',
          { className: 'flex-col' },
          h('h1', { className: 'page-title' }, 'Daily Journal'),
          h(
            'p',
            { className: 'page-subtitle' },
            `${totalDayCount} trading sessions · ${reviewedCount} of ${allDays.length} days reviewed`,
          ),
        ),
        h(
          'div',
          { className: 'page-actions' },
          h(
            'button',
            {
              type: 'button',
              className: 'tz-btn tz-btn-secondary tz-btn-sm',
              onClick: () => {
                visibleDays.forEach((d) => expandedDates.add(d.date));
                render();
              },
            },
            'Expand All',
          ),
          h(
            'button',
            {
              type: 'button',
              className: 'tz-btn tz-btn-secondary tz-btn-sm',
              onClick: () => {
                expandedDates.clear();
                render();
              },
            },
            'Collapse All',
          ),
          h(
            'button',
            {
              type: 'button',
              className: 'tz-btn tz-btn-primary tz-btn-sm',
              onClick: () => openLogDayNoteModal(),
            },
            icon('plus', 15),
            'Log Day Note',
          ),
        ),
      ),
    );

    // Summary KPI strip (5 compact metrics)
    const fmtPnl = (val: number, signed = true) =>
      formatDisplayMetric(val, aggregateViewMode, { signed, initialBalance });
    const kpiStrip = h(
      'div',
      { className: 'dashboard-kpi-grid-5' },
      buildSummaryCard('Total Days', String(totalDayCount), `${allDays.length} w/ notes`, 'calendar', 'var(--brand-text)'),
      buildSummaryCard('Green Days', String(greenDays), `${formatPercent(dayWinRate, 1)} profitable`, 'trending-up', 'var(--profit-strong)'),
      buildSummaryCard('Red Days', String(redDays), `${totalDayCount - greenDays - redDays} breakeven`, 'trending-down', 'var(--loss-strong)'),
      buildSummaryCard(
        'Net P&L',
        fmtPnl(totalNetPnl),
        `Avg ${fmtPnl(totalDayCount > 0 ? totalNetPnl / totalDayCount : 0)}/day`,
        'dollar-sign',
        totalNetPnl >= 0 ? 'var(--profit-strong)' : 'var(--loss-strong)',
      ),
      buildSummaryCard('Day Win Rate', formatPercent(dayWinRate, 1), `${reviewedCount} reviewed`, 'check-circle', 'var(--brand-text)'),
    );
    page.appendChild(kpiStrip);

    // Toolbar: search + filter segmented pills
    const searchInput = h('input', {
      type: 'search',
      className: 'tz-input tz-input-sm',
      placeholder: 'Search notes, symbols...',
      value: searchQuery,
      style: { minWidth: '220px' },
    }) as HTMLInputElement;
    const applySearch = debounce(() => {
      if (disposed) return;
      searchQuery = searchInput.value;
      renderFeedOnly();
    }, 180);
    cancelSearchDebounce = () => applySearch.cancel();
    searchInput.addEventListener('input', applySearch);

    const filterDef: { id: JournalFilter; label: string; count: number }[] = [
      { id: 'all', label: 'All Days', count: allDays.length },
      { id: 'winning', label: 'Winning Days', count: greenDays },
      { id: 'losing', label: 'Losing Days', count: redDays },
      { id: 'unreviewed', label: 'Unreviewed', count: allDays.filter((d) => !d.reviewed).length },
    ];

    const toolbar = h(
      'div',
      {
        className: 'tz-card',
        style: {
          padding: '10px 14px',
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '10px',
        },
      },
      h(
        'div',
        { className: 'tz-segmented' },
        ...filterDef.map((f) =>
          h(
            'button',
            {
              type: 'button',
              className: journalFilter === f.id ? 'active' : '',
              onClick: () => {
                journalFilter = f.id;
                render();
              },
            },
            `${f.label} (${f.count})`,
          ),
        ),
      ),
      h(
        'div',
        { className: 'tz-input-wrap', style: { flex: '0 1 300px' } },
        h('span', { className: 'tz-input-icon' }, icon('search', 14)),
        searchInput,
      ),
    );
    page.appendChild(toolbar);

    // Two-pane layout: Main feed + sticky mini calendar sidebar
    const layout = h('div', { className: 'two-pane-layout', style: { alignItems: 'start' } });
    const feedCol = h('div', { className: 'flex-col gap-4', style: { minWidth: '0' } });
    const sideCol = h(
      'aside',
      { className: 'flex-col gap-4', style: { position: 'sticky', top: 'calc(var(--topbar-height) + 64px)' } },
    );

    const renderFeedOnly = () => {
      if (disposed) return;
      flushPending();
      if (disposed) return;
      cleanupCharts();
      feedCol.innerHTML = '';

      const fq = searchQuery.trim().toLowerCase();
      const filtered = allDays.filter((d) => {
        if (journalFilter === 'winning' && !(d.tradeCount > 0 && d.netPnl > 0)) return false;
        if (journalFilter === 'losing' && !(d.tradeCount > 0 && d.netPnl < 0)) return false;
        if (journalFilter === 'unreviewed' && d.reviewed) return false;
        if (fq) {
          const hay = [
            d.date,
            formatDate(d.date, 'long'),
            d.entry?.mood ?? '',
            d.entry?.marketBias ?? '',
            d.entry?.preMarketPlan ?? '',
            d.entry?.postMarketReview ?? '',
            d.entry?.lessons ?? '',
            ...(d.entry?.rulesFollowed ?? []),
            ...(d.entry?.rulesBroken ?? []),
            ...d.trades.map((t) => `${t.symbol} ${t.setup ?? ''} ${t.mistakes.join(' ')}`),
          ]
            .join(' ')
            .toLowerCase();
          if (!hay.includes(fq)) return false;
        }
        return true;
      });

      if (filtered.length === 0) {
        feedCol.appendChild(
          h(
            'div',
            { className: 'tz-card' },
            h(
              'div',
              { className: 'tz-empty' },
              h('div', { className: 'tz-empty-icon' }, icon('book-open', 22)),
              h('div', { className: 'tz-empty-title' }, 'No journal days match your filter'),
              h('div', { className: 'tz-empty-desc' }, 'Adjust your filters or log a new session note to start tracking your discipline.'),
              h(
                'button',
                {
                  type: 'button',
                  className: 'tz-btn tz-btn-primary tz-btn-sm',
                  onClick: () => openLogDayNoteModal(),
                },
                icon('plus', 14),
                'Log Day Note',
              ),
            ),
          ),
        );
        return;
      }

      for (const day of filtered) {
        feedCol.appendChild(buildDayCard(day));
      }
    };

    const buildDayCard = (day: DayRecord): HTMLElement => {
      const isExpanded = expandedDates.has(day.date);
      const isTradesOpen = openTradesDates.has(day.date);
      const isEditorOpen = openEditorDates.has(day.date);
      const isGreen = day.netPnl > 0;
      const isRed = day.netPnl < 0;
      const pnlColor = isGreen ? 'var(--profit-strong)' : isRed ? 'var(--loss-strong)' : 'var(--text-secondary)';
      const borderAccent = day.tradeCount === 0 ? 'var(--border-strong)' : isGreen ? 'var(--profit)' : isRed ? 'var(--loss)' : 'var(--border-strong)';

      const card = h('article', {
        className: 'tz-card',
        id: `journal-day-${day.date}`,
        dataset: { date: day.date },
        style: {
          borderLeft: `3px solid ${borderAccent}`,
          overflow: 'hidden',
          scrollMarginTop: '126px',
        },
      });

      // Header row
      const reviewedBtn = h(
        'button',
        {
          type: 'button',
          className: clsx('tz-badge', day.reviewed ? 'tz-badge-win' : 'tz-badge-neutral'),
          style: { cursor: 'pointer', padding: '4px 9px' },
          title: 'Toggle reviewed status',
          onClick: (e: Event) => {
            e.stopPropagation();
            flushPending();
            if (disposed) return;
            const nextVal = !day.reviewed;
            ensureAndUpdateJournalEntry(day.date, (entry) => {
              entry.reviewed = nextVal;
            });
            toast(
              nextVal ? `${formatDate(day.date, 'short')} marked as reviewed` : `${formatDate(day.date, 'short')} marked unreviewed`,
              'info',
            );
          },
        },
        icon(day.reviewed ? 'check-circle' : 'circle', 12),
        day.reviewed ? 'Reviewed' : 'Mark Reviewed',
      );

      const header = h(
        'div',
        {
          style: {
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '10px',
            padding: '13px 18px',
            cursor: 'pointer',
            background: isExpanded ? 'var(--bg-subtle)' : 'var(--bg-surface)',
            borderBottom: isExpanded ? '1px solid var(--border-subtle)' : '0',
          },
          onClick: () => {
            if (expandedDates.has(day.date)) expandedDates.delete(day.date);
            else expandedDates.add(day.date);
            render();
          },
        },
        h(
          'div',
          { className: 'flex items-center gap-3 flex-wrap', style: { minWidth: '0' } },
          h(
            'div',
            { className: 'inline-flex items-center gap-2' },
            icon(isExpanded ? 'chevron-down' : 'chevron-right', 16, 'text-muted'),
            h(
              'span',
              { className: 'font-display font-bold', style: { fontSize: 'var(--text-md)', color: 'var(--text-primary)' } },
              formatDate(day.date, 'weekday'),
            ),
            h('span', { className: 'text-xs text-muted mono' }, day.date),
          ),
          h(
            'span',
            {
              className: 'font-display font-bold num',
              style: { fontSize: '1.125rem', color: pnlColor },
            },
            day.tradeCount > 0 ? fmtPnl(day.netPnl) : 'Note Only',
          ),
          day.tradeCount > 0
            ? h(
                'div',
                { className: 'inline-flex items-center gap-1' },
                h('span', { className: 'tz-badge tz-badge-neutral num' }, `${day.tradeCount} ${day.tradeCount === 1 ? 'trade' : 'trades'}`),
                day.winCount > 0 ? h('span', { className: 'tz-badge tz-badge-win num' }, `${day.winCount}W`) : null,
                day.lossCount > 0 ? h('span', { className: 'tz-badge tz-badge-loss num' }, `${day.lossCount}L`) : null,
                day.breakevenCount > 0 ? h('span', { className: 'tz-badge tz-badge-be num' }, `${day.breakevenCount}BE`) : null,
              )
            : null,
          day.entry?.mood ? h('span', { className: clsx('tz-badge', getMoodTone(day.entry.mood)) }, day.entry.mood) : null,
          day.entry?.marketBias ? h('span', { className: clsx('tz-badge', getBiasTone(day.entry.marketBias)) }, day.entry.marketBias) : null,
        ),
        h(
          'div',
          { className: 'flex items-center gap-2 flex-wrap' },
          reviewedBtn,
          h(
            'button',
            {
              type: 'button',
              className: 'tz-btn tz-btn-ghost tz-btn-sm',
              title: 'Open in Notebook',
              onClick: (e: Event) => {
                e.stopPropagation();
                flushPending();
                openOrCreateDailyNotebook(day.date);
              },
            },
            icon('book-open', 14),
            'Open in Notebook',
          ),
          h(
            'button',
            {
              type: 'button',
              className: clsx('tz-btn tz-btn-sm', isEditorOpen ? 'tz-btn-primary' : 'tz-btn-secondary'),
              onClick: (e: Event) => {
                e.stopPropagation();
                expandedDates.add(day.date);
                if (openEditorDates.has(day.date)) openEditorDates.delete(day.date);
                else openEditorDates.add(day.date);
                render();
              },
            },
            icon('edit-3', 13),
            isEditorOpen ? 'Hide Reflection' : day.entry?.postMarketReview ? 'Edit Reflection' : 'Add Reflection',
          ),
        ),
      );

      card.appendChild(header);

      if (!isExpanded) {
        if (day.entry?.postMarketReview || day.entry?.lessons) {
          card.appendChild(
            h(
              'div',
              {
                style: {
                  padding: '9px 18px',
                  fontSize: 'var(--text-xs)',
                  color: 'var(--text-secondary)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '12px',
                  borderTop: '1px solid var(--border-subtle)',
                },
              },
              h(
                'span',
                { className: 'truncate', style: { flex: '1' } },
                day.entry.postMarketReview || day.entry.lessons,
              ),
              day.entry.rating
                ? h(
                    'span',
                    { style: { color: 'var(--warning)', fontSize: '12px', flexShrink: '0' } },
                    `${'★'.repeat(day.entry.rating)}${'☆'.repeat(5 - day.entry.rating)}`,
                  )
                : null,
            ),
          );
        }
        return card;
      }

      // Expanded Body
      const body = h('div', { className: 'tz-card-body flex-col gap-4' });

      // Mini intraday chart + 2x4 Stats grid
      if (day.tradeCount > 0) {
        const topRow = h('div', {
          style: {
            display: 'grid',
            gridTemplateColumns: 'minmax(220px, 1fr) minmax(0, 1.85fr)',
            gap: '14px',
            alignItems: 'stretch',
          },
        });

        const chartWrap = h('div', {
          style: {
            border: '1px solid var(--border-subtle)',
            borderRadius: 'var(--radius-md)',
            padding: '10px 12px',
            background: 'var(--bg-app)',
            display: 'flex',
            flexDirection: 'column',
            gap: '4px',
            minWidth: '0',
          },
        });
        chartWrap.appendChild(
          h(
            'div',
            { className: 'flex items-center justify-between text-2xs text-muted font-semibold uppercase' },
            'Intraday Cumulative P&L',
            h('span', { className: 'num', style: { color: pnlColor } }, fmtPnl(day.netPnl)),
          ),
        );
        const chartHost = h('div', { style: { width: '100%', minHeight: '140px' } });
        chartWrap.appendChild(chartHost);

        const curvePts = [
          { label: 'Open', value: 0, tooltipLines: ['Session start'] },
          ...(day.agg?.intradayCurve ?? []).map((pt) => ({
            label: pt.time,
            value: pt.pnl,
            tooltipLines: [`${pt.symbol} (${pt.time} ET)`],
          })),
        ];

        const handle = renderAreaChart(chartHost, curvePts, {
          height: 145,
          curve: curvePts.length > 2 ? 'smooth' : 'linear',
          showAxes: true,
          showGrid: true,
          showZeroLine: true,
          valueFormatter: (v) =>
            formatDisplayMetric(v, aggregateViewMode === 'percentage' ? 'dollars' : aggregateViewMode, {
              signed: true,
              initialBalance,
            }),
          padding: { top: 8, right: 8, bottom: 20, left: 48 },
        });
        chartHandles.push(handle);

        const statsGrid = h(
          'div',
          {
            style: {
              display: 'grid',
              gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
              gap: '8px',
            },
          },
          buildStatCell('Total Trades', String(day.tradeCount)),
          buildStatCell('Winners / Losers', `${day.winCount}W / ${day.lossCount}L`),
          buildStatCell(
            'Gross P&L',
            formatDisplayMetric(day.grossPnl, aggregateViewMode, { signed: true, initialBalance }),
            day.grossPnl >= 0 ? 'var(--profit-strong)' : 'var(--loss-strong)',
          ),
          buildStatCell('Win %', formatPercent(day.winRate, 1), day.winRate >= 50 ? 'var(--profit-strong)' : 'var(--text-primary)'),
          buildStatCell('Commissions', formatDisplayMetric(day.commissions, viewMode === 'privacy' ? 'privacy' : 'dollars', { signed: false })),
          buildStatCell('Volume', String(day.volume)),
          buildStatCell('Profit Factor', formatProfitFactor(day.profitFactor)),
          buildStatCell(
            'Expectancy',
            formatDisplayMetric(day.expectancy, aggregateViewMode, { signed: true, initialBalance }),
            day.expectancy >= 0 ? 'var(--profit-strong)' : 'var(--loss-strong)',
          ),
        );

        topRow.append(chartWrap, statsGrid);
        body.appendChild(topRow);
      }

      // Collapsible Day Trades Table
      if (day.trades.length > 0) {
        const tradesSection = h('div', {
          style: {
            border: '1px solid var(--border)',
            borderRadius: 'var(--radius-md)',
            overflow: 'hidden',
          },
        });
        const tradesToggle = h(
          'button',
          {
            type: 'button',
            style: {
              width: '100%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '9px 14px',
              background: 'var(--bg-subtle)',
              border: '0',
              fontSize: 'var(--text-xs)',
              fontWeight: '600',
              color: 'var(--text-primary)',
            },
            onClick: () => {
              if (openTradesDates.has(day.date)) openTradesDates.delete(day.date);
              else openTradesDates.add(day.date);
              render();
            },
          },
          h(
            'span',
            { className: 'inline-flex items-center gap-2' },
            icon(isTradesOpen ? 'chevron-down' : 'chevron-right', 14),
            `Day Trades (${day.trades.length})`,
          ),
          h('span', { className: 'text-muted font-normal' }, isTradesOpen ? 'Click to collapse' : 'Click to inspect executions'),
        );
        tradesSection.appendChild(tradesToggle);

        if (isTradesOpen) {
          const tbody = h('tbody');
          for (const tr of day.trades) {
            const pb = tr.playbookId ? getPlaybookById(tr.playbookId) : undefined;
            const trColor = tr.netPnl > 0 ? 'var(--profit-strong)' : tr.netPnl < 0 ? 'var(--loss-strong)' : 'var(--text-secondary)';
            tbody.appendChild(
              h(
                'tr',
                {
                  className: 'tz-table-row-clickable',
                  onClick: () => setRoute('trade-detail', { tradeId: tr.id }),
                },
                h('td', { className: 'mono text-xs text-muted nowrap' }, formatTime(tr.openTime)),
                h(
                  'td',
                  null,
                  h(
                    'div',
                    { className: 'inline-flex items-center gap-2' },
                    h('span', { className: 'font-bold text-sm' }, tr.symbol),
                    h('span', { className: 'tz-pill-asset' }, tr.assetClass),
                  ),
                ),
                h(
                  'td',
                  null,
                  h('span', { className: tr.side === 'Long' ? 'tz-pill-long' : 'tz-pill-short' }, tr.side),
                ),
                h(
                  'td',
                  null,
                  h(
                    'span',
                    {
                      className: clsx(
                        'tz-badge',
                        tr.status === 'Win'
                          ? 'tz-badge-win'
                          : tr.status === 'Loss'
                            ? 'tz-badge-loss'
                            : tr.status === 'Open'
                              ? 'tz-badge-open'
                              : 'tz-badge-be',
                      ),
                    },
                    tr.status,
                  ),
                ),
                h('td', { className: 'num text-xs text-muted nowrap' }, formatDuration(tr.durationMinutes)),
                h(
                  'td',
                  { className: 'num font-bold nowrap', style: { color: trColor } },
                  formatDisplayMetric(tr.netPnl, viewMode, { trade: tr, signed: true }),
                ),
                h(
                  'td',
                  { className: 'num text-xs nowrap', style: { color: tr.realizedR >= 0 ? 'var(--profit-strong)' : 'var(--loss-strong)' } },
                  viewMode === 'privacy' ? '••••' : formatR(tr.realizedR),
                ),
                h(
                  'td',
                  null,
                  h(
                    'div',
                    { className: 'flex items-center gap-1 flex-wrap' },
                    pb ? h('span', { className: 'tz-badge tz-badge-brand' }, pb.name.split(' ')[0]) : null,
                    ...tr.mistakes.slice(0, 2).map((m) => h('span', { className: 'tz-badge tz-badge-loss' }, m)),
                  ),
                ),
              ),
            );
          }

          tradesSection.appendChild(
            h(
              'div',
              { style: { overflowX: 'auto' } },
              h(
                'table',
                { className: 'tz-table tz-table-compact' },
                h(
                  'thead',
                  null,
                  h(
                    'tr',
                    null,
                    h('th', null, 'Time'),
                    h('th', null, 'Symbol'),
                    h('th', null, 'Side'),
                    h('th', null, 'Status'),
                    h('th', null, 'Duration'),
                    h('th', null, 'Net P&L'),
                    h('th', null, 'R'),
                    h('th', null, 'Setup / Mistakes'),
                  ),
                ),
                tbody,
              ),
            ),
          );
        }

        body.appendChild(tradesSection);
      }

      // Expandable Daily Reflection Editor
      if (isEditorOpen) {
        body.appendChild(buildReflectionEditor(day, trackTimeout));
      } else if (day.entry && (day.entry.preMarketPlan || day.entry.postMarketReview || day.entry.lessons)) {
        body.appendChild(
          h(
            'div',
            {
              style: {
                display: 'grid',
                gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                gap: '10px',
                padding: '12px',
                borderRadius: 'var(--radius-md)',
                background: 'var(--bg-subtle)',
                border: '1px solid var(--border-subtle)',
              },
            },
            buildNoteSnippet('Pre-Market Plan', day.entry.preMarketPlan),
            buildNoteSnippet('Post-Market Review', day.entry.postMarketReview),
            buildNoteSnippet('Key Lessons', day.entry.lessons),
          ),
        );
      }

      card.appendChild(body);
      return card;
    };

    const buildReflectionEditor = (
      day: DayRecord,
      schedule: (fn: () => void, ms: number) => void,
    ): HTMLElement => {
      const entry = day.entry ?? makeBlankEntry(day.date);
      const saveStatus = h('span', { className: 'tz-badge tz-badge-win' }, 'Saved');

      const setSaving = () => {
        saveStatus.className = 'tz-badge tz-badge-warn';
        saveStatus.textContent = 'Saving...';
      };
      const setSaved = () => {
        saveStatus.className = 'tz-badge tz-badge-win';
        saveStatus.textContent = 'Saved';
      };

      const preInput = h('textarea', {
        className: 'tz-textarea',
        rows: 3,
        placeholder: 'Market context, HTF bias, key levels, daily risk plan...',
        value: entry.preMarketPlan,
      }) as HTMLTextAreaElement;
      const postInput = h('textarea', {
        className: 'tz-textarea',
        rows: 3,
        placeholder: 'How well did you follow your plan? What stood out?',
        value: entry.postMarketReview,
      }) as HTMLTextAreaElement;
      const lessonsInput = h('textarea', {
        className: 'tz-textarea',
        rows: 2,
        placeholder: 'Core takeaway to remember tomorrow...',
        value: entry.lessons,
      }) as HTMLTextAreaElement;

      const persistFields = () => {
        cancelPending(day.date);
        ensureAndUpdateJournalEntry(day.date, (target) => {
          target.preMarketPlan = preInput.value;
          target.postMarketReview = postInput.value;
          target.lessons = lessonsInput.value;
        });
        setSaved();
      };

      for (const ta of [preInput, postInput, lessonsInput]) {
        ta.addEventListener('input', () => {
          setSaving();
          scheduleReflectionSave(day.date, persistFields, 400);
        });
      }

      // Mood & Bias selectors
      const moodRow = h('div', { className: 'flex items-center gap-1 flex-wrap' });
      const drawMoodChips = (activeMood: string) => {
        moodRow.innerHTML = '';
        for (const m of MOOD_OPTIONS) {
          moodRow.appendChild(
            h(
              'button',
              {
                type: 'button',
                className: clsx('tz-chip', activeMood === m && 'tz-chip-active'),
                style: { height: '26px', fontSize: '11px' },
                onClick: () => {
                  flushPending();
                  if (disposed) return;
                  ensureAndUpdateJournalEntry(day.date, (t) => {
                    t.mood = m;
                  });
                  if (disposed) return;
                  drawMoodChips(m);
                  setSaved();
                },
              },
              m,
            ),
          );
        }
      };
      drawMoodChips(entry.mood || 'Focused');

      const biasRow = h('div', { className: 'flex items-center gap-1 flex-wrap' });
      const drawBiasChips = (activeBias: MarketBias) => {
        biasRow.innerHTML = '';
        for (const b of BIAS_OPTIONS) {
          biasRow.appendChild(
            h(
              'button',
              {
                type: 'button',
                className: clsx('tz-chip', activeBias === b && 'tz-chip-active'),
                style: { height: '26px', fontSize: '11px' },
                onClick: () => {
                  flushPending();
                  if (disposed) return;
                  ensureAndUpdateJournalEntry(day.date, (t) => {
                    t.marketBias = b;
                  });
                  if (disposed) return;
                  drawBiasChips(b);
                  setSaved();
                },
              },
              b,
            ),
          );
        }
      };
      drawBiasChips(entry.marketBias || 'Neutral');

      // Rules Followed / Broken chips editors
      const buildRulesEditor = (
        label: string,
        key: 'rulesFollowed' | 'rulesBroken',
        presets: string[],
        activeTone: 'tz-badge-win' | 'tz-badge-loss',
      ) => {
        const wrap = h('div', { className: 'flex-col gap-2' });
        const chipList = h('div', { className: 'flex items-center gap-1 flex-wrap' });
        const addInput = h('input', {
          type: 'text',
          className: 'tz-input tz-input-sm',
          placeholder: `Add ${label.toLowerCase()}...`,
          style: { flex: '1' },
        }) as HTMLInputElement;

        const currentRules = () => {
          const e = getJournalEntryMap().get(day.date);
          return e ? [...e[key]] : [];
        };

        const drawChips = () => {
          chipList.innerHTML = '';
          const active = currentRules();
          for (const rule of active) {
            chipList.appendChild(
              h(
                'span',
                { className: clsx('tz-badge tz-chip-removable', activeTone), style: { padding: '3px 8px' } },
                rule,
                h(
                  'button',
                  {
                    type: 'button',
                    'aria-label': `Remove ${rule}`,
                    style: { marginLeft: '4px', cursor: 'pointer' },
                    onClick: () => {
                      flushPending();
                      if (disposed) return;
                      ensureAndUpdateJournalEntry(day.date, (t) => {
                        t[key] = t[key].filter((x) => x !== rule);
                      });
                      if (disposed) return;
                      drawChips();
                      setSaved();
                    },
                  },
                  '×',
                ),
              ),
            );
          }
          const unused = presets.filter((p) => !active.includes(p));
          for (const p of unused) {
            chipList.appendChild(
              h(
                'button',
                {
                  type: 'button',
                  className: 'tz-chip',
                  style: { height: '24px', fontSize: '11px', borderStyle: 'dashed' },
                  onClick: () => {
                    flushPending();
                    if (disposed) return;
                    ensureAndUpdateJournalEntry(day.date, (t) => {
                      if (!t[key].includes(p)) t[key].push(p);
                    });
                    if (disposed) return;
                    drawChips();
                    setSaved();
                  },
                },
                `+ ${p}`,
              ),
            );
          }
        };

        const addCustom = () => {
          const val = addInput.value.trim();
          if (!val) return;
          flushPending();
          if (disposed) return;
          ensureAndUpdateJournalEntry(day.date, (t) => {
            if (!t[key].includes(val)) t[key].push(val);
          });
          if (disposed) return;
          addInput.value = '';
          drawChips();
          setSaved();
        };

        addInput.addEventListener('keydown', (e: KeyboardEvent) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            addCustom();
          }
        });

        drawChips();
        wrap.append(
          h('span', { className: 'tz-label' }, label),
          chipList,
          h(
            'div',
            { className: 'flex items-center gap-2' },
            addInput,
            h('button', { type: 'button', className: 'tz-btn tz-btn-secondary tz-btn-sm', onClick: addCustom }, 'Add'),
          ),
        );
        return wrap;
      };

      const editorBox = h(
        'div',
        {
          style: {
            border: '1px solid var(--brand-border)',
            borderRadius: 'var(--radius-md)',
            padding: '14px',
            background: 'var(--bg-surface)',
            display: 'flex',
            flexDirection: 'column',
            gap: '12px',
          },
        },
        h(
          'div',
          { className: 'flex items-center justify-between flex-wrap gap-2' },
          h(
            'div',
            { className: 'inline-flex items-center gap-2' },
            icon('edit-3', 15, 'text-brand'),
            h('span', { className: 'font-display font-semibold text-sm' }, 'Daily Reflection'),
            saveStatus,
          ),
          h(
            'button',
            {
              type: 'button',
              className: 'tz-btn tz-btn-primary tz-btn-sm',
              onClick: () => {
                persistFields();
                toast(`Reflection saved for ${formatDate(day.date, 'short')}`, 'success');
                schedule(() => setSaved(), 50);
              },
            },
            icon('save', 13),
            'Save Reflection',
          ),
        ),
        h(
          'div',
          { className: 'grid grid-cols-2 gap-3' },
          h('div', { className: 'flex-col gap-1' }, h('span', { className: 'tz-label' }, 'Mood'), moodRow),
          h('div', { className: 'flex-col gap-1' }, h('span', { className: 'tz-label' }, 'Market Bias'), biasRow),
        ),
        h(
          'div',
          { className: 'grid grid-cols-2 gap-3' },
          h('label', { className: 'tz-field' }, h('span', { className: 'tz-label' }, 'Pre-Market Plan'), preInput),
          h('label', { className: 'tz-field' }, h('span', { className: 'tz-label' }, 'Post-Market Review'), postInput),
        ),
        h('label', { className: 'tz-field' }, h('span', { className: 'tz-label' }, 'Lessons Learned'), lessonsInput),
        h(
          'div',
          { className: 'grid grid-cols-2 gap-3' },
          buildRulesEditor('Rules Followed', 'rulesFollowed', DEFAULT_RULES_FOLLOWED, 'tz-badge-win'),
          buildRulesEditor('Rules Broken', 'rulesBroken', DEFAULT_RULES_BROKEN, 'tz-badge-loss'),
        ),
      );

      return editorBox;
    };

    // Build sticky right mini calendar sidebar
    const renderMiniCalendar = () => {
      sideCol.innerHTML = '';
      const calData = buildCalendarMonth(trades, calYear, calMonth, state.journalEntries, getTodayDateKey());

      const calCard = h('div', { className: 'tz-card' });
      calCard.appendChild(
        h(
          'div',
          { className: 'tz-card-header', style: { padding: '12px 14px' } },
          h(
            'button',
            {
              type: 'button',
              className: 'tz-btn tz-btn-ghost tz-btn-icon tz-btn-sm',
              'aria-label': 'Previous month',
              onClick: () => {
                calMonth -= 1;
                if (calMonth < 0) {
                  calMonth = 11;
                  calYear -= 1;
                }
                renderMiniCalendar();
              },
            },
            icon('chevron-left', 15),
          ),
          h('span', { className: 'tz-card-title', style: { fontSize: 'var(--text-sm)' } }, calData.monthLabel),
          h(
            'button',
            {
              type: 'button',
              className: 'tz-btn tz-btn-ghost tz-btn-icon tz-btn-sm',
              'aria-label': 'Next month',
              onClick: () => {
                calMonth += 1;
                if (calMonth > 11) {
                  calMonth = 0;
                  calYear += 1;
                }
                renderMiniCalendar();
              },
            },
            icon('chevron-right', 15),
          ),
        ),
      );

      const grid = h('div', {
        style: {
          display: 'grid',
          gridTemplateColumns: 'repeat(7, minmax(0, 1fr))',
          gap: '4px',
          padding: '12px 14px',
        },
      });
      for (const wd of ['S', 'M', 'T', 'W', 'T', 'F', 'S']) {
        grid.appendChild(
          h(
            'div',
            { className: 'text-center text-2xs font-semibold text-muted', style: { paddingBottom: '4px' } },
            wd,
          ),
        );
      }

      for (const week of calData.weeks) {
        for (const cell of week.days) {
          const hasData = cell.tradeCount > 0 || cell.hasJournal;
          let bg = 'transparent';
          let color = cell.inCurrentMonth ? 'var(--text-secondary)' : 'var(--text-subtle)';
          let border = '1px solid transparent';
          if (cell.tradeCount > 0) {
            if (cell.netPnl > 0) {
              bg = 'var(--profit-bg)';
              color = 'var(--profit-strong)';
              border = '1px solid var(--profit-border)';
            } else if (cell.netPnl < 0) {
              bg = 'var(--loss-bg)';
              color = 'var(--loss-strong)';
              border = '1px solid var(--loss-border)';
            } else {
              bg = 'var(--bg-subtle)';
              border = '1px solid var(--border)';
            }
          } else if (cell.hasJournal) {
            bg = 'var(--brand-soft)';
            color = 'var(--brand-text)';
            border = '1px solid var(--brand-border)';
          }

          grid.appendChild(
            h(
              'button',
              {
                type: 'button',
                title: cell.tradeCount > 0
                  ? `${cell.date}: ${formatDisplayMetric(cell.netPnl, aggregateViewMode, { signed: true, initialBalance })} (${cell.tradeCount} trades)`
                  : cell.hasJournal
                    ? `${cell.date}: Journal note`
                    : cell.date,
                style: {
                  height: '32px',
                  borderRadius: 'var(--radius-sm)',
                  background: bg,
                  color,
                  border,
                  fontSize: '11px',
                  fontWeight: hasData ? '700' : '500',
                  opacity: cell.inCurrentMonth ? '1' : '0.35',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  position: 'relative',
                  boxShadow: cell.isToday ? '0 0 0 2px var(--brand)' : 'none',
                },
                onClick: () => {
                  const exists = allDays.some((d) => d.date === cell.date);
                  if (exists) {
                    if (!document.getElementById(`journal-day-${cell.date}`)) {
                      journalFilter = 'all';
                      searchQuery = '';
                    }
                    expandedDates.add(cell.date);
                    render();
                    requestAnimationFrame(() => {
                      if (disposed) return;
                      document.getElementById(`journal-day-${cell.date}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                    });
                  } else {
                    openLogDayNoteModal(cell.date);
                  }
                },
              },
              String(cell.dayOfMonth),
            ),
          );
        }
      }

      calCard.appendChild(grid);
      calCard.appendChild(
        h(
          'div',
          {
            className: 'tz-card-footer flex items-center justify-between text-xs',
            style: { padding: '10px 14px' },
          },
          h('span', { className: 'text-muted' }, `${calData.monthTradingDays} days traded`),
          h(
            'span',
            {
              className: 'font-bold num',
              style: { color: calData.monthTotalPnl >= 0 ? 'var(--profit-strong)' : 'var(--loss-strong)' },
            },
            formatDisplayMetric(calData.monthTotalPnl, aggregateViewMode, { signed: true, initialBalance }),
          ),
        ),
      );
      sideCol.appendChild(calCard);

      // Quick Discipline Checklist Summary
      const revCard = h(
        'div',
        { className: 'tz-card tz-card-padded flex-col gap-3' },
        h(
          'div',
          { className: 'flex items-center justify-between' },
          h('span', { className: 'tz-card-title' }, 'Review Progress'),
          h('span', { className: 'tz-badge tz-badge-brand num' }, `${allDays.length > 0 ? Math.round((reviewedCount / allDays.length) * 100) : 0}%`),
        ),
        h(
          'div',
          { className: 'tz-progress tz-progress-lg' },
          h('div', {
            className: 'tz-progress-bar tz-progress-profit',
            style: { width: `${allDays.length > 0 ? Math.round((reviewedCount / allDays.length) * 100) : 0}%` },
          }),
        ),
        h(
          'p',
          { className: 'text-xs text-muted' },
          `${reviewedCount} reviewed · ${allDays.length - reviewedCount} awaiting reflection.`,
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'tz-btn tz-btn-secondary tz-btn-sm w-full',
            onClick: () => {
              journalFilter = 'unreviewed';
              render();
            },
          },
          'Focus Unreviewed Days',
        ),
        h(
          'div',
          { className: 'text-2xs text-muted', style: { borderTop: '1px solid var(--border-subtle)', paddingTop: '8px' } },
          `Currency: ${currency} · Click any calendar day to jump or add a note.`,
        ),
      );
      sideCol.appendChild(revCard);
    };

    renderFeedOnly();
    renderMiniCalendar();
    layout.append(feedCol, sideCol);
    page.appendChild(layout);
    container.appendChild(page);

    if (scrollTargetDate) {
      const targetId = `journal-day-${scrollTargetDate}`;
      requestAnimationFrame(() => {
        if (disposed) return;
        document.getElementById(targetId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    }
  };

  render();

  return () => {
    cancelSearchDebounce?.();
    cancelSearchDebounce = null;
    flushPending();
    cancelPending();
    disposed = true;
    cleanupCharts();
    for (const tid of pendingTimers) clearTimeout(tid);
    pendingTimers.clear();
    lastConsumedSelectedDate = null;
  };
}

function buildSummaryCard(
  label: string,
  value: string,
  meta: string,
  iconName: string,
  valueColor: string,
): HTMLElement {
  return h(
    'div',
    { className: 'tz-kpi-card', style: { padding: '14px 16px', gap: '6px' } },
    h(
      'div',
      { className: 'tz-kpi-header' },
      h('span', { className: 'tz-kpi-label' }, label),
      h('span', { className: 'tz-kpi-icon', style: { width: '28px', height: '28px' } }, icon(iconName, 14)),
    ),
    h('div', { className: 'tz-kpi-value', style: { fontSize: '1.35rem', color: valueColor } }, value),
    h('div', { className: 'tz-kpi-meta' }, h('span', null, meta)),
  );
}

function buildStatCell(label: string, value: string, color?: string): HTMLElement {
  return h(
    'div',
    {
      style: {
        padding: '10px 12px',
        borderRadius: 'var(--radius-md)',
        background: 'var(--bg-subtle)',
        border: '1px solid var(--border-subtle)',
        display: 'flex',
        flexDirection: 'column',
        gap: '3px',
      },
    },
    h('span', { className: 'text-2xs text-muted font-medium' }, label),
    h('span', { className: 'font-bold num text-sm', style: color ? { color } : undefined }, value),
  );
}

function buildNoteSnippet(title: string, text: string): HTMLElement {
  return h(
    'div',
    { className: 'flex-col gap-1', style: { minWidth: '0' } },
    h('span', { className: 'text-2xs uppercase font-semibold text-muted' }, title),
    h(
      'p',
      {
        className: 'text-xs text-secondary',
        style: {
          display: '-webkit-box',
          WebkitLineClamp: '3',
          WebkitBoxOrient: 'vertical',
          overflow: 'hidden',
        },
      },
      text || '—',
    ),
  );
}
