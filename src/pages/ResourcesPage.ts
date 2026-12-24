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

function loadCompleted(): Set<string> {
  try {
    const raw = localStorage.getItem(PROGRESS_KEY);
    if (raw) {
      const arr = JSON.parse(raw) as string[];
      if (Array.isArray(arr)) return new Set(arr);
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

/* Compounding Simulator State */
let compStart = 50000;
let compWinRate = 55;
let compAvgWinR = 1.9;
let compAvgLossR = 1.0;
let compRiskPct = 1.0;
let compTradesPerMonth = 32;
let compScenario: 'conservative' | 'base' | 'optimistic' = 'base';

export function renderResourcesPage(container: HTMLElement): () => void {
  const completed = loadCompleted();
  const chartHandles: ChartHandle[] = [];
  const destroyCharts = () => {
    while (chartHandles.length > 0) chartHandles.pop()?.destroy();
  };

  const rerender = () => {
    destroyCharts();
    renderContent();
  };

  const openModuleModal = (mod: LearningModule) => {
    const isDone = completed.has(mod.id);
    const modal = mountModal({
      title: mod.title,
      subtitle: `${mod.category} · ${mod.duration} · ${mod.level}`,
      size: 'md',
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
  };

  const renderCalculator = (): HTMLElement => {
    const cur = getState().settings.currency;
    const isShort = calcStop > calcEntry;
    const stopDist = Math.abs(calcEntry - calcStop);
    const tpDist = Math.abs(calcTarget - calcEntry);
    const riskDollars = calcRiskMode === 'pct' ? (calcAccountSize * calcRiskPct) / 100 : calcRiskUsd;

    const unitLabel =
      calcAsset === 'Futures' ? 'Contracts' : calcAsset === 'Forex' ? 'Std Lots' : calcAsset === 'Crypto' ? 'Units' : 'Shares';

    let units = 0;
    let riskPerUnit = 0;
    let distDisplay = '';

    if (stopDist > 0) {
      if (calcAsset === 'Futures') {
        riskPerUnit = stopDist * calcPointValue;
        units = Math.floor(riskDollars / Math.max(0.01, riskPerUnit));
        distDisplay = `${formatNumber(stopDist, 2)} pts`;
      } else if (calcAsset === 'Forex') {
        const pips = stopDist / 0.0001;
        riskPerUnit = pips * 10; // $10/pip standard lot
        units = Math.floor((riskDollars / Math.max(0.01, riskPerUnit)) * 100) / 100;
        distDisplay = `${formatNumber(pips, 1)} pips`;
      } else if (calcAsset === 'Crypto') {
        riskPerUnit = stopDist;
        units = Math.floor((riskDollars / riskPerUnit) * 1000) / 1000;
        distDisplay = `${formatCurrency(stopDist, 'USD')} (${formatPercent((stopDist / Math.max(0.0001, calcEntry)) * 100, 2)})`;
      } else {
        riskPerUnit = stopDist;
        units = Math.floor(riskDollars / riskPerUnit);
        distDisplay = `${formatCurrency(stopDist, 'USD')} (${formatPercent((stopDist / Math.max(0.0001, calcEntry)) * 100, 2)})`;
      }
    }

    const actualRisk = calcAsset === 'Forex' ? units * (stopDist / 0.0001) * 10 : units * riskPerUnit;
    const rewardPerUnit = calcAsset === 'Forex' ? (tpDist / 0.0001) * 10 : calcAsset === 'Futures' ? tpDist * calcPointValue : tpDist;
    const tpAligned = (isShort && calcTarget < calcEntry) || (!isShort && calcTarget > calcEntry);
    const rrRatio = stopDist > 0 && tpAligned ? tpDist / stopDist : 0;
    const potentialReward = tpAligned ? units * rewardPerUnit : 0;
    const breakevenWr = rrRatio > 0 ? (1 / (1 + rrRatio)) * 100 : 100;

    const totalBar = Math.max(1, actualRisk + potentialReward);
    const lossBarPct = Math.round((actualRisk / totalBar) * 100);
    const winBarPct = 100 - lossBarPct;

    const numField = (label: string, val: number, step: string, onCommit: (n: number) => void) =>
      h(
        'label',
        { className: 'tz-field' },
        h('span', { className: 'tz-label' }, label),
        h('input', {
          type: 'number',
          step,
          className: 'tz-input num',
          value: String(val),
          onChange: (e: Event) => {
            const parsed = Number((e.target as HTMLInputElement).value);
            if (Number.isFinite(parsed)) {
              onCommit(parsed);
              rerender();
            }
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
                const liveBal = getState().accounts.find((a) => !a.archived)?.balance;
                if (liveBal) {
                  calcAccountSize = Math.round(liveBal);
                  toast(`Loaded balance ${formatCurrency(calcAccountSize, cur)}`, 'info');
                  rerender();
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
            : null,
          h(
            'div',
            { className: 'grid grid-cols-2 gap-3' },
            numField('Account Size ($)', calcAccountSize, '500', (n) => (calcAccountSize = Math.max(100, n))),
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
                    className: 'tz-input num',
                    value: String(calcRiskPct),
                    onChange: (e: Event) => {
                      calcRiskPct = Math.max(0.05, Number((e.target as HTMLInputElement).value) || 0.5);
                      rerender();
                    },
                  })
                : h('input', {
                    type: 'number',
                    step: '50',
                    className: 'tz-input num',
                    value: String(calcRiskUsd),
                    onChange: (e: Event) => {
                      calcRiskUsd = Math.max(10, Number((e.target as HTMLInputElement).value) || 100);
                      rerender();
                    },
                  }),
            ),
          ),
          h(
            'div',
            { className: 'grid grid-cols-3 gap-2' },
            numField('Entry Price', calcEntry, calcAsset === 'Forex' ? '0.0001' : '0.25', (n) => (calcEntry = n)),
            numField('Stop Loss', calcStop, calcAsset === 'Forex' ? '0.0001' : '0.25', (n) => (calcStop = n)),
            numField('Take Profit', calcTarget, calcAsset === 'Forex' ? '0.0001' : '0.25', (n) => (calcTarget = n)),
          ),
          calcAsset === 'Futures'
            ? numField('Point Value ($ per 1.0 pt)', calcPointValue, '1', (n) => (calcPointValue = Math.max(0.5, n)))
            : null,
          stopDist === 0
            ? h('div', { className: 'tz-alert tz-alert-danger text-xs' }, 'Stop Loss cannot equal Entry Price.')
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
          h('span', { className: isShort ? 'tz-pill-short' : 'tz-pill-long' }, isShort ? '▼ SHORT' : '▲ LONG'),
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
              h('div', { className: 'text-xl font-bold num text-loss', style: { marginTop: '2px' } }, formatCurrency(-actualRisk, cur, { signed: true })),
              h('div', { className: 'text-2xs text-secondary num' }, `${formatPercent((actualRisk / Math.max(1, calcAccountSize)) * 100, 2)} of equity`),
            ),
            h(
              'div',
              { style: { padding: '12px', borderRadius: 'var(--radius-md)', background: 'var(--profit-bg)', border: '1px solid var(--profit-border)' } },
              h('div', { className: 'text-2xs uppercase font-bold text-profit' }, 'Potential Reward'),
              h('div', { className: 'text-xl font-bold num text-profit', style: { marginTop: '2px' } }, formatCurrency(potentialReward, cur, { signed: true })),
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
            h('div', { className: 'flex items-center justify-between text-xs font-semibold' }, h('span', { className: 'text-loss' }, `SL ${calcStop} (-1.0R)`), h('span', { className: 'text-profit' }, `TP ${calcTarget} (+${rrRatio.toFixed(2)}R)`)),
            h(
              'div',
              { style: { display: 'flex', height: '12px', borderRadius: 'var(--radius-full)', overflow: 'hidden', border: '1px solid var(--border)' } },
              h('div', { style: { width: `${lossBarPct}%`, background: 'var(--loss)', transition: 'width 180ms ease' } }),
              h('div', { style: { width: '3px', background: 'var(--text-primary)' } }),
              h('div', { style: { width: `${winBarPct}%`, background: 'var(--profit)', transition: 'width 180ms ease' } }),
            ),
          ),
        ),
      ),
    );
  };

  const renderCompounding = (): HTMLElement => {
    const cur = getState().settings.currency;
    const wrShift = compScenario === 'conservative' ? -5 : compScenario === 'optimistic' ? 5 : 0;
    const effectiveWr = Math.max(10, Math.min(90, compWinRate + wrShift));
    const pWin = effectiveWr / 100;
    const expectancyR = pWin * compAvgWinR - (1 - pWin) * compAvgLossR;
    const estMonthlyReturnPct = expectancyR * compRiskPct * compTradesPerMonth;
    const monthlyFactor = Math.max(0.25, 1 + estMonthlyReturnPct / 100);
    const grossW = pWin * compAvgWinR;
    const grossL = (1 - pWin) * compAvgLossR;
    const pfEst = grossL > 0 ? grossW / grossL : 99;

    const months: { month: number; balance: number; monthlyGain: number; cumPct: number }[] = [];
    let running = compStart;
    for (let m = 1; m <= 12; m += 1) {
      const next = running * monthlyFactor;
      months.push({
        month: m,
        balance: Math.round(next),
        monthlyGain: Math.round(next - running),
        cumPct: ((next - compStart) / Math.max(1, compStart)) * 100,
      });
      running = next;
    }

    const finalBalance = months[11]?.balance ?? compStart;
    const totalGain = finalBalance - compStart;
    const chartBox = h('div', { style: { width: '100%', minHeight: '240px' } });

    requestAnimationFrame(() => {
      if (!chartBox.isConnected) return;
      const pts: AreaPoint[] = [
        { label: 'Now', value: compStart, tooltipLines: ['Starting Equity'] },
        ...months.map((m) => ({
          label: `M${m.month}`,
          value: m.balance,
          tooltipLines: [
            `Monthly Gain: ${formatCurrency(m.monthlyGain, cur, { signed: true })}`,
            `Cumulative: ${formatPercent(m.cumPct, 1, true)}`,
          ],
        })),
      ];
      chartHandles.push(
        renderAreaChart(chartBox, pts, {
          height: 250,
          valueFormatter: (v) => formatCurrency(v, cur),
          yTickFormatter: (v) => formatCurrency(v, cur, { compact: true }),
          strokeColor: totalGain >= 0 ? 'var(--brand)' : 'var(--loss)',
          showZeroLine: false,
        }),
      );
    });

    const inputRow = (label: string, val: number, step: string, onChange: (n: number) => void) =>
      h(
        'label',
        { className: 'tz-field' },
        h('span', { className: 'tz-label' }, label),
        h('input', {
          type: 'number',
          step,
          className: 'tz-input num',
          value: String(val),
          onChange: (e: Event) => {
            const parsed = Number((e.target as HTMLInputElement).value);
            if (Number.isFinite(parsed)) {
              onChange(parsed);
              rerender();
            }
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
                  const m = computeDashboardMetrics(getFilteredTrades(false), 100000);
                  if (m.totalTrades === 0) {
                    toast('No closed trades to sync from.', 'warning');
                    return;
                  }
                  compWinRate = Math.max(20, Math.min(85, Math.round(m.winRate)));
                  compAvgWinR = Math.max(0.5, Math.round(Math.max(0.5, m.avgWinLossRatio) * 10) / 10);
                  compAvgLossR = 1.0;
                  compTradesPerMonth = Math.max(4, Math.min(200, Math.round((m.totalTrades / Math.max(1, m.totalTradingDays)) * 20)));
                  toast('Synced compounding inputs from your live journal metrics!', 'success');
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
            inputRow('Starting Balance ($)', compStart, '1000', (n) => (compStart = Math.max(500, n))),
            inputRow('Win Rate (%)', compWinRate, '1', (n) => (compWinRate = Math.max(10, Math.min(90, n)))),
            inputRow('Avg Win (R)', compAvgWinR, '0.1', (n) => (compAvgWinR = Math.max(0.2, n))),
            inputRow('Avg Loss (R)', compAvgLossR, '0.1', (n) => (compAvgLossR = Math.max(0.1, n))),
            inputRow('Risk / Trade (%)', compRiskPct, '0.1', (n) => (compRiskPct = Math.max(0.1, Math.min(5, n)))),
            inputRow('Trades / Month', compTradesPerMonth, '1', (n) => (compTradesPerMonth = Math.max(1, Math.min(300, n)))),
          ),
          h(
            'div',
            { className: 'dashboard-kpi-grid-5' },
            h('div', { className: 'tz-kpi-card' }, h('span', { className: 'tz-kpi-label' }, 'Expectancy'), h('span', { className: clsx('tz-kpi-value', expectancyR >= 0 ? 'text-profit' : 'text-loss') }, formatR(expectancyR))),
            h('div', { className: 'tz-kpi-card' }, h('span', { className: 'tz-kpi-label' }, 'Profit Factor Est.'), h('span', { className: 'tz-kpi-value' }, pfEst >= 99 ? '∞' : pfEst.toFixed(2))),
            h('div', { className: 'tz-kpi-card' }, h('span', { className: 'tz-kpi-label' }, 'Monthly Return'), h('span', { className: clsx('tz-kpi-value', estMonthlyReturnPct >= 0 ? 'text-profit' : 'text-loss') }, formatPercent(estMonthlyReturnPct, 1, true))),
            h('div', { className: 'tz-kpi-card' }, h('span', { className: 'tz-kpi-label' }, '12-Mo Balance'), h('span', { className: 'tz-kpi-value text-brand' }, formatCurrency(finalBalance, cur, { compact: true }))),
            h('div', { className: 'tz-kpi-card' }, h('span', { className: 'tz-kpi-label' }, 'Projected Net Gain'), h('span', { className: clsx('tz-kpi-value', totalGain >= 0 ? 'text-profit' : 'text-loss') }, formatCurrency(totalGain, cur, { compact: true, signed: true }))),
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
                h('td', { className: clsx('text-right num font-semibold', m.monthlyGain >= 0 ? 'text-profit' : 'text-loss') }, formatCurrency(m.monthlyGain, cur, { signed: true })),
                h('td', { className: clsx('text-right num', m.cumPct >= 0 ? 'text-profit' : 'text-loss') }, formatPercent(m.cumPct, 1, true)),
                h('td', { className: 'text-right num font-bold' }, formatCurrency(m.balance, cur)),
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
  return destroyCharts;
}
