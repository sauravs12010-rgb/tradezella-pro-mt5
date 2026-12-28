import type {
  AccountType,
  AppState,
  CurrencyCode,
  DashboardViewMode,
  PropFirmName,
  TradingAccount,
} from '../types/trading';
import { computeDashboardMetrics } from '../utils/analytics';
import { tradesToCSV } from '../utils/csvParser';
import { CURRENCY_META, formatCurrency, formatDateTime } from '../utils/formatters';
import { clsx, copyToClipboard, downloadFile, h, mountModal, toast } from '../lib/dom';
import { icon } from '../lib/icons';
import {
  clearDemoKeepReal,
  exportAllDataJSON,
  getFilteredTrades,
  getMT5Connections,
  getRealTradeCount,
  getState,
  getSyncStatus,
  getUI,
  type MT5ConnectionSummary,
  normalizeState,
  openImportModal,
  refreshMT5Connections,
  reloadStateFromServer,
  resetDemoData,
  setViewMode,
  togglePrivacyMode,
  updateState,
  updateUI,
} from '../lib/store';

/* ==========================================================================
   Settings Page — Accounts, MT5 Live Sync, Commissions/Rules, Tags, Theme, Backup
   ========================================================================== */

type SettingsTab = 'accounts' | 'mt5' | 'rules' | 'tags' | 'appearance' | 'backup';

const MISTAKES_KEY = 'tz_custom_mistakes_v1';

const DEFAULT_SIDEBAR_ORDER = [
  'home',
  'dashboard',
  'daily-journal',
  'trades',
  'notebook',
  'reports',
  'playbooks',
  'backtesting',
  'replay',
  'zella-ai',
  'prop-firms',
  'spaces',
  'settings',
];

const SIDEBAR_SECTIONS: { title: string; keys: string[] }[] = [
  {
    title: 'Tracking & Journal',
    keys: ['home', 'dashboard', 'daily-journal', 'trades', 'notebook', 'reports', 'playbooks'],
  },
  {
    title: 'Labs & AI',
    keys: ['backtesting', 'replay', 'zella-ai'],
  },
  {
    title: 'Growth & System',
    keys: ['prop-firms', 'spaces', 'settings'],
  },
];

const SIDEBAR_META: Record<string, { label: string; ic: string }> = {
  home: { label: 'Start My Day (Home)', ic: 'home' },
  dashboard: { label: 'Dashboard', ic: 'dashboard' },
  'daily-journal': { label: 'Daily Journal', ic: 'calendar' },
  trades: { label: 'Trades Log', ic: 'list' },
  notebook: { label: 'Notebook', ic: 'book-open' },
  reports: { label: 'Reports & Analytics', ic: 'bar-chart-3' },
  playbooks: { label: 'Playbooks', ic: 'target' },
  backtesting: { label: 'Backtesting Studio', ic: 'candlestick' },
  replay: { label: 'Trade Replay', ic: 'replay' },
  'zella-ai': { label: 'Zella AI & AI Agents', ic: 'sparkles' },
  'prop-firms': { label: 'Prop Firm Sync', ic: 'trophy' },
  spaces: { label: 'Spaces & Mentor Mode', ic: 'users' },
  settings: { label: 'Resources & Settings', ic: 'settings' },
};

const HEX_COLOR_RE = /^#[0-9a-fA-F]{3,8}$/;
const UNSAFE_OBJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function safeHexColor(color: string | undefined, fallback = '#5B4AF6'): string {
  return color && HEX_COLOR_RE.test(color.trim()) ? color.trim() : fallback;
}

function escapePosixSingleQuote(value: string): string {
  return value.replace(/'/g, "'\\''");
}

function stripUnsafeKeys(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(stripUnsafeKeys);
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (UNSAFE_OBJECT_KEYS.has(key)) continue;
      out[key] = stripUnsafeKeys(val);
    }
    return out;
  }
  return value;
}

function toUsd(amount: number, currency: CurrencyCode = 'USD'): number {
  if (!Number.isFinite(amount)) return 0;
  const rate = CURRENCY_META[currency]?.rateFromUsd || 1;
  return rate > 0 ? amount / rate : amount;
}

function formatNativeCurrency(
  amount: number,
  currency: CurrencyCode = 'USD',
  options: { compact?: boolean; signed?: boolean; decimals?: number; privacy?: boolean } = {},
): string {
  if (options.privacy) return '••••';
  const meta = CURRENCY_META[currency] ?? CURRENCY_META.USD;
  const clean = Math.abs(amount) < 1e-9 ? 0 : Number.isFinite(amount) ? amount : 0;
  const absVal = Math.abs(clean);
  const sign = clean < 0 ? '-' : options.signed && clean > 0 ? '+' : '';

  if (options.compact) {
    let mag: string;
    if (currency === 'INR') {
      if (absVal >= 1e7) mag = `${(absVal / 1e7).toFixed(2)}Cr`;
      else if (absVal >= 1e5) mag = `${(absVal / 1e5).toFixed(2)}L`;
      else if (absVal >= 1e3) mag = `${(absVal / 1e3).toFixed(1)}K`;
      else mag = absVal.toFixed(absVal >= 100 ? 0 : 2);
    } else if (absVal >= 1e9) {
      mag = `${(absVal / 1e9).toFixed(2)}B`;
    } else if (absVal >= 1e6) {
      mag = `${(absVal / 1e6).toFixed(2)}M`;
    } else if (absVal >= 1e3) {
      const k = absVal / 1e3;
      mag = `${k >= 100 ? k.toFixed(0) : k.toFixed(1)}K`;
    } else {
      mag = absVal.toFixed(absVal >= 100 ? 0 : 2);
    }
    return `${sign}${meta.symbol}${mag}`;
  }

  const decimals = options.decimals ?? (absVal >= 10000 ? 0 : 2);
  const formatted = new Intl.NumberFormat(meta.locale, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(absVal);
  return `${sign}${meta.symbol}${formatted}`;
}

const COLOR_SWATCHES = ['#5B4AF6', '#10B981', '#0EA5E9', '#F59E0B', '#EF4444', '#8B5CF6', '#EC4899', '#64748B'];
const ACCOUNT_TYPES: AccountType[] = ['Live', 'Funded', 'Evaluation', 'Demo', 'Backtest'];
const CURRENCIES: CurrencyCode[] = ['USD', 'INR', 'EUR', 'GBP'];
const VIEW_MODES: { value: DashboardViewMode; label: string }[] = [
  { value: 'dollars', label: 'Dollars ($)' },
  { value: 'percentage', label: 'Percentage (%)' },
  { value: 'r_multiple', label: 'R-Multiple (R)' },
  { value: 'ticks', label: 'Ticks (tks)' },
  { value: 'pips', label: 'Pips' },
  { value: 'points', label: 'Points (pts)' },
  { value: 'privacy', label: 'Privacy (••••)' },
];

const DEFAULT_MISTAKES = [
  'FOMO Entry',
  'Exited Too Early',
  'Moved Stop Loss',
  'Revenge Trade',
  'Oversized',
  'Chased Breakout',
  'No Stop Loss',
  'Boredom Trade',
];

function loadMistakes(): string[] {
  try {
    const raw = localStorage.getItem(MISTAKES_KEY);
    if (raw !== null) {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        return parsed.filter((m): m is string => typeof m === 'string' && m.trim().length > 0);
      }
    }
  } catch {
    // ignore
  }
  const fromTrades = new Set<string>(DEFAULT_MISTAKES);
  for (const t of getState().trades) {
    for (const m of t.mistakes) fromTrades.add(m);
  }
  return [...fromTrades];
}

function saveMistakes(list: string[]): void {
  try {
    localStorage.setItem(MISTAKES_KEY, JSON.stringify(list));
  } catch {
    // ignore
  }
}

let activeTab: SettingsTab = 'accounts';
let lastMt5FetchAt = 0;

function formatRelative(iso: string | null | undefined): string {
  if (!iso) return 'Never';
  const ms = new Date(iso).getTime();
  if (Number.isNaN(ms)) return iso;
  const diffSec = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (diffSec < 15) return 'Just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.round(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return `${Math.round(diffHr / 24)}d ago`;
}

