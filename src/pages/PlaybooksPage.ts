/* ==========================================================================
   TradeZella Pro — Playbooks / Strategies Library & Detail Workspace
   Cards grid w/ sparklines • Rules checklist • Missed Trades • Deep Analytics
   ========================================================================== */

import {
  renderAreaChart,
  renderBarChart,
  renderDualBarComparison,
  renderHorizontalBarChart,
  renderMiniSparkline,
  type ChartHandle,
} from '../lib/charts';
import { clsx, downloadFile, h, mountModal, setHtml, toast } from '../lib/dom';
import { icon } from '../lib/icons';
import {
  getActiveAccountInitialBalance,
  getFilteredTrades,
  getState,
  getUI,
  resetFilters,
  setRoute,
  updateFilters,
  updateState,
  updateUI,
} from '../lib/store';
import type {
  AssetClass,
  MissedTrade,
  Playbook,
  Trade,
  TradeSide,
} from '../types/trading';
import {
  computeDashboardMetrics,
  computePlaybookStats,
  computeReportBreakdown,
} from '../utils/analytics';
import {
  formatCurrency,
  formatDate,
  formatDateTime,
  formatDuration,
  formatPercent,
  formatProfitFactor,
  formatR,
  toDateKey,
} from '../utils/formatters';

/* -------------------------------------------------------------------------- */
/*                               Constants                                    */
/* -------------------------------------------------------------------------- */

const ALL_ASSET_CLASSES: AssetClass[] = ['Futures', 'Stocks', 'Options', 'Forex', 'Crypto'];

const EMOJI_PRESETS = ['⚡', '🎯', '🚀', '📈', '💎', '🔥', '🧠', '🏦', '⏱️', '🛡️', '🌊', '🏹'];

const COLOR_SWATCHES = [
  '#5B4AF6',
  '#10B981',
  '#3B82F6',
  '#F59E0B',
  '#EC4899',
  '#8B5CF6',
  '#06B6D4',
  '#EF4444',
];

const MISSED_REASONS = [
  'Hesitation / Fear',
  'Missed Limit Fill',
  'Away from Desk',
  'Hit Daily Loss Limit',
  'Distracted / Late Entry',
  'Wide Spread / Slippage',
  'Overthought Setup',
  'Waiting for Extra Confirmation',
];

type RuleGroupKey = 'setupRules' | 'entryRules' | 'exitRules' | 'riskRules' | 'marketConditions';

const RULE_GROUPS: { key: RuleGroupKey; label: string; iconName: string; hint: string }[] = [
  { key: 'marketConditions', label: 'Market Conditions', iconName: 'globe', hint: 'Higher-timeframe bias, volatility regime, and session prerequisites.' },
  { key: 'setupRules', label: 'Setup Rules', iconName: 'layers', hint: 'Structural criteria that must form before stalking an entry.' },
  { key: 'entryRules', label: 'Entry Rules', iconName: 'crosshair', hint: 'Exact trigger, confirmation candle, or execution timing.' },
  { key: 'exitRules', label: 'Exit Rules', iconName: 'target', hint: 'Profit target scaling, trailing stop, and invalidation exits.' },
  { key: 'riskRules', label: 'Risk Rules', iconName: 'shield', hint: 'Max risk per trade, position cap, and daily drawdown rules.' },
];

type DetailTabId = 'overview' | 'rules' | 'trades' | 'missed' | 'analytics';
type PlaybookSortKey = 'netPnl' | 'winRate' | 'profitFactor' | 'trades' | 'targetRR' | 'name';

/* -------------------------------------------------------------------------- */
/*                       Module-Local View State                              */
/* -------------------------------------------------------------------------- */

let listSearch = '';
let listAssetFilter: AssetClass | 'All' = 'All';
let listSharedFilter: 'all' | 'mine' | 'shared' = 'all';
let listSortBy: PlaybookSortKey = 'netPnl';

let detailTab: DetailTabId = 'overview';
let lastDetailPlaybookId: string | null = null;
let executedStatusFilter: 'All' | 'Win' | 'Loss' | 'Breakeven' = 'All';
let executedSearch = '';

// Interactive per-playbook checklist state for current setup review
const checkedRulesByPlaybook = new Map<string, Set<string>>();

let activeHandles: ChartHandle[] = [];

function destroyCharts(): void {
  while (activeHandles.length > 0) {
    const handle = activeHandles.pop();
    try {
      handle?.destroy();
    } catch {
      // Ignore cleanup errors
    }
  }
}

function trackChart(handle: ChartHandle): void {
  activeHandles.push(handle);
}

/* -------------------------------------------------------------------------- */
/*                               Format Helpers                               */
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

function pnlTextClass(val: number): string {
  if (val > 0) return 'text-profit';
  if (val < 0) return 'text-loss';
  return 'text-muted';
}

function totalRuleCount(pb: Playbook): number {
  return (
    pb.setupRules.length +
    pb.entryRules.length +
    pb.exitRules.length +
    pb.riskRules.length +
    pb.marketConditions.length
  );
}

function getCheckedSet(pbId: string): Set<string> {
  let set = checkedRulesByPlaybook.get(pbId);
  if (!set) {
    set = new Set<string>();
    checkedRulesByPlaybook.set(pbId, set);
  }
  return set;
}

function countValidCheckedRules(pb: Playbook, checkedSet: Set<string>): number {
  let count = 0;
  for (const group of RULE_GROUPS) {
    const len = pb[group.key].length;
    for (let i = 0; i < len; i += 1) {
      if (checkedSet.has(`${group.key}:${i}`)) count += 1;
    }
  }
  return count;
}

function reconcileCheckedRules(pbId: string, prevPb: Playbook, nextPb: Playbook): void {
  const existingSet = checkedRulesByPlaybook.get(pbId);
  if (!existingSet || existingSet.size === 0) return;

  const nextSet = new Set<string>();
  for (const group of RULE_GROUPS) {
    const prevRules = prevPb[group.key];
    const nextRules = nextPb[group.key];
    const checkedTexts = new Map<string, number>();
    prevRules.forEach((text, idx) => {
      if (existingSet.has(`${group.key}:${idx}`)) {
        checkedTexts.set(text, (checkedTexts.get(text) ?? 0) + 1);
      }
    });
    nextRules.forEach((text, idx) => {
      const remaining = checkedTexts.get(text) ?? 0;
      if (remaining > 0) {
        nextSet.add(`${group.key}:${idx}`);
        checkedTexts.set(text, remaining - 1);
      }
    });
  }

  checkedRulesByPlaybook.set(pbId, nextSet);
}

