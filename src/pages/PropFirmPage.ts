import type {
  PropDrawdownType,
  PropFirmAccount,
  PropFirmName,
  PropFirmPayout,
  PropFirmPhase,
  PropFirmStatus,
  Trade,
  TradingAccount,
} from '../types/trading';
import { computeDashboardMetrics } from '../utils/analytics';
import { formatCurrency, formatDate, formatPercent, formatR, toDateKey } from '../utils/formatters';
import { clsx, h, mountModal, toast } from '../lib/dom';
import { icon } from '../lib/icons';
import { type AreaPoint, type ChartHandle, renderAreaChart } from '../lib/charts';
import {
  getFilteredTrades,
  getState,
  setRoute,
  updateFilters,
  updateState,
} from '../lib/store';

/* ==========================================================================
   PropFirm Sync Page — Funded Accounts, Guardrail Meters & Challenge Simulator
   ========================================================================== */

const FIRM_LIST: PropFirmName[] = [
  'FTMO',
  'TopStep',
  'Apex',
  'FundedNext',
  'MyFundedFutures',
];

const FIRM_META: Record<PropFirmName, { color: string; softBg: string; short: string }> = {
  FTMO: { color: '#2563EB', softBg: 'rgba(37, 99, 235, 0.12)', short: 'FT' },
  TopStep: { color: '#0EA5E9', softBg: 'rgba(14, 165, 233, 0.12)', short: 'TS' },
  Apex: { color: '#7C3AED', softBg: 'rgba(124, 58, 237, 0.12)', short: 'AP' },
  FundedNext: { color: '#10B981', softBg: 'rgba(16, 185, 129, 0.12)', short: 'FN' },
  MyFundedFutures: { color: '#F59E0B', softBg: 'rgba(245, 158, 11, 0.14)', short: 'MF' },
};

const PHASE_OPTIONS: PropFirmPhase[] = ['Phase 1', 'Phase 2', 'Combine', 'Funded'];
const STATUS_OPTIONS: PropFirmStatus[] = ['Active', 'Warning', 'Passed', 'Breached'];

interface SimConfig {
  winRate: number;
  avgRR: number;
  riskPct: number;
  tradesPerDay: number;
  targetPct: number;
  maxDdPct: number;
  drawdownType: PropDrawdownType;
  dailyLossLimitPct: number;
  minTradingDays: number;
  maxConsistencyPct: number;
  seed: number;
}

interface SimResult {
  passRate: number;
  breachRate: number;
  timeoutRate: number;
  expectedDays: number;
  expectancyR: number;
  bestPath: number[];
  medianPath: number[];
  worstPath: number[];
}

interface SyncedPropAccount extends PropFirmAccount {
  isSynced: boolean;
}

function round2(val: number): number {
  return Math.round(val * 100) / 100;
}

