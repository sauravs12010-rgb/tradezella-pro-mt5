import { computeDashboardMetrics } from '../utils/analytics';
import { formatCurrency, formatNumber, formatPercent, formatR } from '../utils/formatters';
import { clsx, h, mountModal, toast } from '../lib/dom';
import { icon } from '../lib/icons';
import { type AreaPoint, type ChartHandle, renderAreaChart } from '../lib/charts';
import { getFilteredTrades, getState } from '../lib/store';

/* ==========================================================================
   Zella University & Free Trading Calculators
   ========================================================================== */

type ToolTab = 'calculator' | 'compounding' | 'university';
type CalcAsset = 'Stocks' | 'Futures' | 'Forex' | 'Crypto';
type UniCategory = 'All' | 'Psychology' | 'Execution' | 'Risk' | 'Playbooks' | 'Prop Firms';

interface LearningModule {
  id: string;
  title: string;
  category: Exclude<UniCategory, 'All'>;
  duration: string;
  level: 'Beginner' | 'Intermediate' | 'Pro';
  summary: string;
  takeaways: string[];
}

const PROGRESS_KEY = 'tz_university_progress_v1';

const FUTURES_PRESETS = [
  { label: 'NQ ($20/pt)', pointVal: 20, entry: 21420, sl: 21395, tp: 21480 },
  { label: 'MNQ ($2/pt)', pointVal: 2, entry: 21420, sl: 21395, tp: 21480 },
  { label: 'ES ($50/pt)', pointVal: 50, entry: 6012, sl: 6004, tp: 6032 },
  { label: 'MES ($5/pt)', pointVal: 5, entry: 6012, sl: 6004, tp: 6032 },
  { label: 'GC ($100/pt)', pointVal: 100, entry: 2645, sl: 2639, tp: 2660 },
  { label: 'CL ($1000/pt)', pointVal: 1000, entry: 70.5, sl: 69.9, tp: 72.0 },
];

const MODULES: LearningModule[] = [
  {
    id: 'mod-1',
    title: 'Mastering R-Multiple Thinking',
    category: 'Risk',
    duration: '12 min',
    level: 'Beginner',
    summary: 'Stop obsessing over dollar fluctuations. Normalize every trade around 1R initial risk to compare setups objectively.',
    takeaways: [
      'Always define stop-loss risk in dollars before pressing Buy or Sell.',
      'A 45% win-rate trader averaging +2.4R wins vs -1.0R losses outperforms a 70% scalper with skewed risk.',
      'Switch the topbar View Switcher to "R-Multiple" during live sessions to stay emotionally detached.',
    ],
  },
  {
    id: 'mod-2',
    title: 'Eliminating Revenge Trading & Rapid Re-Entries',
    category: 'Psychology',
    duration: '15 min',
    level: 'Intermediate',
    summary: 'Build a biological cooldown protocol when cortisol spikes after a stop-out or unexpected news candle.',
    takeaways: [
      'Flag every trade opened within 25 minutes of a loss — measure its real expectancy inside Zella AI.',
      'Implement a hard 20-minute screen lock after losing -1.5R in a single session.',
      'Never double lot size immediately following a red trade to "make it back faster".',
    ],
  },
  {
    id: 'mod-3',
    title: 'Designing High-Expectancy Playbooks',
    category: 'Playbooks',
    duration: '18 min',
    level: 'Intermediate',
    summary: 'Document clear Market Condition, Entry, Exit, and Risk rules so you can score rule adherence systematically.',
    takeaways: [
      'Separate A+ playbook trades from impulse trades inside Reports.',
      'Track Missed Trades separately to validate edge without polluting equity P&L.',
      'Audit rule-by-rule win rate: drop rules that add friction without lifting expectancy.',
    ],
  },
  {
    id: 'mod-4',
    title: 'Decoding MAE, MFE & The Zella Scale',
    category: 'Execution',
    duration: '14 min',
    level: 'Pro',
    summary: 'Quantify heat taken during winning trades (MAE) and money left on the table after exits (MFE).',
    takeaways: [
      'If winners consistently pull back only 0.3R before exploding, you can tighten initial stops responsibly.',
      'Track Zella Exit Scale below 60% to identify premature exits driven by fear.',
      'Test a 50% partial exit + trailing stop in Trade Replay before modifying live execution.',
    ],
  },
  {
    id: 'mod-5',
    title: 'Passing Prop Firm Trailing Drawdowns',
    category: 'Prop Firms',
    duration: '16 min',
    level: 'Intermediate',
    summary: 'Understand the mathematical trap of intraday trailing drawdown and how consistency caps shape daily profit targets.',
    takeaways: [
      'Risk 0.5%–0.75% per trade during evaluations; high variance kills more funded runs than low win rate.',
      'Respect best-day consistency caps (typically 30–40%) by locking gains once hitting 1/4 of target.',
      'Use the PropFirm Sync Challenge Simulator to stress-test P10 drawdown sequences.',
    ],
  },
  {
    id: 'mod-6',
    title: 'Pre-Market Routine: Start My Day Protocol',
    category: 'Psychology',
    duration: '10 min',
    level: 'Beginner',
    summary: 'Win the session before the 9:30 AM ET opening bell by anchoring bias, invalidation levels, and max daily loss.',
    takeaways: [
      'Check High-Impact economic releases (CPI, NFP, FOMC, Powell) before sizing morning positions.',
      'Write concrete If/Then scenarios rather than vague market predictions.',
      'Commit to your daily checklist and finish EOD reflection to extend your Progress Tracker streak.',
    ],
  },
  {
    id: 'mod-7',
    title: 'Time-of-Day & Session Edge Mapping',
    category: 'Execution',
    duration: '13 min',
    level: 'Intermediate',
    summary: 'Discover your golden trading windows and eliminate midday chop that quietly bleeds commissions and focus.',
    takeaways: [
      'Audit hourly profitability in Reports → Date & Time once you reach 40+ trades.',
      'Many futures traders earn 85%+ of monthly net profit in the first 90 minutes of NY Open.',
      'Pair your weakest hour with an AI Risk Agent reminder to step away.',
    ],
  },
  {
    id: 'mod-8',
    title: 'Scaling Safely With Compounding Expectancy',
    category: 'Risk',
    duration: '11 min',
    level: 'Pro',
    summary: 'Grow position size smoothly as account equity hits confirmed high-water marks — and step down smoothly in drawdown.',
    takeaways: [
      'Never scale size solely off one lucky winning streak; wait for 20+ sample trades.',
      'Reduce risk per trade by 25–50% once equity drops more than 4% from peak.',
      'Use the Compounding Simulator to see how small win-rate gains multiply over 12 months.',
    ],
  },
  {
    id: 'mod-9',
    title: 'Building Payout Discipline on Funded Accounts',
    category: 'Prop Firms',
    duration: '9 min',
    level: 'Pro',
    summary: 'Transition your mindset from passing evaluations to reliably withdrawing monthly payouts across multiple accounts.',
    takeaways: [
      'Always leave a healthy drawdown cushion above the payout threshold before requesting withdrawals.',
      'Log every payout, activation fee, and reset to track true Prop Firm ROI.',
      'Copy-trading identical A+ risk beats forcing separate setups on different firms.',
    ],
  },
  {
    id: 'mod-10',
    title: 'Backtesting Without Hindsight Bias',
    category: 'Playbooks',
    duration: '17 min',
    level: 'Intermediate',
    summary: 'Run 100-bar blind replay drills in Backtesting Studio to build statistical trust in your execution rules.',
    takeaways: [
      'Step bar-by-bar at realistic pace and record every rule check honestly.',
      'Compare Backtest Win % & PF against Live Playbook metrics inside Playbook Detail.',
      'Large gaps between Backtest and Live usually reveal emotional execution errors, not strategy failure.',
    ],
  },
];