function uid(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.floor(Math.random() * 10000)}`;
}

/* -------------------------------------------------------------------------- */
/*                        Create / Edit Playbook Modal                        */
/* -------------------------------------------------------------------------- */

function openPlaybookFormModal(existing: Playbook | null, onSaved?: (pb: Playbook) => void): void {
  let selectedEmoji = existing?.emoji ?? '⚡';
  let selectedColor = existing?.color ?? COLOR_SWATCHES[0];
  const selectedAssets = new Set<AssetClass>(existing?.assetClasses ?? ['Futures']);
  let isShared = existing?.isShared ?? false;

  const nameInput = h('input', {
    type: 'text',
    className: 'tz-input',
    placeholder: 'e.g. NQ 5m Opening Range Breakout',
    value: existing?.name ?? '',
  }) as HTMLInputElement;

  const emojiInput = h('input', {
    type: 'text',
    className: 'tz-input',
    style: { width: '64px', textAlign: 'center', fontSize: '18px' },
    value: selectedEmoji,
    onInput: (e: Event) => {
      selectedEmoji = (e.target as HTMLInputElement).value.trim() || '⚡';
    },
  }) as HTMLInputElement;

  const descInput = h('textarea', {
    className: 'tz-textarea',
    rows: 2,
    placeholder: 'Summarize the edge, ideal environment, and execution thesis...',
    value: existing?.description ?? '',
  }) as HTMLTextAreaElement;

  const rrInput = h('input', {
    type: 'number',
    className: 'tz-input num',
    min: '0.5',
    max: '20',
    step: '0.1',
    value: String(existing?.targetRR ?? 2.5),
  }) as HTMLInputElement;

  const timeframesInput = h('input', {
    type: 'text',
    className: 'tz-input',
    placeholder: 'e.g. 5m, 15m, 1h',
    value: existing?.timeframes?.join(', ') ?? '5m, 15m',
  }) as HTMLInputElement;

  const setupRulesInput = h('textarea', {
    className: 'tz-textarea',
    rows: 2,
    placeholder: 'One rule per line...',
    value: existing?.setupRules.join('\n') ?? '',
  }) as HTMLTextAreaElement;

  const entryRulesInput = h('textarea', {
    className: 'tz-textarea',
    rows: 2,
    placeholder: 'One rule per line...',
    value: existing?.entryRules.join('\n') ?? '',
  }) as HTMLTextAreaElement;

  const exitRulesInput = h('textarea', {
    className: 'tz-textarea',
    rows: 2,
    placeholder: 'One rule per line...',
    value: existing?.exitRules.join('\n') ?? '',
  }) as HTMLTextAreaElement;

  const riskRulesInput = h('textarea', {
    className: 'tz-textarea',
    rows: 2,
    placeholder: 'One rule per line...',
    value: existing?.riskRules.join('\n') ?? '',
  }) as HTMLTextAreaElement;

  const marketRulesInput = h('textarea', {
    className: 'tz-textarea',
    rows: 2,
    placeholder: 'One rule per line...',
    value: existing?.marketConditions.join('\n') ?? '',
  }) as HTMLTextAreaElement;

  const swatchButtons: HTMLButtonElement[] = [];
  const swatchRow = h(
    'div',
    { className: 'flex items-center flex-wrap gap-2' },
    COLOR_SWATCHES.map((hex) => {
      const btn = h('button', {
        type: 'button',
        title: hex,
        style: {
          width: '26px',
          height: '26px',
          borderRadius: '9999px',
          background: hex,
          border: hex === selectedColor ? '2.5px solid var(--text-primary)' : '2px solid transparent',
          boxShadow: hex === selectedColor ? '0 0 0 2px var(--bg-surface) inset' : 'none',
        },
        onClick: () => {
          selectedColor = hex;
          swatchButtons.forEach((b, i) => {
            const active = COLOR_SWATCHES[i] === selectedColor;
            b.style.border = active ? '2.5px solid var(--text-primary)' : '2px solid transparent';
            b.style.boxShadow = active ? '0 0 0 2px var(--bg-surface) inset' : 'none';
          });
        },
      }) as HTMLButtonElement;
      swatchButtons.push(btn);
      return btn;
    }),
  );

  const emojiPresetsRow = h(
    'div',
    { className: 'flex items-center flex-wrap gap-1' },
    EMOJI_PRESETS.map((em) =>
      h(
        'button',
        {
          type: 'button',
          className: 'tz-btn tz-btn-ghost tz-btn-sm',
          style: { padding: '0 6px', fontSize: '15px', height: '28px' },
          onClick: () => {
            selectedEmoji = em;
            emojiInput.value = em;
          },
        },
        em,
      ),
    ),
  );

  const assetCheckboxes = h(
    'div',
    { className: 'flex items-center flex-wrap gap-2' },
    ALL_ASSET_CLASSES.map((asset) => {
      const cb = h('input', {
        type: 'checkbox',
        className: 'tz-checkbox',
        checked: selectedAssets.has(asset),
        onChange: (e: Event) => {
          if ((e.target as HTMLInputElement).checked) selectedAssets.add(asset);
          else selectedAssets.delete(asset);
        },
      });
      return h(
        'label',
        {
          className: 'inline-flex items-center gap-2 text-xs font-medium',
          style: {
            padding: '5px 10px',
            borderRadius: 'var(--radius-md)',
            border: '1px solid var(--border)',
            background: 'var(--bg-subtle)',
            cursor: 'pointer',
          },
        },
        cb,
        asset,
      );
    }),
  );

  const sharedCb = h('input', {
    type: 'checkbox',
    checked: isShared,
    onChange: (e: Event) => {
      isShared = (e.target as HTMLInputElement).checked;
    },
  });

  const parseLines = (raw: string): string[] =>
    raw
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);

  const handle = mountModal({
    title: existing ? 'Edit Playbook' : 'Create New Playbook',
    subtitle: existing
      ? 'Update strategy rules, risk parameters, and visual identity.'
      : 'Define a repeatable trading setup with checkable rules and target R:R.',
    size: 'lg',
    body: h(
      'div',
      { className: 'flex-col gap-4' },
      h(
        'div',
        { className: 'grid grid-cols-2 gap-4' },
        h('div', { className: 'tz-field' }, h('label', { className: 'tz-label' }, 'Playbook Name *'), nameInput),
        h(
          'div',
          { className: 'grid grid-cols-2 gap-3' },
          h('div', { className: 'tz-field' }, h('label', { className: 'tz-label' }, 'Target R:R'), rrInput),
          h('div', { className: 'tz-field' }, h('label', { className: 'tz-label' }, 'Timeframes'), timeframesInput),
        ),
      ),
      h(
        'div',
        { className: 'grid grid-cols-2 gap-4' },
        h(
          'div',
          { className: 'tz-field' },
          h('label', { className: 'tz-label' }, 'Emoji Icon'),
          h('div', { className: 'flex items-center gap-2' }, emojiInput, emojiPresetsRow),
        ),
        h('div', { className: 'tz-field' }, h('label', { className: 'tz-label' }, 'Accent Color'), swatchRow),
      ),
      h('div', { className: 'tz-field' }, h('label', { className: 'tz-label' }, 'Strategy Description'), descInput),
      h(
        'div',
        { className: 'flex items-center justify-between flex-wrap gap-3' },
        h('div', { className: 'tz-field' }, h('label', { className: 'tz-label' }, 'Asset Classes'), assetCheckboxes),
        h(
          'label',
          { className: 'tz-toggle', style: { marginTop: '18px' } },
          sharedCb,
          h('span', { className: 'tz-toggle-track' }, h('span', { className: 'tz-toggle-thumb' })),
          h('span', { className: 'tz-toggle-label' }, 'Share in Spaces gallery'),
        ),
      ),
      h('hr', { className: 'divider' }),
      h(
        'div',
        { className: 'text-xs font-bold uppercase text-muted' },
        'Initial Rules Checklist (one rule per line)',
      ),
      h(
        'div',
        { className: 'grid grid-cols-2 gap-3' },
        h('div', { className: 'tz-field' }, h('label', { className: 'tz-label' }, 'Market Conditions'), marketRulesInput),
        h('div', { className: 'tz-field' }, h('label', { className: 'tz-label' }, 'Setup Rules'), setupRulesInput),
        h('div', { className: 'tz-field' }, h('label', { className: 'tz-label' }, 'Entry Rules'), entryRulesInput),
        h('div', { className: 'tz-field' }, h('label', { className: 'tz-label' }, 'Exit Rules'), exitRulesInput),
      ),
      h('div', { className: 'tz-field' }, h('label', { className: 'tz-label' }, 'Risk Rules'), riskRulesInput),
    ),
    footer: [
      h('button', { type: 'button', className: 'tz-btn tz-btn-secondary', onClick: () => handle.close() }, 'Cancel'),
      h(
        'button',
        {
          type: 'button',
          className: 'tz-btn tz-btn-primary',
          onClick: () => {
            const name = nameInput.value.trim();
            if (!name) {
              toast('Please enter a playbook name', 'error');
              nameInput.focus();
              return;
            }
            if (selectedAssets.size === 0) {
              toast('Please select at least one asset class', 'error');
              return;
            }
            const parsedAssets: AssetClass[] = [...selectedAssets];
            const rawRR = rrInput.value.trim();
            const parsedRR = rawRR === '' ? Number.NaN : Number(rawRR);
            if (!Number.isFinite(parsedRR) || parsedRR < 0.5 || parsedRR > 20) {
              toast('Target R:R must be between 0.5 and 20', 'error');
              rrInput.focus();
              return;
            }
            const targetRR = parsedRR;
            const timeframes = timeframesInput.value
              .split(',')
              .map((t) => t.trim())
              .filter(Boolean);

            const saved: Playbook = {
              id: existing?.id ?? uid('pb'),
              name,
              description: descInput.value.trim(),
              emoji: selectedEmoji || '⚡',
              color: selectedColor,
              assetClasses: parsedAssets,
              setupRules: parseLines(setupRulesInput.value),
              entryRules: parseLines(entryRulesInput.value),
              exitRules: parseLines(exitRulesInput.value),
              riskRules: parseLines(riskRulesInput.value),
              marketConditions: parseLines(marketRulesInput.value),
              targetRR,
              missedTrades: existing?.missedTrades ?? [],
              isShared,
              createdAt: existing?.createdAt ?? new Date().toISOString().slice(0, 10),
              timeframes: timeframes.length > 0 ? timeframes : undefined,
              sessions: existing?.sessions,
            };

            if (existing) {
              reconcileCheckedRules(saved.id, existing, saved);
            }

            updateState((s) => {
              const idx = s.playbooks.findIndex((p) => p.id === saved.id);
              if (idx >= 0) s.playbooks[idx] = saved;
              else s.playbooks.push(saved);
            });

            handle.close();
            toast(existing ? `Updated "${saved.name}"` : `Created playbook "${saved.name}"`, 'success');
            onSaved?.(saved);
          },
        },
        existing ? 'Save Changes' : 'Create Playbook',
      ),
    ],
  });
}

/* -------------------------------------------------------------------------- */
/*                         Log Missed Trade Modal                             */
/* -------------------------------------------------------------------------- */

function openMissedTradeModal(playbook: Playbook): void {
  const dateInput = h('input', {
    type: 'date',
    className: 'tz-input',
    value: new Date().toISOString().slice(0, 10),
  }) as HTMLInputElement;

  const symbolInput = h('input', {
    type: 'text',
    className: 'tz-input',
    placeholder: 'e.g. NQ, NVDA, EURUSD',
    value: 'NQ',
  }) as HTMLInputElement;

  const sideSelect = h(
    'select',
    { className: 'tz-select' },
    h('option', { value: 'Long' }, 'Long'),
    h('option', { value: 'Short' }, 'Short'),
  ) as HTMLSelectElement;

  const estRInput = h('input', {
    type: 'number',
    className: 'tz-input num',
    step: '0.1',
    value: String(playbook.targetRR || 2.0),
  }) as HTMLInputElement;

  const estPnlInput = h('input', {
    type: 'number',
    className: 'tz-input num',
    step: '50',
    value: '750',
  }) as HTMLInputElement;

  const reasonSelect = h(
    'select',
    { className: 'tz-select' },
    MISSED_REASONS.map((r) => h('option', { value: r }, r)),
    h('option', { value: 'Custom' }, 'Custom Reason...'),
  ) as HTMLSelectElement;

  const customReasonInput = h('input', {
    type: 'text',
    className: 'tz-input',
    placeholder: 'Enter custom reason...',
    style: { display: 'none', marginTop: '6px' },
  }) as HTMLInputElement;

  reasonSelect.addEventListener('change', () => {
    customReasonInput.style.display = reasonSelect.value === 'Custom' ? 'block' : 'none';
  });

  const notesInput = h('textarea', {
    className: 'tz-textarea',
    rows: 3,
    placeholder: 'What happened? Describe the trigger, confirmation, and takeaway...',
  }) as HTMLTextAreaElement;

  const handle = mountModal({
    title: 'Log Missed Trade',
    subtitle: `${playbook.emoji} ${playbook.name} — tracked separately from account P&L`,
    size: 'md',
    body: h(
      'div',
      { className: 'flex-col gap-4' },
      h(
        'div',
        { className: 'grid grid-cols-3 gap-3' },
        h('div', { className: 'tz-field' }, h('label', { className: 'tz-label' }, 'Date'), dateInput),
        h('div', { className: 'tz-field' }, h('label', { className: 'tz-label' }, 'Symbol *'), symbolInput),
        h('div', { className: 'tz-field' }, h('label', { className: 'tz-label' }, 'Side'), sideSelect),
      ),
      h(
        'div',
        { className: 'grid grid-cols-2 gap-3' },
        h('div', { className: 'tz-field' }, h('label', { className: 'tz-label' }, 'Potential R-Multiple'), estRInput),
        h('div', { className: 'tz-field' }, h('label', { className: 'tz-label' }, 'Potential P&L (USD)'), estPnlInput),
      ),
      h(
        'div',
        { className: 'tz-field' },
        h('label', { className: 'tz-label' }, 'Reason Missed'),
        reasonSelect,
        customReasonInput,
      ),
      h('div', { className: 'tz-field' }, h('label', { className: 'tz-label' }, 'Notes / Lesson'), notesInput),
    ),
    footer: [
      h('button', { type: 'button', className: 'tz-btn tz-btn-secondary', onClick: () => handle.close() }, 'Cancel'),
      h(
        'button',
        {
          type: 'button',
          className: 'tz-btn tz-btn-primary',
          onClick: () => {
            const symbol = symbolInput.value.trim().toUpperCase();
            if (!symbol) {
              toast('Please enter a symbol', 'error');
              symbolInput.focus();
              return;
            }
            const reason =
              reasonSelect.value === 'Custom'
                ? customReasonInput.value.trim() || 'Other'
                : reasonSelect.value;
            const entry: MissedTrade = {
              id: uid('mt'),
              symbol,
              date: dateInput.value || new Date().toISOString().slice(0, 10),
              side: sideSelect.value as TradeSide,
              reason,
              estimatedR: Number.parseFloat(estRInput.value) || 0,
              estimatedPnl: Number.parseFloat(estPnlInput.value) || 0,
              notes: notesInput.value.trim(),
            };
            updateState((s) => {
              const target = s.playbooks.find((p) => p.id === playbook.id);
              if (target) {
                target.missedTrades.unshift(entry);
              }
            });
            handle.close();
            toast(`Logged missed ${symbol} setup`, 'success');
          },
        },
        'Save Missed Trade',
      ),
    ],
  });
}

/* -------------------------------------------------------------------------- */
/*                       1. Playbooks Library Grid Page                       */
/* -------------------------------------------------------------------------- */

export function renderPlaybooksPage(container: HTMLElement): () => void {
  destroyCharts();

  const render = () => {
    const state = getState();
    const filteredTrades = getFilteredTrades(false);
    const closedFiltered = filteredTrades.filter((t) => t.status !== 'Open');
    const playbooks = state.playbooks;
    const validPbIds = new Set(playbooks.map((p) => p.id));

    // Pre-compute live metrics for each playbook
    const enriched = playbooks.map((pb) => {
      const stats = computePlaybookStats(closedFiltered, pb.id);
      const totalAllTrades = state.trades.filter((t) => t.playbookId === pb.id && t.status !== 'Open').length;
      return { pb, stats, totalAllTrades };
    });

    // Combined KPI summary across all playbooks
    const allPlaybookTrades = closedFiltered.filter((t) => Boolean(t.playbookId && validPbIds.has(t.playbookId)));
    const combinedMetrics = computeDashboardMetrics(allPlaybookTrades, getActiveAccountInitialBalance());
    const coveragePct = closedFiltered.length > 0 ? (allPlaybookTrades.length / closedFiltered.length) * 100 : 0;
    const totalMissedCount = playbooks.reduce((s, p) => s + p.missedTrades.length, 0);
    const sharedCount = playbooks.filter((p) => p.isShared).length;

    // Apply search, asset, shared filters, and sort
    const searchLower = listSearch.trim().toLowerCase();
    const visible = enriched
      .filter(({ pb }) => {
        if (listAssetFilter !== 'All' && !pb.assetClasses.includes(listAssetFilter)) return false;
        if (listSharedFilter === 'shared' && !pb.isShared) return false;
        if (listSharedFilter === 'mine' && pb.isShared) return false;
        if (searchLower) {
          const hay = [
            pb.name,
            pb.description,
            ...pb.assetClasses,
            ...pb.marketConditions,
            ...pb.setupRules,
            ...pb.entryRules,
            ...pb.exitRules,
            ...pb.riskRules,
            ...(pb.timeframes ?? []),
            ...(pb.sessions ?? []),
          ]
            .join(' ')
            .toLowerCase();
          if (!hay.includes(searchLower)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (listSortBy === 'name') return a.pb.name.localeCompare(b.pb.name);
        if (listSortBy === 'targetRR') return b.pb.targetRR - a.pb.targetRR;
        if (listSortBy === 'trades') return b.stats.metrics.totalTrades - a.stats.metrics.totalTrades;
        return b.stats.metrics[listSortBy] - a.stats.metrics[listSortBy];
      });

    const searchInput = h('input', {
      type: 'search',
      className: 'tz-input tz-input-sm',
      placeholder: 'Search strategies, assets, rules...',
      value: listSearch,
      style: { minWidth: '220px' },
      onInput: (e: Event) => {
        listSearch = (e.target as HTMLInputElement).value;
        const pos = (e.target as HTMLInputElement).selectionStart;
        render();
        const nextInput = container.querySelector<HTMLInputElement>('input[type="search"]');
        if (nextInput) {
          nextInput.focus();
          if (pos !== null) nextInput.setSelectionRange(pos, pos);
        }
      },
    });

    const page = h(
      'div',
      { className: 'page-container' },

      // Header
      h(
        'div',
        { className: 'page-header' },
        h(
          'div',
          null,
          h('h1', { className: 'page-title' }, 'Playbooks & Strategies'),
          h(
            'p',
            { className: 'page-subtitle' },
            'Codify your edge into repeatable rule checklists, measure execution discipline, and track missed setups.',
          ),
        ),
        h(
          'div',
          { className: 'page-actions' },
          h(
            'button',
            {
              type: 'button',
              className: 'tz-btn tz-btn-primary',
              onClick: () => openPlaybookFormModal(null),
            },
            icon('plus', 16),
            'New Playbook',
          ),
        ),
      ),

      // Summary KPI Strip
      h(
        'div',
        { className: 'dashboard-kpi-grid' },
        kpiCard('Active Playbooks', String(playbooks.length), `${sharedCount} shared in Spaces gallery`, 'book-open', 'text-brand'),
        kpiCard('Total Playbook Trades', String(allPlaybookTrades.length), `${coveragePct.toFixed(0)}% of filtered executions tagged`, 'layers', 'text-primary'),
        kpiCard(
          'Combined Win %',
          formatPercent(combinedMetrics.winRate, 1),
          `PF ${formatProfitFactor(combinedMetrics.profitFactor)} • ${fmtMoney(combinedMetrics.netPnl, { compact: true, signed: true })}`,
          'target',
          combinedMetrics.winRate >= 50 ? 'text-profit' : 'text-loss',
        ),
        kpiCard(
          'Missed Trades',
          String(totalMissedCount),
          'Excluded from live P&L',
          'eye-off',
          'text-warn',
        ),
      ),

      // Search & Filters Toolbar
      h(
        'div',
        { className: 'tz-card', style: { padding: '12px 16px' } },
        h(
          'div',
          { className: 'flex items-center justify-between flex-wrap gap-3' },
          h(
            'div',
            { className: 'flex items-center flex-wrap gap-2' },
            h('div', { className: 'tz-input-wrap' }, h('span', { className: 'tz-input-icon' }, icon('search', 14)), searchInput),
            h(
              'div',
              { className: 'flex items-center flex-wrap gap-1' },
              (['All', ...ALL_ASSET_CLASSES] as ('All' | AssetClass)[]).map((asset) =>
                h(
                  'button',
                  {
                    type: 'button',
                    className: clsx('tz-chip', listAssetFilter === asset && 'tz-chip-active'),
                    onClick: () => {
                      listAssetFilter = asset;
                      render();
                    },
                  },
                  asset,
                ),
              ),
            ),
          ),
          h(
            'div',
            { className: 'flex items-center gap-2' },
            h(
              'div',
              { className: 'tz-segmented' },
              (
                [
                  { id: 'all', label: 'All' },
                  { id: 'mine', label: 'Private' },
                  { id: 'shared', label: 'Shared' },
                ] as { id: 'all' | 'mine' | 'shared'; label: string }[]
              ).map((tab) =>
                h(
                  'button',
                  {
                    type: 'button',
                    className: listSharedFilter === tab.id ? 'active' : '',
                    onClick: () => {
                      listSharedFilter = tab.id;
                      render();
                    },
                  },
                  tab.label,
                ),
              ),
            ),
            h(
              'select',
              {
                className: 'tz-select tz-select-sm',
                style: { width: '148px' },
                value: listSortBy,
                onChange: (e: Event) => {
                  listSortBy = (e.target as HTMLSelectElement).value as PlaybookSortKey;
                  render();
                },
              },
              h('option', { value: 'netPnl', selected: listSortBy === 'netPnl' }, 'Sort: Net P&L'),
              h('option', { value: 'winRate', selected: listSortBy === 'winRate' }, 'Sort: Win %'),
              h('option', { value: 'profitFactor', selected: listSortBy === 'profitFactor' }, 'Sort: Profit Factor'),
              h('option', { value: 'trades', selected: listSortBy === 'trades' }, 'Sort: Trade Count'),
              h('option', { value: 'targetRR', selected: listSortBy === 'targetRR' }, 'Sort: Target R:R'),
              h('option', { value: 'name', selected: listSortBy === 'name' }, 'Sort: Name'),
            ),
          ),
        ),
      ),

      // Cards Grid
      visible.length === 0
        ? h(
            'div',
            { className: 'tz-card' },
            h(
              'div',
              { className: 'tz-empty' },
              h('div', { className: 'tz-empty-icon' }, icon('book-open', 24)),
              h('h3', { className: 'tz-empty-title' }, 'No Playbooks Match'),
              h('p', { className: 'tz-empty-desc' }, 'Try clearing your search or create a brand new trading playbook.'),
              h(
                'button',
                { type: 'button', className: 'tz-btn tz-btn-primary tz-btn-sm', onClick: () => openPlaybookFormModal(null) },
                '+ New Playbook',
              ),
            ),
          )
        : h(
            'div',
            {
              style: {
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(335px, 1fr))',
                gap: '16px',
              },
            },
            visible.map(({ pb, stats, totalAllTrades }) => {
              const m = stats.metrics;
              const sparkValues = stats.equityCurve.length > 0 ? [0, ...stats.equityCurve.map((p) => p.cumulativePnl)] : [];
              const sparkWrap = h('div', { style: { flexShrink: '0' } });
              setHtml(
                sparkWrap,
                renderMiniSparkline(
                  sparkValues,
                  106,
                  36,
                  m.netPnl > 0 ? 'var(--profit)' : m.netPnl < 0 ? 'var(--loss)' : 'var(--text-subtle)',
                ),
              );

              return h(
                'article',
                {
                  className: 'tz-card tz-card-interactive',
                  style: {
                    overflow: 'hidden',
                    borderTop: `3px solid ${pb.color}`,
                    cursor: 'pointer',
                  },
                  onClick: () => setRoute('playbook-detail', { playbookId: pb.id }),
                },
                h(
                  'div',
                  { className: 'tz-card-body flex-col gap-3', style: { padding: '16px 18px' } },

                  // Top identity row
                  h(
                    'div',
                    { className: 'flex items-start justify-between gap-3' },
                    h(
                      'div',
                      { className: 'flex items-start gap-3 min-w-0' },
                      h(
                        'div',
                        {
                          style: {
                            width: '40px',
                            height: '40px',
                            borderRadius: '10px',
                            background: `color-mix(in srgb, ${pb.color} 15%, transparent)`,
                            border: `1px solid color-mix(in srgb, ${pb.color} 32%, transparent)`,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            fontSize: '20px',
                            flexShrink: '0',
                          },
                        },
                        pb.emoji,
                      ),
                      h(
                        'div',
                        { className: 'min-w-0' },
                        h(
                          'div',
                          { className: 'flex items-start gap-2', style: { flexWrap: 'wrap' } },
                          h(
                            'h3',
                            {
                              className: 'font-display font-bold text-primary',
                              style: {
                                fontSize: '15px',
                                lineHeight: '1.25',
                                display: '-webkit-box',
                                WebkitLineClamp: '2',
                                WebkitBoxOrient: 'vertical',
                                overflow: 'hidden',
                              },
                            },
                            pb.name,
                          ),
                          pb.isShared ? h('span', { className: 'tz-badge tz-badge-brand', style: { flexShrink: '0' } }, 'Shared') : null,
                        ),
                        h(
                          'p',
                          {
                            className: 'text-xs text-muted',
                            style: {
                              marginTop: '2px',
                              display: '-webkit-box',
                              WebkitLineClamp: '2',
                              WebkitBoxOrient: 'vertical',
                              overflow: 'hidden',
                            },
                          },
                          pb.description || 'Structured trading strategy with checkable rules.',
                        ),
                      ),
                    ),
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'tz-btn tz-btn-ghost tz-btn-icon tz-btn-sm',
                        title: 'Edit Playbook',
                        onClick: (e: Event) => {
                          e.stopPropagation();
                          openPlaybookFormModal(pb);
                        },
                      },
                      icon('edit-3', 14),
                    ),
                  ),

                  // Asset chips + Target R:R
                  h(
                    'div',
                    { className: 'flex items-center flex-wrap gap-1' },
                    pb.assetClasses.map((ac) => h('span', { className: 'tz-pill-asset' }, ac)),
                    h(
                      'span',
                      {
                        className: 'tz-badge',
                        style: {
                          background: `color-mix(in srgb, ${pb.color} 12%, transparent)`,
                          color: pb.color,
                          borderColor: `color-mix(in srgb, ${pb.color} 28%, transparent)`,
                        },
                      },
                      `Target 1:${pb.targetRR}`,
                    ),
                    pb.missedTrades.length > 0
                      ? h('span', { className: 'tz-badge tz-badge-warn' }, `${pb.missedTrades.length} missed`)
                      : null,
                  ),

                  // Net P&L + Sparkline row
                  h(
                    'div',
                    {
                      className: 'flex items-center justify-between gap-3',
                      style: {
                        padding: '10px 12px',
                        borderRadius: 'var(--radius-md)',
                        background: 'var(--bg-subtle)',
                        border: '1px solid var(--border-subtle)',
                      },
                    },
                    h(
                      'div',
                      null,
                      h('div', { className: 'text-2xs uppercase text-muted font-semibold' }, 'Net P&L'),
                      h(
                        'div',
                        { className: clsx('font-display font-bold num', pnlTextClass(m.netPnl)), style: { fontSize: '1.2rem' } },
                        fmtMoney(m.netPnl, { signed: true }),
                      ),
                    ),
                    sparkWrap,
                  ),

                  // 4-stat compact grid
                  h(
                    'div',
                    { className: 'grid grid-cols-4 gap-2' },
                    compactStat('Win %', formatPercent(m.winRate, 0), m.winRate >= 50 ? 'text-profit' : m.totalTrades > 0 ? 'text-loss' : 'text-muted'),
                    compactStat('PF', formatProfitFactor(m.profitFactor), m.profitFactor >= 1.5 ? 'text-profit' : 'text-primary'),
                    compactStat('Expectancy', fmtMoney(m.expectancy, { compact: true, signed: true }), pnlTextClass(m.expectancy)),
                    compactStat('Trades', m.totalTrades === totalAllTrades ? String(m.totalTrades) : `${m.totalTrades}/${totalAllTrades}`, 'text-primary'),
                  ),
                ),

                // Footer
                h(
                  'div',
                  { className: 'tz-card-footer flex items-center justify-between', style: { padding: '10px 18px' } },
                  h('span', { className: 'text-xs text-muted' }, `${totalRuleCount(pb)} rules defined`),
                  h(
                    'span',
                    { className: 'text-xs font-semibold text-brand inline-flex items-center gap-1' },
                    'View Playbook',
                    icon('arrow-right', 13),
                  ),
                ),
              );
            }),
          ),
    );

    container.innerHTML = '';
    container.appendChild(page);
  };

  render();

  return () => {
    destroyCharts();
  };
}

function kpiCard(label: string, value: string, meta: string, iconName: string, valueCls = ''): HTMLElement {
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

function compactStat(label: string, value: string, valueCls = ''): HTMLElement {
  return h(
    'div',
    { className: 'flex-col' },
    h('span', { className: 'text-2xs text-muted' }, label),
    h('span', { className: clsx('text-sm font-bold num', valueCls) }, value),
  );
}

/* -------------------------------------------------------------------------- */
/*                      2. Playbook Detail Page (5 Tabs)                      */
/* -------------------------------------------------------------------------- */

export function renderPlaybookDetailPage(container: HTMLElement): () => void {
  destroyCharts();

  const render = () => {
    destroyCharts();
    const state = getState();
    const uiId = getUI().selectedPlaybookId;
    const playbook = uiId
      ? state.playbooks.find((p) => p.id === uiId)
      : state.playbooks[0];

    if (!playbook) {
      container.innerHTML = '';
      container.appendChild(
        h(
          'div',
          { className: 'page-container' },
          h(
            'div',
            { className: 'tz-card' },
            h(
              'div',
              { className: 'tz-empty' },
              h('div', { className: 'tz-empty-icon' }, icon('book-open', 24)),
              h('h3', { className: 'tz-empty-title' }, 'Playbook Not Found'),
              h('p', { className: 'tz-empty-desc' }, 'Return to Playbooks to select or create a trading strategy.'),
              h(
                'button',
                { type: 'button', className: 'tz-btn tz-btn-primary', onClick: () => setRoute('playbooks') },
                '← Back to Playbooks',
              ),
            ),
          ),
        ),
      );
      return;
    }

    if (lastDetailPlaybookId !== playbook.id) {
      detailTab = 'overview';
      executedStatusFilter = 'All';
      executedSearch = '';
      lastDetailPlaybookId = playbook.id;
    }

    const allFiltered = getFilteredTrades(false);
    const pbStats = computePlaybookStats(allFiltered, playbook.id);
    const allPbTrades = state.trades.filter((t) => t.playbookId === playbook.id && t.status !== 'Open');

    const confirmDelete = () => {
      const handle = mountModal({
        title: `Delete "${playbook.name}"?`,
        subtitle: 'This removes the playbook definition and its missed trade logs. Linked historical trades will stay intact.',
        size: 'sm',
        body: h('p', { className: 'text-sm text-secondary' }, 'Are you sure you want to permanently delete this strategy?'),
        footer: [
          h('button', { type: 'button', className: 'tz-btn tz-btn-secondary', onClick: () => handle.close() }, 'Cancel'),
          h(
            'button',
            {
              type: 'button',
              className: 'tz-btn tz-btn-danger',
              onClick: () => {
                checkedRulesByPlaybook.delete(playbook.id);
                updateState(
                  (s) => {
                    s.playbooks = s.playbooks.filter((p) => p.id !== playbook.id);
                    for (const t of s.trades) {
                      if (t.playbookId === playbook.id) t.playbookId = undefined;
                    }
                    s.filters.playbookIds = s.filters.playbookIds.filter((id) => id !== playbook.id);
                    for (const session of s.backtestSessions) {
                      if (session.playbookId === playbook.id) session.playbookId = undefined;
                    }
                  },
                  { skipNotify: true },
                );
                handle.close();
                toast(`Deleted playbook "${playbook.name}"`, 'info');
                setRoute('playbooks');
                if (getUI().selectedPlaybookId === playbook.id) {
                  updateUI({ selectedPlaybookId: null });
                }
              },
            },
            'Delete Playbook',
          ),
        ],
      });
    };

    const hero = h(
      'div',
      {
        className: 'tz-card',
        style: { borderTop: `3px solid ${playbook.color}`, padding: '18px 20px' },
      },
      h(
        'div',
        { className: 'flex flex-col gap-3' },
        h(
          'div',
          { className: 'flex items-center justify-between flex-wrap gap-3' },
          h(
            'button',
            {
              type: 'button',
              className: 'tz-btn tz-btn-ghost tz-btn-sm',
              style: { paddingLeft: '4px' },
              onClick: () => setRoute('playbooks'),
            },
            icon('arrow-left', 15),
            'Back to Playbooks',
          ),
          h(
            'div',
            { className: 'flex items-center flex-wrap gap-2' },
            h(
              'button',
              {
                type: 'button',
                className: 'tz-btn tz-btn-primary tz-btn-sm',
                onClick: () => {
                  updateFilters({ playbookIds: [playbook.id] });
                  setRoute('dashboard');
                  toast(`Dashboard filtered to "${playbook.name}"`, 'info');
                },
              },
              icon('filter', 14),
              'Filter Dashboard by Strategy',
            ),
            h(
              'button',
              {
                type: 'button',
                className: 'tz-btn tz-btn-secondary tz-btn-sm',
                onClick: () => openPlaybookFormModal(playbook),
              },
              icon('edit-3', 14),
              'Edit',
            ),
            h(
              'button',
              {
                type: 'button',
                className: 'tz-btn tz-btn-danger tz-btn-sm',
                onClick: confirmDelete,
              },
              icon('trash-2', 14),
              'Delete',
            ),
          ),
        ),
        h(
          'div',
          { className: 'flex items-start gap-4 flex-wrap' },
          h(
            'div',
            {
              style: {
                width: '54px',
                height: '54px',
                borderRadius: '14px',
                background: `color-mix(in srgb, ${playbook.color} 15%, transparent)`,
                border: `1px solid color-mix(in srgb, ${playbook.color} 32%, transparent)`,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: '28px',
                flexShrink: '0',
              },
            },
            playbook.emoji,
          ),
          h(
            'div',
            { className: 'flex-1 min-w-0' },
            h(
              'div',
              { className: 'flex items-center flex-wrap gap-2' },
              h('h1', { className: 'page-title', style: { fontSize: '1.45rem' } }, playbook.name),
              playbook.isShared ? h('span', { className: 'tz-badge tz-badge-brand' }, 'Shared') : null,
              h(
                'span',
                {
                  className: 'tz-badge',
                  style: {
                    background: `color-mix(in srgb, ${playbook.color} 12%, transparent)`,
                    color: playbook.color,
                    borderColor: `color-mix(in srgb, ${playbook.color} 30%, transparent)`,
                  },
                },
                `Target 1:${playbook.targetRR} R:R`,
              ),
            ),
            h('p', { className: 'text-sm text-secondary', style: { marginTop: '4px', maxWidth: '820px' } }, playbook.description || 'No description provided yet.'),
            h(
              'div',
              { className: 'flex items-center flex-wrap gap-2', style: { marginTop: '10px' } },
              playbook.assetClasses.map((ac) => h('span', { className: 'tz-pill-asset' }, ac)),
              playbook.timeframes?.map((tf) => h('span', { className: 'tz-badge tz-badge-neutral' }, tf)) ?? null,
              playbook.sessions?.map((ss) => h('span', { className: 'tz-badge tz-badge-info' }, ss)) ?? null,
            ),
          ),
        ),
      ),
    );

    const tabs: { id: DetailTabId; label: string; iconName: string; badge?: string }[] = [
      { id: 'overview', label: 'Overview', iconName: 'layout-grid' },
      { id: 'rules', label: 'Rules Checklist', iconName: 'check-circle', badge: String(totalRuleCount(playbook)) },
      { id: 'trades', label: 'Executed Trades', iconName: 'list', badge: String(pbStats.trades.length) },
      { id: 'missed', label: 'Missed Trades', iconName: 'eye-off', badge: String(playbook.missedTrades.length) },
      { id: 'analytics', label: 'Analytics', iconName: 'bar-chart-3' },
    ];

    const tabsBar = h(
      'div',
      { className: 'tz-tabs', role: 'tablist' },
      tabs.map((t) =>
        h(
          'button',
          {
            type: 'button',
            role: 'tab',
            'aria-selected': detailTab === t.id ? 'true' : 'false',
            className: clsx('tz-tab', detailTab === t.id && 'tz-tab-active'),
            onClick: () => {
              detailTab = t.id;
              render();
            },
          },
          icon(t.iconName, 15),
          t.label,
          t.badge ? h('span', { className: 'tz-badge tz-badge-neutral', style: { padding: '0 6px', fontSize: '10px' } }, t.badge) : null,
        ),
      ),
    );

    let tabContent: HTMLElement;
    if (detailTab === 'overview') {
      tabContent = renderDetailOverview(playbook, pbStats.trades, allFiltered, allPbTrades);
    } else if (detailTab === 'rules') {
      tabContent = renderDetailRules(playbook, pbStats.trades, render);
    } else if (detailTab === 'trades') {
      tabContent = renderDetailExecutedTrades(playbook, pbStats.trades, allPbTrades, render);
    } else if (detailTab === 'missed') {
      tabContent = renderDetailMissedTrades(playbook);
    } else {
      tabContent = renderDetailAnalytics(playbook, pbStats.trades);
    }

    container.innerHTML = '';
    container.appendChild(h('div', { className: 'page-container' }, hero, tabsBar, tabContent));
  };

  render();

  return () => {
    destroyCharts();
  };
}

/* --------------------- Detail Tab 1: Overview ----------------------------- */

function renderDetailOverview(
  playbook: Playbook,
  pbTrades: Trade[],
  allFilteredTrades: Trade[],
  allPbTradesUnfiltered: Trade[],
): HTMLElement {
  const initialBal = getActiveAccountInitialBalance();
  const pbMetrics = computeDashboardMetrics(pbTrades, initialBal);
  const accMetrics = computeDashboardMetrics(allFilteredTrades, initialBal);
  const stats = computePlaybookStats(pbTrades, playbook.id);
  const byDow = computeReportBreakdown(pbTrades, 'dayOfWeek', getState().accounts, getState().playbooks);

  const equityHost = h('div', { style: { minHeight: '250px' } });
  const dowHost = h('div', { style: { minHeight: '250px' } });

  const hasBothTrades = pbMetrics.totalTrades > 0 && accMetrics.totalTrades > 0;
  const hasBothWins = pbMetrics.winningTrades > 0 && accMetrics.winningTrades > 0;
  const hasBothLosses = pbMetrics.losingTrades > 0 && accMetrics.losingTrades > 0;
  const pfComparable =
    hasBothTrades &&
    Number.isFinite(pbMetrics.profitFactor) &&
    Number.isFinite(accMetrics.profitFactor) &&
    pbMetrics.profitFactor < 99 &&
    accMetrics.profitFactor < 99;
  const holdDeltaRaw = pbMetrics.avgHoldMinutes - accMetrics.avgHoldMinutes;
  const holdDeltaText =
    Math.abs(holdDeltaRaw) < 0.005
      ? '0m'
      : `${holdDeltaRaw > 0 ? '+' : '-'}${formatDuration(Math.abs(holdDeltaRaw))}`;

  const compareRows: { label: string; pb: string; acc: string; delta: string; tone: 'win' | 'loss' | 'neutral' }[] = [
    {
      label: 'Win Rate',
      pb: pbMetrics.totalTrades > 0 ? formatPercent(pbMetrics.winRate, 1) : '—',
      acc: accMetrics.totalTrades > 0 ? formatPercent(accMetrics.winRate, 1) : '—',
      delta: hasBothTrades
        ? `${pbMetrics.winRate - accMetrics.winRate >= 0 ? '+' : ''}${(pbMetrics.winRate - accMetrics.winRate).toFixed(1)}%`
        : '—',
      tone: hasBothTrades ? (pbMetrics.winRate >= accMetrics.winRate ? 'win' : 'loss') : 'neutral',
    },
    {
      label: 'Profit Factor',
      pb: pbMetrics.totalTrades > 0 ? formatProfitFactor(pbMetrics.profitFactor) : '—',
      acc: accMetrics.totalTrades > 0 ? formatProfitFactor(accMetrics.profitFactor) : '—',
      delta: pfComparable
        ? `${pbMetrics.profitFactor - accMetrics.profitFactor >= 0 ? '+' : ''}${(pbMetrics.profitFactor - accMetrics.profitFactor).toFixed(2)}`
        : '—',
      tone: pfComparable
        ? pbMetrics.profitFactor >= accMetrics.profitFactor
          ? 'win'
          : 'loss'
        : 'neutral',
    },
    {
      label: 'Expectancy / Trade',
      pb: pbMetrics.totalTrades > 0 ? fmtMoney(pbMetrics.expectancy, { signed: true }) : '—',
      acc: accMetrics.totalTrades > 0 ? fmtMoney(accMetrics.expectancy, { signed: true }) : '—',
      delta: hasBothTrades ? fmtMoney(pbMetrics.expectancy - accMetrics.expectancy, { signed: true }) : '—',
      tone: hasBothTrades ? (pbMetrics.expectancy >= accMetrics.expectancy ? 'win' : 'loss') : 'neutral',
    },
    {
      label: 'Avg Realized R',
      pb: pbMetrics.totalTrades > 0 ? formatR(pbMetrics.avgRealizedR, 2, true) : '—',
      acc: accMetrics.totalTrades > 0 ? formatR(accMetrics.avgRealizedR, 2, true) : '—',
      delta: hasBothTrades ? formatR(pbMetrics.avgRealizedR - accMetrics.avgRealizedR, 2, true) : '—',
      tone: hasBothTrades ? (pbMetrics.avgRealizedR >= accMetrics.avgRealizedR ? 'win' : 'loss') : 'neutral',
    },
    {
      label: 'Avg Win',
      pb: pbMetrics.winningTrades > 0 ? fmtMoney(pbMetrics.avgWin, { compact: true }) : '—',
      acc: accMetrics.winningTrades > 0 ? fmtMoney(accMetrics.avgWin, { compact: true }) : '—',
      delta: hasBothWins ? fmtMoney(pbMetrics.avgWin - accMetrics.avgWin, { compact: true, signed: true }) : '—',
      tone: hasBothWins ? (pbMetrics.avgWin >= accMetrics.avgWin ? 'win' : 'loss') : 'neutral',
    },
    {
      label: 'Avg Loss',
      pb: pbMetrics.losingTrades > 0 ? fmtMoney(-pbMetrics.avgLoss, { compact: true, signed: true }) : '—',
      acc: accMetrics.losingTrades > 0 ? fmtMoney(-accMetrics.avgLoss, { compact: true, signed: true }) : '—',
      delta: hasBothLosses
        ? pbMetrics.avgLoss < accMetrics.avgLoss
          ? 'Tighter'
          : pbMetrics.avgLoss > accMetrics.avgLoss
            ? 'Wider'
            : 'Equal'
        : '—',
      tone: hasBothLosses
        ? pbMetrics.avgLoss < accMetrics.avgLoss
          ? 'win'
          : pbMetrics.avgLoss > accMetrics.avgLoss
            ? 'loss'
            : 'neutral'
        : 'neutral',
    },
    {
      label: 'Avg Hold Time',
      pb: pbMetrics.totalTrades > 0 ? formatDuration(pbMetrics.avgHoldMinutes) : '—',
      acc: accMetrics.totalTrades > 0 ? formatDuration(accMetrics.avgHoldMinutes) : '—',
      delta: hasBothTrades ? holdDeltaText : '—',
      tone: 'neutral',
    },
    {
      label: 'Exit Efficiency',
      pb: pbMetrics.totalTrades > 0 ? formatPercent(pbMetrics.avgExitEfficiency, 1) : '—',
      acc: accMetrics.totalTrades > 0 ? formatPercent(accMetrics.avgExitEfficiency, 1) : '—',
      delta: hasBothTrades
        ? `${pbMetrics.avgExitEfficiency - accMetrics.avgExitEfficiency >= 0 ? '+' : ''}${(pbMetrics.avgExitEfficiency - accMetrics.avgExitEfficiency).toFixed(1)}%`
        : '—',
      tone: hasBothTrades
        ? pbMetrics.avgExitEfficiency >= accMetrics.avgExitEfficiency
          ? 'win'
          : 'loss'
        : 'neutral',
    },
  ];

  const filterNote =
    pbTrades.length === 0 && allPbTradesUnfiltered.length > 0
      ? h(
          'div',
          { className: 'tz-alert tz-alert-info flex items-center justify-between flex-wrap gap-2' },
          h('span', { className: 'text-sm' }, `Active global filters hide ${allPbTradesUnfiltered.length} historical trades for this playbook.`),
          h(
            'button',
            {
              type: 'button',
              className: 'tz-btn tz-btn-secondary tz-btn-sm',
              onClick: () => resetFilters(),
            },
            'Show All Time',
          ),
        )
      : null;

  const section = h(
    'div',
    { className: 'flex-col gap-4 animate-fade-in' },
    filterNote,
    h(
      'div',
      { className: 'dashboard-kpi-grid-5' },
      kpiCard('Net P&L', fmtMoney(pbMetrics.netPnl, { signed: true }), `${pbMetrics.totalTrades} closed trades`, 'dollar-sign', pnlTextClass(pbMetrics.netPnl)),
      kpiCard('Win Rate', formatPercent(pbMetrics.winRate, 1), `${pbMetrics.winningTrades}W • ${pbMetrics.losingTrades}L`, 'target', pbMetrics.winRate >= 50 ? 'text-profit' : 'text-loss'),
      kpiCard('Profit Factor', formatProfitFactor(pbMetrics.profitFactor), `Avg W/L ${pbMetrics.avgWinLossRatio.toFixed(2)}x`, 'trending-up', pbMetrics.profitFactor >= 1.5 ? 'text-profit' : 'text-primary'),
      kpiCard('Expectancy', fmtMoney(pbMetrics.expectancy, { signed: true }), `Avg R: ${formatR(pbMetrics.avgRealizedR, 2, true)}`, 'zap', pnlTextClass(pbMetrics.expectancy)),
      kpiCard('Missed Setups', String(playbook.missedTrades.length), `Pot: ${fmtMoney(playbook.missedTrades.reduce((s, m) => s + m.estimatedPnl, 0), { compact: true, signed: true })}`, 'eye-off', 'text-warn'),
    ),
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
            h('div', { className: 'tz-card-title' }, 'Strategy Equity Curve'),
            h('div', { className: 'tz-card-subtitle' }, `Max Drawdown: ${fmtMoney(-pbMetrics.maxDrawdown, { signed: true })} (${formatPercent(pbMetrics.maxDrawdownPct, 2)})`),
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
            h('div', { className: 'tz-card-title' }, 'P&L by Day of Week'),
            h('div', { className: 'tz-card-subtitle' }, 'Best execution days for this strategy'),
          ),
        ),
        h('div', { className: 'tz-card-body' }, dowHost),
      ),
    ),
    // vs Account Average Comparison
    h(
      'div',
      { className: 'tz-card' },
      h(
        'div',
        { className: 'tz-card-header' },
        h(
          'div',
          null,
          h('div', { className: 'tz-card-title' }, 'Playbook vs Overall Account Average'),
          h('div', { className: 'tz-card-subtitle' }, `Comparing ${pbMetrics.totalTrades} strategy trades against ${accMetrics.totalTrades} total closed trades in active filter`),
        ),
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
              h('th', { className: 'text-right' }, playbook.name),
              h('th', { className: 'text-right' }, 'Account Avg'),
              h('th', { className: 'text-right' }, 'Delta vs Account'),
            ),
          ),
          h(
            'tbody',
            null,
            compareRows.map((row) =>
              h(
                'tr',
                null,
                h('td', { className: 'font-medium text-secondary' }, row.label),
                h('td', { className: 'text-right num font-bold text-primary' }, row.pb),
                h('td', { className: 'text-right num text-muted' }, row.acc),
                h(
                  'td',
                  { className: 'text-right' },
                  h(
                    'span',
                    {
                      className: clsx(
                        'tz-badge',
                        row.tone === 'win'
                          ? 'tz-badge-win'
                          : row.tone === 'loss'
                            ? 'tz-badge-loss'
                            : 'tz-badge-neutral',
                      ),
                    },
                    row.delta,
                  ),
                ),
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
      renderAreaChart(
        equityHost,
        stats.equityCurve.map((p) => ({
          label: formatDate(p.date, 'short'),
          value: p.cumulativePnl,
          tooltipLines: [`Day: ${fmtMoney(p.netPnl, { signed: true })}`],
        })),
        {
          height: 250,
          valueFormatter: (v) => fmtMoney(v, { compact: true, signed: true }),
          emptyMessage: 'No executed trades for this playbook in the current filter.',
        },
      ),
    );
    trackChart(
      renderBarChart(
        dowHost,
        byDow.map((r) => ({
          label: r.label.slice(0, 3),
          value: r.netPnl,
          tooltipLines: [`${r.trades} trades • ${r.winRate.toFixed(0)}% WR`, `Avg R: ${formatR(r.avgR, 2, true)}`],
        })),
        {
          height: 250,
          valueFormatter: (v) => fmtMoney(v, { compact: true, signed: true }),
          emptyMessage: 'No weekday breakdown yet.',
        },
      ),
    );
  });

  return section;
}

/* --------------------- Detail Tab 2: Rules Checklist ---------------------- */

function renderDetailRules(playbook: Playbook, pbTrades: Trade[], rerender: () => void): HTMLElement {
  const checkedSet = getCheckedSet(playbook.id);
  const totalRules = totalRuleCount(playbook);
  const checkedCount = countValidCheckedRules(playbook, checkedSet);
  const sessionCompliancePct = totalRules > 0 ? Math.min(100, Math.round((checkedCount / totalRules) * 100)) : 0;

  // Historical rule adherence proxy from trades linked to this playbook (mistake-free %)
  const cleanTrades = pbTrades.filter((t) => t.mistakes.length === 0);
  const historicalAdherencePct = pbTrades.length > 0 ? Math.round((cleanTrades.length / pbTrades.length) * 100) : 0;

  const groupCards = RULE_GROUPS.map((group) => {
    const rules = playbook[group.key];
    const newRuleInput = h('input', {
      type: 'text',
      className: 'tz-input tz-input-sm',
      placeholder: `Add a new ${group.label.toLowerCase().replace(/s$/, '')}...`,
    }) as HTMLInputElement;

    const addRule = () => {
      const val = newRuleInput.value.trim();
      if (!val) return;
      newRuleInput.value = '';
      newRuleInput.blur();
      updateState((s) => {
        const target = s.playbooks.find((p) => p.id === playbook.id);
        if (target) target[group.key].push(val);
      });
      toast(`Added rule to ${group.label}`, 'success');
    };

    newRuleInput.addEventListener('keydown', (e: KeyboardEvent) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        addRule();
      }
    });

    const groupChecked = rules.filter((_, idx) => checkedSet.has(`${group.key}:${idx}`)).length;

    return h(
      'div',
      { className: 'tz-card' },
      h(
        'div',
        { className: 'tz-card-header' },
        h(
          'div',
          null,
          h('div', { className: 'tz-card-title' }, icon(group.iconName, 15), group.label),
          h('div', { className: 'tz-card-subtitle' }, group.hint),
        ),
        h(
          'span',
          { className: clsx('tz-badge', groupChecked === rules.length && rules.length > 0 ? 'tz-badge-win' : 'tz-badge-neutral') },
          `${groupChecked} / ${rules.length} checked`,
        ),
      ),
      h(
        'div',
        { className: 'tz-card-body flex-col gap-2' },
        rules.length === 0
          ? h('div', { className: 'text-xs text-muted', style: { padding: '8px 0' } }, 'No rules defined yet. Add your first criterion below.')
          : rules.map((ruleText, idx) => {
              const key = `${group.key}:${idx}`;
              const isChecked = checkedSet.has(key);
              return h(
                'div',
                {
                  className: 'flex items-center justify-between gap-2',
                  style: {
                    padding: '8px 10px',
                    borderRadius: 'var(--radius-md)',
                    border: `1px solid ${isChecked ? 'var(--profit-border)' : 'var(--border-subtle)'}`,
                    background: isChecked ? 'var(--profit-bg)' : 'var(--bg-subtle)',
                  },
                },
                h(
                  'label',
                  { className: 'flex items-center gap-2 flex-1 min-w-0', style: { cursor: 'pointer' } },
                  h('input', {
                    type: 'checkbox',
                    className: 'tz-checkbox',
                    checked: isChecked,
                    onChange: (e: Event) => {
                      if ((e.target as HTMLInputElement).checked) checkedSet.add(key);
                      else checkedSet.delete(key);
                      rerender();
                    },
                  }),
                  h(
                    'span',
                    {
                      className: 'text-sm',
                      style: {
                        textDecoration: isChecked ? 'line-through' : 'none',
                        color: isChecked ? 'var(--profit-strong)' : 'var(--text-primary)',
                      },
                    },
                    ruleText,
                  ),
                ),
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'tz-btn tz-btn-ghost tz-btn-icon tz-btn-sm',
                    title: 'Delete rule',
                    onClick: () => {
                      const prefix = `${group.key}:`;
                      const nextKeys: string[] = [];
                      for (const existingKey of [...checkedSet]) {
                        if (!existingKey.startsWith(prefix)) continue;
                        const keyIdx = Number.parseInt(existingKey.slice(prefix.length), 10);
                        checkedSet.delete(existingKey);
                        if (Number.isInteger(keyIdx) && keyIdx >= 0 && keyIdx !== idx) {
                          const shiftedIdx = keyIdx > idx ? keyIdx - 1 : keyIdx;
                          nextKeys.push(`${prefix}${shiftedIdx}`);
                        }
                      }
                      for (const nk of nextKeys) checkedSet.add(nk);

                      updateState((s) => {
                        const target = s.playbooks.find((p) => p.id === playbook.id);
                        if (target) target[group.key].splice(idx, 1);
                      });
                      toast('Removed rule', 'info');
                    },
                  },
                  icon('x', 13),
                ),
              );
            }),
        h(
          'div',
          { className: 'flex items-center gap-2', style: { marginTop: '6px' } },
          newRuleInput,
          h(
            'button',
            { type: 'button', className: 'tz-btn tz-btn-secondary tz-btn-sm', onClick: addRule },
            icon('plus', 13),
            'Add Rule',
          ),
        ),
      ),
    );
  });

  return h(
    'div',
    { className: 'flex-col gap-4 animate-fade-in' },

    // Compliance summary banner
    h(
      'div',
      { className: 'tz-card', style: { padding: '18px 20px' } },
      h(
        'div',
        { className: 'grid grid-cols-2 gap-6 items-center' },
        h(
          'div',
          { className: 'flex-col gap-2' },
          h(
            'div',
            { className: 'flex items-center justify-between' },
            h('span', { className: 'text-sm font-semibold text-primary' }, 'Pre-Trade Rule Compliance Checklist'),
            h(
              'span',
              {
                className: clsx(
                  'font-display font-bold num',
                  totalRules === 0 ? 'text-muted' : sessionCompliancePct === 100 ? 'text-profit' : 'text-brand',
                ),
              },
              totalRules === 0 ? '—' : `${sessionCompliancePct}%`,
            ),
          ),
          h(
            'div',
            { className: 'tz-progress tz-progress-lg' },
            h('div', {
              className: clsx(
                'tz-progress-bar',
                totalRules > 0 && sessionCompliancePct === 100 ? 'tz-progress-profit' : 'tz-progress-brand',
              ),
              style: { width: `${sessionCompliancePct}%` },
            }),
          ),
          h(
            'div',
            { className: 'flex items-center justify-between text-xs text-muted' },
            h('span', null, `${checkedCount} of ${totalRules} rules confirmed for your next setup`),
            checkedCount > 0
              ? h(
                  'button',
                  {
                    type: 'button',
                    className: 'tz-btn tz-btn-ghost tz-btn-sm',
                    style: { height: '22px', padding: '0 6px' },
                    onClick: () => {
                      checkedSet.clear();
                      rerender();
                    },
                  },
                  'Reset ticks',
                )
              : null,
          ),
        ),
        h(
          'div',
          { className: 'flex-col gap-2' },
          h(
            'div',
            { className: 'flex items-center justify-between' },
            h('span', { className: 'text-sm font-semibold text-primary' }, 'Historical Rule Adherence (Clean Trades)'),
            h('span', { className: clsx('font-display font-bold num', historicalAdherencePct >= 75 ? 'text-profit' : historicalAdherencePct >= 50 ? 'text-warn' : 'text-loss') }, `${historicalAdherencePct}%`),
          ),
          h(
            'div',
            { className: 'tz-progress tz-progress-lg' },
            h('div', {
              className: clsx('tz-progress-bar', historicalAdherencePct >= 75 ? 'tz-progress-profit' : historicalAdherencePct >= 50 ? 'tz-progress-warn' : 'tz-progress-loss'),
              style: { width: `${historicalAdherencePct}%` },
            }),
          ),
          h('div', { className: 'text-xs text-muted' }, `${cleanTrades.length} of ${pbTrades.length} executed trades logged with zero mistakes`),
        ),
      ),
    ),

    // 5 editable rule group cards
    h('div', { className: 'grid grid-cols-2 gap-4' }, groupCards),
  );
}

/* ------------------- Detail Tab 3: Executed Trades ------------------------ */

function renderDetailExecutedTrades(
  playbook: Playbook,
  pbTrades: Trade[],
  allPbTradesUnfiltered: Trade[],
  rerender: () => void,
): HTMLElement {
  const q = executedSearch.trim().toLowerCase();
  const visible = [...pbTrades]
    .filter((t) => {
      if (executedStatusFilter !== 'All' && t.status !== executedStatusFilter) return false;
      if (q) {
        const hay = `${t.symbol} ${t.side} ${t.setup ?? ''} ${t.emotion} ${t.mistakes.join(' ')} ${t.notes}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .sort((a, b) => (b.closeTime ?? b.openTime).localeCompare(a.closeTime ?? a.openTime));

  const exportCsv = () => {
    const header = ['Date', 'Symbol', 'Asset', 'Side', 'Status', 'Qty', 'Duration (min)', 'Realized R', 'Exit Efficiency %', 'Mistakes', 'Net P&L'];
    const lines = visible.map((t) =>
      [toDateKey(t.openTime), t.symbol, t.assetClass, t.side, t.status, t.quantity, t.durationMinutes, t.realizedR, t.zellaScale, t.mistakes.join('; '), t.netPnl]
        .map((v) => {
          const s = String(v);
          return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
        })
        .join(','),
    );
    downloadFile(`playbook-${playbook.id}-trades.csv`, [header.join(','), ...lines].join('\n'), 'text/csv;charset=utf-8');
    toast(`Exported ${visible.length} playbook trades`, 'success');
  };

  return h(
    'div',
    { className: 'flex-col gap-4 animate-fade-in' },
    pbTrades.length < allPbTradesUnfiltered.length
      ? h(
          'div',
          { className: 'tz-alert tz-alert-info flex items-center justify-between flex-wrap gap-2' },
          h('span', { className: 'text-sm' }, `Showing ${pbTrades.length} of ${allPbTradesUnfiltered.length} trades due to active global filters.`),
          h(
            'button',
            { type: 'button', className: 'tz-btn tz-btn-secondary tz-btn-sm', onClick: () => resetFilters() },
            'Clear Filters',
          ),
        )
      : null,
    h(
      'div',
      { className: 'tz-card' },
      h(
        'div',
        { className: 'tz-card-header flex-wrap gap-2' },
        h(
          'div',
          { className: 'flex items-center flex-wrap gap-2' },
          h('input', {
            type: 'search',
            dataset: { pbExecSearch: '1' },
            className: 'tz-input tz-input-sm',
            placeholder: 'Filter symbol, notes, mistakes...',
            style: { minWidth: '210px' },
            value: executedSearch,
            onInput: (e: Event) => {
              const input = e.target as HTMLInputElement;
              executedSearch = input.value;
              const pos = input.selectionStart;
              rerender();
              const next = document.querySelector<HTMLInputElement>('input[data-pb-exec-search="1"]');
              if (next) {
                next.focus();
                if (pos !== null) next.setSelectionRange(pos, pos);
              }
            },
          }),
          h(
            'div',
            { className: 'tz-segmented' },
            (['All', 'Win', 'Loss', 'Breakeven'] as const).map((st) =>
              h(
                'button',
                {
                  type: 'button',
                  className: executedStatusFilter === st ? 'active' : '',
                  onClick: () => {
                    executedStatusFilter = st;
                    rerender();
                  },
                },
                st,
              ),
            ),
          ),
        ),
        h(
          'button',
          { type: 'button', className: 'tz-btn tz-btn-secondary tz-btn-sm', disabled: visible.length === 0, onClick: exportCsv },
          icon('download', 14),
          'Export CSV',
        ),
      ),
      visible.length === 0
        ? h('div', { className: 'tz-empty' }, h('p', { className: 'tz-empty-desc' }, 'No executed trades match the current filters.'))
        : h(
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
                  h('th', null, 'Open Date'),
                  h('th', null, 'Symbol'),
                  h('th', null, 'Side'),
                  h('th', null, 'Status'),
                  h('th', { className: 'text-right' }, 'Qty'),
                  h('th', { className: 'text-right' }, 'Hold'),
                  h('th', { className: 'text-right' }, 'Realized R'),
                  h('th', { className: 'text-center' }, 'Zella Scale'),
                  h('th', null, 'Mistakes / Rating'),
                  h('th', { className: 'text-right' }, 'Net P&L'),
                ),
              ),
              h(
                'tbody',
                null,
                visible.map((t) =>
                  h(
                    'tr',
                    {
                      className: 'tz-table-row-clickable',
                      onClick: () => setRoute('trade-detail', { tradeId: t.id }),
                    },
                    h('td', { className: 'nowrap text-muted' }, formatDateTime(t.openTime)),
                    h(
                      'td',
                      null,
                      h('div', { className: 'flex items-center gap-2' }, h('span', { className: 'font-semibold text-primary' }, t.symbol), h('span', { className: 'tz-pill-asset' }, t.assetClass)),
                    ),
                    h('td', null, h('span', { className: t.side === 'Long' ? 'tz-pill-long' : 'tz-pill-short' }, t.side)),
                    h(
                      'td',
                      null,
                      h('span', { className: t.status === 'Win' ? 'tz-badge tz-badge-win' : t.status === 'Loss' ? 'tz-badge tz-badge-loss' : 'tz-badge tz-badge-be' }, t.status.toUpperCase()),
                    ),
                    h('td', { className: 'text-right num' }, String(t.quantity)),
                    h('td', { className: 'text-right num text-muted' }, formatDuration(t.durationMinutes)),
                    h('td', { className: clsx('text-right num font-semibold', pnlTextClass(t.realizedR)) }, formatR(t.realizedR, 2, true)),
                    h(
                      'td',
                      { className: 'text-center' },
                      h(
                        'div',
                        { style: { display: 'inline-flex', alignItems: 'center', gap: '6px' } },
                        h(
                          'div',
                          { style: { width: '52px', height: '6px', borderRadius: '9999px', background: 'var(--bg-subtle)', overflow: 'hidden' } },
                          h('div', { style: { width: `${Math.min(100, Math.max(0, t.zellaScale))}%`, height: '100%', background: t.zellaScale >= 60 ? 'var(--profit)' : 'var(--warning)' } }),
                        ),
                        h('span', { className: 'text-2xs num text-muted' }, `${Math.round(t.zellaScale)}%`),
                      ),
                    ),
                    h(
                      'td',
                      null,
                      h(
                        'div',
                        { className: 'flex items-center flex-wrap gap-1' },
                        t.mistakes.length === 0
                          ? h('span', { className: 'tz-badge tz-badge-win' }, 'Clean')
                          : t.mistakes.slice(0, 2).map((ms) => h('span', { className: 'tz-badge tz-badge-loss' }, ms)),
                        h('span', { className: 'text-2xs text-muted' }, `${t.rating}★`),
                      ),
                    ),
                    h('td', { className: clsx('text-right num font-bold', pnlTextClass(t.netPnl)) }, fmtMoney(t.netPnl, { signed: true })),
                  ),
                ),
              ),
            ),
          ),
    ),
  );
}