function syncPropAccountFromTrades(
  acc: PropFirmAccount,
  accounts: TradingAccount[],
  trades: Trade[],
): SyncedPropAccount {
  if (!acc.accountId || !accounts.some((a) => a.id === acc.accountId)) {
    return { ...acc, isSynced: false };
  }
  const closed = trades
    .filter((t) => t.accountId === acc.accountId && t.status !== 'Open')
    .slice()
    .sort((a, b) => (a.closeTime ?? a.openTime).localeCompare(b.closeTime ?? b.openTime));

  if (closed.length === 0) {
    return { ...acc, isSynced: false };
  }

  let totalProfit = 0;
  let equity = acc.accountSize;
  let hwm = acc.accountSize;
  const byDay = new Map<string, number>();

  for (const t of closed) {
    totalProfit += t.netPnl;
    equity += t.netPnl;
    if (equity > hwm) hwm = equity;
    const dk = toDateKey(t.closeTime ?? t.openTime);
    if (dk) {
      byDay.set(dk, (byDay.get(dk) ?? 0) + t.netPnl);
    }
  }

  const todayKey = toDateKey(new Date().toISOString());
  const todayPnl = byDay.get(todayKey) ?? 0;
  const currentDailyLoss = todayPnl < 0 ? round2(Math.abs(todayPnl)) : 0;
  const currentDrawdown =
    acc.drawdownType === 'Static'
      ? round2(Math.max(0, acc.accountSize - equity))
      : round2(Math.max(0, hwm - equity));
  const tradingDaysCompleted = byDay.size;
  const bestDayPnl = Math.max(0, ...byDay.values());
  const consistencyPct =
    totalProfit <= 0
      ? 0
      : Math.round(Math.min(100, Math.max(0, (bestDayPnl / totalProfit) * 100)) * 10) / 10;
  const paidPayouts = acc.payouts
    .filter((p) => p.status === 'Paid')
    .reduce((sum, p) => sum + p.amount, 0);

  return {
    ...acc,
    balance: round2(acc.accountSize + totalProfit - paidPayouts),
    currentProfit: round2(totalProfit),
    currentDailyLoss,
    currentDrawdown,
    tradingDaysCompleted,
    consistencyPct,
    isSynced: true,
  };
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function runChallengeSimulation(cfg: SimConfig): SimResult {
  const runs = 260;
  const maxDays = 90;
  const rand = mulberry32(cfg.seed);
  const pWin = cfg.winRate / 100;
  const expectancyR = pWin * cfg.avgRR - (1 - pWin) * 1;
  const minDays = Math.max(1, Math.round(cfg.minTradingDays));
  const dllPct = Math.max(0, cfg.dailyLossLimitPct);
  const maxCons = Math.max(1, Math.min(100, cfg.maxConsistencyPct));

  let passed = 0;
  let breached = 0;
  let timeout = 0;
  let totalPassDays = 0;
  const samples: { finalPct: number; path: number[] }[] = [];

  for (let r = 0; r < runs; r += 1) {
    let equityPct = 0;
    let peakPct = 0;
    let bestDayPct = 0;
    let outcome: 'pass' | 'breach' | 'timeout' = 'timeout';
    const path: number[] = [0];

    for (let d = 1; d <= maxDays; d += 1) {
      let dailyPnlPct = 0;
      for (let t = 0; t < cfg.tradesPerDay; t += 1) {
        const win = rand() < pWin;
        const delta = win ? cfg.riskPct * cfg.avgRR : -cfg.riskPct;
        equityPct += delta;
        dailyPnlPct += delta;
        if (equityPct > peakPct) peakPct = equityPct;
        const ddPct = cfg.drawdownType === 'Static' ? Math.max(0, -equityPct) : peakPct - equityPct;
        if (ddPct >= cfg.maxDdPct) {
          outcome = 'breach';
          break;
        }
        if (dllPct > 0 && -dailyPnlPct >= dllPct) {
          outcome = 'breach';
          break;
        }
      }
      if (outcome !== 'breach') {
        if (dailyPnlPct > bestDayPct) bestDayPct = dailyPnlPct;
        const consistencyOk =
          maxCons >= 100 ||
          (equityPct > 0 && (bestDayPct / equityPct) * 100 <= maxCons);
        if (equityPct >= cfg.targetPct && d >= minDays && consistencyOk) {
          outcome = 'pass';
          totalPassDays += d;
        }
      }
      path.push(Math.round(equityPct * 100) / 100);
      if (outcome !== 'timeout') break;
    }

    if (outcome === 'pass') passed += 1;
    else if (outcome === 'breach') breached += 1;
    else timeout += 1;

    samples.push({ finalPct: equityPct, path });
  }

  samples.sort((a, b) => a.finalPct - b.finalPct);
  const worstPath = samples[Math.floor(runs * 0.1)]?.path ?? [0];
  const medianPath = samples[Math.floor(runs * 0.5)]?.path ?? [0];
  const bestPath = samples[Math.floor(runs * 0.85)]?.path ?? [0];

  return {
    passRate: Math.round((passed / runs) * 1000) / 10,
    breachRate: Math.round((breached / runs) * 1000) / 10,
    timeoutRate: Math.round((timeout / runs) * 1000) / 10,
    expectedDays: passed > 0 ? Math.max(1, Math.round(totalPassDays / passed)) : 0,
    expectancyR: Math.round(expectancyR * 100) / 100,
    bestPath,
    medianPath,
    worstPath,
  };
}

function estimatePassRate(acc: PropFirmAccount): number {
  if (acc.status === 'Passed') return 100;
  if (acc.status === 'Breached') return 0;
  if (
    (acc.maxDrawdown > 0 && acc.currentDrawdown >= acc.maxDrawdown) ||
    (acc.dailyLossLimit > 0 && acc.currentDailyLoss >= acc.dailyLossLimit)
  ) {
    return 0;
  }
  const targetRatio = acc.profitTarget > 0 ? Math.max(0, Math.min(1, acc.currentProfit / acc.profitTarget)) : 1;
  const ddRatio = acc.maxDrawdown > 0 ? Math.max(0, Math.min(1, acc.currentDrawdown / acc.maxDrawdown)) : 0;
  const dllRatio = acc.dailyLossLimit > 0 ? Math.max(0, Math.min(1, acc.currentDailyLoss / acc.dailyLossLimit)) : 0;
  const remainingDays = Math.max(0, acc.minTradingDays - acc.tradingDaysCompleted);
  const daysPenalty = acc.minTradingDays > 0 ? Math.round((remainingDays / acc.minTradingDays) * 12) : 0;
  const consPenalty = acc.consistencyPct > acc.maxConsistencyPct ? 24 : acc.consistencyPct > acc.maxConsistencyPct * 0.85 ? 10 : 0;
  return Math.max(
    5,
    Math.min(98, Math.round(54 + targetRatio * 40 - ddRatio * 45 - dllRatio * 20 - daysPenalty - consPenalty)),
  );
}

function statusBadgeClass(status: PropFirmStatus): string {
  switch (status) {
    case 'Passed':
      return 'tz-badge tz-badge-win tz-badge-dot';
    case 'Warning':
      return 'tz-badge tz-badge-warn tz-badge-dot';
    case 'Breached':
      return 'tz-badge tz-badge-loss tz-badge-dot';
    default:
      return 'tz-badge tz-badge-info tz-badge-dot';
  }
}

function meterTone(pctUsed: number): { bar: string; text: string } {
  if (pctUsed >= 82) return { bar: 'var(--loss)', text: 'text-loss' };
  if (pctUsed >= 55) return { bar: 'var(--warning)', text: 'text-warn' };
  return { bar: 'var(--profit)', text: 'text-profit' };
}

function payoutBadgeClass(status: PropFirmPayout['status']): string {
  if (status === 'Paid') return 'tz-badge tz-badge-win';
  if (status === 'Approved') return 'tz-badge tz-badge-brand';
  return 'tz-badge tz-badge-warn';
}

/* Module-level UI state so interactions persist smoothly across store updates */
let activeFirmFilter: 'All' | PropFirmName = 'All';
let activeStatusFilter: 'All' | PropFirmStatus = 'All';
let activePageTab: 'accounts' | 'simulator' | 'payouts' = 'accounts';
let activeSimPath: 'median' | 'best' | 'worst' = 'median';
let simConfig: SimConfig = {
  winRate: 56,
  avgRR: 1.8,
  riskPct: 1.0,
  tradesPerDay: 2,
  targetPct: 8,
  maxDdPct: 5,
  drawdownType: 'Trailing',
  dailyLossLimitPct: 3,
  minTradingDays: 5,
  maxConsistencyPct: 50,
  seed: 4201,
};

export function renderPropFirmPage(container: HTMLElement): () => void {
  const chartHandles: ChartHandle[] = [];
  let pendingRafId: number | null = null;
  const destroyCharts = () => {
    if (pendingRafId !== null) {
      cancelAnimationFrame(pendingRafId);
      pendingRafId = null;
    }
    while (chartHandles.length > 0) {
      chartHandles.pop()?.destroy();
    }
  };

  const rerender = () => {
    destroyCharts();
    renderContent();
  };

  const openAddPropModal = (existing?: PropFirmAccount) => {
    const state = getState();
    const isEdit = Boolean(existing);

    const firmSel = h(
      'select',
      { className: 'tz-select' },
      ...FIRM_LIST.map((f) => h('option', { value: f, selected: (existing?.firm ?? 'FTMO') === f }, f)),
    ) as HTMLSelectElement;

    const programIn = h('input', {
      className: 'tz-input',
      type: 'text',
      value: existing?.program ?? '$100K Challenge',
      placeholder: 'e.g. $50K Performance Account',
    }) as HTMLInputElement;

    const phaseSel = h(
      'select',
      { className: 'tz-select' },
      ...PHASE_OPTIONS.map((p) => h('option', { value: p, selected: (existing?.phase ?? 'Phase 1') === p }, p)),
    ) as HTMLSelectElement;

    const statusSel = h(
      'select',
      { className: 'tz-select' },
      ...STATUS_OPTIONS.map((s) => h('option', { value: s, selected: (existing?.status ?? 'Active') === s }, s)),
    ) as HTMLSelectElement;

    const linkedSel = h(
      'select',
      { className: 'tz-select' },
      h('option', { value: '' }, 'No linked account (standalone)'),
      ...state.accounts.map((a: TradingAccount) =>
        h('option', { value: a.id, selected: existing?.accountId === a.id }, `${a.name} (${a.broker})`),
      ),
    ) as HTMLSelectElement;

    const sizeIn = h('input', { className: 'tz-input num', type: 'number', min: '5000', step: '5000', value: String(existing?.accountSize ?? 100000) }) as HTMLInputElement;
    const balanceIn = h('input', { className: 'tz-input num', type: 'number', step: '100', value: String(existing?.balance ?? 100000) }) as HTMLInputElement;
    const targetIn = h('input', { className: 'tz-input num', type: 'number', min: '0', step: '250', value: String(existing?.profitTarget ?? 8000) }) as HTMLInputElement;
    const profitIn = h('input', { className: 'tz-input num', type: 'number', step: '100', value: String(existing?.currentProfit ?? 0) }) as HTMLInputElement;
    const dllIn = h('input', { className: 'tz-input num', type: 'number', min: '0', step: '100', value: String(existing?.dailyLossLimit ?? 5000) }) as HTMLInputElement;
    const curDllIn = h('input', { className: 'tz-input num', type: 'number', min: '0', step: '50', value: String(existing?.currentDailyLoss ?? 0) }) as HTMLInputElement;
    const maxDdIn = h('input', { className: 'tz-input num', type: 'number', min: '0', step: '250', value: String(existing?.maxDrawdown ?? 10000) }) as HTMLInputElement;
    const curDdIn = h('input', { className: 'tz-input num', type: 'number', min: '0', step: '50', value: String(existing?.currentDrawdown ?? 0) }) as HTMLInputElement;
    const ddTypeSel = h(
      'select',
      { className: 'tz-select' },
      h('option', { value: 'Trailing', selected: (existing?.drawdownType ?? 'Trailing') === 'Trailing' }, 'Trailing'),
      h('option', { value: 'Static', selected: existing?.drawdownType === 'Static' }, 'Static'),
    ) as HTMLSelectElement;
    const minDaysIn = h('input', { className: 'tz-input num', type: 'number', min: '1', max: '30', value: String(existing?.minTradingDays ?? 5) }) as HTMLInputElement;
    const daysDoneIn = h('input', { className: 'tz-input num', type: 'number', min: '0', max: '100', value: String(existing?.tradingDaysCompleted ?? 0) }) as HTMLInputElement;
    const consIn = h('input', { className: 'tz-input num', type: 'number', min: '0', max: '100', step: '0.5', value: String(existing?.consistencyPct ?? 0) }) as HTMLInputElement;
    const maxConsIn = h('input', { className: 'tz-input num', type: 'number', min: '10', max: '100', value: String(existing?.maxConsistencyPct ?? 40) }) as HTMLInputElement;

    const field = (label: string, el: HTMLElement) =>
      h('label', { className: 'tz-field' }, h('span', { className: 'tz-label' }, label), el);

    const modal = mountModal({
      title: isEdit ? `Edit ${existing!.firm} Account` : 'Add Prop Firm Account',
      subtitle: 'Track profit target, daily loss limits, trailing drawdown, consistency & payouts.',
      size: 'lg',
      body: h(
        'div',
        { className: 'grid grid-cols-2 gap-3' },
        field('Prop Firm', firmSel),
        field('Program Name', programIn),
        field('Phase', phaseSel),
        field('Status', statusSel),
        field('Linked Trading Account', linkedSel),
        field('Drawdown Type', ddTypeSel),
        field('Account Size ($)', sizeIn),
        field('Current Balance ($)', balanceIn),
        field('Profit Target ($)', targetIn),
        field('Current Profit ($)', profitIn),
        field('Daily Loss Limit ($)', dllIn),
        field('Current Daily Loss ($)', curDllIn),
        field('Max Drawdown ($)', maxDdIn),
        field('Current Drawdown ($)', curDdIn),
        field('Min Trading Days', minDaysIn),
        field('Days Completed', daysDoneIn),
        field('Best Day Consistency (%)', consIn),
        field('Max Consistency Rule (%)', maxConsIn),
      ),
      footer: [
        h('button', { type: 'button', className: 'tz-btn tz-btn-secondary', onClick: () => modal.close() }, 'Cancel'),
        h(
          'button',
          {
            type: 'button',
            className: 'tz-btn tz-btn-primary',
            onClick: () => {
              const program = programIn.value.trim() || `${firmSel.value} Evaluation`;
              const rawSize = sizeIn.value.trim();
              const parsedSize = rawSize !== '' && Number.isFinite(Number(rawSize)) ? Number(rawSize) : 100000;
              const accountSize = Math.max(5000, parsedSize);
              const rawBal = balanceIn.value.trim();
              const balance = rawBal !== '' && Number.isFinite(Number(rawBal)) ? Number(rawBal) : accountSize;
              const rawMinDays = minDaysIn.value.trim();
              const minTradingDays = Math.max(
                1,
                Math.min(30, rawMinDays !== '' && Number.isFinite(Number(rawMinDays)) ? Math.round(Number(rawMinDays)) : 5),
              );
              const rawDaysDone = daysDoneIn.value.trim();
              const tradingDaysCompleted = Math.max(
                0,
                Math.min(100, rawDaysDone !== '' && Number.isFinite(Number(rawDaysDone)) ? Math.round(Number(rawDaysDone)) : 0),
              );
              const rawMaxCons = maxConsIn.value.trim();
              const maxConsistencyPct = Math.max(
                10,
                Math.min(100, rawMaxCons !== '' && Number.isFinite(Number(rawMaxCons)) ? Number(rawMaxCons) : 40),
              );
              const rawProfit = profitIn.value.trim();
              const rawTarget = targetIn.value.trim();
              const rawDll = dllIn.value.trim();
              const rawCurDll = curDllIn.value.trim();
              const rawMaxDd = maxDdIn.value.trim();
              const rawCurDd = curDdIn.value.trim();
              const rawCons = consIn.value.trim();

              let payload: PropFirmAccount = {
                id: existing?.id ?? `prop-${Date.now()}`,
                accountId: linkedSel.value || '',
                firm: firmSel.value as PropFirmName,
                program,
                phase: phaseSel.value as PropFirmPhase,
                status: statusSel.value as PropFirmStatus,
                accountSize,
                balance,
                profitTarget: Math.max(0, rawTarget !== '' && Number.isFinite(Number(rawTarget)) ? Number(rawTarget) : 0),
                currentProfit: rawProfit !== '' && Number.isFinite(Number(rawProfit)) ? Number(rawProfit) : 0,
                dailyLossLimit: Math.max(0, rawDll !== '' && Number.isFinite(Number(rawDll)) ? Number(rawDll) : 0),
                currentDailyLoss: Math.max(0, rawCurDll !== '' && Number.isFinite(Number(rawCurDll)) ? Number(rawCurDll) : 0),
                maxDrawdown: Math.max(0, rawMaxDd !== '' && Number.isFinite(Number(rawMaxDd)) ? Number(rawMaxDd) : 0),
                currentDrawdown: Math.max(0, rawCurDd !== '' && Number.isFinite(Number(rawCurDd)) ? Number(rawCurDd) : 0),
                drawdownType: ddTypeSel.value as PropDrawdownType,
                minTradingDays,
                tradingDaysCompleted,
                consistencyPct: Math.max(0, Math.min(100, rawCons !== '' && Number.isFinite(Number(rawCons)) ? Number(rawCons) : 0)),
                maxConsistencyPct,
                payouts: existing?.payouts ?? [],
                startDate: existing?.startDate ?? new Date().toISOString().slice(0, 10),
                resetCount: existing?.resetCount ?? 0,
                nextPayoutEligibleDate: existing?.nextPayoutEligibleDate,
              };
              const synced = syncPropAccountFromTrades(payload, state.accounts, state.trades);
              if (synced.isSynced) {
                const { isSynced: _ignored, ...cleanSynced } = synced;
                payload = cleanSynced;
              }
              payload.passProbability = estimatePassRate(payload);

              updateState((s) => {
                if (isEdit) {
                  const idx = s.propAccounts.findIndex((p) => p.id === existing!.id);
                  if (idx >= 0) s.propAccounts[idx] = payload;
                } else {
                  s.propAccounts.unshift(payload);
                }
              });
              toast(isEdit ? `Updated ${payload.firm} ${payload.program}` : `Added ${payload.firm} ${payload.program}`, 'success');
              modal.close();
            },
          },
          isEdit ? 'Save Changes' : 'Add Prop Account',
        ),
      ],
    });
  };

  const openRecordPayoutModal = (acc: PropFirmAccount) => {
    const amountIn = h('input', {
      className: 'tz-input num',
      type: 'number',
      min: '1',
      step: '50',
      value: '1500',
    }) as HTMLInputElement;
    const dateIn = h('input', {
      className: 'tz-input',
      type: 'date',
      value: new Date().toISOString().slice(0, 10),
    }) as HTMLInputElement;
    const methodSel = h(
      'select',
      { className: 'tz-select' },
      ...['Deel ACH', 'Rise Works', 'Wise Transfer', 'Bank Wire', 'Crypto USDC'].map((m) =>
        h('option', { value: m }, m),
      ),
    ) as HTMLSelectElement;
    const statusSel = h(
      'select',
      { className: 'tz-select' },
      h('option', { value: 'Paid' }, 'Paid'),
      h('option', { value: 'Approved' }, 'Approved'),
      h('option', { value: 'Pending' }, 'Pending'),
    ) as HTMLSelectElement;

    const modal = mountModal({
      title: 'Record Prop Firm Payout',
      subtitle: `${acc.firm} — ${acc.program}`,
      size: 'sm',
      body: h(
        'div',
        { className: 'flex-col gap-3' },
        h('label', { className: 'tz-field' }, h('span', { className: 'tz-label' }, 'Payout Amount ($)'), amountIn),
        h('label', { className: 'tz-field' }, h('span', { className: 'tz-label' }, 'Payout Date'), dateIn),
        h('label', { className: 'tz-field' }, h('span', { className: 'tz-label' }, 'Payment Method'), methodSel),
        h('label', { className: 'tz-field' }, h('span', { className: 'tz-label' }, 'Status'), statusSel),
      ),
      footer: [
        h('button', { type: 'button', className: 'tz-btn tz-btn-secondary', onClick: () => modal.close() }, 'Cancel'),
        h(
          'button',
          {
            type: 'button',
            className: 'tz-btn tz-btn-primary',
            onClick: () => {
              const amount = Number(amountIn.value);
              if (!Number.isFinite(amount) || amount <= 0) {
                toast('Please enter a valid positive payout amount.', 'warning');
                return;
              }
              const payout: PropFirmPayout = {
                id: `pay-${Date.now()}`,
                date: dateIn.value || new Date().toISOString().slice(0, 10),
                amount,
                status: statusSel.value as PropFirmPayout['status'],
                method: methodSel.value,
              };
              updateState((s) => {
                const target = s.propAccounts.find((p) => p.id === acc.id);
                if (!target) return;
                target.payouts.unshift(payout);
                if (payout.status === 'Paid') {
                  target.balance = round2(target.balance - payout.amount);
                }
              });
              toast(`Recorded ${formatCurrency(amount, getState().settings.currency)} payout on ${acc.firm}`, 'success');
              modal.close();
            },
          },
          'Record Payout',
        ),
      ],
    });
  };

  const renderSimulatorCard = (): HTMLElement => {
    const state = getState();
    const privacy = state.settings.privacyMode || state.settings.defaultViewMode === 'privacy';
    const simResult = runChallengeSimulation(simConfig);
    const chartBox = h('div', { style: { width: '100%', minHeight: '220px' } });

    const mountSimChart = () => {
      pendingRafId = null;
      if (!chartBox.isConnected) return;
      const selected =
        activeSimPath === 'best'
          ? simResult.bestPath
          : activeSimPath === 'worst'
            ? simResult.worstPath
            : simResult.medianPath;
      const pts: AreaPoint[] = selected.map((val, i) => ({
        label: `D${i}`,
        value: val,
        tooltipLines: [
          `Target: +${simConfig.targetPct.toFixed(1)}%`,
          `Max DD Limit (${simConfig.drawdownType}): -${simConfig.maxDdPct.toFixed(1)}%`,
          `Daily Loss Limit: -${simConfig.dailyLossLimitPct.toFixed(1)}%`,
        ],
      }));
      const handle = renderAreaChart(chartBox, pts, {
        height: 225,
        curve: 'linear',
        valueFormatter: (v) => formatPercent(v, 2, true),
        yTickFormatter: (v) => `${v >= 0 ? '+' : ''}${v.toFixed(0)}%`,
        strokeColor:
          activeSimPath === 'worst'
            ? 'var(--loss)'
            : activeSimPath === 'best'
              ? 'var(--profit)'
              : 'var(--brand)',
      });
      chartHandles.push(handle);
    };

    const makeSlider = (
      label: string,
      value: number,
      min: number,
      max: number,
      step: number,
      display: string,
      onChange: (val: number) => void,
    ) => {
      const valBadge = h('span', { className: 'num font-semibold text-primary text-xs' }, display);
      const formatVal = (next: number) => {
        if (label.includes('R:R')) return `${next.toFixed(1)}R`;
        if (label.includes('Trades')) return `${next}/day`;
        if (label.includes('Min Days')) return `${next}d`;
        if (label.includes('Risk') || label.includes('Daily Loss')) return `${next.toFixed(2)}%`;
        return `${next.toFixed(0)}%`;
      };
      const input = h('input', {
        type: 'range',
        min: String(min),
        max: String(max),
        step: String(step),
        value: String(value),
        style: { width: '100%', accentColor: 'var(--brand)', cursor: 'pointer' },
        onInput: (e: Event) => {
          const next = Number((e.target as HTMLInputElement).value);
          valBadge.textContent = formatVal(next);
        },
        onChange: (e: Event) => {
          onChange(Number((e.target as HTMLInputElement).value));
          rerender();
        },
      });
      return h(
        'div',
        { className: 'flex-col gap-1' },
        h('div', { className: 'flex items-center justify-between' }, h('span', { className: 'text-xs text-secondary font-medium' }, label), valBadge),
        input,
      );
    };

    const passTone =
      simResult.passRate >= 70
        ? 'text-profit'
        : simResult.passRate >= 45
          ? 'text-warn'
          : 'text-loss';
    const passBarColor =
      simResult.passRate >= 70
        ? 'var(--profit)'
        : simResult.passRate >= 45
          ? 'var(--warning)'
          : 'var(--loss)';

    const syncFromMyTrades = () => {
      const metrics = computeDashboardMetrics(getFilteredTrades(false), 100000);
      if (metrics.totalTrades === 0) {
        toast('No closed trades in current filters to sync from.', 'warning');
        return;
      }
      simConfig = {
        ...simConfig,
        winRate: Math.max(25, Math.min(80, Math.round(metrics.winRate))),
        avgRR: Math.max(0.6, Math.min(4.0, Math.round(Math.max(0.6, metrics.avgWinLossRatio) * 10) / 10)),
        tradesPerDay: Math.max(1, Math.min(8, Math.round(metrics.totalTrades / Math.max(1, metrics.totalTradingDays)))),
        seed: simConfig.seed + 17,
      };
      toast('Synced simulator inputs from your live trading statistics.', 'success');
      rerender();
    };

    const card = h(
      'section',
      { className: 'tz-card' },
      h(
        'div',
        { className: 'tz-card-header flex-wrap' },
        h(
          'div',
          { className: 'flex-col' },
          h('div', { className: 'tz-card-title' }, icon('target', 16), 'Challenge Pass-Rate Simulator'),
          h('div', { className: 'tz-card-subtitle' }, '260-run Monte Carlo evaluation forecast across a 90-day horizon'),
        ),
        h(
          'div',
          { className: 'flex items-center gap-2 flex-wrap' },
          h(
            'button',
            { type: 'button', className: 'tz-btn tz-btn-secondary tz-btn-sm', onClick: syncFromMyTrades },
            icon('refresh-cw', 13),
            'Sync My Stats',
          ),
          h(
            'button',
            {
              type: 'button',
              className: 'tz-btn tz-btn-ghost tz-btn-sm',
              onClick: () => {
                simConfig = { ...simConfig, seed: simConfig.seed + 101 };
                rerender();
              },
            },
            icon('zap', 13),
            'Re-Simulate',
          ),
        ),
      ),
      h(
        'div',
        { className: 'tz-card-body' },
        h(
          'div',
          { className: 'grid gap-5', style: { gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))' } },
          // Controls
          h(
            'div',
            { className: 'flex-col gap-3' },
            makeSlider('Win Rate %', simConfig.winRate, 25, 80, 1, `${simConfig.winRate}%`, (v) => (simConfig.winRate = v)),
            makeSlider('Avg R:R Ratio', simConfig.avgRR, 0.5, 4.0, 0.1, `${simConfig.avgRR.toFixed(1)}R`, (v) => (simConfig.avgRR = v)),
            makeSlider('Risk per Trade %', simConfig.riskPct, 0.25, 3.0, 0.25, `${simConfig.riskPct.toFixed(2)}%`, (v) => (simConfig.riskPct = v)),
            makeSlider('Trades / Day', simConfig.tradesPerDay, 1, 8, 1, `${simConfig.tradesPerDay}/day`, (v) => (simConfig.tradesPerDay = v)),
            h(
              'div',
              { className: 'grid grid-cols-2 gap-3' },
              makeSlider('Target %', simConfig.targetPct, 4, 15, 1, `${simConfig.targetPct}%`, (v) => (simConfig.targetPct = v)),
              makeSlider('Max DD %', simConfig.maxDdPct, 3, 15, 1, `${simConfig.maxDdPct}%`, (v) => (simConfig.maxDdPct = v)),
            ),
            h(
              'div',
              { className: 'grid grid-cols-2 gap-3' },
              makeSlider('Daily Loss %', simConfig.dailyLossLimitPct, 1, 10, 0.5, `${simConfig.dailyLossLimitPct.toFixed(2)}%`, (v) => (simConfig.dailyLossLimitPct = v)),
              makeSlider('Min Days', simConfig.minTradingDays, 1, 20, 1, `${simConfig.minTradingDays}d`, (v) => (simConfig.minTradingDays = v)),
            ),
            h(
              'div',
              { className: 'grid grid-cols-2 gap-3 items-end' },
              makeSlider('Max Consistency %', simConfig.maxConsistencyPct, 20, 100, 5, `${simConfig.maxConsistencyPct}%`, (v) => (simConfig.maxConsistencyPct = v)),
              h(
                'label',
                { className: 'tz-field' },
                h('span', { className: 'text-xs text-secondary font-medium' }, 'Drawdown Type'),
                h(
                  'select',
                  {
                    className: 'tz-select tz-select-sm',
                    onChange: (e: Event) => {
                      simConfig.drawdownType = (e.target as HTMLSelectElement).value as PropDrawdownType;
                      rerender();
                    },
                  },
                  h('option', { value: 'Trailing', selected: simConfig.drawdownType === 'Trailing' }, 'Trailing'),
                  h('option', { value: 'Static', selected: simConfig.drawdownType === 'Static' }, 'Static'),
                ),
              ),
            ),
          ),
          // Outputs + Chart
          h(
            'div',
            { className: 'flex-col gap-3 min-w-0' },
            h(
              'div',
              { className: 'grid grid-cols-3 gap-2' },
              h(
                'div',
                { style: { padding: '12px', borderRadius: 'var(--radius-md)', background: 'var(--bg-subtle)', border: '1px solid var(--border-subtle)' } },
                h('div', { className: 'text-2xs text-muted font-semibold uppercase' }, 'Pass Probability'),
                h('div', { className: clsx('text-2xl font-bold num', passTone), style: { marginTop: '2px' } }, `${simResult.passRate.toFixed(1)}%`),
                h('div', { className: 'tz-progress', style: { marginTop: '6px', height: '5px' } }, h('div', { className: 'tz-progress-bar', style: { width: `${simResult.passRate}%`, background: passBarColor } })),
              ),
              h(
                'div',
                { style: { padding: '12px', borderRadius: 'var(--radius-md)', background: 'var(--bg-subtle)', border: '1px solid var(--border-subtle)' } },
                h('div', { className: 'text-2xs text-muted font-semibold uppercase' }, 'Est. Days to Pass'),
                h('div', { className: 'text-2xl font-bold num text-primary', style: { marginTop: '2px' } }, simResult.expectedDays > 0 ? `${simResult.expectedDays}d` : '—'),
                h('div', { className: 'text-2xs text-muted', style: { marginTop: '4px' } }, `Fail: ${simResult.breachRate}% · TO: ${simResult.timeoutRate}%`),
              ),
              h(
                'div',
                { style: { padding: '12px', borderRadius: 'var(--radius-md)', background: 'var(--bg-subtle)', border: '1px solid var(--border-subtle)' } },
                h('div', { className: 'text-2xs text-muted font-semibold uppercase' }, 'Trade Expectancy'),
                h('div', { className: clsx('text-2xl font-bold num', simResult.expectancyR >= 0 ? 'text-profit' : 'text-loss'), style: { marginTop: '2px' } }, formatR(simResult.expectancyR)),
                h('div', { className: 'text-2xs text-muted', style: { marginTop: '4px' } }, privacy ? '••••/trade est' : `${formatPercent(simResult.expectancyR * simConfig.riskPct, 2, true)}/trade`),
              ),
            ),
            h(
              'div',
              { className: 'flex items-center justify-between gap-2 flex-wrap' },
              h('span', { className: 'text-xs font-semibold text-secondary' }, 'Simulated Account Equity Path (%)'),
              h(
                'div',
                { className: 'tz-segmented' },
                (['median', 'best', 'worst'] as const).map((mode) =>
                  h(
                    'button',
                    {
                      type: 'button',
                      className: activeSimPath === mode ? 'active' : '',
                      onClick: () => {
                        activeSimPath = mode;
                        rerender();
                      },
                    },
                    mode === 'median' ? 'Median Path' : mode === 'best' ? 'P85 Fast Pass' : 'P10 Stress',
                  ),
                ),
              ),
            ),
            chartBox,
          ),
        ),
      ),
    );

    if (pendingRafId !== null) cancelAnimationFrame(pendingRafId);
    pendingRafId = requestAnimationFrame(mountSimChart);
    return card;
  };

  const renderPropAccountCard = (acc: SyncedPropAccount): HTMLElement => {
    const state = getState();
    const cur = state.settings.currency;
    const privacy = state.settings.privacyMode || state.settings.defaultViewMode === 'privacy';
    const meta = FIRM_META[acc.firm] ?? { color: '#5B4AF6', softBg: 'rgba(91,74,246,0.12)', short: acc.firm.slice(0, 2).toUpperCase() };

    const targetPct = acc.profitTarget > 0 ? Math.max(0, Math.min(100, (acc.currentProfit / acc.profitTarget) * 100)) : 100;
    const dllPct = acc.dailyLossLimit > 0 ? Math.max(0, Math.min(100, (acc.currentDailyLoss / acc.dailyLossLimit) * 100)) : 0;
    const ddPct = acc.maxDrawdown > 0 ? Math.max(0, Math.min(100, (acc.currentDrawdown / acc.maxDrawdown) * 100)) : 0;
    const consRatio = acc.maxConsistencyPct > 0 ? Math.min(100, (acc.consistencyPct / acc.maxConsistencyPct) * 100) : 0;

    const dllTone = meterTone(dllPct);
    const ddTone = meterTone(ddPct);
    const consAlert = acc.consistencyPct > acc.maxConsistencyPct;
    const consNear = !consAlert && acc.consistencyPct >= acc.maxConsistencyPct * 0.8;
    const passForecast = estimatePassRate(acc);
    const totalPaid = acc.payouts.filter((p) => p.status === 'Paid').reduce((s, p) => s + p.amount, 0);

    const maxTicks = Math.min(acc.minTradingDays, 12);
    const tickEls = Array.from({ length: maxTicks }, (_, i) => {
      const done = i < acc.tradingDaysCompleted;
      return h('span', {
        title: `Trading day ${i + 1}`,
        style: {
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          width: '20px',
          height: '20px',
          borderRadius: 'var(--radius-xs)',
          fontSize: '10px',
          fontWeight: '700',
          border: `1px solid ${done ? 'var(--profit-border)' : 'var(--border)'}`,
          background: done ? 'var(--profit-bg)' : 'var(--bg-subtle)',
          color: done ? 'var(--profit-strong)' : 'var(--text-subtle)',
        },
      }, done ? '✓' : String(i + 1));
    });

    return h(
      'article',
      {
        className: 'tz-prop-card',
        style: { borderTop: `3px solid ${meta.color}` },
      },
      // Card Header
      h(
        'div',
        { className: 'flex items-start justify-between gap-2' },
        h(
          'div',
          { className: 'flex items-center gap-3 min-w-0' },
          h(
            'div',
            {
              style: {
                width: '40px',
                height: '40px',
                borderRadius: '10px',
                background: meta.softBg,
                color: meta.color,
                fontWeight: '800',
                fontSize: '13px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: '0',
                border: `1px solid color-mix(in srgb, ${meta.color} 25%, transparent)`,
              },
            },
            meta.short,
          ),
          h(
            'div',
            { className: 'flex-col min-w-0' },
            h(
              'div',
              { className: 'flex items-center gap-2 flex-wrap' },
              h('span', { className: 'font-bold text-primary' }, acc.firm),
              h('span', { className: 'tz-badge tz-badge-brand' }, acc.phase),
              h('span', { className: statusBadgeClass(acc.status) }, acc.status),
              acc.isSynced ? h('span', { className: 'tz-badge tz-badge-brand', title: 'Live-synced from linked trading account trades' }, 'Synced') : null,
            ),
            h('div', { className: 'text-xs text-muted truncate' }, acc.program),
          ),
        ),
        h(
          'div',
          { className: 'flex items-center gap-1 shrink-0' },
          h(
            'span',
            {
              className: clsx('tz-badge num', passForecast >= 75 ? 'tz-badge-win' : passForecast >= 45 ? 'tz-badge-warn' : 'tz-badge-loss'),
              title: 'Estimated pass/retention probability',
            },
            `${passForecast}% Forecast`,
          ),
          h(
            'button',
            {
              type: 'button',
              className: 'tz-btn tz-btn-ghost tz-btn-icon tz-btn-sm',
              title: 'Edit account rules',
              onClick: () => openAddPropModal(acc),
            },
            icon('edit-3', 14),
          ),
        ),
      ),

      // Balance & Account Size Snapshot
      h(
        'div',
        { className: 'tz-prop-stats-grid' },
        h(
          'div',
          { className: 'flex-col' },
          h('span', { className: 'text-2xs text-muted uppercase font-semibold' }, 'Balance / Size'),
          h(
            'span',
            { className: 'text-md font-bold num text-primary' },
            `${formatCurrency(acc.balance, cur, { compact: true, privacy })} `,
            h('span', { className: 'text-xs text-muted font-normal' }, `/ ${formatCurrency(acc.accountSize, cur, { compact: true, privacy })}`),
          ),
        ),
        h(
          'div',
          { className: 'flex-col text-right' },
          h('span', { className: 'text-2xs text-muted uppercase font-semibold' }, 'Cumulative P&L'),
          h(
            'span',
            { className: clsx('text-md font-bold num', acc.currentProfit >= 0 ? 'text-profit' : 'text-loss') },
            `${formatCurrency(acc.currentProfit, cur, { signed: true, privacy })} `,
            h('span', { className: 'text-xs font-medium' }, `(${formatPercent((acc.currentProfit / Math.max(1, acc.accountSize)) * 100, 1, true)})`),
          ),
        ),
      ),

      // Profit Target Meter
      h(
        'div',
        { className: 'tz-prop-meter' },
        h(
          'div',
          { className: 'flex items-center justify-between text-xs' },
          h('span', { className: 'font-semibold text-secondary' }, 'Profit Target'),
          h(
            'span',
            { className: clsx('num font-semibold', targetPct >= 100 ? 'text-profit' : 'text-primary') },
            `${formatCurrency(acc.currentProfit, cur, { signed: true, privacy })} / ${formatCurrency(acc.profitTarget, cur, { privacy })} (${targetPct.toFixed(0)}%)`,
          ),
        ),
        h(
          'div',
          { className: 'tz-progress tz-progress-lg' },
          h('div', {
            className: 'tz-progress-bar tz-progress-profit',
            style: { width: `${targetPct}%` },
          }),
        ),
      ),

      // Daily Loss Limit Meter
      h(
        'div',
        { className: 'tz-prop-meter' },
        h(
          'div',
          { className: 'flex items-center justify-between text-xs' },
          h('span', { className: 'font-semibold text-secondary' }, 'Daily Loss Limit'),
          h(
            'span',
            { className: clsx('num font-semibold', dllTone.text) },
            `${formatCurrency(acc.currentDailyLoss, cur, { privacy })} / ${formatCurrency(acc.dailyLossLimit, cur, { privacy })} (${dllPct.toFixed(0)}% used)`,
          ),
        ),
        h(
          'div',
          { className: 'tz-progress' },
          h('div', {
            className: 'tz-progress-bar',
            style: { width: `${Math.max(acc.currentDailyLoss > 0 ? 2 : 0, dllPct)}%`, background: dllTone.bar },
          }),
        ),
      ),

      // Max Trailing/Static Drawdown Meter
      h(
        'div',
        { className: 'tz-prop-meter' },
        h(
          'div',
          { className: 'flex items-center justify-between text-xs' },
          h(
            'span',
            { className: 'font-semibold text-secondary inline-flex items-center gap-1' },
            'Max Drawdown',
            h('span', { className: 'tz-pill-asset' }, acc.drawdownType),
          ),
          h(
            'span',
            { className: clsx('num font-semibold', ddTone.text) },
            `${formatCurrency(acc.currentDrawdown, cur, { privacy })} / ${formatCurrency(acc.maxDrawdown, cur, { privacy })} (${ddPct.toFixed(0)}%)`,
          ),
        ),
        h(
          'div',
          { className: 'tz-progress' },
          h('div', {
            className: 'tz-progress-bar',
            style: { width: `${Math.max(acc.currentDrawdown > 0 ? 2 : 0, ddPct)}%`, background: ddTone.bar },
          }),
        ),
      ),

      // Consistency Rule % Bar
      h(
        'div',
        { className: 'tz-prop-meter' },
        h(
          'div',
          { className: 'flex items-center justify-between text-xs' },
          h(
            'span',
            { className: 'font-semibold text-secondary inline-flex items-center gap-1' },
            'Consistency Rule',
            consAlert
              ? h('span', { className: 'tz-badge tz-badge-loss' }, 'Exceeds Cap')
              : consNear
                ? h('span', { className: 'tz-badge tz-badge-warn' }, 'Near Limit')
                : null,
          ),
          h(
            'span',
            { className: clsx('num font-semibold', consAlert ? 'text-loss' : consNear ? 'text-warn' : 'text-primary') },
            `${acc.consistencyPct.toFixed(1)}% / ${acc.maxConsistencyPct}% max`,
          ),
        ),
        h(
          'div',
          { className: 'tz-progress' },
          h('div', {
            className: 'tz-progress-bar',
            style: {
              width: `${consRatio}%`,
              background: consAlert ? 'var(--loss)' : consNear ? 'var(--warning)' : 'var(--brand)',
            },
          }),
        ),
      ),

      // Min Trading Days ticks
      h(
        'div',
        { className: 'flex items-center justify-between gap-2 flex-wrap' },
        h('span', { className: 'text-xs font-semibold text-secondary' }, `Min Trading Days (${acc.tradingDaysCompleted}/${acc.minTradingDays})`),
        h(
          'div',
          { className: 'flex items-center gap-1 flex-wrap' },
          ...tickEls,
          acc.minTradingDays > 12 ? h('span', { className: 'text-2xs text-muted' }, `+${acc.minTradingDays - 12}`) : null,
        ),
      ),

      // Payout History inline section
      h(
        'div',
        {
          style: {
            borderTop: '1px solid var(--border-subtle)',
            paddingTop: '10px',
            display: 'flex',
            flexDirection: 'column',
            gap: '6px',
          },
        },
        h(
          'div',
          { className: 'flex items-center justify-between' },
          h('span', { className: 'text-xs font-semibold text-secondary' }, `Payout History (${acc.payouts.length}) · Paid ${formatCurrency(totalPaid, cur, { compact: true, privacy })}`),
          acc.nextPayoutEligibleDate
            ? h('span', { className: 'text-2xs text-muted' }, `Next eligible: ${formatDate(acc.nextPayoutEligibleDate, 'short')}`)
            : null,
        ),
        acc.payouts.length === 0
          ? h('div', { className: 'text-xs text-subtle' }, 'No payouts recorded yet.')
          : h(
              'div',
              { className: 'flex-col gap-1' },
              ...acc.payouts.slice(0, 3).map((p) =>
                h(
                  'div',
                  {
                    className: 'flex items-center justify-between text-xs',
                    style: { padding: '5px 8px', borderRadius: 'var(--radius-sm)', background: 'var(--bg-subtle)' },
                  },
                  h('span', { className: 'text-muted num' }, `${formatDate(p.date, 'short')} · ${p.method ?? 'ACH'}`),
                  h(
                    'div',
                    { className: 'flex items-center gap-2' },
                    h('span', { className: 'font-semibold num text-profit' }, formatCurrency(p.amount, cur, { privacy })),
                    h('span', { className: payoutBadgeClass(p.status) }, p.status),
                  ),
                ),
              ),
            ),
      ),

      // Card Footer Actions
      h(
        'div',
        { className: 'flex items-center justify-between gap-2 flex-wrap', style: { marginTop: 'auto', paddingTop: '6px' } },
        h(
          'div',
          { className: 'flex items-center gap-2' },
          h(
            'button',
            {
              type: 'button',
              className: 'tz-btn tz-btn-primary tz-btn-sm',
              onClick: () => openRecordPayoutModal(acc),
            },
            icon('dollar-sign', 13),
            'Record Payout',
          ),
          acc.accountId && state.accounts.some((a) => a.id === acc.accountId)
            ? h(
                'button',
                {
                  type: 'button',
                  className: 'tz-btn tz-btn-secondary tz-btn-sm',
                  onClick: () => {
                    if (!getState().accounts.some((a) => a.id === acc.accountId)) {
                      toast('Linked trading account no longer exists.', 'warning');
                      return;
                    }
                    updateFilters({ accountIds: [acc.accountId] });
                    setRoute('trades');
                  },
                },
                icon('external-link', 13),
                'View Trades',
              )
            : null,
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'tz-btn tz-btn-ghost tz-btn-sm text-loss',
            title: 'Remove prop account tracker',
            onClick: () => {
              const confirmModal = mountModal({
                title: `Remove ${acc.firm} tracker?`,
                subtitle: `${acc.program} will be removed from PropFirm Sync (linked trades stay safe).`,
                size: 'sm',
                body: h('p', { className: 'text-sm text-secondary' }, 'Are you sure you want to remove this prop firm tracker card and its payout records?'),
                footer: [
                  h('button', { type: 'button', className: 'tz-btn tz-btn-secondary', onClick: () => confirmModal.close() }, 'Cancel'),
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'tz-btn tz-btn-danger',
                      onClick: () => {
                        updateState((s) => {
                          s.propAccounts = s.propAccounts.filter((p) => p.id !== acc.id);
                        });
                        toast(`Removed ${acc.firm} ${acc.program}`, 'info');
                        confirmModal.close();
                      },
                    },
                    'Remove',
                  ),
                ],
              });
            },
          },
          icon('trash-2', 13),
        ),
      ),
    );
  };

  const renderPayoutLedger = (accounts: SyncedPropAccount[]): HTMLElement => {
    const state = getState();
    const cur = state.settings.currency;
    const privacy = state.settings.privacyMode || state.settings.defaultViewMode === 'privacy';
    const rows = accounts
      .flatMap((acc) => acc.payouts.map((p) => ({ acc, p })))
      .sort((a, b) => b.p.date.localeCompare(a.p.date));

    if (rows.length === 0) {
      return h(
        'div',
        { className: 'tz-card' },
        h(
          'div',
          { className: 'tz-empty' },
          h('div', { className: 'tz-empty-icon' }, icon('wallet', 22)),
          h('div', { className: 'tz-empty-title' }, 'No payouts recorded yet'),
          h('div', { className: 'tz-empty-desc' }, 'Use "+ Record Payout" on any prop account card to track withdrawals, pending approvals, and bank deposits.'),
        ),
      );
    }

    const nextStatusMap: Record<PropFirmPayout['status'], { next: PropFirmPayout['status']; label: string }> = {
      Pending: { next: 'Approved', label: 'Approve' },
      Approved: { next: 'Paid', label: 'Mark Paid' },
      Paid: { next: 'Pending', label: 'Reopen' },
    };

    return h(
      'div',
      { className: 'tz-table-wrap' },
      h(
        'table',
        { className: 'tz-table' },
        h(
          'thead',
          null,
          h(
            'tr',
            null,
            h('th', null, 'Date'),
            h('th', null, 'Firm'),
            h('th', null, 'Program'),
            h('th', null, 'Method'),
            h('th', null, 'Status'),
            h('th', { className: 'text-right' }, 'Amount'),
            h('th', { className: 'text-right' }, 'Actions'),
          ),
        ),
        h(
          'tbody',
          null,
          ...rows.map(({ acc, p }) => {
            const transition = nextStatusMap[p.status];
            return h(
              'tr',
              null,
              h('td', { className: 'num text-muted' }, formatDate(p.date, 'medium')),
              h('td', null, h('span', { className: 'font-semibold' }, acc.firm)),
              h('td', { className: 'text-secondary' }, acc.program),
              h('td', { className: 'text-muted' }, p.method ?? 'ACH / Wire'),
              h('td', null, h('span', { className: payoutBadgeClass(p.status) }, p.status)),
              h('td', { className: 'text-right font-bold num text-profit' }, formatCurrency(p.amount, cur, { privacy })),
              h(
                'td',
                { className: 'text-right' },
                h(
                  'div',
                  { className: 'flex items-center justify-end gap-1' },
                  h(
                    'button',
                    {
                      type: 'button',
                      className: clsx('tz-btn tz-btn-sm', p.status === 'Paid' ? 'tz-btn-ghost' : 'tz-btn-secondary'),
                      onClick: () => {
                        const prevStatus = p.status;
                        const nextStatus = transition.next;
                        updateState((s) => {
                          const target = s.propAccounts.find((a) => a.id === acc.id);
                          const pay = target?.payouts.find((x) => x.id === p.id);
                          if (!target || !pay) return;
                          pay.status = nextStatus;
                          if (prevStatus !== 'Paid' && nextStatus === 'Paid') {
                            target.balance = round2(target.balance - pay.amount);
                          } else if (prevStatus === 'Paid' && nextStatus !== 'Paid') {
                            target.balance = round2(target.balance + pay.amount);
                          }
                        });
                        toast(`Payout marked ${nextStatus}.`, 'info');
                        rerender();
                      },
                    },
                    transition.label,
                  ),
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'tz-btn tz-btn-ghost tz-btn-icon tz-btn-sm text-loss',
                      title: 'Delete payout',
                      onClick: () => {
                        updateState((s) => {
                          const target = s.propAccounts.find((a) => a.id === acc.id);
                          if (!target) return;
                          const idx = target.payouts.findIndex((x) => x.id === p.id);
                          if (idx < 0) return;
                          const [removed] = target.payouts.splice(idx, 1);
                          if (removed.status === 'Paid') {
                            target.balance = round2(target.balance + removed.amount);
                          }
                        });
                        toast(`Deleted ${formatCurrency(p.amount, cur, { privacy })} payout from ${acc.firm}.`, 'info');
                        rerender();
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
    );
  };

  const renderContent = () => {
    container.innerHTML = '';
    const state = getState();
    const cur = state.settings.currency;
    const privacy = state.settings.privacyMode || state.settings.defaultViewMode === 'privacy';
    const allProps = state.propAccounts.map((p) =>
      syncPropAccountFromTrades(p, state.accounts, state.trades),
    );

    const nonBreached = allProps.filter((p) => p.status !== 'Breached');
    const totalCapital = nonBreached.reduce((s, p) => s + p.accountSize, 0);
    const fundedCount = nonBreached.filter((p) => p.phase === 'Funded').length;
    const evalCount = nonBreached.length - fundedCount;
    const activeCount = allProps.filter((p) => p.status === 'Active' || p.status === 'Warning').length;
    const paidPayouts = allProps.reduce(
      (s, p) => s + p.payouts.filter((x) => x.status === 'Paid').reduce((a, b) => a + b.amount, 0),
      0,
    );
    const pendingPayouts = allProps.reduce(
      (s, p) => s + p.payouts.filter((x) => x.status !== 'Paid').reduce((a, b) => a + b.amount, 0),
      0,
    );
    const activeProfitable = allProps.filter(
      (p) => (p.status === 'Active' || p.status === 'Warning') && p.currentProfit > 0,
    );
    const avgConsistency =
      activeProfitable.length > 0
        ? activeProfitable.reduce((s, p) => s + p.consistencyPct, 0) / activeProfitable.length
        : 0;
    const alertsCount = allProps.filter(
      (p) =>
        p.status !== 'Passed' &&
        (p.status === 'Warning' ||
          p.status === 'Breached' ||
          p.consistencyPct >= p.maxConsistencyPct * 0.8 ||
          (p.dailyLossLimit > 0 && p.currentDailyLoss / p.dailyLossLimit >= 0.7) ||
          (p.maxDrawdown > 0 && p.currentDrawdown / p.maxDrawdown >= 0.75)),
    ).length;

    const filtered = allProps.filter((p) => {
      if (activeFirmFilter !== 'All' && p.firm !== activeFirmFilter) return false;
      if (activeStatusFilter !== 'All' && p.status !== activeStatusFilter) return false;
      return true;
    });

    const page = h(
      'div',
      { className: 'page-container animate-fade-in' },
      // Header
      h(
        'div',
        { className: 'page-header' },
        h(
          'div',
          { className: 'flex-col' },
          h('h1', { className: 'page-title' }, 'PropFirm Sync'),
          h('p', { className: 'page-subtitle' }, 'Live rule guardrails, consistency audits, payout tracking & Monte Carlo challenge forecasts.'),
        ),
        h(
          'div',
          { className: 'page-actions' },
          h(
            'button',
            {
              type: 'button',
              className: 'tz-btn tz-btn-secondary',
              onClick: () => {
                activePageTab = 'simulator';
                rerender();
              },
            },
            icon('target', 15),
            'Pass Simulator',
          ),
          h(
            'button',
            { type: 'button', className: 'tz-btn tz-btn-primary', onClick: () => openAddPropModal() },
            icon('plus', 15),
            'Add Prop Account',
          ),
        ),
      ),

      // Top KPI Strip (5 cards)
      h(
        'div',
        { className: 'dashboard-kpi-grid-5' },
        h(
          'div',
          { className: 'tz-kpi-card' },
          h('div', { className: 'tz-kpi-header' }, h('span', { className: 'tz-kpi-label' }, 'Total Capital'), h('span', { className: 'tz-kpi-icon' }, icon('building-2', 16))),
          h('div', { className: 'tz-kpi-value' }, formatCurrency(totalCapital, cur, { compact: true, privacy })),
          h('div', { className: 'tz-kpi-meta' }, h('span', null, `${fundedCount} Funded · ${evalCount} Eval`)),
        ),
        h(
          'div',
          { className: 'tz-kpi-card' },
          h('div', { className: 'tz-kpi-header' }, h('span', { className: 'tz-kpi-label' }, 'Active Accounts'), h('span', { className: 'tz-kpi-icon' }, icon('shield-check', 16))),
          h('div', { className: 'tz-kpi-value' }, `${activeCount} / ${allProps.length}`),
          h('div', { className: 'tz-kpi-meta' }, h('span', { className: 'tz-badge tz-badge-win' }, `${allProps.filter((p) => p.status === 'Passed').length} Passed`)),
        ),
        h(
          'div',
          { className: 'tz-kpi-card' },
          h('div', { className: 'tz-kpi-header' }, h('span', { className: 'tz-kpi-label' }, 'Total Payouts'), h('span', { className: 'tz-kpi-icon', style: { color: 'var(--profit-strong)' } }, icon('dollar-sign', 16))),
          h('div', { className: 'tz-kpi-value text-profit' }, formatCurrency(paidPayouts, cur, { compact: true, privacy })),
          h('div', { className: 'tz-kpi-meta' }, h('span', null, pendingPayouts > 0 ? `+${formatCurrency(pendingPayouts, cur, { compact: true, privacy })} approved/pending` : 'All settled')),
        ),
        h(
          'div',
          { className: 'tz-kpi-card' },
          h('div', { className: 'tz-kpi-header' }, h('span', { className: 'tz-kpi-label' }, 'Avg Consistency'), h('span', { className: 'tz-kpi-icon' }, icon('activity', 16))),
          h('div', { className: clsx('tz-kpi-value', avgConsistency <= 35 ? 'text-profit' : 'text-warn') }, formatPercent(avgConsistency, 1)),
          h('div', { className: 'tz-kpi-meta' }, h('span', null, 'Best-day profit share avg')),
        ),
        h(
          'div',
          { className: 'tz-kpi-card' },
          h('div', { className: 'tz-kpi-header' }, h('span', { className: 'tz-kpi-label' }, 'Guardrail Alerts'), h('span', { className: 'tz-kpi-icon', style: { color: alertsCount > 0 ? 'var(--warning-strong)' : 'var(--profit-strong)' } }, icon('alert-triangle', 16))),
          h('div', { className: clsx('tz-kpi-value', alertsCount > 0 ? 'text-warn' : 'text-profit') }, String(alertsCount)),
          h('div', { className: 'tz-kpi-meta' }, h('span', null, alertsCount > 0 ? 'Review near-limit rules' : 'All limits healthy')),
        ),
      ),

      // Tabs
      h(
        'div',
        { className: 'tz-tabs' },
        (
          [
            { id: 'accounts', label: `Accounts & Rules (${allProps.length})`, ic: 'shield' },
            { id: 'simulator', label: 'Challenge Pass Simulator', ic: 'target' },
            { id: 'payouts', label: 'Payout Ledger', ic: 'wallet' },
          ] as const
        ).map((t) =>
          h(
            'button',
            {
              type: 'button',
              className: clsx('tz-tab', activePageTab === t.id && 'tz-tab-active'),
              onClick: () => {
                activePageTab = t.id;
                rerender();
              },
            },
            icon(t.ic, 14),
            t.label,
          ),
        ),
      ),
    );

    if (activePageTab === 'accounts') {
      // Firm + Status Filter Row
      page.appendChild(
        h(
          'div',
          { className: 'flex items-center justify-between gap-3 flex-wrap' },
          h(
            'div',
            { className: 'flex items-center gap-2 flex-wrap' },
            ...(['All', ...FIRM_LIST] as const).map((firm) =>
              h(
                'button',
                {
                  type: 'button',
                  className: clsx('tz-chip', activeFirmFilter === firm && 'tz-chip-active'),
                  onClick: () => {
                    activeFirmFilter = firm;
                    rerender();
                  },
                },
                firm,
              ),
            ),
          ),
          h(
            'div',
            { className: 'tz-segmented' },
            ...(['All', ...STATUS_OPTIONS] as const).map((st) =>
              h(
                'button',
                {
                  type: 'button',
                  className: activeStatusFilter === st ? 'active' : '',
                  onClick: () => {
                    activeStatusFilter = st;
                    rerender();
                  },
                },
                st,
              ),
            ),
          ),
        ),
      );

      if (filtered.length === 0) {
        page.appendChild(
          h(
            'div',
            { className: 'tz-card' },
            h(
              'div',
              { className: 'tz-empty' },
              h('div', { className: 'tz-empty-icon' }, icon('shield', 22)),
              h('div', { className: 'tz-empty-title' }, 'No matching prop accounts'),
              h('div', { className: 'tz-empty-desc' }, 'Adjust the firm or status filter, or add a new FTMO, TopStep, Apex, FundedNext, or MyFundedFutures account.'),
              h(
                'div',
                { className: 'flex gap-2', style: { marginTop: '6px' } },
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'tz-btn tz-btn-secondary tz-btn-sm',
                    onClick: () => {
                      activeFirmFilter = 'All';
                      activeStatusFilter = 'All';
                      rerender();
                    },
                  },
                  'Reset Filters',
                ),
                h(
                  'button',
                  { type: 'button', className: 'tz-btn tz-btn-primary tz-btn-sm', onClick: () => openAddPropModal() },
                  'Add Prop Account',
                ),
              ),
            ),
          ),
        );
      } else {
        page.appendChild(
          h(
            'div',
            {
              className: 'grid gap-4',
              style: { gridTemplateColumns: 'repeat(auto-fill, minmax(420px, 1fr))' },
            },
            ...filtered.map(renderPropAccountCard),
          ),
        );
      }

      // Include live Challenge Pass Simulator below account cards for instant discovery
      page.appendChild(renderSimulatorCard());
    } else if (activePageTab === 'simulator') {
      page.appendChild(renderSimulatorCard());
    } else {
      page.appendChild(renderPayoutLedger(allProps));
    }

    container.appendChild(page);
  };

  renderContent();
  return destroyCharts;
}