const VALID_MODULE_IDS = new Set(MODULES.map((m) => m.id));

const MAX_ACCOUNT_SIZE = 100_000_000;
const MAX_RISK_PCT = 100;
const MAX_RISK_USD = 10_000_000;
const MAX_PRICE = 10_000_000;
const MAX_POINT_VALUE = 100_000;
const MAX_PIP_VALUE = 10_000;
const MAX_SIM_START = 100_000_000;
const MAX_AVG_WIN_R = 20;
const MAX_AVG_LOSS_R = 10;
const MAX_MONTHLY_FACTOR = 10;
const MAX_SIM_BALANCE = 1e12;

function loadCompleted(): Set<string> {
  try {
    const raw = localStorage.getItem(PROGRESS_KEY);
    if (raw) {
      const arr = JSON.parse(raw) as unknown;
      if (Array.isArray(arr)) {
        return new Set(arr.filter((id): id is string => typeof id === 'string' && VALID_MODULE_IDS.has(id)));
      }
    }
  } catch {
    // ignore
  }
  return new Set(['mod-1', 'mod-6']);
}

function saveCompleted(set: Set<string>): void {
  try {
    localStorage.setItem(PROGRESS_KEY, JSON.stringify([...set]));
  } catch {
    // ignore
  }
}

let activeToolTab: ToolTab = 'calculator';
let activeUniCat: UniCategory = 'All';

/* Position Size Calculator State */
let calcAsset: CalcAsset = 'Futures';
let calcAccountSize = 50000;
let calcRiskMode: 'pct' | 'usd' = 'pct';
let calcRiskPct = 1.0;
let calcRiskUsd = 500;
let calcEntry = 21420;
let calcStop = 21395;
let calcTarget = 21480;
let calcPointValue = 20; // Futures $/pt or Forex $/pip per standard lot
let calcPipSize = 0.0001; // Forex pip size (0.0001 standard, 0.01 JPY)

/* Compounding Simulator State */
let compStart = 50000;
let compWinRate = 55;
let compAvgWinR = 1.9;
let compAvgLossR = 1.0;
let compRiskPct = 1.0;
let compTradesPerMonth = 32;
let compScenario: 'conservative' | 'base' | 'optimistic' = 'base';