/* --------------------- Detail Tab 4: Missed Trades ------------------------ */

function renderDetailMissedTrades(playbook: Playbook): HTMLElement {
  const missed = playbook.missedTrades;
  const totalMissedPnl = missed.reduce((s, m) => s + m.estimatedPnl, 0);
  const totalMissedR = missed.reduce((s, m) => s + m.estimatedR, 0);
  const avgMissedR = missed.length > 0 ? totalMissedR / missed.length : 0;

  const reasonCounts = new Map<string, number>();
  for (const mt of missed) {
    reasonCounts.set(mt.reason, (reasonCounts.get(mt.reason) ?? 0) + 1);
  }
  const topReason = [...reasonCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'None';

  return h(
    'div',
    { className: 'flex-col gap-4 animate-fade-in' },

    // Missed Opportunity Readout Banner
    h(
      'div',
      {
        className: 'tz-card',
        style: {
          padding: '16px 20px',
          background: 'var(--warning-bg)',
          borderColor: 'var(--warning-border)',
        },
      },
      h(
        'div',
        { className: 'flex items-center justify-between flex-wrap gap-4' },
        h(
          'div',
          { className: 'flex-col gap-1' },
          h('div', { className: 'text-xs font-bold uppercase', style: { color: 'var(--warning-strong)' } }, 'Total Missed Opportunity'),
          h(
            'div',
            { className: 'flex items-baseline flex-wrap gap-3' },
            h('span', { className: 'font-display font-bold num', style: { fontSize: '1.65rem', color: 'var(--warning-strong)' } }, fmtMoney(totalMissedPnl, { signed: true })),
            h('span', { className: 'text-sm font-semibold num', style: { color: 'var(--warning-strong)' } }, `${formatR(totalMissedR, 1, true)} across ${missed.length} setup${missed.length === 1 ? '' : 's'}`),
          ),
          h('div', { className: 'text-xs', style: { color: 'var(--warning-strong)', opacity: '0.88' } }, `Avg Missed R: ${formatR(avgMissedR, 2, true)} • Top Reason: ${topReason} • Excluded from Account P&L & Reports`),
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'tz-btn tz-btn-primary',
            onClick: () => openMissedTradeModal(playbook),
          },
          icon('plus', 15),
          'Log Missed Trade',
        ),
      ),
    ),

    // Missed Trades Grid
    missed.length === 0
      ? h(
          'div',
          { className: 'tz-card' },
          h(
            'div',
            { className: 'tz-empty' },
            h('div', { className: 'tz-empty-icon' }, icon('eye-off', 24)),
            h('h3', { className: 'tz-empty-title' }, 'No Missed Setups Logged'),
            h('p', { className: 'tz-empty-desc' }, 'Record valid A+ playbook triggers you hesitated on or missed to quantify opportunity cost.'),
            h('button', { type: 'button', className: 'tz-btn tz-btn-primary tz-btn-sm', onClick: () => openMissedTradeModal(playbook) }, '+ Log Missed Trade'),
          ),
        )
      : h(
          'div',
          {
            style: {
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(310px, 1fr))',
              gap: '14px',
            },
          },
          missed.map((mt) =>
            h(
              'div',
              { className: 'tz-card', style: { padding: '16px', gap: '10px' } },
              h(
                'div',
                { className: 'flex items-start justify-between gap-2' },
                h(
                  'div',
                  { className: 'flex items-center gap-2' },
                  h('span', { className: 'font-display font-bold text-primary', style: { fontSize: '1rem' } }, mt.symbol),
                  h('span', { className: mt.side === 'Long' ? 'tz-pill-long' : 'tz-pill-short' }, mt.side),
                ),
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'tz-btn tz-btn-ghost tz-btn-icon tz-btn-sm',
                    title: 'Delete missed trade',
                    onClick: () => {
                      updateState((s) => {
                        const target = s.playbooks.find((p) => p.id === playbook.id);
                        if (target) target.missedTrades = target.missedTrades.filter((x) => x.id !== mt.id);
                      });
                      toast('Removed missed trade', 'info');
                    },
                  },
                  icon('trash-2', 13),
                ),
              ),
              h(
                'div',
                { className: 'flex items-center justify-between text-xs text-muted' },
                h('span', null, formatDate(mt.date, 'medium')),
                h('span', { className: 'tz-badge tz-badge-warn' }, mt.reason),
              ),
              h(
                'div',
                {
                  className: 'grid grid-cols-2 gap-2',
                  style: {
                    padding: '10px',
                    borderRadius: 'var(--radius-md)',
                    background: 'var(--bg-subtle)',
                  },
                },
                compactStat('Potential R', formatR(mt.estimatedR, 2, true), pnlTextClass(mt.estimatedR)),
                compactStat('Potential P&L', fmtMoney(mt.estimatedPnl, { signed: true }), pnlTextClass(mt.estimatedPnl)),
              ),
              mt.notes
                ? h('p', { className: 'text-xs text-secondary', style: { lineHeight: '1.5' } }, mt.notes)
                : null,
            ),
          ),
        ),
  );
}