export function renderSettingsPage(container: HTMLElement): () => void {
  const uiTab = getUI().activeSettingsTab as SettingsTab | null;
  if (uiTab && ['accounts', 'mt5', 'rules', 'tags', 'appearance', 'backup'].includes(uiTab)) {
    activeTab = uiTab;
  }

  let disposed = false;
  let mistakes = loadMistakes();

  const setTab = (tab: SettingsTab) => {
    activeTab = tab;
    if (tab === 'mt5') {
      lastMt5FetchAt = 0;
    }
    updateUI({ activeSettingsTab: tab });
    renderContent();
  };

  const openAccountModal = (existing?: TradingAccount) => {
    const isEdit = Boolean(existing);
    let pickedColor = existing?.color ?? '#5B4AF6';

    const nameIn = h('input', {
      className: 'tz-input',
      type: 'text',
      value: existing?.name ?? '',
      placeholder: 'e.g. Apex PA $100K #2',
    }) as HTMLInputElement;
    const brokerIn = h('input', {
      className: 'tz-input',
      type: 'text',
      value: existing?.broker ?? 'Tradovate',
      placeholder: 'e.g. Interactive Brokers, Tradovate, Zerodha',
    }) as HTMLInputElement;
    const typeSel = h(
      'select',
      { className: 'tz-select' },
      ...ACCOUNT_TYPES.map((t) => h('option', { value: t, selected: (existing?.type ?? 'Live') === t }, t)),
    ) as HTMLSelectElement;
    const curSel = h(
      'select',
      { className: 'tz-select' },
      ...CURRENCIES.map((c) => h('option', { value: c, selected: (existing?.currency ?? 'USD') === c }, `${c} (${CURRENCY_META[c].symbol})`)),
    ) as HTMLSelectElement;
    const initBalIn = h('input', { className: 'tz-input num', type: 'number', step: '500', value: String(existing?.initialBalance ?? 50000) }) as HTMLInputElement;
    const curBalIn = h('input', { className: 'tz-input num', type: 'number', step: '100', value: String(existing?.balance ?? 50000) }) as HTMLInputElement;
    const acctNumIn = h('input', { className: 'tz-input mono', type: 'text', value: existing?.accountNumber ?? '', placeholder: 'Optional masked ID' }) as HTMLInputElement;
    const propSel = h(
      'select',
      { className: 'tz-select' },
      h('option', { value: '' }, 'None (Broker Direct)'),
      ...(['FTMO', 'TopStep', 'Apex', 'FundedNext', 'MyFundedFutures'] as PropFirmName[]).map((f) =>
        h('option', { value: f, selected: existing?.propFirm === f }, f),
      ),
    ) as HTMLSelectElement;

    const swatchRow = h('div', { className: 'flex items-center gap-2 flex-wrap' });
    const drawSwatches = () => {
      swatchRow.innerHTML = '';
      for (const hex of COLOR_SWATCHES) {
        swatchRow.appendChild(
          h('button', {
            type: 'button',
            'aria-label': `Color ${hex}`,
            style: {
              width: '24px',
              height: '24px',
              borderRadius: '999px',
              background: hex,
              border: pickedColor === hex ? '2.5px solid var(--text-primary)' : '2px solid transparent',
              boxShadow: pickedColor === hex ? '0 0 0 2px var(--bg-surface) inset' : 'none',
            },
            onClick: () => {
              pickedColor = hex;
              drawSwatches();
            },
          }),
        );
      }
    };
    drawSwatches();

    const modal = mountModal({
      title: isEdit ? `Edit ${existing!.name}` : 'Add Trading Account',
      subtitle: 'Configure broker label, balance, type, and visual accent color.',
      size: 'md',
      body: h(
        'div',
        { className: 'flex-col gap-3' },
        h(
          'div',
          { className: 'grid grid-cols-2 gap-3' },
          h('label', { className: 'tz-field' }, h('span', { className: 'tz-label' }, 'Account Name'), nameIn),
          h('label', { className: 'tz-field' }, h('span', { className: 'tz-label' }, 'Broker / Platform'), brokerIn),
          h('label', { className: 'tz-field' }, h('span', { className: 'tz-label' }, 'Account Type'), typeSel),
          h('label', { className: 'tz-field' }, h('span', { className: 'tz-label' }, 'Currency'), curSel),
          h('label', { className: 'tz-field' }, h('span', { className: 'tz-label' }, 'Initial Balance'), initBalIn),
          h('label', { className: 'tz-field' }, h('span', { className: 'tz-label' }, 'Current Balance'), curBalIn),
          h('label', { className: 'tz-field' }, h('span', { className: 'tz-label' }, 'Account # (Optional)'), acctNumIn),
          h('label', { className: 'tz-field' }, h('span', { className: 'tz-label' }, 'Prop Firm (Optional)'), propSel),
        ),
        h('div', { className: 'tz-field' }, h('span', { className: 'tz-label' }, 'Accent Color'), swatchRow),
      ),
      footer: [
        h('button', { type: 'button', className: 'tz-btn tz-btn-secondary', onClick: () => modal.close() }, 'Cancel'),
        h(
          'button',
          {
            type: 'button',
            className: 'tz-btn tz-btn-primary',
            onClick: () => {
              const name = nameIn.value.trim();
              if (!name) {
                toast('Account name is required.', 'warning');
                return;
              }
              const payload: TradingAccount = {
                ...(existing ?? {}),
                id: existing?.id ?? `acc-${Date.now()}`,
                name,
                broker: brokerIn.value.trim() || 'Manual Broker',
                type: typeSel.value as AccountType,
                initialBalance: Number(initBalIn.value) || 0,
                balance: Number(curBalIn.value) || 0,
                currency: curSel.value as CurrencyCode,
                archived: existing?.archived ?? false,
                propFirm: (propSel.value || undefined) as PropFirmName | undefined,
                color: pickedColor,
                accountNumber: acctNumIn.value.trim() || undefined,
              };
              if (existing?.lastSyncedAt) {
                payload.lastSyncedAt = existing.lastSyncedAt;
              } else {
                delete payload.lastSyncedAt;
              }
              updateState((s) => {
                if (isEdit) {
                  const idx = s.accounts.findIndex((a) => a.id === existing!.id);
                  if (idx >= 0) s.accounts[idx] = payload;
                } else {
                  s.accounts.push(payload);
                }
              });
              toast(isEdit ? `Updated "${name}"` : `Added account "${name}"`, 'success');
              modal.close();
            },
          },
          isEdit ? 'Save Account' : 'Add Account',
        ),
      ],
    });
  };

  const renderAccountsTab = (): HTMLElement => {
    const state = getState();
    const cur = state.settings.currency;
    const privacy = state.settings.privacyMode || state.settings.defaultViewMode === 'privacy';
    const tradeCounts = new Map<string, number>();
    for (const t of state.trades) {
      tradeCounts.set(t.accountId, (tradeCounts.get(t.accountId) ?? 0) + 1);
    }

    const activeCount = state.accounts.filter((a) => !a.archived).length;
    const totalEquityUsd = state.accounts
      .filter((a) => !a.archived)
      .reduce((s, a) => s + toUsd(a.balance, a.currency), 0);
    const mt5LinkedIds = new Set(getMT5Connections().map((c) => c.accountId));

    return h(
      'div',
      { className: 'flex-col gap-4 min-w-0' },
      h(
        'div',
        {
          className: 'tz-card tz-card-padded',
          style: {
            display: 'flex',
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            width: '100%',
            gap: '12px',
            flexWrap: 'wrap',
          },
        },
        h(
          'div',
          { className: 'flex items-center gap-5 min-w-0', style: { flexWrap: 'wrap' } },
          h('div', { className: 'flex-col shrink-0' }, h('span', { className: 'text-2xs uppercase text-muted font-bold nowrap' }, 'Active Accounts'), h('span', { className: 'text-xl font-bold num nowrap' }, `${activeCount} / ${state.accounts.length}`)),
          h('div', { className: 'flex-col min-w-0' }, h('span', { className: 'text-2xs uppercase text-muted font-bold nowrap' }, 'Combined Balance'), h('span', { className: 'text-xl font-bold num text-profit nowrap' }, formatCurrency(totalEquityUsd, cur, { compact: true, privacy }))),
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'tz-btn tz-btn-primary tz-btn-sm shrink-0',
            style: { whiteSpace: 'nowrap', flexShrink: '0' },
            onClick: () => openAccountModal(),
          },
          icon('plus', 14),
          'Add Account',
        ),
      ),
      h(
        'div',
        { className: 'tz-table-wrap min-w-0' },
        h(
          'table',
          { className: 'tz-table tz-table-compact', style: { width: '100%' } },
          h(
            'thead',
            null,
            h(
              'tr',
              null,
              h('th', { style: { padding: '9px 10px 9px 14px' } }, 'Account'),
              h('th', { style: { padding: '9px 8px' } }, 'Broker'),
              h('th', { style: { padding: '9px 8px' } }, 'Type'),
              h('th', { className: 'text-right', style: { padding: '9px 8px' } }, 'Initial'),
              h('th', { className: 'text-right', style: { padding: '9px 8px' } }, 'Balance'),
              h('th', { className: 'text-right', style: { padding: '9px 8px' } }, 'Trades'),
              h('th', { style: { padding: '9px 8px' } }, 'Status'),
              h('th', { className: 'text-right', style: { padding: '9px 14px 9px 8px', width: '1%' } }, 'Actions'),
            ),
          ),
          h(
            'tbody',
            null,
            ...state.accounts.map((acc) => {
              const linkedCount = tradeCounts.get(acc.id) ?? 0;
              const isMt5Linked = mt5LinkedIds.has(acc.id);
              const deleteBlocked = linkedCount > 0 || isMt5Linked;
              const deleteReason = isMt5Linked
                ? 'Cannot delete: account is linked to an active MT5 bridge connection'
                : linkedCount > 0
                  ? `Cannot delete: ${linkedCount} linked trades exist`
                  : 'Delete unused account';
              return h(
                'tr',
                { style: { opacity: acc.archived ? '0.62' : '1' } },
                h(
                  'td',
                  { style: { padding: '9px 10px 9px 14px', minWidth: '0' } },
                  h(
                    'div',
                    { className: 'flex items-center gap-2 min-w-0' },
                    h('span', { style: { width: '9px', height: '9px', borderRadius: '999px', background: acc.color, flexShrink: '0' } }),
                    h(
                      'div',
                      { className: 'flex-col min-w-0' },
                      h('strong', { className: 'text-xs font-semibold text-primary', style: { lineHeight: '1.25' } }, acc.name),
                      acc.accountNumber ? h('span', { className: 'text-2xs text-muted mono', style: { fontSize: '10px' } }, acc.accountNumber) : null,
                    ),
                  ),
                ),
                h('td', { className: 'text-secondary text-xs', style: { padding: '9px 8px' } }, acc.broker),
                h('td', { style: { padding: '9px 8px' } }, h('span', { className: clsx('tz-badge', acc.type === 'Funded' ? 'tz-badge-win' : acc.type === 'Evaluation' ? 'tz-badge-brand' : 'tz-badge-neutral') }, acc.type)),
                h('td', { className: 'text-right num text-muted nowrap', style: { padding: '9px 8px' } }, formatNativeCurrency(acc.initialBalance, acc.currency, { privacy, compact: true })),
                h('td', { className: 'text-right num font-bold nowrap', style: { padding: '9px 8px' } }, formatNativeCurrency(acc.balance, acc.currency, { privacy })),
                h('td', { className: 'text-right num text-muted', style: { padding: '9px 8px' } }, String(linkedCount)),
                h('td', { style: { padding: '9px 8px' } }, h('span', { className: clsx('tz-badge', acc.archived ? 'tz-badge-neutral' : 'tz-badge-win tz-badge-dot') }, acc.archived ? 'Archived' : 'Active')),
                h(
                  'td',
                  { className: 'text-right nowrap', style: { padding: '9px 14px 9px 8px', width: '1%' } },
                  h(
                    'div',
                    { className: 'inline-flex items-center gap-1', style: { flexWrap: 'nowrap' } },
                    h('button', { type: 'button', className: 'tz-btn tz-btn-ghost tz-btn-sm', style: { padding: '0 7px', height: '26px' }, onClick: () => openAccountModal(acc) }, icon('edit-3', 12), 'Edit'),
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'tz-btn tz-btn-ghost tz-btn-sm',
                        style: { padding: '0 7px', height: '26px' },
                        onClick: () => {
                          updateState((s) => {
                            const target = s.accounts.find((a) => a.id === acc.id);
                            if (target) target.archived = !target.archived;
                          });
                          toast(acc.archived ? `Unarchived ${acc.name}` : `Archived ${acc.name}`, 'info');
                        },
                      },
                      acc.archived ? 'Restore' : 'Archive',
                    ),
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'tz-btn tz-btn-ghost tz-btn-icon tz-btn-sm text-loss',
                        style: { width: '26px', height: '26px', flexShrink: '0' },
                        disabled: deleteBlocked,
                        title: deleteReason,
                        onClick: () => {
                          const confirmModal = mountModal({
                            title: `Delete "${acc.name}"?`,
                            subtitle: 'This permanently removes the account from your workspace.',
                            size: 'sm',
                            body: h('p', { className: 'text-sm text-secondary' }, 'No trades or MT5 bridge connections are linked to this account. Are you sure you want to delete it?'),
                            footer: [
                              h('button', { type: 'button', className: 'tz-btn tz-btn-secondary', onClick: () => confirmModal.close() }, 'Cancel'),
                              h(
                                'button',
                                {
                                  type: 'button',
                                  className: 'tz-btn tz-btn-danger',
                                  onClick: () => {
                                    updateState((s) => {
                                      s.accounts = s.accounts.filter((a) => a.id !== acc.id);
                                      s.filters.accountIds = s.filters.accountIds.filter((id) => id !== acc.id);
                                      if (s.settings.activeAccountId === acc.id) {
                                        s.settings.activeAccountId = undefined;
                                      }
                                    });
                                    toast(`Deleted unused account "${acc.name}"`, 'info');
                                    confirmModal.close();
                                  },
                                },
                                'Delete Account',
                              ),
                            ],
                          });
                        },
                      },
                      icon('trash-2', 13),
                    ),
                  ),
                ),
              );
            }),
          ),
        ),
      ),
    );
  };

  const renderMT5Tab = (): HTMLElement => {
    const state = getState();
    const cur = state.settings.currency;
    const privacy = state.settings.privacyMode || state.settings.defaultViewMode === 'privacy';

    // Trigger one guarded refresh when opening the tab (prevents notify() loop)
    if (Date.now() - lastMt5FetchAt > 5000) {
      lastMt5FetchAt = Date.now();
      void refreshMT5Connections().then(() => {
        if (!disposed && activeTab === 'mt5') renderContent();
      });
    }

    const connections = getMT5Connections();
    const realCount = getRealTradeCount();
    const demoCount = Math.max(0, state.trades.length - realCount);
    const endpointUrl = `${window.location.origin}/api/mt5/sync`;

    const isConnLive = (c: MT5ConnectionSummary) => {
      if (c.liveState === 'connected') return true;
      if (c.lastHeartbeatAt) {
        const ms = new Date(c.lastHeartbeatAt).getTime();
        if (!Number.isNaN(ms) && Date.now() - ms < 5 * 60 * 1000) return true;
      }
      return false;
    };

    const getConnBadge = (c: MT5ConnectionSummary): { label: string; cls: string } => {
      if (c.lastError || c.liveState === 'error') return { label: 'Error', cls: 'tz-badge tz-badge-loss tz-badge-dot' };
      if (isConnLive(c)) return { label: 'Connected', cls: 'tz-badge tz-badge-win tz-badge-dot' };
      if (!c.lastSyncAt && !c.lastHeartbeatAt) return { label: 'Waiting for EA', cls: 'tz-badge tz-badge-warn tz-badge-dot' };
      return { label: 'Idle', cls: 'tz-badge tz-badge-neutral tz-badge-dot' };
    };

    const connectedCount = connections.filter(isConnLive).length;
    const overallStatus =
      connections.length === 0
        ? { label: 'Offline', cls: 'text-muted' }
        : connectedCount > 0
          ? { label: 'Connected', cls: 'text-profit' }
          : connections.some((c) => !c.lastSyncAt)
            ? { label: 'Waiting for EA', cls: 'text-warn' }
            : { label: 'Idle', cls: 'text-secondary' };

    const openRotateKeyModal = async (conn: MT5ConnectionSummary) => {
      try {
        const res = await fetch(`/api/mt5/connections/${encodeURIComponent(conn.id)}/rotate-key`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
        });
        if (!res.ok) {
          toast('Failed to rotate sync key.', 'error');
          return;
        }
        const data = (await res.json()) as { apiKey?: string; connection?: MT5ConnectionSummary };
        const newKey = data.apiKey ?? '';
        lastMt5FetchAt = Date.now();
        await refreshMT5Connections();
        if (!disposed && activeTab === 'mt5') renderContent();

        const modal = mountModal({
          title: 'New MT5 Sync Key Generated',
          subtitle: `${conn.name} — old key has been invalidated immediately.`,
          size: 'md',
          body: h(
            'div',
            { className: 'flex-col gap-3' },
            h(
              'div',
              { className: 'tz-alert tz-alert-warn text-xs' },
              'Copy this key now and update InpApiKey in TradeZellaBridge.mq5 (or --key in mt5_local_sync.py). For security, this plaintext key will not be shown again.',
            ),
            h(
              'div',
              { className: 'flex items-center gap-2' },
              h('input', { type: 'text', className: 'tz-input mono flex-1', readOnly: true, value: newKey }),
              h(
                'button',
                {
                  type: 'button',
                  className: 'tz-btn tz-btn-primary tz-btn-sm',
                  onClick: async () => {
                    await copyToClipboard(newKey);
                    toast('New Sync Key copied to clipboard!', 'success');
                  },
                },
                icon('copy', 13),
                'Copy Key',
              ),
            ),
          ),
          footer: [
            h('button', { type: 'button', className: 'tz-btn tz-btn-secondary', onClick: () => modal.close() }, 'Done'),
          ],
        });
      } catch {
        toast('Network error while rotating key.', 'error');
      }
    };

    const openVerifyCurlModal = (conn: MT5ConnectionSummary) => {
      const testPayload = JSON.stringify({
        source: 'test',
        isFinalBatch: true,
        account: {
          login: String(conn.login || '123456'),
          currency: String(conn.currency || 'USD'),
          balance: Number(conn.balance) || 0,
          equity: Number(conn.equity) || 0,
        },
        positions: [],
        deals: [],
      });
      const curlCmd = [
        `curl -X POST '${escapePosixSingleQuote(endpointUrl)}' \\`,
        `  -H 'Content-Type: application/json' \\`,
        `  -H 'X-MT5-Key: <YOUR_SYNC_KEY>' \\`,
        `  -d '${escapePosixSingleQuote(testPayload)}'`,
      ].join('\n');

      const modal = mountModal({
        title: 'Verify MT5 Sync Endpoint',
        subtitle: `${conn.name} (key ${conn.apiKeyPreview || 'tz_mt5_...'})`,
        size: 'md',
        body: h(
          'div',
          { className: 'flex-col gap-3' },
          h(
            'p',
            { className: 'text-xs text-secondary' },
            'For security, TradeZella stores only a SHA-256 hash of your sync key. Replace <YOUR_SYNC_KEY> with your saved key to test live ingestion and heartbeat updates:',
          ),
          h(
            'pre',
            {
              className: 'mono text-xs',
              style: {
                margin: '0',
                padding: '12px',
                borderRadius: 'var(--radius-md)',
                background: 'var(--bg-subtle)',
                border: '1px solid var(--border)',
                overflowX: 'auto',
                lineHeight: '1.5',
              },
            },
            curlCmd,
          ),
        ),
        footer: [
          h('button', { type: 'button', className: 'tz-btn tz-btn-secondary', onClick: () => modal.close() }, 'Close'),
          h(
            'button',
            {
              type: 'button',
              className: 'tz-btn tz-btn-primary',
              onClick: async () => {
                await copyToClipboard(curlCmd);
                toast('cURL verification command copied!', 'success');
              },
            },
            icon('copy', 13),
            'Copy cURL',
          ),
        ],
      });
    };

    const openDisconnectModal = (conn: MT5ConnectionSummary) => {
      const removeTradesChk = h('input', { type: 'checkbox', className: 'tz-checkbox' }) as HTMLInputElement;
      const modal = mountModal({
        title: `Disconnect ${conn.name}?`,
        subtitle: `Revokes sync key ${conn.apiKeyPreview || ''} immediately.`,
        size: 'sm',
        body: h(
          'div',
          { className: 'flex-col gap-3' },
          h('p', { className: 'text-sm text-secondary' }, 'Your MT5 terminal will no longer be able to push deals using this connection key.'),
          h(
            'label',
            { className: 'inline-flex items-center gap-2 text-xs text-primary', style: { cursor: 'pointer' } },
            removeTradesChk,
            'Also remove synced trades linked to this account',
          ),
        ),
        footer: [
          h('button', { type: 'button', className: 'tz-btn tz-btn-secondary', onClick: () => modal.close() }, 'Cancel'),
          h(
            'button',
            {
              type: 'button',
              className: 'tz-btn tz-btn-danger',
              onClick: async () => {
                const removeTrades = removeTradesChk.checked;
                try {
                  const res = await fetch(
                    `/api/mt5/connections/${encodeURIComponent(conn.id)}${removeTrades ? '?removeTrades=true' : ''}`,
                    { method: 'DELETE' },
                  );
                  if (!res.ok) {
                    toast('Could not disconnect MT5 bridge.', 'error');
                    return;
                  }
                  if (removeTrades) {
                    await reloadStateFromServer();
                  }
                  lastMt5FetchAt = Date.now();
                  await refreshMT5Connections();
                  if (!disposed && activeTab === 'mt5') renderContent();
                  toast(`Disconnected "${conn.name}"${removeTrades ? ' and removed linked trades' : ''}.`, 'info');
                  modal.close();
                } catch {
                  toast('Network error while disconnecting.', 'error');
                }
              },
            },
            'Disconnect Bridge',
          ),
        ],
      });
    };

    return h(
      'div',
      { className: 'flex-col gap-4 min-w-0' },
      // Summary Bar
      h(
        'div',
        {
          className: 'tz-card tz-card-padded',
          style: {
            display: 'flex',
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            width: '100%',
            gap: '12px',
            flexWrap: 'wrap',
          },
        },
        h(
          'div',
          { className: 'flex items-center gap-5 flex-wrap min-w-0' },
          h(
            'div',
            { className: 'flex-col shrink-0' },
            h('span', { className: 'text-2xs uppercase text-muted font-bold nowrap' }, 'Connected Bridges'),
            h('span', { className: 'text-xl font-bold num nowrap' }, `${connectedCount} / ${connections.length}`),
          ),
          h(
            'div',
            { className: 'flex-col shrink-0' },
            h('span', { className: 'text-2xs uppercase text-muted font-bold nowrap' }, 'Real MT5 Trades'),
            h('span', { className: 'text-xl font-bold num text-profit nowrap' }, String(realCount)),
          ),
          h(
            'div',
            { className: 'flex-col shrink-0' },
            h('span', { className: 'text-2xs uppercase text-muted font-bold nowrap' }, 'Live Status'),
            h('span', { className: clsx('text-lg font-bold nowrap', overallStatus.cls) }, overallStatus.label),
          ),
        ),
        h(
          'div',
          { className: 'flex items-center gap-2 shrink-0' },
          h(
            'button',
            {
              type: 'button',
              className: 'tz-btn tz-btn-secondary tz-btn-sm',
              onClick: async () => {
                lastMt5FetchAt = Date.now();
                await refreshMT5Connections();
                if (!disposed && activeTab === 'mt5') renderContent();
                toast('Refreshed MT5 bridge statuses.', 'info');
              },
            },
            icon('refresh-cw', 13),
            'Refresh',
          ),
          h(
            'button',
            {
              type: 'button',
              className: 'tz-btn tz-btn-primary tz-btn-sm',
              style: { whiteSpace: 'nowrap', flexShrink: '0' },
              onClick: () => openImportModal('mt5'),
            },
            icon('plus', 14),
            'Connect Real MT5 Account',
          ),
        ),
      ),

      // Connection Cards
      connections.length === 0
        ? h(
            'div',
            { className: 'tz-card' },
            h(
              'div',
              { className: 'tz-empty' },
              h('div', { className: 'tz-empty-icon' }, icon('activity', 22)),
              h('div', { className: 'tz-empty-title' }, 'No live MT5 bridges configured yet'),
              h('div', { className: 'tz-empty-desc' }, 'Connect your real MetaTrader 5 terminal via our zero-DLL Expert Advisor, Windows Python bridge, or upload a real MT5 HTML/CSV History Report.'),
              h(
                'button',
                { type: 'button', className: 'tz-btn tz-btn-primary tz-btn-sm', onClick: () => openImportModal('mt5') },
                icon('plus', 13),
                'Connect Real MT5 Account',
              ),
            ),
          )
        : h(
            'div',
            { className: 'flex-col gap-3' },
            ...connections.map((conn) => {
              const badge = getConnBadge(conn);
              const accCur = (conn.currency && conn.currency in CURRENCY_META ? conn.currency : cur) as CurrencyCode;
              return h(
                'article',
                {
                  className: 'tz-card tz-card-padded flex-col gap-3',
                  style: { borderLeft: `3px solid ${badge.label === 'Connected' ? 'var(--profit)' : badge.label === 'Error' ? 'var(--loss)' : 'var(--brand)'}` },
                },
                // Header
                h(
                  'div',
                  { className: 'flex items-start justify-between gap-2 flex-wrap' },
                  h(
                    'div',
                    { className: 'flex-col gap-1 min-w-0' },
                    h(
                      'div',
                      { className: 'flex items-center gap-2 flex-wrap' },
                      h('strong', { className: 'text-md text-primary' }, conn.name),
                      h('span', { className: badge.cls }, badge.label),
                      conn.tradeMode ? h('span', { className: clsx('tz-badge', String(conn.tradeMode).toLowerCase().includes('real') ? 'tz-badge-win' : 'tz-badge-info') }, String(conn.tradeMode).toUpperCase()) : null,
                      conn.leverage ? h('span', { className: 'tz-pill-asset num' }, `1:${conn.leverage}`) : null,
                    ),
                    h(
                      'div',
                      { className: 'flex items-center gap-2 text-xs text-muted flex-wrap' },
                      h('span', null, conn.broker || 'MetaTrader 5'),
                      conn.server ? h('span', { className: 'mono' }, `· ${conn.server}`) : null,
                      conn.login ? h('span', { className: 'mono' }, `· Login #${conn.login}`) : null,
                    ),
                  ),
                  h(
                    'div',
                    { className: 'flex items-center gap-2 shrink-0' },
                    h('span', { className: 'tz-badge tz-badge-neutral mono', title: 'Masked Sync API Key' }, conn.apiKeyPreview || 'tz_mt5_••••'),
                    conn.source ? h('span', { className: 'tz-pill-asset uppercase' }, conn.source) : null,
                  ),
                ),

                conn.lastError
                  ? h('div', { className: 'tz-alert tz-alert-danger text-xs' }, `Last sync error: ${conn.lastError}`)
                  : null,

                // Metrics strip
                h(
                  'div',
                  { className: 'grid grid-cols-4 gap-2' },
                  h(
                    'div',
                    { style: { padding: '8px 10px', borderRadius: 'var(--radius-md)', background: 'var(--bg-subtle)' } },
                    h('div', { className: 'text-2xs uppercase text-muted font-bold' }, 'Balance'),
                    h('div', { className: 'text-sm font-bold num text-primary' }, formatNativeCurrency(conn.balance || 0, accCur, { privacy })),
                  ),
                  h(
                    'div',
                    { style: { padding: '8px 10px', borderRadius: 'var(--radius-md)', background: 'var(--bg-subtle)' } },
                    h('div', { className: 'text-2xs uppercase text-muted font-bold' }, 'Equity'),
                    h('div', { className: 'text-sm font-bold num text-primary' }, formatNativeCurrency(conn.equity || 0, accCur, { privacy })),
                  ),
                  h(
                    'div',
                    { style: { padding: '8px 10px', borderRadius: 'var(--radius-md)', background: 'var(--bg-subtle)' } },
                    h('div', { className: 'text-2xs uppercase text-muted font-bold' }, 'Trades / Open'),
                    h('div', { className: 'text-sm font-bold num text-primary' }, `${conn.syncedTrades} / ${conn.openPositions}`),
                  ),
                  h(
                    'div',
                    { style: { padding: '8px 10px', borderRadius: 'var(--radius-md)', background: 'var(--bg-subtle)' } },
                    h('div', { className: 'text-2xs uppercase text-muted font-bold' }, 'Last Sync / Beat'),
                    h(
                      'div',
                      {
                        className: 'text-xs font-semibold num text-secondary',
                        title: conn.lastSyncAt ? formatDateTime(conn.lastSyncAt) : 'Not yet synced',
                      },
                      `${formatRelative(conn.lastSyncAt)} · ${formatRelative(conn.lastHeartbeatAt)}`,
                    ),
                  ),
                ),

                // Actions row
                h(
                  'div',
                  { className: 'flex items-center justify-between gap-2 flex-wrap', style: { paddingTop: '6px', borderTop: '1px solid var(--border-subtle)' } },
                  h(
                    'div',
                    { className: 'flex items-center gap-2 flex-wrap' },
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'tz-btn tz-btn-secondary tz-btn-sm',
                        onClick: async () => {
                          await copyToClipboard(endpointUrl);
                          toast('MT5 sync endpoint URL copied!', 'success');
                        },
                      },
                      icon('copy', 12),
                      'Copy Endpoint URL',
                    ),
                    h(
                      'button',
                      { type: 'button', className: 'tz-btn tz-btn-secondary tz-btn-sm', onClick: () => void openRotateKeyModal(conn) },
                      icon('refresh-cw', 12),
                      'Rotate Key',
                    ),
                    h(
                      'button',
                      { type: 'button', className: 'tz-btn tz-btn-secondary tz-btn-sm', onClick: () => openImportModal('mt5') },
                      icon('upload', 12),
                      'Upload Report',
                    ),
                    h(
                      'button',
                      { type: 'button', className: 'tz-btn tz-btn-ghost tz-btn-sm', onClick: () => openVerifyCurlModal(conn) },
                      icon('link', 12),
                      'Test Sync (cURL)',
                    ),
                  ),
                  h(
                    'button',
                    { type: 'button', className: 'tz-btn tz-btn-danger tz-btn-sm', onClick: () => openDisconnectModal(conn) },
                    icon('trash-2', 12),
                    'Disconnect',
                  ),
                ),
              );
            }),
          ),

      // Downloads Card
      h(
        'div',
        { className: 'tz-card' },
        h(
          'div',
          { className: 'tz-card-header flex-wrap' },
          h(
            'div',
            { className: 'flex-col' },
            h('span', { className: 'tz-card-title' }, icon('download', 16), 'Bridge Downloads & Setup Guide'),
            h('span', { className: 'tz-card-subtitle' }, 'Zero DLLs · No broker or investor password ever shared with TradeZella.'),
          ),
        ),
        h(
          'div',
          { className: 'tz-card-body flex-col gap-2' },
          ...(
            [
              { file: 'TradeZellaBridge.mq5', label: 'TradeZellaBridge.mq5 (MQL5 Expert Advisor)', desc: 'Attach to any MT5 chart for real-time deal push, SL/TP capture & 15s heartbeat.' },
              { file: 'mt5_local_sync.py', label: 'mt5_local_sync.py (Windows Python Bridge)', desc: 'Runs alongside MT5 terminal using official MetaTrader5 package + stdlib only.' },
              { file: 'README.md', label: 'MT5 Integration README.md', desc: 'Step-by-step Allow WebRequest setup, report upload tips & troubleshooting.' },
            ] as const
          ).map((item) =>
            h(
              'div',
              {
                className: 'flex items-center justify-between gap-3 flex-wrap',
                style: { padding: '10px 12px', borderRadius: 'var(--radius-md)', background: 'var(--bg-subtle)' },
              },
              h('div', { className: 'flex-col min-w-0 flex-1' }, h('strong', { className: 'text-sm text-primary mono' }, item.label), h('span', { className: 'text-xs text-muted' }, item.desc)),
              h(
                'a',
                {
                  href: `/api/mt5/downloads/${item.file}`,
                  download: item.file,
                  className: 'tz-btn tz-btn-secondary tz-btn-sm shrink-0',
                },
                icon('download', 12),
                'Download',
              ),
            ),
          ),
        ),
      ),

      // Data Mode Card
      h(
        'div',
        { className: 'tz-card', style: { borderColor: demoCount > 0 ? 'var(--warning-border)' : 'var(--profit-border)' } },
        h(
          'div',
          { className: 'tz-card-header' },
          h('span', { className: 'tz-card-title' }, icon('shield-check', 16), 'Live Data Mode'),
          h('span', { className: clsx('tz-badge num', realCount > 0 && demoCount === 0 ? 'tz-badge-win' : 'tz-badge-warn') }, demoCount === 0 ? 'Real MT5 Only' : `${demoCount} Demo · ${realCount} Real`),
        ),
        h(
          'div',
          { className: 'tz-card-body flex items-center justify-between gap-3 flex-wrap' },
          h(
            'div',
            { className: 'flex-col flex-1 min-w-0' },
            h('strong', { className: 'text-sm text-primary' }, 'Switch to Real MT5 Only (Clear Demo Data)'),
            h('span', { className: 'text-xs text-muted' }, `Removes ${demoCount} sample demo trade(s) while keeping all ${realCount} real MT5 trade(s) and connections. Reversible anytime via "Reset Demo Data" in Data & Backup.`),
          ),
          h(
            'button',
            {
              type: 'button',
              className: 'tz-btn tz-btn-primary tz-btn-sm shrink-0',
              disabled: demoCount === 0,
              onClick: () => {
                const modal = mountModal({
                  title: 'Switch to Real MT5 Only?',
                  subtitle: 'Clears sample demo trades while preserving your real MT5 history.',
                  size: 'sm',
                  body: h(
                    'p',
                    { className: 'text-sm text-secondary' },
                    `This will remove ${demoCount} demo trade(s) and non-real sample accounts, keeping all ${realCount} real MT5 trade(s), MT5 bridge connections, and settings. You can restore sample data anytime from Data & Backup → Reset Demo Data.`,
                  ),
                  footer: [
                    h('button', { type: 'button', className: 'tz-btn tz-btn-secondary', onClick: () => modal.close() }, 'Cancel'),
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'tz-btn tz-btn-primary',
                        onClick: async () => {
                          const ok = await clearDemoKeepReal();
                          if (ok) {
                            toast('Switched to Real MT5 Only — demo data cleared!', 'success');
                          } else {
                            toast('Failed to clear demo data on server.', 'error');
                          }
                          modal.close();
                        },
                      },
                      'Clear Demo & Keep Real',
                    ),
                  ],
                });
              },
            },
            icon('shield-check', 13),
            demoCount === 0 ? 'Real Only Active' : 'Switch to Real MT5 Only',
          ),
        ),
      ),
    );
  };

  const renderRulesTab = (): HTMLElement => {
    const state = getState();
    const st = state.settings;
    const metrics = computeDashboardMetrics(getFilteredTrades(false), 100000);
    const affectedCount = state.trades.filter(
      (t) => t.status !== 'Open' && Math.abs(t.netPnl) <= st.breakevenThreshold,
    ).length;

    const commIn = h('input', {
      type: 'number',
      min: '0',
      step: '0.1',
      className: 'tz-input num',
      value: String(st.commissionPerContract),
    }) as HTMLInputElement;

    const beIn = h('input', {
      type: 'number',
      min: '0',
      step: '1',
      className: 'tz-input num',
      value: String(st.breakevenThreshold),
    }) as HTMLInputElement;

    const viewSel = h(
      'select',
      { className: 'tz-select' },
      ...VIEW_MODES.map((vm) => h('option', { value: vm.value, selected: st.defaultViewMode === vm.value }, vm.label)),
    ) as HTMLSelectElement;

    const profNameIn = h('input', { type: 'text', className: 'tz-input', value: state.userProfile.name }) as HTMLInputElement;
    const profHandleIn = h('input', { type: 'text', className: 'tz-input', value: state.userProfile.handle }) as HTMLInputElement;

    return h(
      'div',
      { className: 'flex-col gap-4' },
      // Commissions & Breakeven Rules
      h(
        'div',
        { className: 'tz-card' },
        h('div', { className: 'tz-card-header' }, h('span', { className: 'tz-card-title' }, icon('sliders', 16), 'Commissions & Breakeven Classification')),
        h(
          'div',
          { className: 'tz-card-body flex-col gap-4' },
          h(
            'div',
            { className: 'grid grid-cols-2 gap-4' },
            h(
              'label',
              { className: 'tz-field' },
              h('span', { className: 'tz-label' }, 'Default Commission / Contract or Share ($)'),
              commIn,
              h('span', { className: 'tz-helper' }, 'Pre-fills manual entries and CSV imports.'),
            ),
            h(
              'label',
              { className: 'tz-field' },
              h('span', { className: 'tz-label' }, 'Breakeven Threshold ($ abs)'),
              beIn,
              h('span', { className: 'tz-helper' }, `Closed trades between -$${st.breakevenThreshold} and +$${st.breakevenThreshold} classify as BE (${affectedCount} matching trades).`),
            ),
          ),
          h(
            'div',
            { className: 'flex items-center gap-3 flex-wrap' },
            h(
              'button',
              {
                type: 'button',
                className: 'tz-btn tz-btn-primary tz-btn-sm',
                onClick: () => {
                  const comm = Math.max(0, Number(commIn.value) || 0);
                  const be = Math.max(0, Number(beIn.value) || 0);
                  updateState((s) => {
                    s.settings.commissionPerContract = comm;
                    s.settings.breakevenThreshold = be;
                    s.userProfile.name = profNameIn.value.trim() || s.userProfile.name;
                    s.userProfile.handle = profHandleIn.value.trim() || s.userProfile.handle;
                  });
                  setViewMode(viewSel.value as DashboardViewMode);
                  toast('Trade settings saved!', 'success');
                },
              },
              icon('save', 13),
              'Save Rules',
            ),
            h(
              'button',
              {
                type: 'button',
                className: 'tz-btn tz-btn-secondary tz-btn-sm',
                onClick: () => {
                  const threshold = Math.max(0, Number(beIn.value) || 0);
                  let changed = 0;
                  updateState((s) => {
                    s.settings.breakevenThreshold = threshold;
                    for (const t of s.trades) {
                      if (t.status === 'Open') continue;
                      const nextStatus =
                        Math.abs(t.netPnl) <= threshold
                          ? 'Breakeven'
                          : t.netPnl > threshold
                            ? 'Win'
                            : 'Loss';
                      if (t.status !== nextStatus) {
                        t.status = nextStatus;
                        changed += 1;
                      }
                    }
                  });
                  toast(`Applied ±$${threshold} breakeven classification — ${changed} trade(s) updated.`, 'success');
                },
              },
              icon('refresh-cw', 13),
              'Apply Breakeven Classification',
            ),
          ),
        ),
      ),

      // Default View Mode & Currency Conversion Preview
      h(
        'div',
        { className: 'tz-card' },
        h('div', { className: 'tz-card-header' }, h('span', { className: 'tz-card-title' }, icon('globe', 16), 'Display Currency & Default View Mode')),
        h(
          'div',
          { className: 'tz-card-body flex-col gap-4' },
          h(
            'div',
            { className: 'grid grid-cols-2 gap-4' },
            h('label', { className: 'tz-field' }, h('span', { className: 'tz-label' }, 'Default Dashboard View Mode'), viewSel),
            h(
              'div',
              { className: 'tz-field' },
              h('span', { className: 'tz-label' }, 'Active Display Currency'),
              h(
                'div',
                { className: 'flex items-center gap-2 flex-wrap' },
                ...CURRENCIES.map((code) =>
                  h(
                    'button',
                    {
                      type: 'button',
                      className: clsx('tz-chip', st.currency === code && 'tz-chip-active'),
                      onClick: () => {
                        updateState((s) => {
                          s.settings.currency = code;
                        });
                        toast(`Switched display currency to ${code} (${CURRENCY_META[code].symbol})`, 'success');
                      },
                    },
                    `${CURRENCY_META[code].symbol} ${code}`,
                  ),
                ),
              ),
            ),
          ),
          // Live Conversion Preview Cards
          h(
            'div',
            { className: 'grid grid-cols-4 gap-2' },
            ...CURRENCIES.map((code) =>
              h(
                'div',
                {
                  style: {
                    padding: '10px 12px',
                    borderRadius: 'var(--radius-md)',
                    background: st.currency === code ? 'var(--brand-soft)' : 'var(--bg-subtle)',
                    border: `1px solid ${st.currency === code ? 'var(--brand-border)' : 'var(--border-subtle)'}`,
                  },
                },
                h('div', { className: 'text-2xs font-bold text-muted uppercase' }, `${code} · $1,000 =`),
                h('div', { className: 'text-md font-bold num text-primary', style: { marginTop: '2px' } }, formatCurrency(1000, code)),
                h('div', { className: 'text-2xs text-secondary num', style: { marginTop: '2px' } }, `Net P&L: ${formatCurrency(metrics.netPnl, code, { compact: true, signed: true })}`),
              ),
            ),
          ),
        ),
      ),

      // Trader Profile quick edit
      h(
        'div',
        { className: 'tz-card' },
        h('div', { className: 'tz-card-header' }, h('span', { className: 'tz-card-title' }, icon('user', 16), 'Trader Profile')),
        h(
          'div',
          { className: 'tz-card-body grid grid-cols-2 gap-4' },
          h('label', { className: 'tz-field' }, h('span', { className: 'tz-label' }, 'Display Name'), profNameIn),
          h('label', { className: 'tz-field' }, h('span', { className: 'tz-label' }, 'Handle'), profHandleIn),
        ),
      ),
    );
  };

  const renderTagsTab = (): HTMLElement => {
    const categories = getState().customTagCategories;
    let newCatColor = '#5B4AF6';

    const newCatNameIn = h('input', { type: 'text', className: 'tz-input tz-input-sm', placeholder: 'Category name (e.g. Sleep Quality)' }) as HTMLInputElement;
    const newMistakeIn = h('input', { type: 'text', className: 'tz-input tz-input-sm', placeholder: 'Add mistake tag (e.g. Late Entry)…' }) as HTMLInputElement;

    return h(
      'div',
      { className: 'flex-col gap-4' },
      // Add new custom category
      h(
        'div',
        { className: 'tz-card tz-card-padded flex-col gap-3' },
        h('h3', { className: 'text-sm font-bold' }, 'Create Custom Tag Category'),
        h(
          'form',
          {
            className: 'flex items-center gap-2 flex-wrap',
            onSubmit: (e: Event) => {
              e.preventDefault();
              const name = newCatNameIn.value.trim();
              if (!name) return;
              const exists = getState().customTagCategories.some(
                (c) => c.name.trim().toLowerCase() === name.toLowerCase(),
              );
              if (exists) {
                toast(`Category "${name}" already exists.`, 'warning');
                return;
              }
              updateState((s) => {
                s.customTagCategories.push({
                  id: `cat-${Date.now()}`,
                  name,
                  color: safeHexColor(newCatColor),
                  values: [],
                });
              });
              newCatNameIn.value = '';
              toast(`Added category "${name}"`, 'success');
              renderContent();
            },
          },
          h('div', { className: 'flex-1', style: { minWidth: '200px' } }, newCatNameIn),
          h(
            'div',
            { className: 'flex items-center gap-1' },
            ...COLOR_SWATCHES.slice(0, 5).map((hex) =>
              h('button', {
                type: 'button',
                style: { width: '20px', height: '20px', borderRadius: '999px', background: hex, border: '2px solid transparent' },
                onClick: (ev: Event) => {
                  newCatColor = hex;
                  const row = (ev.currentTarget as HTMLElement).parentElement!;
                  Array.from(row.children).forEach((ch) => ((ch as HTMLElement).style.borderColor = 'transparent'));
                  (ev.currentTarget as HTMLElement).style.borderColor = 'var(--text-primary)';
                },
              }),
            ),
          ),
          h('button', { type: 'submit', className: 'tz-btn tz-btn-primary tz-btn-sm' }, icon('plus', 13), 'Add Category'),
        ),
      ),

      // Existing Custom Tag Categories
      h(
        'div',
        { className: 'grid gap-4', style: { gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))' } },
        ...categories.map((cat) => {
          const validColor = safeHexColor(cat.color);
          const tagInput = h('input', {
            type: 'text',
            className: 'tz-input tz-input-sm flex-1',
            placeholder: `Add tag to ${cat.name}…`,
          }) as HTMLInputElement;

          return h(
            'div',
            { className: 'tz-card tz-card-padded flex-col gap-3' },
            h(
              'div',
              { className: 'flex items-center justify-between gap-2' },
              h(
                'div',
                { className: 'flex items-center gap-2' },
                h('span', { style: { width: '10px', height: '10px', borderRadius: '999px', background: validColor } }),
                h('strong', { className: 'text-sm text-primary' }, cat.name),
                h('span', { className: 'tz-badge tz-badge-neutral num' }, String(cat.values.length)),
              ),
              h(
                'button',
                {
                  type: 'button',
                  className: 'tz-btn tz-btn-ghost tz-btn-icon tz-btn-sm text-loss',
                  title: `Delete category ${cat.name}`,
                  onClick: () => {
                    updateState((s) => {
                      s.customTagCategories = s.customTagCategories.filter((c) => c.id !== cat.id);
                    });
                    toast(`Deleted category "${cat.name}"`, 'info');
                  },
                },
                icon('trash-2', 13),
              ),
            ),
            h(
              'div',
              { className: 'flex items-center gap-2 flex-wrap' },
              cat.values.length === 0
                ? h('span', { className: 'text-xs text-subtle' }, 'No tags yet.')
                : cat.values.map((val) =>
                    h(
                      'span',
                      { className: 'tz-chip tz-chip-removable', style: { height: '26px', borderColor: `color-mix(in srgb, ${validColor} 40%, var(--border))` } },
                      val,
                      h(
                        'button',
                        {
                          type: 'button',
                          'aria-label': `Remove ${val}`,
                          onClick: () => {
                            updateState((s) => {
                              const target = s.customTagCategories.find((c) => c.id === cat.id);
                              if (target) target.values = target.values.filter((v) => v !== val);
                            });
                          },
                        },
                        '×',
                      ),
                    ),
                  ),
            ),
            h(
              'form',
              {
                className: 'flex items-center gap-2',
                style: { marginTop: 'auto' },
                onSubmit: (e: Event) => {
                  e.preventDefault();
                  const v = tagInput.value.trim();
                  if (!v) return;
                  const exists = cat.values.some((t) => t.trim().toLowerCase() === v.toLowerCase());
                  if (exists) {
                    toast(`Tag "${v}" already exists in "${cat.name}".`, 'warning');
                    tagInput.value = '';
                    return;
                  }
                  updateState((s) => {
                    const target = s.customTagCategories.find((c) => c.id === cat.id);
                    if (target && !target.values.some((t) => t.trim().toLowerCase() === v.toLowerCase())) {
                      target.values.push(v);
                    }
                  });
                  tagInput.value = '';
                  renderContent();
                },
              },
              tagInput,
              h('button', { type: 'submit', className: 'tz-btn tz-btn-secondary tz-btn-sm' }, 'Add'),
            ),
          );
        }),
      ),

      // Mistakes List Manager
      h(
        'div',
        { className: 'tz-card tz-card-padded flex-col gap-3' },
        h(
          'div',
          { className: 'flex items-center justify-between gap-2' },
          h('span', { className: 'tz-card-title' }, icon('alert-triangle', 16), 'Mistakes Taxonomy Manager'),
          h('span', { className: 'tz-badge tz-badge-loss num' }, `${mistakes.length} tags`),
        ),
        h(
          'div',
          { className: 'flex items-center gap-2 flex-wrap' },
          mistakes.length === 0
            ? h('span', { className: 'text-xs text-subtle' }, 'No mistake tags configured.')
            : mistakes.map((mk) =>
                h(
                  'span',
                  { className: 'tz-chip tz-chip-removable', style: { background: 'var(--loss-bg)', borderColor: 'var(--loss-border)', color: 'var(--loss-strong)' } },
                  mk,
                  h(
                    'button',
                    {
                      type: 'button',
                      'aria-label': `Remove mistake ${mk}`,
                      onClick: () => {
                        mistakes = mistakes.filter((m) => m !== mk);
                        saveMistakes(mistakes);
                        renderContent();
                      },
                    },
                    '×',
                  ),
                ),
              ),
        ),
        h(
          'form',
          {
            className: 'flex items-center gap-2',
            onSubmit: (e: Event) => {
              e.preventDefault();
              const val = newMistakeIn.value.trim();
              if (!val) return;
              if (mistakes.some((m) => m.trim().toLowerCase() === val.toLowerCase())) {
                toast(`Mistake tag "${val}" already exists.`, 'warning');
                newMistakeIn.value = '';
                return;
              }
              mistakes = [...mistakes, val];
              saveMistakes(mistakes);
              newMistakeIn.value = '';
              toast(`Added mistake tag "${val}"`, 'success');
              renderContent();
            },
          },
          h('div', { className: 'flex-1', style: { maxWidth: '340px' } }, newMistakeIn),
          h('button', { type: 'submit', className: 'tz-btn tz-btn-secondary tz-btn-sm' }, icon('plus', 13), 'Add Mistake'),
        ),
      ),
    );
  };

  const renderAppearanceTab = (): HTMLElement => {
    const st = getState().settings;
    const rawOrder = st.sidebarOrder?.length ? st.sidebarOrder : DEFAULT_SIDEBAR_ORDER;

    const sectionOrders = SIDEBAR_SECTIONS.map((sec) => {
      const rank = (k: string) => {
        const idx = rawOrder.indexOf(k);
        return idx >= 0 ? idx : 999;
      };
      return {
        title: sec.title,
        keys: [...sec.keys].sort((a, b) => rank(a) - rank(b)),
      };
    });

    const moveItemInSection = (sectionIdx: number, itemIdx: number, delta: -1 | 1) => {
      const nextSections = sectionOrders.map((sec) => ({ ...sec, keys: [...sec.keys] }));
      const targetSec = nextSections[sectionIdx];
      const swapIdx = itemIdx + delta;
      if (!targetSec || swapIdx < 0 || swapIdx >= targetSec.keys.length) return;
      [targetSec.keys[itemIdx], targetSec.keys[swapIdx]] = [targetSec.keys[swapIdx], targetSec.keys[itemIdx]];
      const merged = nextSections.flatMap((sec) => sec.keys);
      updateState((s) => {
        s.settings.sidebarOrder = merged;
      });
    };

    const themeCard = (mode: 'light' | 'dark', title: string, desc: string, bg: string, card: string, border: string) =>
      h(
        'button',
        {
          type: 'button',
          className: 'tz-card tz-card-padded',
          style: {
            textAlign: 'left',
            cursor: 'pointer',
            borderColor: st.theme === mode ? 'var(--brand)' : 'var(--border)',
            boxShadow: st.theme === mode ? 'var(--shadow-focus)' : 'var(--shadow-xs)',
            gap: '10px',
          },
          onClick: () => {
            updateState((s) => {
              s.settings.theme = mode;
            });
            document.documentElement.dataset.theme = mode;
            toast(`Switched to ${title}`, 'success');
          },
        },
        h(
          'div',
          {
            style: {
              height: '72px',
              borderRadius: 'var(--radius-md)',
              background: bg,
              border: `1px solid ${border}`,
              display: 'flex',
              overflow: 'hidden',
            },
          },
          h('div', { style: { width: '16px', background: '#10121A' } }),
          h(
            'div',
            { style: { flex: '1', padding: '8px', display: 'flex', flexDirection: 'column', gap: '6px' } },
            h('div', { style: { height: '10px', width: '55%', borderRadius: '4px', background: '#5B4AF6' } }),
            h(
              'div',
              { style: { display: 'flex', gap: '6px', flex: '1' } },
              h('div', { style: { flex: '1', borderRadius: '4px', background: card, border: `1px solid ${border}` } }),
              h('div', { style: { flex: '1', borderRadius: '4px', background: card, border: `1px solid ${border}` } }),
            ),
          ),
        ),
        h(
          'div',
          { className: 'flex items-center justify-between w-full' },
          h('strong', { className: 'text-sm text-primary' }, title),
          st.theme === mode ? h('span', { className: 'tz-badge tz-badge-brand' }, 'Active') : null,
        ),
        h('span', { className: 'text-xs text-muted' }, desc),
      );

    return h(
      'div',
      { className: 'flex-col gap-4' },
      // Theme cards
      h(
        'div',
        { className: 'tz-card' },
        h('div', { className: 'tz-card-header' }, h('span', { className: 'tz-card-title' }, icon('sun', 16), 'Interface Theme')),
        h(
          'div',
          { className: 'tz-card-body flex-col gap-4' },
          h(
            'div',
            { className: 'grid grid-cols-2 gap-4' },
            themeCard('light', 'Light Mode', 'Crisp institutional light canvas with dark indigo rail.', '#F6F7FB', '#FFFFFF', '#E5E7EB'),
            themeCard('dark', 'Dark Mode', 'Refined low-glare deep slate canvas for late sessions.', '#0D1017', '#151923', '#262C3D'),
          ),
          h(
            'label',
            { className: 'tz-toggle' },
            h('input', {
              type: 'checkbox',
              checked: st.privacyMode || st.defaultViewMode === 'privacy',
              onChange: () => {
                togglePrivacyMode();
                const isNowPrivate = getState().settings.privacyMode;
                toast(isNowPrivate ? 'Privacy mode enabled — balances masked.' : 'Privacy mode disabled.', 'info');
              },
            }),
            h('span', { className: 'tz-toggle-track' }, h('span', { className: 'tz-toggle-thumb' })),
            h('span', { className: 'tz-toggle-label' }, 'Enable Privacy Mode by default (mask dollar amounts as ••••)'),
          ),
        ),
      ),

      // Sidebar Reorder Controls
      h(
        'div',
        { className: 'tz-card' },
        h(
          'div',
          { className: 'tz-card-header flex-wrap' },
          h(
            'div',
            { className: 'flex-col' },
            h('span', { className: 'tz-card-title' }, icon('sidebar', 16), 'Customize Sidebar Navigation Order'),
            h('span', { className: 'tz-card-subtitle' }, 'Reorder navigation items within each sidebar section — changes apply immediately.'),
          ),
          h(
            'button',
            {
              type: 'button',
              className: 'tz-btn tz-btn-secondary tz-btn-sm',
              onClick: () => {
                updateState((s) => {
                  s.settings.sidebarOrder = [...DEFAULT_SIDEBAR_ORDER];
                });
                toast('Sidebar reset to default TradeZella order.', 'info');
              },
            },
            icon('rotate-ccw', 13),
            'Reset Default',
          ),
        ),
        h(
          'div',
          { className: 'tz-card-body flex-col gap-4' },
          ...sectionOrders.map((sec, secIdx) =>
            h(
              'div',
              { className: 'flex-col gap-2' },
              h('span', { className: 'text-2xs uppercase text-muted font-bold', style: { letterSpacing: '0.06em' } }, sec.title),
              ...sec.keys.map((key, idx) => {
                const meta = SIDEBAR_META[key] ?? { label: key, ic: 'compass' };
                return h(
                  'div',
                  {
                    className: 'flex items-center justify-between gap-2',
                    style: {
                      padding: '8px 12px',
                      borderRadius: 'var(--radius-md)',
                      border: '1px solid var(--border)',
                      background: 'var(--bg-subtle)',
                    },
                  },
                  h(
                    'div',
                    { className: 'flex items-center gap-3' },
                    h('span', { className: 'text-2xs text-subtle num font-bold', style: { width: '18px' } }, String(idx + 1)),
                    icon(meta.ic, 15),
                    h('span', { className: 'text-sm font-medium text-primary' }, meta.label),
                  ),
                  h(
                    'div',
                    { className: 'flex items-center gap-1' },
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'tz-btn tz-btn-secondary tz-btn-icon tz-btn-sm',
                        disabled: idx === 0,
                        title: 'Move Up',
                        onClick: () => moveItemInSection(secIdx, idx, -1),
                      },
                      icon('chevron-up', 14),
                    ),
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'tz-btn tz-btn-secondary tz-btn-icon tz-btn-sm',
                        disabled: idx === sec.keys.length - 1,
                        title: 'Move Down',
                        onClick: () => moveItemInSection(secIdx, idx, 1),
                      },
                      icon('chevron-down', 14),
                    ),
                  ),
                );
              }),
            ),
          ),
        ),
      ),
    );
  };

  const renderBackupTab = (): HTMLElement => {
    const state = getState();
    const fileInput = h('input', {
      type: 'file',
      accept: '.json,application/json',
      style: { display: 'none' },
      onChange: async (e: Event) => {
        const file = (e.target as HTMLInputElement).files?.[0];
        if (!file) return;
        try {
          const text = await file.text();
          const rawParsed = JSON.parse(text, (key, value) =>
            UNSAFE_OBJECT_KEYS.has(key) ? undefined : value,
          ) as unknown;
          const sanitized = stripUnsafeKeys(rawParsed) as Partial<AppState> | null;
          if (
            !sanitized ||
            typeof sanitized !== 'object' ||
            Array.isArray(sanitized) ||
            !Array.isArray(sanitized.trades) ||
            !Array.isArray(sanitized.accounts)
          ) {
            toast('Invalid backup file — expected JSON containing trades and accounts arrays.', 'error');
            return;
          }
          const isValidRecord = (item: unknown): item is { id: string } =>
            Boolean(item && typeof item === 'object' && !Array.isArray(item) && typeof (item as { id?: unknown }).id === 'string');
          if (!sanitized.trades.every(isValidRecord) || !sanitized.accounts.every(isValidRecord)) {
            toast('Invalid backup file — trades and accounts entries must be objects with string IDs.', 'error');
            return;
          }
          const normalized = normalizeState(sanitized);
          const validAccountIds = new Set(normalized.accounts.map((a) => a.id));
          normalized.filters.accountIds = normalized.filters.accountIds.filter((id) => validAccountIds.has(id));
          if (normalized.settings.activeAccountId && !validAccountIds.has(normalized.settings.activeAccountId)) {
            normalized.settings.activeAccountId = undefined;
          }

          const confirmModal = mountModal({
            title: 'Import Full JSON Backup?',
            subtitle: file.name,
            size: 'sm',
            body: h(
              'p',
              { className: 'text-sm text-secondary' },
              `This will replace your current workspace with ${normalized.trades.length} trades, ${normalized.accounts.length} accounts, and ${normalized.journalEntries.length} journal entries.`,
            ),
            footer: [
              h('button', { type: 'button', className: 'tz-btn tz-btn-secondary', onClick: () => confirmModal.close() }, 'Cancel'),
              h(
                'button',
                {
                  type: 'button',
                  className: 'tz-btn tz-btn-primary',
                  onClick: () => {
                    updateState((s) => {
                      const next = normalized as AppState;
                      s.version = next.version;
                      s.lastUpdatedAt = next.lastUpdatedAt;
                      s.userProfile = next.userProfile;
                      s.trades = next.trades;
                      s.accounts = next.accounts;
                      s.journalEntries = next.journalEntries;
                      s.playbooks = next.playbooks;
                      s.notebookFolders = next.notebookFolders;
                      s.notebookNotes = next.notebookNotes;
                      s.notebookTemplates = next.notebookTemplates;
                      s.propAccounts = next.propAccounts;
                      s.aiAgents = next.aiAgents;
                      s.spaceRooms = next.spaceRooms;
                      s.spacePosts = next.spacePosts;
                      s.leaderboard = next.leaderboard;
                      s.mentorFeedback = next.mentorFeedback;
                      s.backtestSessions = next.backtestSessions;
                      s.economicEvents = next.economicEvents;
                      s.brokers = next.brokers;
                      s.dashboardTemplates = next.dashboardTemplates;
                      s.activeTemplateId = next.activeTemplateId;
                      s.filters = next.filters;
                      s.settings = next.settings;
                      s.customTagCategories = next.customTagCategories;
                    });
                    const ui = getUI();
                    const tradeIds = new Set(normalized.trades.map((t) => t.id));
                    const playbookIds = new Set(normalized.playbooks.map((p) => p.id));
                    const noteIds = new Set(normalized.notebookNotes.map((n) => n.id));
                    updateUI({
                      selectedTradeId:
                        ui.selectedTradeId && tradeIds.has(ui.selectedTradeId)
                          ? ui.selectedTradeId
                          : normalized.trades[0]?.id ?? null,
                      selectedReplayTradeId:
                        ui.selectedReplayTradeId && tradeIds.has(ui.selectedReplayTradeId)
                          ? ui.selectedReplayTradeId
                          : normalized.trades.find((t) => t.status !== 'Open')?.id ?? normalized.trades[0]?.id ?? null,
                      selectedPlaybookId:
                        ui.selectedPlaybookId && playbookIds.has(ui.selectedPlaybookId)
                          ? ui.selectedPlaybookId
                          : normalized.playbooks[0]?.id ?? null,
                      activeNotebookId:
                        ui.activeNotebookId && noteIds.has(ui.activeNotebookId)
                          ? ui.activeNotebookId
                          : normalized.notebookNotes[0]?.id ?? null,
                    });
                    mistakes = loadMistakes();
                    toast('Backup imported successfully!', 'success');
                    confirmModal.close();
                    if (!disposed) renderContent();
                  },
                },
                'Confirm Import',
              ),
            ],
          });
        } catch {
          toast('Could not parse JSON backup file.', 'error');
        } finally {
          fileInput.value = '';
        }
      },
    }) as HTMLInputElement;

    return h(
      'div',
      { className: 'flex-col gap-4' },
      // Snapshot summary
      h(
        'div',
        { className: 'tz-card tz-card-padded flex-col gap-3' },
        h(
          'div',
          { className: 'flex items-center justify-between gap-2' },
          h('span', { className: 'tz-card-title' }, icon('save', 16), 'Workspace Dataset Summary'),
          h('span', { className: 'tz-badge tz-badge-brand uppercase' }, `Sync: ${getSyncStatus()}`),
        ),
        h(
          'div',
          { className: 'grid grid-cols-4 gap-3' },
          h('div', { style: { padding: '10px', borderRadius: 'var(--radius-md)', background: 'var(--bg-subtle)' } }, h('div', { className: 'text-2xs text-muted uppercase font-bold' }, 'Trades'), h('div', { className: 'text-xl font-bold num' }, String(state.trades.length))),
          h('div', { style: { padding: '10px', borderRadius: 'var(--radius-md)', background: 'var(--bg-subtle)' } }, h('div', { className: 'text-2xs text-muted uppercase font-bold' }, 'Accounts'), h('div', { className: 'text-xl font-bold num' }, String(state.accounts.length))),
          h('div', { style: { padding: '10px', borderRadius: 'var(--radius-md)', background: 'var(--bg-subtle)' } }, h('div', { className: 'text-2xs text-muted uppercase font-bold' }, 'Journal Days'), h('div', { className: 'text-xl font-bold num' }, String(state.journalEntries.length))),
          h('div', { style: { padding: '10px', borderRadius: 'var(--radius-md)', background: 'var(--bg-subtle)' } }, h('div', { className: 'text-2xs text-muted uppercase font-bold' }, 'Playbooks'), h('div', { className: 'text-xl font-bold num' }, String(state.playbooks.length))),
        ),
      ),

      // Export / Import Actions
      h(
        'div',
        { className: 'tz-card' },
        h('div', { className: 'tz-card-header' }, h('span', { className: 'tz-card-title' }, icon('download', 16), 'Export & Import Data')),
        h(
          'div',
          { className: 'tz-card-body flex-col gap-3' },
          fileInput,
          h(
            'div',
            { className: 'flex items-center justify-between gap-3 flex-wrap', style: { padding: '10px 12px', borderRadius: 'var(--radius-md)', background: 'var(--bg-subtle)' } },
            h('div', { className: 'flex-col' }, h('strong', { className: 'text-sm' }, 'Export Full Backup (JSON)'), h('span', { className: 'text-xs text-muted' }, 'Includes all trades, accounts, journals, notes, playbooks, prop accounts & settings.')),
            h('button', { type: 'button', className: 'tz-btn tz-btn-primary tz-btn-sm', onClick: () => { exportAllDataJSON(); toast('Downloaded full JSON backup.', 'success'); } }, icon('download', 13), 'Export JSON'),
          ),
          h(
            'div',
            { className: 'flex items-center justify-between gap-3 flex-wrap', style: { padding: '10px 12px', borderRadius: 'var(--radius-md)', background: 'var(--bg-subtle)' } },
            h('div', { className: 'flex-col' }, h('strong', { className: 'text-sm' }, 'Export All Trades (CSV)'), h('span', { className: 'text-xs text-muted' }, 'RFC-4180 spreadsheet containing every execution metric, R-multiple, MAE/MFE & notes.')),
            h(
              'button',
              {
                type: 'button',
                className: 'tz-btn tz-btn-secondary tz-btn-sm',
                onClick: () => {
                  const csv = tradesToCSV(state.trades, state.accounts);
                  downloadFile(`tradezella-trades-${new Date().toISOString().slice(0, 10)}.csv`, csv, 'text/csv;charset=utf-8');
                  toast(`Exported ${state.trades.length} trades to CSV.`, 'success');
                },
              },
              icon('file-text', 13),
              'Export CSV',
            ),
          ),
          h(
            'div',
            { className: 'flex items-center justify-between gap-3 flex-wrap', style: { padding: '10px 12px', borderRadius: 'var(--radius-md)', background: 'var(--bg-subtle)' } },
            h('div', { className: 'flex-col' }, h('strong', { className: 'text-sm' }, 'Import JSON Backup'), h('span', { className: 'text-xs text-muted' }, 'Restore a previously exported TradeZella Pro workspace snapshot.')),
            h('button', { type: 'button', className: 'tz-btn tz-btn-secondary tz-btn-sm', onClick: () => fileInput.click() }, icon('upload', 13), 'Choose JSON File'),
          ),
        ),
      ),

      // Danger Zone
      h(
        'div',
        { className: 'tz-card', style: { borderColor: 'var(--loss-border)' } },
        h('div', { className: 'tz-card-header' }, h('span', { className: 'tz-card-title text-loss' }, icon('alert-triangle', 16), 'Danger Zone')),
        h(
          'div',
          { className: 'tz-card-body flex items-center justify-between gap-3 flex-wrap' },
          h('div', { className: 'flex-col' }, h('strong', { className: 'text-sm text-primary' }, 'Reset Demo Data'), h('span', { className: 'text-xs text-muted' }, 'Wipes custom edits, imports & settings and restores the fresh 140+ trade Oct–Dec 2026 demo dataset.')),
          h(
            'button',
            {
              type: 'button',
              className: 'tz-btn tz-btn-danger tz-btn-sm',
              onClick: () => {
                const modal = mountModal({
                  title: 'Reset All Demo Data?',
                  subtitle: 'This action cannot be undone.',
                  size: 'sm',
                  body: h('p', { className: 'text-sm text-secondary' }, 'Your custom accounts, trades, journal edits, agents, notes, and sidebar settings will be replaced with the fresh TradeZella Pro demo dataset.'),
                  footer: [
                    h('button', { type: 'button', className: 'tz-btn tz-btn-secondary', onClick: () => modal.close() }, 'Cancel'),
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'tz-btn tz-btn-danger',
                        onClick: () => {
                          resetDemoData();
                          mistakes = loadMistakes();
                          toast('Demo dataset restored cleanly!', 'success');
                          modal.close();
                        },
                      },
                      'Yes, Reset Everything',
                    ),
                  ],
                });
              },
            },
            icon('rotate-ccw', 13),
            'Reset Demo Data',
          ),
        ),
      ),
    );
  };

  const renderContent = () => {
    container.innerHTML = '';

    const navItems: { id: SettingsTab; label: string; ic: string }[] = [
      { id: 'accounts', label: 'Accounts', ic: 'wallet' },
      { id: 'mt5', label: 'MT5 Live Sync', ic: 'activity' },
      { id: 'rules', label: 'Commissions & Rules', ic: 'sliders' },
      { id: 'tags', label: 'Tags & Categories', ic: 'tag' },
      { id: 'appearance', label: 'Appearance & Sidebar', ic: 'sun' },
      { id: 'backup', label: 'Data & Backup', ic: 'save' },
    ];

    const navCard = h(
      'nav',
      { className: 'tz-card', style: { padding: '10px', gap: '4px', alignSelf: 'start' } },
      ...navItems.map((item) =>
        h(
          'button',
          {
            type: 'button',
            className: clsx('tz-notebook-folder', activeTab === item.id && 'active'),
            onClick: () => setTab(item.id),
          },
          h('span', { className: 'inline-flex items-center gap-2' }, icon(item.ic, 15), item.label),
          activeTab === item.id ? icon('chevron-right', 13) : null,
        ),
      ),
    );

    const panel =
      activeTab === 'accounts'
        ? renderAccountsTab()
        : activeTab === 'mt5'
          ? renderMT5Tab()
          : activeTab === 'rules'
            ? renderRulesTab()
            : activeTab === 'tags'
              ? renderTagsTab()
              : activeTab === 'appearance'
                ? renderAppearanceTab()
                : renderBackupTab();

    const page = h(
      'div',
      { className: 'page-container animate-fade-in' },
      h(
        'div',
        { className: 'page-header' },
        h(
          'div',
          { className: 'flex-col' },
          h('h1', { className: 'page-title' }, 'Settings'),
          h('p', { className: 'page-subtitle' }, 'Manage trading accounts, real MT5 live sync, breakeven rules, currency, tags, appearance & backups.'),
        ),
      ),
      h(
        'div',
        { className: 'tz-settings-layout' },
        navCard,
        panel,
      ),
    );

    container.appendChild(page);
  };

  renderContent();
  return () => {
    disposed = true;
  };
}