export function renderResourcesPage(container: HTMLElement): () => void {
  let disposed = false;
  let activeModal: { close: () => void } | null = null;
  const completed = loadCompleted();
  const chartHandles: ChartHandle[] = [];
  const destroyCharts = () => {
    while (chartHandles.length > 0) chartHandles.pop()?.destroy();
  };

  const rerender = () => {
    if (disposed || !container.isConnected) return;
    destroyCharts();
    renderContent();
  };

  const openModuleModal = (mod: LearningModule) => {
    if (disposed) return;
    activeModal?.close();
    const isDone = completed.has(mod.id);
    const modal = mountModal({
      title: mod.title,
      subtitle: `${mod.category} · ${mod.duration} · ${mod.level}`,
      size: 'md',
      onClose: () => {
        if (activeModal === modal) activeModal = null;
      },
      body: h(
        'div',
        { className: 'flex-col gap-4' },
        h('p', { className: 'text-sm text-secondary', style: { lineHeight: '1.6' } }, mod.summary),
        h(
          'div',
          { style: { padding: '14px', borderRadius: 'var(--radius-md)', background: 'var(--brand-soft)', border: '1px solid var(--brand-border)' } },
          h('div', { className: 'text-xs font-bold uppercase text-brand', style: { marginBottom: '8px' } }, 'Key Actionable Takeaways'),
          h(
            'ul',
            { style: { margin: '0', paddingLeft: '18px', display: 'flex', flexDirection: 'column', gap: '6px' } },
            ...mod.takeaways.map((tk) => h('li', { className: 'text-sm text-primary' }, tk)),
          ),
        ),
      ),
      footer: [
        h('button', { type: 'button', className: 'tz-btn tz-btn-secondary', onClick: () => modal.close() }, 'Close'),
        h(
          'button',
          {
            type: 'button',
            className: clsx('tz-btn', isDone ? 'tz-btn-ghost' : 'tz-btn-primary'),
            onClick: () => {
              if (disposed) {
                modal.close();
                return;
              }
              if (completed.has(mod.id)) completed.delete(mod.id);
              else completed.add(mod.id);
              saveCompleted(completed);
              toast(completed.has(mod.id) ? `Completed "${mod.title}"!` : 'Marked lesson incomplete.', 'success');
              modal.close();
              rerender();
            },
          },
          icon('check', 14),
          isDone ? 'Mark Incomplete' : 'Mark Completed',
        ),
      ],
    });
    activeModal = modal;
  };

  const renderCalculator = (): HTMLElement => {
    const validPrices =
      Number.isFinite(calcEntry) &&
      Number.isFinite(calcStop) &&
      Number.isFinite(calcTarget) &&
      calcEntry > 0 &&
      calcStop > 0 &&
      calcTarget > 0;
    const stopDist = validPrices ? Math.abs(calcEntry - calcStop) : 0;
    const tpDist = validPrices ? Math.abs(calcTarget - calcEntry) : 0;
    const isNeutralDir = !validPrices || stopDist === 0;
    const isShort = !isNeutralDir && calcStop > calcEntry;
    const riskDollars = Math.max(
      0,
      calcRiskMode === 'pct' ? (calcAccountSize * calcRiskPct) / 100 : calcRiskUsd,
    );
    const minStopDist = calcAsset === 'Stocks' ? 0.001 : calcAsset === 'Crypto' ? 1e-6 : 0;
    const stopTooSmall =
      validPrices && stopDist > 0 && minStopDist > 0 && stopDist < minStopDist;

    const unitLabel =
      calcAsset === 'Futures' ? 'Contracts' : calcAsset === 'Forex' ? 'Std Lots' : calcAsset === 'Crypto' ? 'Units' : 'Shares';

    let units = 0;
    let riskPerUnit = 0;
    let distDisplay = '';

    if (validPrices && stopDist > 0 && !stopTooSmall) {
      if (calcAsset === 'Futures') {
        riskPerUnit = stopDist * calcPointValue;
        units = riskPerUnit > 0 ? Math.max(0, Math.floor(riskDollars / riskPerUnit)) : 0;
        distDisplay = `${formatNumber(stopDist, 2)} pts`;
      } else if (calcAsset === 'Forex') {
        const pipSize = calcPipSize > 0 ? calcPipSize : 0.0001;
        const pips = stopDist / pipSize;
        riskPerUnit = pips * calcPointValue;
        units = riskPerUnit > 0 ? Math.max(0, Math.floor((riskDollars / riskPerUnit) * 100) / 100) : 0;
        distDisplay = `${formatNumber(pips, 1)} pips`;
      } else if (calcAsset === 'Crypto') {
        riskPerUnit = Math.max(1e-6, stopDist);
        units = Math.max(0, Math.floor((riskDollars / riskPerUnit) * 1000) / 1000);
        distDisplay = `${formatCurrency(stopDist, 'USD')} (${formatPercent((stopDist / calcEntry) * 100, 2)})`;
      } else {
        riskPerUnit = Math.max(1e-4, stopDist);
        units = Math.max(0, Math.floor(riskDollars / riskPerUnit));
        distDisplay = `${formatCurrency(stopDist, 'USD')} (${formatPercent((stopDist / calcEntry) * 100, 2)})`;
      }
      if (!Number.isFinite(units)) units = 0;
    }

    const actualRisk = Math.max(
      0,
      calcAsset === 'Forex'
        ? units * (stopDist / (calcPipSize > 0 ? calcPipSize : 0.0001)) * calcPointValue
        : units * riskPerUnit,
    );
    const rewardPerUnit =
      calcAsset === 'Forex'
        ? (tpDist / (calcPipSize > 0 ? calcPipSize : 0.0001)) * calcPointValue
        : calcAsset === 'Futures'
          ? tpDist * calcPointValue
          : tpDist;
    const tpAligned = !isNeutralDir && ((isShort && calcTarget < calcEntry) || (!isShort && calcTarget > calcEntry));
    const rrRatio = !isNeutralDir && !stopTooSmall && stopDist > 0 && tpAligned ? tpDist / stopDist : 0;
    const potentialReward = tpAligned && !stopTooSmall ? Math.max(0, units * rewardPerUnit) : 0;
    const breakevenWr = rrRatio > 0 ? (1 / (1 + rrRatio)) * 100 : 100;

    const totalBar = actualRisk + potentialReward;
    const hasVisualBar = totalBar > 0 && Number.isFinite(totalBar);
    const lossBarPct = hasVisualBar ? Math.round((actualRisk / totalBar) * 100) : 0;
    const winBarPct = hasVisualBar ? 100 - lossBarPct : 0;

    const numField = (
      label: string,
      val: number,
      step: string,
      onCommit: (n: number) => void,
      bounds?: { min?: number; max?: number },
    ) =>
      h(
        'label',
        { className: 'tz-field' },
        h('span', { className: 'tz-label' }, label),
        h('input', {
          type: 'number',
          step,
          min: bounds?.min,
          max: bounds?.max,
          className: 'tz-input num',
          value: String(val),
          onChange: (e: Event) => {
            const input = e.target as HTMLInputElement;
            const raw = input.value.trim();
            if (raw === '') {
              input.value = String(val);
              return;
            }
            const parsed = Number(raw);
            if (!Number.isFinite(parsed)) {
              input.value = String(val);
              return;
            }
            onCommit(parsed);
            rerender();
          },
        }),
      );

    return h(
      'div',
      { className: 'grid gap-4', style: { gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))' } },
      // Inputs Card
      h(
        'div',
        { className: 'tz-card' },
        h(
          'div',
          { className: 'tz-card-header flex-wrap' },
          h('span', { className: 'tz-card-title' }, icon('sliders', 16), 'Position Size Inputs'),
          h(
            'button',
            {
              type: 'button',
              className: 'tz-btn tz-btn-ghost tz-btn-sm',
              onClick: () => {
                const st = getState();
                const selectedIds = st.filters.accountIds;
                const relevantAccounts =
                  selectedIds.length > 0
                    ? st.accounts.filter((a) => selectedIds.includes(a.id))
                    : st.accounts.filter((a) => !a.archived);
                const liveBal = relevantAccounts.reduce(
                  (sum, a) => sum + (typeof a.balance === 'number' && Number.isFinite(a.balance) ? a.balance : 0),
                  0,
                );
                if (typeof liveBal === 'number' && Number.isFinite(liveBal) && liveBal > 0) {
                  calcAccountSize = Math.min(MAX_ACCOUNT_SIZE, Math.max(100, Math.round(liveBal)));
                  toast(`Loaded balance ${formatCurrency(calcAccountSize, 'USD')}`, 'info');
                  rerender();
                } else {
                  toast('No matching active account with a positive balance.', 'warning');
                }
              },
            },
            'Use Account Balance',
          ),
        ),
        h(
          'div',
          { className: 'tz-card-body flex-col gap-3' },
          h(
            'div',
            { className: 'tz-segmented w-full' },
            ...(['Stocks', 'Futures', 'Forex', 'Crypto'] as CalcAsset[]).map((ac) =>
              h(
                'button',
                {
                  type: 'button',
                  className: clsx('flex-1', calcAsset === ac && 'active'),
                  onClick: () => {
                    calcAsset = ac;
                    if (ac === 'Stocks') {
                      calcEntry = 140;
                      calcStop = 136.5;
                      calcTarget = 149;
                    } else if (ac === 'Futures') {
                      calcEntry = 21420;
                      calcStop = 21395;
                      calcTarget = 21480;
                      calcPointValue = 20;
                    } else if (ac === 'Forex') {
                      calcEntry = 1.0485;
                      calcStop = 1.0465;
                      calcTarget = 1.0535;
                      calcPipSize = 0.0001;
                      calcPointValue = 10;
                    } else {
                      calcEntry = 98500;
                      calcStop = 97200;
                      calcTarget = 101800;
                    }
                    rerender();
                  },
                },
                ac,
              ),
            ),
          ),
          calcAsset === 'Futures'
            ? h(
                'div',
                { className: 'flex items-center gap-1 flex-wrap' },
                ...FUTURES_PRESETS.map((pr) =>
                  h(
                    'button',
                    {
                      type: 'button',
                      className: clsx('tz-chip', calcPointValue === pr.pointVal && calcEntry === pr.entry && 'tz-chip-active'),
                      style: { height: '24px', fontSize: '11px' },
                      onClick: () => {
                        calcPointValue = pr.pointVal;
                        calcEntry = pr.entry;
                        calcStop = pr.sl;
                        calcTarget = pr.tp;
                        rerender();
                      },
                    },
                    pr.label,
                  ),
                ),
              )
            : calcAsset === 'Forex'
              ? h(
                  'div',
                  { className: 'flex items-center gap-1 flex-wrap' },
                  h(
                    'button',
                    {
                      type: 'button',
                      className: clsx('tz-chip', calcPipSize === 0.0001 && 'tz-chip-active'),
                      style: { height: '24px', fontSize: '11px' },
                      onClick: () => {
                        calcPipSize = 0.0001;
                        calcEntry = 1.0485;
                        calcStop = 1.0465;
                        calcTarget = 1.0535;
                        rerender();
                      },
                    },
                    'Standard (0.0001)',
                  ),
                  h(
                    'button',
                    {
                      type: 'button',
                      className: clsx('tz-chip', calcPipSize === 0.01 && 'tz-chip-active'),
                      style: { height: '24px', fontSize: '11px' },
                      onClick: () => {
                        calcPipSize = 0.01;
                        calcEntry = 156.5;
                        calcStop = 156.2;
                        calcTarget = 157.25;
                        rerender();
                      },
                    },
                    'JPY Pair (0.01)',
                  ),
                )
              : null,
          h(
            'div',
            { className: 'grid grid-cols-2 gap-3' },
            numField(
              'Account Size ($)',
              calcAccountSize,
              '500',
              (n) => (calcAccountSize = Math.min(MAX_ACCOUNT_SIZE, Math.max(100, n))),
              { min: 100, max: MAX_ACCOUNT_SIZE },
            ),
            h(
              'div',
              { className: 'tz-field' },
              h(
                'div',
                { className: 'flex items-center justify-between' },
                h('span', { className: 'tz-label' }, calcRiskMode === 'pct' ? 'Risk (%)' : 'Risk ($)'),
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'text-2xs text-brand font-bold',
                    style: { border: '0', background: 'transparent', padding: '0' },
                    onClick: () => {
                      calcRiskMode = calcRiskMode === 'pct' ? 'usd' : 'pct';
                      rerender();
                    },
                  },
                  `Switch to ${calcRiskMode === 'pct' ? '$' : '%'}`,
                ),
              ),
              calcRiskMode === 'pct'
                ? h('input', {
                    type: 'number',
                    step: '0.1',
                    min: 0.05,
                    max: MAX_RISK_PCT,
                    className: 'tz-input num',
                    value: String(calcRiskPct),
                    onChange: (e: Event) => {
                      const input = e.target as HTMLInputElement;
                      const raw = input.value.trim();
                      const parsed = Number(raw);
                      if (raw === '' || !Number.isFinite(parsed)) {
                        input.value = String(calcRiskPct);
                        return;
                      }
                      calcRiskPct = Math.min(MAX_RISK_PCT, Math.max(0.05, parsed));
                      rerender();
                    },
                  })
                : h('input', {
                    type: 'number',
                    step: '50',
                    min: 1,
                    max: MAX_RISK_USD,
                    className: 'tz-input num',
                    value: String(calcRiskUsd),
                    onChange: (e: Event) => {
                      const input = e.target as HTMLInputElement;
                      const raw = input.value.trim();
                      const parsed = Number(raw);
                      if (raw === '' || !Number.isFinite(parsed)) {
                        input.value = String(calcRiskUsd);
                        return;
                      }
                      calcRiskUsd = Math.min(MAX_RISK_USD, Math.max(1, parsed));
                      rerender();
                    },
                  }),
            ),
          ),
          h(
            'div',
            { className: 'grid grid-cols-3 gap-2' },
            numField(
              'Entry Price',
              calcEntry,
              calcAsset === 'Forex' ? String(calcPipSize) : '0.25',
              (n) => (calcEntry = Math.min(MAX_PRICE, Math.max(0.00001, n))),
              { min: 0.00001, max: MAX_PRICE },
            ),
            numField(
              'Stop Loss',
              calcStop,
              calcAsset === 'Forex' ? String(calcPipSize) : '0.25',
              (n) => (calcStop = Math.min(MAX_PRICE, Math.max(0.00001, n))),
              { min: 0.00001, max: MAX_PRICE },
            ),
            numField(
              'Take Profit',
              calcTarget,
              calcAsset === 'Forex' ? String(calcPipSize) : '0.25',
              (n) => (calcTarget = Math.min(MAX_PRICE, Math.max(0.00001, n))),
              { min: 0.00001, max: MAX_PRICE },
            ),
          ),
          calcAsset === 'Futures'
            ? numField(
                'Point Value ($ per 1.0 pt)',
                calcPointValue,
                '1',
                (n) => (calcPointValue = Math.min(MAX_POINT_VALUE, Math.max(0.5, n))),
                { min: 0.5, max: MAX_POINT_VALUE },
              )
            : calcAsset === 'Forex'
              ? numField(
                  `Pip Value ($ / pip per std lot · pip=${calcPipSize})`,
                  calcPointValue,
                  '0.5',
                  (n) => (calcPointValue = Math.min(MAX_PIP_VALUE, Math.max(0.01, n))),
                  { min: 0.01, max: MAX_PIP_VALUE },
                )
              : null,
          !validPrices
            ? h('div', { className: 'tz-alert tz-alert-danger text-xs' }, 'Entry, Stop Loss, and Take Profit must all be greater than 0.')
            : stopDist === 0
              ? h('div', { className: 'tz-alert tz-alert-danger text-xs' }, 'Stop Loss cannot equal Entry Price.')
              : stopTooSmall
                ? h('div', { className: 'tz-alert tz-alert-warn text-xs' }, `Stop distance is too small (minimum ${minStopDist} for ${calcAsset}) to calculate a reliable size.`)
                : !tpAligned
                  ? h('div', { className: 'tz-alert tz-alert-warn text-xs' }, `Detected ${isShort ? 'SHORT' : 'LONG'} direction from SL — place Take Profit ${isShort ? 'below' : 'above'} entry.`)
                  : null,
        ),
      ),

      // Outputs Card
      h(
        'div',
        { className: 'tz-card' },
        h(
          'div',
          { className: 'tz-card-header' },
          h('span', { className: 'tz-card-title' }, icon('target', 16), 'Calculated Sizing & Risk-Reward'),
          h(
            'span',
            { className: isNeutralDir ? 'tz-badge tz-badge-neutral' : isShort ? 'tz-pill-short' : 'tz-pill-long' },
            isNeutralDir ? '— FLAT' : isShort ? '▼ SHORT' : '▲ LONG',
          ),
        ),
        h(
          'div',
          { className: 'tz-card-body flex-col gap-4' },
          h(
            'div',
            {
              style: {
                padding: '18px',
                borderRadius: 'var(--radius-lg)',
                background: 'var(--brand-soft)',
                border: '1px solid var(--brand-border)',
                textAlign: 'center',
              },
            },
            h('div', { className: 'text-xs uppercase font-bold text-brand' }, `Recommended Size (${unitLabel})`),
            h('div', { className: 'num font-extrabold text-primary', style: { fontSize: '2.4rem', lineHeight: '1.1', marginTop: '4px' } }, String(units)),
            h('div', { className: 'text-xs text-secondary num', style: { marginTop: '4px' } }, `Stop Distance: ${distDisplay || '—'}`),
          ),
          h(
            'div',
            { className: 'grid grid-cols-2 gap-3' },
            h(
              'div',
              { style: { padding: '12px', borderRadius: 'var(--radius-md)', background: 'var(--loss-bg)', border: '1px solid var(--loss-border)' } },
              h('div', { className: 'text-2xs uppercase font-bold text-loss' }, 'Actual Dollar Risk'),
              h('div', { className: 'text-xl font-bold num text-loss', style: { marginTop: '2px' } }, formatCurrency(-actualRisk, 'USD', { signed: true })),
              h('div', { className: 'text-2xs text-secondary num' }, `${formatPercent((actualRisk / Math.max(1, calcAccountSize)) * 100, 2)} of equity`),
            ),
            h(
              'div',
              { style: { padding: '12px', borderRadius: 'var(--radius-md)', background: 'var(--profit-bg)', border: '1px solid var(--profit-border)' } },
              h('div', { className: 'text-2xs uppercase font-bold text-profit' }, 'Potential Reward'),
              h('div', { className: 'text-xl font-bold num text-profit', style: { marginTop: '2px' } }, formatCurrency(potentialReward, 'USD', { signed: true })),
              h('div', { className: 'text-2xs text-secondary num' }, `+${formatPercent((potentialReward / Math.max(1, calcAccountSize)) * 100, 2)} of equity`),
            ),
          ),
          h(
            'div',
            { className: 'grid grid-cols-2 gap-3' },
            h(
              'div',
              { style: { padding: '10px 12px', borderRadius: 'var(--radius-md)', background: 'var(--bg-subtle)' } },
              h('span', { className: 'text-2xs text-muted uppercase font-semibold' }, 'R:R Ratio'),
              h('div', { className: 'text-lg font-bold num text-brand' }, rrRatio > 0 ? `1 : ${rrRatio.toFixed(2)}R` : '—'),
            ),
            h(
              'div',
              { style: { padding: '10px 12px', borderRadius: 'var(--radius-md)', background: 'var(--bg-subtle)' } },
              h('span', { className: 'text-2xs text-muted uppercase font-semibold' }, 'Breakeven Win %'),
              h('div', { className: 'text-lg font-bold num text-primary' }, rrRatio > 0 ? formatPercent(breakevenWr, 1) : '—'),
            ),
          ),
          // Visual R Bar
          h(
            'div',
            { className: 'flex-col gap-1' },
            h(
              'div',
              { className: 'flex items-center justify-between text-xs font-semibold' },
              h('span', { className: isNeutralDir ? 'text-muted' : 'text-loss' }, `SL ${calcStop} (${isNeutralDir ? '—' : '-1.0R'})`),
              h('span', { className: isNeutralDir || !tpAligned ? 'text-muted' : 'text-profit' }, `TP ${calcTarget} (${isNeutralDir || !tpAligned ? '—' : `+${rrRatio.toFixed(2)}R`})`),
            ),
            hasVisualBar
              ? h(
                  'div',
                  { style: { display: 'flex', height: '12px', borderRadius: 'var(--radius-full)', overflow: 'hidden', border: '1px solid var(--border)' } },
                  h('div', { style: { width: `${lossBarPct}%`, background: 'var(--loss)', transition: 'width 180ms ease' } }),
                  h('div', { style: { width: '3px', background: 'var(--text-primary)' } }),
                  h('div', { style: { width: `${winBarPct}%`, background: 'var(--profit)', transition: 'width 180ms ease' } }),
                )
              : h(
                  'div',
                  { style: { height: '12px', borderRadius: 'var(--radius-full)', background: 'var(--bg-subtle)', border: '1px solid var(--border)' } },
                ),
          ),
        ),
      ),
    );
  };

  const renderCompounding = (): HTMLElement => {
    const wrShift = compScenario === 'conservative' ? -5 : compScenario === 'optimistic' ? 5 : 0;
    const effectiveWr = Math.max(10, Math.min(90, compWinRate + wrShift));
    const pWin = effectiveWr / 100;
    const expectancyR = pWin * compAvgWinR - (1 - pWin) * compAvgLossR;

    const winMult = Math.max(0.01, 1 + (compAvgWinR * compRiskPct) / 100);
    const lossMult = Math.max(0.01, 1 - (compAvgLossR * compRiskPct) / 100);
    const geoLogPerTrade = pWin * Math.log(winMult) + (1 - pWin) * Math.log(lossMult);
    const rawMonthlyFactor = Math.exp(geoLogPerTrade * compTradesPerMonth);
    const monthlyFactor = Number.isFinite(rawMonthlyFactor)
      ? Math.min(MAX_MONTHLY_FACTOR, Math.max(0.25, rawMonthlyFactor))
      : MAX_MONTHLY_FACTOR;
    const estMonthlyReturnPct = (monthlyFactor - 1) * 100;

    const grossW = pWin * compAvgWinR;
    const grossL = (1 - pWin) * compAvgLossR;
    const pfEst = grossL > 0 ? grossW / grossL : 99;

    const months: { month: number; balance: number; monthlyGain: number; cumPct: number }[] = [];
    let running = compStart;
    for (let m = 1; m <= 12; m += 1) {
      const next = Math.min(MAX_SIM_BALANCE, running * monthlyFactor);
      const roundedNext = Math.round(next);
      months.push({
        month: m,
        balance: roundedNext,
        monthlyGain: Math.round(next - running),
        cumPct: ((next - compStart) / Math.max(1, compStart)) * 100,
      });
      running = next;
    }

    const finalBalance = months[11]?.balance ?? compStart;
    const totalGain = finalBalance - compStart;
    const chartBox = h('div', { style: { width: '100%', minHeight: '240px' } });

    requestAnimationFrame(() => {
      if (disposed || !chartBox.isConnected) return;
      const pts: AreaPoint[] = [
        { label: 'Now', value: compStart, tooltipLines: ['Starting Equity'] },
        ...months.map((m) => ({
          label: `M${m.month}`,
          value: m.balance,
          tooltipLines: [
            `Monthly Gain: ${formatCurrency(m.monthlyGain, 'USD', { signed: true })}`,
            `Cumulative: ${formatPercent(m.cumPct, 1, true)}`,
          ],
        })),
      ];
      chartHandles.push(
        renderAreaChart(chartBox, pts, {
          height: 250,
          valueFormatter: (v) => formatCurrency(v, 'USD'),
          yTickFormatter: (v) => formatCurrency(v, 'USD', { compact: true }),
          strokeColor: totalGain >= 0 ? 'var(--brand)' : 'var(--loss)',
          showZeroLine: false,
        }),
      );
    });

    const inputRow = (
      label: string,
      val: number,
      step: string,
      onChange: (n: number) => void,
      bounds?: { min?: number; max?: number },
    ) =>
      h(
        'label',
        { className: 'tz-field' },
        h('span', { className: 'tz-label' }, label),
        h('input', {
          type: 'number',
          step,
          min: bounds?.min,
          max: bounds?.max,
          className: 'tz-input num',
          value: String(val),
          onChange: (e: Event) => {
            const input = e.target as HTMLInputElement;
            const raw = input.value.trim();
            if (raw === '') {
              input.value = String(val);
              return;
            }
            const parsed = Number(raw);
            if (!Number.isFinite(parsed)) {
              input.value = String(val);
              return;
            }
            onChange(parsed);
            rerender();
          },
        }),
      );

    return h(
      'div',
      { className: 'flex-col gap-4' },
      h(
        'div',
        { className: 'tz-card' },
        h(
          'div',
          { className: 'tz-card-header flex-wrap' },
          h(
            'div',
            { className: 'flex-col' },
            h('span', { className: 'tz-card-title' }, icon('trending-up', 16), '12-Month Compounding & Expectancy Simulator'),
            h('span', { className: 'tz-card-subtitle' }, 'Model geometric compounding from your win rate, R:R, risk size & trade frequency'),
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
                  const closedTrades = getFilteredTrades(false);
                  const m = computeDashboardMetrics(closedTrades, 100000);
                  if (m.totalTrades === 0) {
                    toast('No closed trades to sync from.', 'warning');
                    return;
                  }
                  const decisiveCount = m.winningTrades + m.losingTrades;
                  const baseWinRate = decisiveCount > 0 && Number.isFinite(m.winRateExclBE) ? m.winRateExclBE : m.winRate;
                  compWinRate = Math.max(10, Math.min(90, Math.round(baseWinRate)));
                  if (m.losingTrades > 0 && Number.isFinite(m.avgWinLossRatio) && m.avgWinLossRatio > 0) {
                    compAvgWinR = Math.max(0.2, Math.min(MAX_AVG_WIN_R, Math.round(m.avgWinLossRatio * 10) / 10));
                  }
                  compAvgLossR = 1.0;

                  const timestamps = closedTrades
                    .map((t) => Date.parse(t.closeTime ?? t.openTime))
                    .filter((ts) => Number.isFinite(ts));
                  const spanDays =
                    timestamps.length >= 2
                      ? Math.max(7, (Math.max(...timestamps) - Math.min(...timestamps)) / 86_400_000)
                      : 30;
                  const estTradesPerMonth = (closedTrades.length / spanDays) * 30;
                  compTradesPerMonth = Math.max(1, Math.min(300, Math.round(estTradesPerMonth)));

                  toast(
                    m.losingTrades === 0
                      ? 'Synced win rate & frequency (kept Avg Win R since there are no losing trades yet).'
                      : 'Synced compounding inputs from your live journal metrics!',
                    'success',
                  );
                  rerender();
                },
              },
              icon('refresh-cw', 13),
              'Sync From My Trades',
            ),
            h(
              'div',
              { className: 'tz-segmented' },
              ...(['conservative', 'base', 'optimistic'] as const).map((sc) =>
                h(
                  'button',
                  {
                    type: 'button',
                    className: compScenario === sc ? 'active' : '',
                    onClick: () => {
                      compScenario = sc;
                      rerender();
                    },
                  },
                  sc === 'conservative' ? '-5% WR' : sc === 'base' ? 'Base Case' : '+5% WR',
                ),
              ),
            ),
          ),
        ),
        h(
          'div',
          { className: 'tz-card-body flex-col gap-4' },
          h(
            'div',
            { className: 'grid gap-3', style: { gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' } },
            inputRow(
              'Starting Balance ($)',
              compStart,
              '1000',
              (n) => (compStart = Math.min(MAX_SIM_START, Math.max(500, n))),
              { min: 500, max: MAX_SIM_START },
            ),
            inputRow(
              'Win Rate (%)',
              compWinRate,
              '1',
              (n) => (compWinRate = Math.max(10, Math.min(90, n))),
              { min: 10, max: 90 },
            ),
            inputRow(
              'Avg Win (R)',
              compAvgWinR,
              '0.1',
              (n) => (compAvgWinR = Math.min(MAX_AVG_WIN_R, Math.max(0.2, n))),
              { min: 0.2, max: MAX_AVG_WIN_R },
            ),
            inputRow(
              'Avg Loss (R)',
              compAvgLossR,
              '0.1',
              (n) => (compAvgLossR = Math.min(MAX_AVG_LOSS_R, Math.max(0.1, n))),
              { min: 0.1, max: MAX_AVG_LOSS_R },
            ),
            inputRow(
              'Risk / Trade (%)',
              compRiskPct,
              '0.1',
              (n) => (compRiskPct = Math.max(0.1, Math.min(5, n))),
              { min: 0.1, max: 5 },
            ),
            inputRow(
              'Trades / Month',
              compTradesPerMonth,
              '1',
              (n) => (compTradesPerMonth = Math.max(1, Math.min(300, n))),
              { min: 1, max: 300 },
            ),
          ),
          h(
            'div',
            { className: 'dashboard-kpi-grid-5' },
            h('div', { className: 'tz-kpi-card' }, h('span', { className: 'tz-kpi-label' }, 'Expectancy'), h('span', { className: clsx('tz-kpi-value', expectancyR >= 0 ? 'text-profit' : 'text-loss') }, formatR(expectancyR))),
            h('div', { className: 'tz-kpi-card' }, h('span', { className: 'tz-kpi-label' }, 'Profit Factor Est.'), h('span', { className: 'tz-kpi-value' }, pfEst >= 99 ? '∞' : pfEst.toFixed(2))),
            h('div', { className: 'tz-kpi-card' }, h('span', { className: 'tz-kpi-label' }, 'Monthly Return'), h('span', { className: clsx('tz-kpi-value', estMonthlyReturnPct >= 0 ? 'text-profit' : 'text-loss') }, formatPercent(estMonthlyReturnPct, 1, true))),
            h('div', { className: 'tz-kpi-card' }, h('span', { className: 'tz-kpi-label' }, '12-Mo Balance'), h('span', { className: 'tz-kpi-value text-brand' }, formatCurrency(finalBalance, 'USD', { compact: true }))),
            h('div', { className: 'tz-kpi-card' }, h('span', { className: 'tz-kpi-label' }, 'Projected Net Gain'), h('span', { className: clsx('tz-kpi-value', totalGain >= 0 ? 'text-profit' : 'text-loss') }, formatCurrency(totalGain, 'USD', { compact: true, signed: true }))),
          ),
          chartBox,
        ),
      ),
      // Table breakdown
      h(
        'div',
        { className: 'tz-table-wrap' },
        h(
          'table',
          { className: 'tz-table tz-table-compact' },
          h('thead', null, h('tr', null, h('th', null, 'Month'), h('th', { className: 'text-right' }, 'Trades'), h('th', { className: 'text-right' }, 'Monthly Gain'), h('th', { className: 'text-right' }, 'Cumulative Return'), h('th', { className: 'text-right' }, 'Ending Balance'))),
          h(
            'tbody',
            null,
            ...months.map((m) =>
              h(
                'tr',
                null,
                h('td', { className: 'font-semibold' }, `Month ${m.month}`),
                h('td', { className: 'text-right num text-muted' }, String(compTradesPerMonth)),
                h('td', { className: clsx('text-right num font-semibold', m.monthlyGain >= 0 ? 'text-profit' : 'text-loss') }, formatCurrency(m.monthlyGain, 'USD', { signed: true })),
                h('td', { className: clsx('text-right num', m.cumPct >= 0 ? 'text-profit' : 'text-loss') }, formatPercent(m.cumPct, 1, true)),
                h('td', { className: 'text-right num font-bold' }, formatCurrency(m.balance, 'USD')),
              ),
            ),
          ),
        ),
      ),
    );
  };

  const renderUniversity = (): HTMLElement => {
    const pctDone = Math.round((completed.size / MODULES.length) * 100);
    const filtered = activeUniCat === 'All' ? MODULES : MODULES.filter((m) => m.category === activeUniCat);

    return h(
      'div',
      { className: 'flex-col gap-4' },
      h(
        'div',
        { className: 'tz-card tz-card-padded flex-col gap-3' },
        h(
          'div',
          { className: 'flex items-center justify-between gap-2 flex-wrap' },
          h(
            'div',
            { className: 'flex-col' },
            h('span', { className: 'font-bold text-md text-primary' }, `Your Learning Progress: ${completed.size} / ${MODULES.length} Modules (${pctDone}%)`),
            h('span', { className: 'text-xs text-muted' }, 'Curated TradeZella Pro playbooks covering psychology, risk math, prop firm survival & review.'),
          ),
          h('span', { className: clsx('tz-badge num', pctDone === 100 ? 'tz-badge-win' : 'tz-badge-brand') }, pctDone === 100 ? 'Graduated!' : `${MODULES.length - completed.size} remaining`),
        ),
        h('div', { className: 'tz-progress tz-progress-lg' }, h('div', { className: 'tz-progress-bar tz-progress-profit', style: { width: `${pctDone}%` } })),
      ),
      h(
        'div',
        { className: 'flex items-center gap-2 flex-wrap' },
        ...(['All', 'Psychology', 'Execution', 'Risk', 'Playbooks', 'Prop Firms'] as UniCategory[]).map((cat) =>
          h(
            'button',
            {
              type: 'button',
              className: clsx('tz-chip', activeUniCat === cat && 'tz-chip-active'),
              onClick: () => {
                activeUniCat = cat;
                rerender();
              },
            },
            cat,
          ),
        ),
      ),
      h(
        'div',
        { className: 'grid gap-4', style: { gridTemplateColumns: 'repeat(auto-fill, minmax(310px, 1fr))' } },
        ...filtered.map((mod) => {
          const isDone = completed.has(mod.id);
          return h(
            'article',
            {
              className: 'tz-card tz-card-padded flex-col gap-3',
              style: { borderColor: isDone ? 'var(--profit-border)' : 'var(--border)' },
            },
            h(
              'div',
              { className: 'flex items-center justify-between gap-2' },
              h('span', { className: 'tz-badge tz-badge-brand' }, mod.category),
              h(
                'label',
                { className: 'inline-flex items-center gap-2 text-xs font-medium text-secondary', style: { cursor: 'pointer' } },
                h('input', {
                  type: 'checkbox',
                  className: 'tz-checkbox',
                  checked: isDone,
                  onChange: () => {
                    if (completed.has(mod.id)) completed.delete(mod.id);
                    else completed.add(mod.id);
                    saveCompleted(completed);
                    rerender();
                  },
                }),
                isDone ? 'Completed' : 'Mark done',
              ),
            ),
            h('h3', { className: 'text-md font-bold text-primary' }, mod.title),
            h('p', { className: 'text-xs text-secondary', style: { lineHeight: '1.55' } }, mod.summary),
            h(
              'div',
              { className: 'flex items-center justify-between gap-2', style: { marginTop: 'auto', paddingTop: '8px', borderTop: '1px solid var(--border-subtle)' } },
              h('span', { className: 'text-2xs text-muted' }, `${mod.duration} · ${mod.level}`),
              h('button', { type: 'button', className: 'tz-btn tz-btn-secondary tz-btn-sm', onClick: () => openModuleModal(mod) }, icon('book-open', 13), 'Read Lesson'),
            ),
          );
        }),
      ),
    );
  };

  const renderContent = () => {
    if (disposed || !container.isConnected) return;
    container.innerHTML = '';
    const page = h(
      'div',
      { className: 'page-container animate-fade-in' },
      h(
        'div',
        { className: 'page-header' },
        h(
          'div',
          { className: 'flex-col' },
          h('h1', { className: 'page-title' }, 'Zella University & Free Tools'),
          h('p', { className: 'page-subtitle' }, 'Interactive position sizing, 12-month compounding simulations & structured trading lessons.'),
        ),
        h('span', { className: 'tz-badge tz-badge-win num' }, `${completed.size} / ${MODULES.length} Modules Completed`),
      ),
      h(
        'div',
        { className: 'tz-tabs' },
        (
          [
            { id: 'calculator', label: 'Position Size Calculator', ic: 'crosshair' },
            { id: 'compounding', label: 'Compounding Simulator', ic: 'trending-up' },
            { id: 'university', label: `Zella University (${MODULES.length})`, ic: 'graduation-cap' },
          ] as const
        ).map((t) =>
          h(
            'button',
            {
              type: 'button',
              className: clsx('tz-tab', activeToolTab === t.id && 'tz-tab-active'),
              onClick: () => {
                activeToolTab = t.id;
                rerender();
              },
            },
            icon(t.ic, 14),
            t.label,
          ),
        ),
      ),
      activeToolTab === 'calculator'
        ? renderCalculator()
        : activeToolTab === 'compounding'
          ? renderCompounding()
          : renderUniversity(),
    );

    container.appendChild(page);
  };

  renderContent();
  return () => {
    disposed = true;
    destroyCharts();
    activeModal?.close();
    activeModal = null;
  };
}