/* ----------------------- Detail Tab 5: Analytics -------------------------- */

function renderDetailAnalytics(playbook: Playbook, pbTrades: Trade[]): HTMLElement {
  if (pbTrades.length === 0) {
    return h(
      'div',
      { className: 'tz-card' },
      h(
        'div',
        { className: 'tz-empty' },
        h('div', { className: 'tz-empty-icon' }, icon('bar-chart-3', 24)),
        h('h3', { className: 'tz-empty-title' }, 'Not Enough Playbook Data'),
        h('p', { className: 'tz-empty-desc' }, 'Assign executed trades to this playbook (or widen global filters) to unlock rule-followed vs rule-broken diagnostics.'),
      ),
    );
  }

  const state = getState();
  const cleanTrades = pbTrades.filter((t) => t.mistakes.length === 0);
  const brokenTrades = pbTrades.filter((t) => t.mistakes.length > 0);
  const cleanM = computeDashboardMetrics(cleanTrades, 50000);
  const brokenM = computeDashboardMetrics(brokenTrades, 50000);
  const hasBothAdherenceBuckets = cleanM.totalTrades > 0 && brokenM.totalTrades > 0;

  const byMistake = computeReportBreakdown(pbTrades, 'mistake', state.accounts, state.playbooks).filter((r) => r.key !== '__clean__');
  const byEmotion = computeReportBreakdown(pbTrades, 'emotion', state.accounts, state.playbooks);
  const byRating = computeReportBreakdown(pbTrades, 'rating', state.accounts, state.playbooks);
  const bySymbol = computeReportBreakdown(pbTrades, 'symbol', state.accounts, state.playbooks);
  const byHour = computeReportBreakdown(pbTrades, 'hourOfDay', state.accounts, state.playbooks);

  const adherenceHost = h('div', { style: { minHeight: '190px' } });
  const mistakeHost = h('div', { style: { minHeight: '180px' } });
  const emotionHost = h('div', { style: { minHeight: '180px' } });
  const ratingHost = h('div', { style: { minHeight: '210px' } });
  const symbolHost = h('div', { style: { minHeight: '180px' } });
  const hourHost = h('div', { style: { minHeight: '220px' } });

  const section = h(
    'div',
    { className: 'flex-col gap-4 animate-fade-in' },

    // Rule-Followed vs Rule-Broken Card
    h(
      'div',
      { className: 'tz-card' },
      h(
        'div',
        { className: 'tz-card-header flex-wrap gap-2' },
        h(
          'div',
          null,
          h('div', { className: 'tz-card-title' }, `Rule-Followed vs Rule-Broken Performance — ${playbook.name}`),
          h('div', { className: 'tz-card-subtitle' }, 'Quantify the exact win rate and P&L edge lost when breaking your own playbook checklist'),
        ),
        h(
          'span',
          {
            className: clsx(
              'tz-badge',
              !hasBothAdherenceBuckets
                ? 'tz-badge-neutral'
                : cleanM.winRate >= brokenM.winRate
                  ? 'tz-badge-win'
                  : 'tz-badge-warn',
            ),
          },
          hasBothAdherenceBuckets
            ? `Win Rate Edge: ${cleanM.winRate - brokenM.winRate >= 0 ? '+' : ''}${(cleanM.winRate - brokenM.winRate).toFixed(1)}%`
            : 'Win Rate Edge: —',
        ),
      ),
      h(
        'div',
        { className: 'tz-card-body flex-col gap-4' },
        h(
          'div',
          { className: 'grid grid-cols-2 gap-4' },
          h(
            'div',
            {
              style: {
                padding: '14px 16px',
                borderRadius: 'var(--radius-lg)',
                background: 'var(--profit-bg)',
                border: '1px solid var(--profit-border)',
              },
            },
            h('div', { className: 'text-2xs font-bold uppercase text-profit' }, `Rules Followed (Clean • ${cleanM.totalTrades} ${cleanM.totalTrades === 1 ? 'trade' : 'trades'})`),
            h('div', { className: 'flex items-baseline gap-3', style: { marginTop: '4px' } },
              h('span', { className: 'font-display font-bold num text-profit', style: { fontSize: '1.35rem' } }, cleanM.totalTrades > 0 ? fmtMoney(cleanM.netPnl, { signed: true }) : '—'),
              h('span', { className: 'text-sm font-semibold num text-profit' }, cleanM.totalTrades > 0 ? `${formatPercent(cleanM.winRate, 1)} WR` : '— WR'),
            ),
            h(
              'div',
              { className: 'text-xs text-muted num', style: { marginTop: '4px' } },
              cleanM.totalTrades > 0
                ? `PF ${formatProfitFactor(cleanM.profitFactor)} • Avg ${formatR(cleanM.avgRealizedR, 2, true)} • Exp ${fmtMoney(cleanM.expectancy, { signed: true })}`
                : 'No clean trades in current filter',
            ),
          ),
          h(
            'div',
            {
              style: {
                padding: '14px 16px',
                borderRadius: 'var(--radius-lg)',
                background: 'var(--loss-bg)',
                border: '1px solid var(--loss-border)',
              },
            },
            h('div', { className: 'text-2xs font-bold uppercase text-loss' }, `Rules Broken (Mistake-Tagged • ${brokenM.totalTrades} ${brokenM.totalTrades === 1 ? 'trade' : 'trades'})`),
            h('div', { className: 'flex items-baseline gap-3', style: { marginTop: '4px' } },
              h('span', { className: 'font-display font-bold num text-loss', style: { fontSize: '1.35rem' } }, brokenM.totalTrades > 0 ? fmtMoney(brokenM.netPnl, { signed: true }) : '—'),
              h('span', { className: 'text-sm font-semibold num text-loss' }, brokenM.totalTrades > 0 ? `${formatPercent(brokenM.winRate, 1)} WR` : '— WR'),
            ),
            h(
              'div',
              { className: 'text-xs text-muted num', style: { marginTop: '4px' } },
              brokenM.totalTrades > 0
                ? `PF ${formatProfitFactor(brokenM.profitFactor)} • Avg ${formatR(brokenM.avgRealizedR, 2, true)} • Exp ${fmtMoney(brokenM.expectancy, { signed: true })}`
                : 'No mistake-tagged trades in current filter',
            ),
          ),
        ),
        adherenceHost,
      ),
    ),

    // 2x2 Breakdown Grid
    h(
      'div',
      { className: 'grid grid-cols-2 gap-4' },
      h(
        'div',
        { className: 'tz-card' },
        h('div', { className: 'tz-card-header' }, h('div', { className: 'tz-card-title' }, 'Mistakes Cost Breakdown')),
        h('div', { className: 'tz-card-body' }, mistakeHost),
      ),
      h(
        'div',
        { className: 'tz-card' },
        h('div', { className: 'tz-card-header' }, h('div', { className: 'tz-card-title' }, 'Performance by Emotion')),
        h('div', { className: 'tz-card-body' }, emotionHost),
      ),
      h(
        'div',
        { className: 'tz-card' },
        h('div', { className: 'tz-card-header' }, h('div', { className: 'tz-card-title' }, 'By Star Rating (Conviction)')),
        h('div', { className: 'tz-card-body' }, ratingHost),
      ),
      h(
        'div',
        { className: 'tz-card' },
        h('div', { className: 'tz-card-header' }, h('div', { className: 'tz-card-title' }, 'By Symbol')),
        h('div', { className: 'tz-card-body' }, symbolHost),
      ),
    ),

    // Hourly Chart
    h(
      'div',
      { className: 'tz-card' },
      h('div', { className: 'tz-card-header' }, h('div', { className: 'tz-card-title' }, 'Entry Hour Performance (ET)')),
      h('div', { className: 'tz-card-body' }, hourHost),
    ),
  );

  requestAnimationFrame(() => {
    if (!section.isConnected) return;

    trackChart(
      renderDualBarComparison(
        adherenceHost,
        [
          {
            label: 'Win Rate',
            lossVal: brokenM.totalTrades > 0 ? brokenM.winRate : 0,
            winVal: cleanM.totalTrades > 0 ? cleanM.winRate : 0,
            lossLabel: brokenM.totalTrades > 0 ? formatPercent(brokenM.winRate, 1) : '—',
            winLabel: cleanM.totalTrades > 0 ? formatPercent(cleanM.winRate, 1) : '—',
          },
          {
            label: 'Expectancy (+)',
            lossVal: brokenM.totalTrades > 0 ? Math.max(0, brokenM.expectancy) : 0,
            winVal: cleanM.totalTrades > 0 ? Math.max(0, cleanM.expectancy) : 0,
            lossLabel: brokenM.totalTrades > 0 ? fmtMoney(brokenM.expectancy, { signed: true }) : '—',
            winLabel: cleanM.totalTrades > 0 ? fmtMoney(cleanM.expectancy, { signed: true }) : '—',
          },
          {
            label: 'Profit Factor',
            lossVal: brokenM.totalTrades > 0 ? Math.min(brokenM.profitFactor, 10) : 0,
            winVal: cleanM.totalTrades > 0 ? Math.min(cleanM.profitFactor, 10) : 0,
            lossLabel: brokenM.totalTrades > 0 ? formatProfitFactor(brokenM.profitFactor) : '—',
            winLabel: cleanM.totalTrades > 0 ? formatProfitFactor(cleanM.profitFactor) : '—',
          },
          {
            label: 'Exit Efficiency',
            lossVal: brokenM.totalTrades > 0 ? brokenM.avgExitEfficiency : 0,
            winVal: cleanM.totalTrades > 0 ? cleanM.avgExitEfficiency : 0,
            lossLabel: brokenM.totalTrades > 0 ? `${brokenM.avgExitEfficiency.toFixed(0)}%` : '—',
            winLabel: cleanM.totalTrades > 0 ? `${cleanM.avgExitEfficiency.toFixed(0)}%` : '—',
          },
        ],
        { lossHeader: 'Rules Broken', winHeader: 'Rules Followed', barHeight: 9 },
      ),
    );

    trackChart(
      renderHorizontalBarChart(
        mistakeHost,
        byMistake.map((r) => ({
          label: r.label,
          value: r.netPnl,
          secondary: `${r.trades} ${r.trades === 1 ? 'occurrence' : 'occurrences'} • ${r.winRate.toFixed(0)}% WR`,
        })),
        {
          valueFormatter: (v) => fmtMoney(v, { compact: true, signed: true }),
          emptyMessage: 'Zero mistakes tagged on this playbook!',
        },
      ),
    );

    trackChart(
      renderHorizontalBarChart(
        emotionHost,
        byEmotion.map((r) => ({
          label: r.label,
          value: r.netPnl,
          secondary: `${r.trades} ${r.trades === 1 ? 'trade' : 'trades'} • ${r.winRate.toFixed(0)}% WR`,
        })),
        {
          valueFormatter: (v) => fmtMoney(v, { compact: true, signed: true }),
          emptyMessage: 'No emotion tags found.',
        },
      ),
    );

    trackChart(
      renderBarChart(
        ratingHost,
        byRating.map((r) => ({
          label: r.label,
          value: r.netPnl,
          tooltipLines: [`${r.trades} ${r.trades === 1 ? 'trade' : 'trades'} • ${r.winRate.toFixed(0)}% WR`, `Avg R: ${formatR(r.avgR, 2, true)}`],
        })),
        {
          height: 210,
          valueFormatter: (v) => fmtMoney(v, { compact: true, signed: true }),
          emptyMessage: 'No rating data.',
        },
      ),
    );

    trackChart(
      renderHorizontalBarChart(
        symbolHost,
        bySymbol.map((r) => ({
          label: r.label,
          value: r.netPnl,
          secondary: `${r.trades} ${r.trades === 1 ? 'trade' : 'trades'} • ${r.winRate.toFixed(0)}% WR • PF ${formatProfitFactor(r.profitFactor)}`,
        })),
        {
          valueFormatter: (v) => fmtMoney(v, { compact: true, signed: true }),
          emptyMessage: 'No symbols found.',
        },
      ),
    );

    trackChart(
      renderBarChart(
        hourHost,
        byHour.map((r) => ({
          label: r.label,
          value: r.netPnl,
          tooltipLines: [`${r.trades} ${r.trades === 1 ? 'trade' : 'trades'} • ${r.winRate.toFixed(0)}% WR`],
        })),
        {
          height: 220,
          valueFormatter: (v) => fmtMoney(v, { compact: true, signed: true }),
          emptyMessage: 'No hourly data.',
        },
      ),
    );
  });

  return section;
}
