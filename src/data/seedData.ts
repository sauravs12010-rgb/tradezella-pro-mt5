/* ==========================================================================
   TradeZella Pro — Realistic Seed Dataset & Default App Configuration
   28 diverse trades across Futures, Forex, Stocks, Options & Crypto (Oct–Dec 2026)
   ========================================================================== */

import type {
  AIAgent,
  AppSettings,
  AppState,
  AssetClass,
  BacktestSession,
  BrokerInfo,
  CustomTagCategory,
  DailyJournalEntry,
  DashboardTemplate,
  EconomicEvent,
  FilterState,
  LeaderboardEntry,
  MarketSession,
  MentorFeedback,
  NotebookFolder,
  NotebookNote,
  NotebookTemplate,
  Playbook,
  PropFirmAccount,
  SpacePost,
  SpaceRoom,
  Trade,
  TradeSide,
  TradingAccount,
} from '../types/trading';

export const MISTAKE_OPTIONS: string[] = [
  'FOMO Entry',
  'Exited Too Early',
  'Moved Stop Loss',
  'Revenge Trade',
  'Oversized',
  'Chased Breakout',
  'No Stop Loss',
  'Boredom Trade',
];

export const EMOTION_OPTIONS: string[] = [
  'Focused',
  'Confident',
  'Calm',
  'Disciplined',
  'Patient',
  'Cautious',
  'Impatient',
  'Anxious',
  'Frustrated',
  'FOMO',
  'Overconfident',
  'Greedy',
];

export const INITIAL_FILTERS: FilterState = {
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
  includeBacktest: false,
  minRating: undefined,
};

export const DEFAULT_SETTINGS: AppSettings = {
  currency: 'USD',
  breakevenThreshold: 25,
  sidebarOrder: [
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
  ],
  defaultViewMode: 'dollars',
  theme: 'light',
  privacyMode: false,
  commissionPerContract: 2.5,
  activeAccountId: undefined,
};

interface TradeSeedInput {
  id: string;
  accountId: string;
  symbol: string;
  assetClass: AssetClass;
  side: TradeSide;
  openTime: string;
  closeTime?: string;
  entryPrice: number;
  exitPrice?: number;
  marketPrice?: number;
  quantity: number;
  contractMultiplier: number;
  tickSize?: number;
  tickValue?: number;
  pipSize?: number;
  commissions: number;
  fees: number;
  swap?: number;
  initialRisk: number;
  stopLoss?: number;
  takeProfit?: number;
  maeFactor: number; // fraction of move/risk adverse (>=0)
  mfeFactor: number; // fraction of move/risk favorable (>=1 for wins)
  playbookId?: string;
  setup?: string;
  mistakes?: string[];
  tags?: string[];
  customTags?: Record<string, string[]>;
  rating: 1 | 2 | 3 | 4 | 5;
  emotion: string;
  notes: string;
  reviewed?: boolean;
  isBacktest?: boolean;
  session?: MarketSession;
  optionDetails?: Trade['optionDetails'];
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function buildTrade(inp: TradeSeedInput): Trade {
  const dir = inp.side === 'Long' ? 1 : -1;
  const isOpen = !inp.closeTime || inp.exitPrice === undefined;
  const refExit = isOpen ? inp.marketPrice ?? inp.entryPrice : inp.exitPrice!;
  const priceDiff = (refExit - inp.entryPrice) * dir;
  const grossPnl = round2(priceDiff * inp.quantity * inp.contractMultiplier);
  const swap = round2(inp.swap ?? 0);
  const netPnl = round2(grossPnl - inp.commissions - inp.fees + swap);

  const openMs = new Date(inp.openTime).getTime();
  const closeMs = isOpen ? new Date('2026-12-27T18:00:00Z').getTime() : new Date(inp.closeTime!).getTime();
  const durationMinutes = Math.max(1, Math.round((closeMs - openMs) / 60000));

  const status: Trade['status'] = isOpen
    ? 'Open'
    : Math.abs(netPnl) <= DEFAULT_SETTINGS.breakevenThreshold
      ? 'Breakeven'
      : netPnl > 0
        ? 'Win'
        : 'Loss';

  const notional = Math.max(1, inp.entryPrice * inp.quantity * inp.contractMultiplier);
  const roiPct = round2((netPnl / notional) * 100);
  const risk = Math.max(1, inp.initialRisk);
  const realizedR = round2(netPnl / risk);
  const plannedR =
    inp.takeProfit && inp.stopLoss
      ? round2(Math.abs(inp.takeProfit - inp.entryPrice) / Math.max(1e-6, Math.abs(inp.entryPrice - inp.stopLoss)))
      : 2.0;

  const points = round2(priceDiff);
  const ticks = inp.tickSize ? Math.round(priceDiff / inp.tickSize) : Math.round(priceDiff * 100);
  const pips = inp.pipSize ? round2(priceDiff / inp.pipSize) : 0;

  const mae = round2(-Math.max(20, Math.abs(netPnl < 0 ? netPnl : risk * inp.maeFactor)));
  const mfe = round2(Math.max(Math.max(0, netPnl), risk * inp.mfeFactor));
  const maePct = round2((mae / notional) * 100);
  const mfePct = round2((mfe / notional) * 100);
  const denom = Math.max(1, inp.quantity * inp.contractMultiplier);
  const bestExitPrice = Number((inp.entryPrice + dir * (mfe / denom)).toFixed(inp.assetClass === 'Forex' ? 5 : 2));
  const bestExitPnl = round2(mfe - inp.commissions - inp.fees + swap);
  const zellaScale = Math.max(0, Math.min(100, Math.round(((netPnl - mae) / Math.max(1, mfe - mae)) * 100)));

  const executions: Trade['executions'] = [
    {
      id: `${inp.id}-ex-1`,
      timestamp: inp.openTime,
      action: inp.side === 'Long' ? 'Buy' : 'Sell',
      quantity: inp.quantity,
      price: inp.entryPrice,
      fee: round2((inp.commissions + inp.fees) / (isOpen ? 1 : 2)),
    },
  ];
  if (!isOpen) {
    executions.push({
      id: `${inp.id}-ex-2`,
      timestamp: inp.closeTime!,
      action: inp.side === 'Long' ? 'Sell' : 'Buy',
      quantity: inp.quantity,
      price: inp.exitPrice!,
      fee: round2((inp.commissions + inp.fees) / 2),
    });
  }

  return {
    id: inp.id,
    accountId: inp.accountId,
    symbol: inp.symbol,
    assetClass: inp.assetClass,
    side: inp.side,
    status,
    openTime: inp.openTime,
    closeTime: inp.closeTime,
    durationMinutes,
    entryPrice: inp.entryPrice,
    exitPrice: inp.exitPrice,
    avgEntry: inp.entryPrice,
    avgExit: inp.exitPrice,
    marketPrice: inp.marketPrice,
    quantity: inp.quantity,
    commissions: inp.commissions,
    fees: inp.fees,
    swap,
    grossPnl,
    netPnl,
    roiPct,
    initialRisk: risk,
    stopLoss: inp.stopLoss,
    takeProfit: inp.takeProfit,
    plannedR,
    realizedR,
    ticks,
    pips,
    points,
    mae,
    mfe,
    maePct,
    mfePct,
    bestExitPrice,
    bestExitPnl,
    zellaScale,
    executions,
    playbookId: inp.playbookId,
    setup: inp.setup,
    mistakes: inp.mistakes ?? [],
    tags: inp.tags ?? [],
    customTags: inp.customTags ?? {},
    rating: inp.rating,
    emotion: inp.emotion,
    notes: inp.notes,
    attachments: [],
    reviewed: inp.reviewed ?? true,
    isBacktest: inp.isBacktest ?? false,
    optionDetails: inp.optionDetails,
    contractMultiplier: inp.contractMultiplier,
    tickSize: inp.tickSize,
    tickValue: inp.tickValue,
    pipSize: inp.pipSize,
    session: inp.session,
    isDemo: true,
    isReal: false,
  };
}

function buildSeedTrades(): Trade[] {
  const inputs: TradeSeedInput[] = [
    // Futures (acc-topstep)
    {
      id: 'trd-001', accountId: 'acc-topstep', symbol: 'NQ', assetClass: 'Futures', side: 'Long',
      openTime: '2026-10-08T13:35:00Z', closeTime: '2026-10-08T14:12:00Z',
      entryPrice: 20420.5, exitPrice: 20468.0, quantity: 1, contractMultiplier: 20, tickSize: 0.25, tickValue: 5,
      commissions: 4.2, fees: 2.8, initialRisk: 400, stopLoss: 20400.5, takeProfit: 20470.5,
      maeFactor: 0.25, mfeFactor: 2.6, playbookId: 'pb-orb', setup: '15m ORB Break & Retest',
      tags: ['A+', 'NY Open'], customTags: { 'cat-quality': ['A+'] }, rating: 5, emotion: 'Focused',
      notes: 'Clean opening range retest off VWAP with strong breadth confirmation.', session: 'NY Open',
    },
    {
      id: 'trd-002', accountId: 'acc-topstep', symbol: 'ES', assetClass: 'Futures', side: 'Short',
      openTime: '2026-10-14T14:05:00Z', closeTime: '2026-10-14T14:48:00Z',
      entryPrice: 5892.25, exitPrice: 5881.5, quantity: 1, contractMultiplier: 50, tickSize: 0.25, tickValue: 12.5,
      commissions: 4.2, fees: 2.6, initialRisk: 375, stopLoss: 5899.75, takeProfit: 5877.25,
      maeFactor: 0.3, mfeFactor: 1.9, playbookId: 'pb-fvg', setup: 'Bearish FVG Fill',
      tags: ['ICT', 'Clean'], rating: 4, emotion: 'Calm',
      notes: 'Sweep of morning high followed by displacement and 5m FVG entry.', session: 'NY Open',
    },
    {
      id: 'trd-003', accountId: 'acc-topstep', symbol: 'MNQ', assetClass: 'Futures', side: 'Long',
      openTime: '2026-10-21T15:10:00Z', closeTime: '2026-10-21T15:39:00Z',
      entryPrice: 20612.0, exitPrice: 20591.0, quantity: 5, contractMultiplier: 2, tickSize: 0.25, tickValue: 0.5,
      commissions: 5.0, fees: 3.1, initialRisk: 250, stopLoss: 20587.0, takeProfit: 20662.0,
      maeFactor: 1.0, mfeFactor: 0.45, playbookId: 'pb-orb', setup: 'Failed Breakout',
      mistakes: ['Chased Breakout'], tags: ['Chop'], rating: 2, emotion: 'Impatient',
      notes: 'Entered into lunchtime resistance before candle closed.', session: 'NY Midday',
    },
    {
      id: 'trd-004', accountId: 'acc-topstep', symbol: 'NQ', assetClass: 'Futures', side: 'Short',
      openTime: '2026-10-29T13:42:00Z', closeTime: '2026-10-29T14:25:00Z',
      entryPrice: 20780.0, exitPrice: 20728.5, quantity: 1, contractMultiplier: 20, tickSize: 0.25, tickValue: 5,
      commissions: 4.2, fees: 2.8, initialRisk: 450, stopLoss: 20802.5, takeProfit: 20720.0,
      maeFactor: 0.22, mfeFactor: 2.55, playbookId: 'pb-vwap', setup: 'VWAP Rejection',
      tags: ['A+', 'Trend'], customTags: { 'cat-quality': ['A+'] }, rating: 5, emotion: 'Disciplined',
      notes: 'Textbook lower high rejection at anchored VWAP.', session: 'NY Open',
    },
    {
      id: 'trd-005', accountId: 'acc-topstep', symbol: 'ES', assetClass: 'Futures', side: 'Long',
      openTime: '2026-11-04T14:32:00Z', closeTime: '2026-11-04T15:02:00Z',
      entryPrice: 5945.0, exitPrice: 5945.5, quantity: 1, contractMultiplier: 50, tickSize: 0.25, tickValue: 12.5,
      commissions: 4.2, fees: 2.6, initialRisk: 300, stopLoss: 5939.0, takeProfit: 5957.0,
      maeFactor: 0.4, mfeFactor: 0.9, playbookId: 'pb-vwap', setup: 'VWAP Bounce',
      tags: ['BE'], rating: 3, emotion: 'Cautious',
      notes: 'Momentum stalled ahead of prior day high; moved stop to breakeven.', session: 'NY Open',
    },
    {
      id: 'trd-006', accountId: 'acc-topstep', symbol: 'NQ', assetClass: 'Futures', side: 'Long',
      openTime: '2026-11-12T14:38:00Z', closeTime: '2026-11-12T15:28:00Z',
      entryPrice: 20890.0, exitPrice: 20952.0, quantity: 1, contractMultiplier: 20, tickSize: 0.25, tickValue: 5,
      commissions: 4.2, fees: 2.8, initialRisk: 420, stopLoss: 20869.0, takeProfit: 20955.0,
      maeFactor: 0.18, mfeFactor: 3.1, playbookId: 'pb-fvg', setup: 'Bullish FVG Continuation',
      tags: ['A+', 'Momentum'], customTags: { 'cat-quality': ['A+'] }, rating: 5, emotion: 'Confident',
      notes: 'Held full target after London low sweep and clean BOS.', session: 'NY Open',
    },
    {
      id: 'trd-007', accountId: 'acc-topstep', symbol: 'CL', assetClass: 'Futures', side: 'Short',
      openTime: '2026-11-19T14:15:00Z', closeTime: '2026-11-19T15:05:00Z',
      entryPrice: 71.42, exitPrice: 71.88, quantity: 1, contractMultiplier: 1000, tickSize: 0.01, tickValue: 10,
      commissions: 4.8, fees: 2.4, initialRisk: 420, stopLoss: 71.84, takeProfit: 70.58,
      maeFactor: 1.0, mfeFactor: 0.6, playbookId: 'pb-breakout', setup: 'Inventory Fade',
      mistakes: ['Oversized', 'FOMO Entry'], tags: ['News'], rating: 1, emotion: 'FOMO',
      notes: 'Slippage on EIA report volatility spike. Should reduce size around inventory.', session: 'NY Midday',
    },
    {
      id: 'trd-008', accountId: 'acc-topstep', symbol: 'ES', assetClass: 'Futures', side: 'Long',
      openTime: '2026-12-03T14:40:00Z', closeTime: '2026-12-03T16:05:00Z',
      entryPrice: 6012.25, exitPrice: 6030.75, quantity: 1, contractMultiplier: 50, tickSize: 0.25, tickValue: 12.5,
      commissions: 4.2, fees: 2.6, initialRisk: 400, stopLoss: 6004.25, takeProfit: 6032.25,
      maeFactor: 0.2, mfeFactor: 2.45, playbookId: 'pb-orb', setup: 'ORB Trend Continuation',
      tags: ['A+', 'Trend'], customTags: { 'cat-quality': ['A+'] }, rating: 5, emotion: 'Patient',
      notes: 'Steady grind higher with shallow pullbacks to 20 EMA.', session: 'NY Open',
    },
    {
      id: 'trd-009', accountId: 'acc-topstep', symbol: 'NQ', assetClass: 'Futures', side: 'Long',
      openTime: '2026-12-11T14:45:00Z', closeTime: '2026-12-11T15:18:00Z',
      entryPrice: 21088.0, exitPrice: 21065.0, quantity: 1, contractMultiplier: 20, tickSize: 0.25, tickValue: 5,
      commissions: 4.2, fees: 2.8, initialRisk: 440, stopLoss: 21066.0, takeProfit: 21140.0,
      maeFactor: 1.0, mfeFactor: 0.3, playbookId: 'pb-orb', setup: 'Opening Range Long',
      mistakes: ['Revenge Trade'], tags: ['Tilt'], rating: 2, emotion: 'Frustrated',
      notes: 'Took second attempt too quickly after stop out; stepped away after this loss.', session: 'NY Open',
    },
    {
      id: 'trd-010', accountId: 'acc-topstep', symbol: 'GC', assetClass: 'Futures', side: 'Long',
      openTime: '2026-12-18T13:50:00Z', closeTime: '2026-12-18T15:10:00Z',
      entryPrice: 2642.4, exitPrice: 2651.2, quantity: 1, contractMultiplier: 100, tickSize: 0.1, tickValue: 10,
      commissions: 4.5, fees: 2.5, initialRisk: 400, stopLoss: 2638.4, takeProfit: 2654.4,
      maeFactor: 0.15, mfeFactor: 2.6, playbookId: 'pb-fvg', setup: 'Gold Liquidity Sweep',
      tags: ['Metals', 'Clean'], rating: 4, emotion: 'Focused',
      notes: 'Swept Asian low and reclaimed session VWAP.', session: 'NY Open',
    },

    // Forex & Metals (acc-ftmo)
    {
      id: 'trd-011', accountId: 'acc-ftmo', symbol: 'EURUSD', assetClass: 'Forex', side: 'Short',
      openTime: '2026-10-12T08:15:00Z', closeTime: '2026-10-12T11:40:00Z',
      entryPrice: 1.0642, exitPrice: 1.0598, quantity: 2, contractMultiplier: 100000, tickSize: 0.00001, pipSize: 0.0001,
      commissions: 12.0, fees: 0, swap: -1.8, initialRisk: 420, stopLoss: 1.0663, takeProfit: 1.0585,
      maeFactor: 0.25, mfeFactor: 2.4, playbookId: 'pb-fvg', setup: 'London Killzone FVG',
      tags: ['London', 'A+'], rating: 5, emotion: 'Calm',
      notes: 'Strong USD bid out of Frankfurt open; clean TP scale.', session: 'London',
    },
    {
      id: 'trd-012', accountId: 'acc-ftmo', symbol: 'GBPUSD', assetClass: 'Forex', side: 'Long',
      openTime: '2026-10-23T07:55:00Z', closeTime: '2026-10-23T10:20:00Z',
      entryPrice: 1.2584, exitPrice: 1.2559, quantity: 2, contractMultiplier: 100000, tickSize: 0.00001, pipSize: 0.0001,
      commissions: 12.0, fees: 0, swap: 0, initialRisk: 500, stopLoss: 1.2559, takeProfit: 1.264,
      maeFactor: 1.0, mfeFactor: 0.55, playbookId: 'pb-breakout', setup: 'Asian High Break',
      mistakes: ['Exited Too Early'], tags: ['London'], rating: 2, emotion: 'Anxious',
      notes: 'Stopped out on news wick before UK PMI rally.', session: 'London',
    },
    {
      id: 'trd-013', accountId: 'acc-ftmo', symbol: 'XAUUSD', assetClass: 'Forex', side: 'Long',
      openTime: '2026-11-06T09:05:00Z', closeTime: '2026-11-06T12:15:00Z',
      entryPrice: 2628.5, exitPrice: 2644.8, quantity: 1, contractMultiplier: 100, tickSize: 0.01, pipSize: 0.1,
      commissions: 7.0, fees: 0, swap: -3.2, initialRisk: 550, stopLoss: 2623.0, takeProfit: 2645.0,
      maeFactor: 0.2, mfeFactor: 3.15, playbookId: 'pb-vwap', setup: 'Gold VWAP Pullback',
      tags: ['A+', 'Gold'], rating: 5, emotion: 'Disciplined',
      notes: 'Followed trend structure higher from London open liquidity sweep.', session: 'London',
    },
    {
      id: 'trd-014', accountId: 'acc-ftmo', symbol: 'USDJPY', assetClass: 'Forex', side: 'Long',
      openTime: '2026-11-17T02:30:00Z', closeTime: '2026-11-17T07:10:00Z',
      entryPrice: 153.45, exitPrice: 154.02, quantity: 1.5, contractMultiplier: 100000, tickSize: 0.001, pipSize: 0.01,
      commissions: 9.0, fees: 0, swap: 4.5, initialRisk: 380, stopLoss: 153.06, takeProfit: 154.2,
      maeFactor: 0.3, mfeFactor: 1.85, playbookId: 'pb-breakout', setup: 'Tokyo Range Break',
      tags: ['Asian', 'Clean'], rating: 4, emotion: 'Patient',
      notes: 'Positive swap carryover supported breakout above 153.60.', session: 'Asian',
    },
    {
      id: 'trd-015', accountId: 'acc-ftmo', symbol: 'EURUSD', assetClass: 'Forex', side: 'Long',
      openTime: '2026-12-01T08:40:00Z', closeTime: '2026-12-01T11:15:00Z',
      entryPrice: 1.0528, exitPrice: 1.0561, quantity: 2, contractMultiplier: 100000, tickSize: 0.00001, pipSize: 0.0001,
      commissions: 12.0, fees: 0, swap: 0, initialRisk: 360, stopLoss: 1.051, takeProfit: 1.0568,
      maeFactor: 0.25, mfeFactor: 2.1, playbookId: 'pb-fvg', setup: 'Discount FVG Long',
      tags: ['London', 'Clean'], rating: 4, emotion: 'Focused',
      notes: 'Clean bounce off weekly demand block.', session: 'London',
    },
    {
      id: 'trd-016', accountId: 'acc-ftmo', symbol: 'XAUUSD', assetClass: 'Forex', side: 'Short',
      openTime: '2026-12-16T14:20:00Z', closeTime: '2026-12-16T15:30:00Z',
      entryPrice: 2668.2, exitPrice: 2673.6, quantity: 1, contractMultiplier: 100, tickSize: 0.01, pipSize: 0.1,
      commissions: 7.0, fees: 0, swap: 0, initialRisk: 500, stopLoss: 2673.2, takeProfit: 2655.0,
      maeFactor: 1.0, mfeFactor: 0.4, playbookId: 'pb-vwap', setup: 'Counter-trend Fade',
      mistakes: ['Moved Stop Loss'], tags: ['Gold'], rating: 2, emotion: 'Greedy',
      notes: 'Tried catching top before NY close push.', session: 'NY Midday',
    },
    {
      id: 'trd-017', accountId: 'acc-ftmo', symbol: 'EURUSD', assetClass: 'Forex', side: 'Long',
      openTime: '2026-12-26T10:15:00Z',
      entryPrice: 1.0552, marketPrice: 1.0574, quantity: 1.5, contractMultiplier: 100000, tickSize: 0.00001, pipSize: 0.0001,
      commissions: 4.5, fees: 0, swap: 0, initialRisk: 300, stopLoss: 1.0532, takeProfit: 1.0598,
      maeFactor: 0.15, mfeFactor: 1.3, playbookId: 'pb-fvg', setup: 'Swing FVG Entry',
      tags: ['Open', 'Swing'], rating: 4, emotion: 'Calm',
      notes: 'Active runner targeting year-end liquidity above 1.0595.', session: 'London', reviewed: false,
    },

    // Stocks & Options (acc-ibkr)
    {
      id: 'trd-018', accountId: 'acc-ibkr', symbol: 'NVDA', assetClass: 'Stocks', side: 'Long',
      openTime: '2026-10-16T13:55:00Z', closeTime: '2026-10-16T16:40:00Z',
      entryPrice: 132.4, exitPrice: 136.8, quantity: 200, contractMultiplier: 1, tickSize: 0.01,
      commissions: 2.0, fees: 1.4, initialRisk: 400, stopLoss: 130.4, takeProfit: 137.0,
      maeFactor: 0.2, mfeFactor: 2.4, playbookId: 'pb-breakout', setup: 'Daily Flag Breakout',
      tags: ['Semis', 'A+'], rating: 5, emotion: 'Confident',
      notes: 'High relative volume break over 132.00 pivot.', session: 'NY Open',
    },
    {
      id: 'trd-019', accountId: 'acc-ibkr', symbol: 'TSLA', assetClass: 'Stocks', side: 'Short',
      openTime: '2026-10-30T14:20:00Z', closeTime: '2026-10-30T15:50:00Z',
      entryPrice: 428.5, exitPrice: 421.2, quantity: 100, contractMultiplier: 1, tickSize: 0.01,
      commissions: 2.0, fees: 1.6, initialRisk: 450, stopLoss: 433.0, takeProfit: 419.5,
      maeFactor: 0.25, mfeFactor: 1.9, playbookId: 'pb-vwap', setup: 'VWAP Breakdown',
      tags: ['Large Cap'], rating: 4, emotion: 'Focused',
      notes: 'Failed morning push rejected VWAP cleanly.', session: 'NY Open',
    },
    {
      id: 'trd-020', accountId: 'acc-ibkr', symbol: 'AAPL', assetClass: 'Stocks', side: 'Long',
      openTime: '2026-11-10T15:00:00Z', closeTime: '2026-11-10T18:30:00Z',
      entryPrice: 244.1, exitPrice: 242.7, quantity: 200, contractMultiplier: 1, tickSize: 0.01,
      commissions: 2.0, fees: 1.2, initialRisk: 300, stopLoss: 242.6, takeProfit: 247.5,
      maeFactor: 1.0, mfeFactor: 0.65, playbookId: 'pb-breakout', setup: 'Midday Breakout',
      mistakes: ['Boredom Trade'], tags: ['Chop'], rating: 2, emotion: 'Impatient',
      notes: 'Slow tape; exited on planned stop without fighting it.', session: 'NY Midday',
    },
    {
      id: 'trd-021', accountId: 'acc-ibkr', symbol: 'SPY', assetClass: 'Options', side: 'Long',
      openTime: '2026-11-24T14:35:00Z', closeTime: '2026-11-24T16:15:00Z',
      entryPrice: 3.15, exitPrice: 4.85, quantity: 4, contractMultiplier: 100, tickSize: 0.01,
      commissions: 5.2, fees: 1.8, initialRisk: 360, stopLoss: 2.25, takeProfit: 5.0,
      maeFactor: 0.25, mfeFactor: 2.1, playbookId: 'pb-orb', setup: '0DTE ORB Call',
      optionDetails: { strike: 598, expiration: '2026-11-24', type: 'Call' },
      tags: ['Options', '0DTE'], rating: 5, emotion: 'Disciplined',
      notes: 'Booked 2/3 into 599 liquidity and trailed rest.', session: 'NY Open',
    },
    {
      id: 'trd-022', accountId: 'acc-ibkr', symbol: 'QQQ', assetClass: 'Options', side: 'Long',
      openTime: '2026-12-08T15:15:00Z', closeTime: '2026-12-08T16:20:00Z',
      entryPrice: 2.8, exitPrice: 1.95, quantity: 4, contractMultiplier: 100, tickSize: 0.01,
      commissions: 5.2, fees: 1.8, initialRisk: 340, stopLoss: 1.95, takeProfit: 4.6,
      maeFactor: 1.0, mfeFactor: 0.5, playbookId: 'pb-vwap', setup: 'Put Reversal',
      optionDetails: { strike: 518, expiration: '2026-12-09', type: 'Put' },
      mistakes: ['Exited Too Early'], tags: ['Options'], rating: 3, emotion: 'Cautious',
      notes: 'Choppy tape ate theta quickly.', session: 'NY Midday',
    },
    {
      id: 'trd-023', accountId: 'acc-ibkr', symbol: 'MSFT', assetClass: 'Stocks', side: 'Long',
      openTime: '2026-12-19T14:50:00Z', closeTime: '2026-12-19T19:45:00Z',
      entryPrice: 433.6, exitPrice: 439.4, quantity: 120, contractMultiplier: 1, tickSize: 0.01,
      commissions: 1.8, fees: 1.4, initialRisk: 350, stopLoss: 430.7, takeProfit: 440.0,
      maeFactor: 0.15, mfeFactor: 2.25, playbookId: 'pb-breakout', setup: 'Power Hour Push',
      tags: ['A+', 'Clean'], rating: 5, emotion: 'Patient',
      notes: 'Relative strength leader throughout QQQ dip.', session: 'NY Close',
    },
    {
      id: 'trd-024', accountId: 'acc-ibkr', symbol: 'AMD', assetClass: 'Stocks', side: 'Long',
      openTime: '2026-12-23T14:35:00Z',
      entryPrice: 125.1, marketPrice: 126.9, quantity: 250, contractMultiplier: 1, tickSize: 0.01,
      commissions: 1.5, fees: 0.8, initialRisk: 375, stopLoss: 123.6, takeProfit: 129.5,
      maeFactor: 0.2, mfeFactor: 1.4, playbookId: 'pb-vwap', setup: 'VWAP Reclaim Swing',
      tags: ['Open', 'Semis'], rating: 4, emotion: 'Focused',
      notes: 'Holding overnight above reclaimed 20 EMA.', session: 'NY Open', reviewed: false,
    },

    // Crypto (acc-demo-in or crypto on acc-ibkr/acc-zerodha) -> keep crypto on acc-ibkr, plus INR futures demo?
    // Actually let's put 2 crypto trades on acc-crypto or acc-ibkr and 2 Indian index/equity on acc-zerodha (INR-scaled base? Note: Trade netPnl is USD base per types/trading.ts!)
    {
      id: 'trd-025', accountId: 'acc-ibkr', symbol: 'BTCUSD', assetClass: 'Crypto', side: 'Long',
      openTime: '2026-11-28T01:15:00Z', closeTime: '2026-11-28T06:40:00Z',
      entryPrice: 93800, exitPrice: 95450, quantity: 0.5, contractMultiplier: 1, tickSize: 1,
      commissions: 6.5, fees: 3.2, swap: -1.4, initialRisk: 450, stopLoss: 92900, takeProfit: 96000,
      maeFactor: 0.25, mfeFactor: 2.2, playbookId: 'pb-breakout', setup: 'Weekend Range Break',
      tags: ['Crypto', 'Momentum'], rating: 4, emotion: 'Calm',
      notes: 'Spot bid absorbed sellers around 93.8k before expansion.', session: 'Asian',
    },
    {
      id: 'trd-026', accountId: 'acc-ibkr', symbol: 'ETHUSD', assetClass: 'Crypto', side: 'Short',
      openTime: '2026-12-05T19:10:00Z', closeTime: '2026-12-05T22:45:00Z',
      entryPrice: 3495, exitPrice: 3418, quantity: 8, contractMultiplier: 1, tickSize: 0.1,
      commissions: 5.5, fees: 2.6, initialRisk: 380, stopLoss: 3542.5, takeProfit: 3395,
      maeFactor: 0.3, mfeFactor: 1.95, playbookId: 'pb-fvg', setup: '4H Supply Sweep',
      tags: ['Crypto'], rating: 4, emotion: 'Focused',
      notes: 'Rejected prior weekly high cleanly on funding spike.', session: 'After Hours',
    },
    // Backtest sample trade (excluded from default analytics unless includeBacktest toggled)
    {
      id: 'trd-027', accountId: 'acc-backtest', symbol: 'NQ', assetClass: 'Futures', side: 'Long',
      openTime: '2026-12-14T14:35:00Z', closeTime: '2026-12-14T15:05:00Z',
      entryPrice: 20980, exitPrice: 21035, quantity: 1, contractMultiplier: 20, tickSize: 0.25, tickValue: 5,
      commissions: 4.2, fees: 2.8, initialRisk: 400, stopLoss: 20960, takeProfit: 21040,
      maeFactor: 0.2, mfeFactor: 2.85, playbookId: 'pb-orb', setup: 'Backtest ORB Study',
      tags: ['Backtest'], rating: 5, emotion: 'Disciplined',
      notes: 'Simulated bar-replay drill confirming R:R consistency.', session: 'NY Open', isBacktest: true,
    },
    {
      id: 'trd-028', accountId: 'acc-zerodha', symbol: 'NIFTY', assetClass: 'Futures', side: 'Long',
      openTime: '2026-12-22T04:15:00Z', closeTime: '2026-12-22T06:50:00Z',
      entryPrice: 24280, exitPrice: 24365, quantity: 1, contractMultiplier: 25, tickSize: 0.05, tickValue: 1.25,
      commissions: 3.8, fees: 2.1, initialRisk: 625, stopLoss: 24255, takeProfit: 24375,
      maeFactor: 0.22, mfeFactor: 3.6, playbookId: 'pb-vwap', setup: 'NIFTY VWAP Reclaim',
      tags: ['India', 'Clean'], rating: 5, emotion: 'Patient',
      notes: 'Clean intraday pullback after gap-up fill held.', session: 'Asian',
    },
  ];

  return inputs.map(buildTrade);
}

export function createSeedState(): AppState {
  const trades = buildSeedTrades();
  const sumClosedFor = (accId: string) =>
    round2(
      trades
        .filter((t) => t.accountId === accId && t.status !== 'Open' && !t.isBacktest)
        .reduce((s, t) => s + t.netPnl, 0),
    );

  const accounts: TradingAccount[] = [
    {
      id: 'acc-topstep',
      name: 'TopStep 100K Combine',
      broker: 'Tradovate',
      type: 'Funded',
      initialBalance: 100000,
      balance: round2(100000 + sumClosedFor('acc-topstep')),
      currency: 'USD',
      archived: false,
      propFirm: 'TopStep',
      color: '#5B4AF6',
      accountNumber: 'TS-48219',
      lastSyncedAt: '2026-12-27T14:20:00Z',
      isDemo: true,
    },
    {
      id: 'acc-ftmo',
      name: 'FTMO 100K Swing',
      broker: 'MetaTrader 5',
      type: 'Evaluation',
      initialBalance: 100000,
      balance: round2(100000 + sumClosedFor('acc-ftmo')),
      currency: 'USD',
      archived: false,
      propFirm: 'FTMO',
      color: '#10B981',
      accountNumber: 'FT-90344',
      lastSyncedAt: '2026-12-26T22:10:00Z',
      isDemo: true,
    },
    {
      id: 'acc-ibkr',
      name: 'IBKR Margin Equities',
      broker: 'Interactive Brokers',
      type: 'Live',
      initialBalance: 50000,
      balance: round2(50000 + sumClosedFor('acc-ibkr')),
      currency: 'USD',
      archived: false,
      color: '#0EA5E9',
      accountNumber: 'U8841209',
      lastSyncedAt: '2026-12-26T21:00:00Z',
      isDemo: true,
    },
    {
      id: 'acc-zerodha',
      name: 'Zerodha Kite FnO',
      broker: 'Zerodha',
      type: 'Live',
      initialBalance: 500000,
      balance: round2(500000 + sumClosedFor('acc-zerodha') * 84.5),
      currency: 'INR',
      archived: false,
      color: '#F59E0B',
      accountNumber: 'ZD-4410',
      lastSyncedAt: '2026-12-22T10:15:00Z',
      isDemo: true,
    },
    {
      id: 'acc-backtest',
      name: 'Backtest Lab Account',
      broker: 'TradeZella Simulator',
      type: 'Backtest',
      initialBalance: 100000,
      balance: 101093,
      currency: 'USD',
      archived: false,
      color: '#8B5CF6',
      isDemo: true,
    },
  ];

  const playbooks: Playbook[] = [
    {
      id: 'pb-orb',
      name: '15m Opening Range Break',
      description: 'Trade high-volume break and retest of the first 15-minute session range in the direction of higher-timeframe bias.',
      emoji: '🚀',
      color: '#5B4AF6',
      assetClasses: ['Futures', 'Stocks', 'Options'],
      setupRules: ['Define 09:30–09:45 ET high/low', 'Confirm elevated opening volume', 'No major red-folder news in next 15m'],
      entryRules: ['Break and close outside ORB', 'Enter on retest holding VWAP or 9 EMA'],
      exitRules: ['Scale 50% at 2R', 'Trail remainder below swing low/high'],
      riskRules: ['Max 1% account risk per setup', 'Max 2 attempts per morning session'],
      marketConditions: ['Trending', 'High RVOL'],
      targetRR: 2.5,
      missedTrades: [
        {
          id: 'mt-1', symbol: 'NQ', date: '2026-12-10', side: 'Long',
          reason: 'Stepped away during retest', estimatedR: 2.4, estimatedPnl: 960,
          notes: 'Clean pullback held 20810 and ran +48 points.',
        },
      ],
      isShared: true,
      createdAt: '2026-09-15T12:00:00Z',
      timeframes: ['5m', '15m'],
      sessions: ['NY Open'],
    },
    {
      id: 'pb-vwap',
      name: 'VWAP Mean / Continuation',
      description: 'Pullbacks to session VWAP in clean intraday trends with stacked EMAs and declining counter-volume.',
      emoji: '📈',
      color: '#10B981',
      assetClasses: ['Futures', 'Stocks', 'Forex'],
      setupRules: ['Clear trend structure (HH/HL or LH/LL)', 'Price holds one side of VWAP for 30+ min'],
      entryRules: ['Rejection wick at VWAP or ±1σ band', 'Confirm micro structure shift on 1m/5m'],
      exitRules: ['First target at prior HOD/LOD', 'Runner to 2.5R or close of session'],
      riskRules: ['Hard stop behind pullback swing', 'Avoid midday flat VWAP chop'],
      marketConditions: ['Trend Continuation', 'Balanced Volatility'],
      targetRR: 2.2,
      missedTrades: [],
      isShared: false,
      createdAt: '2026-09-20T12:00:00Z',
      timeframes: ['1m', '5m'],
      sessions: ['NY Open', 'London'],
    },
    {
      id: 'pb-fvg',
      name: 'ICT Liquidity Sweep + FVG',
      description: 'Fade stop runs beyond Asian/London highs or lows into 5m/15m Fair Value Gaps after displacement.',
      emoji: '🎯',
      color: '#F59E0B',
      assetClasses: ['Futures', 'Forex', 'Crypto'],
      setupRules: ['Sweep of key session high/low', 'Clear displacement candle leaving FVG'],
      entryRules: ['Limit entry at 50% CE of FVG', 'Confirm market structure shift (MSS)'],
      exitRules: ['Target opposing liquidity pool', 'Partial at 1.5R'],
      riskRules: ['Stop above/below sweep extreme', 'Max 2 FVG trades per day'],
      marketConditions: ['Killzone Volatility', 'Liquidity Run'],
      targetRR: 2.8,
      missedTrades: [],
      isShared: true,
      createdAt: '2026-10-01T12:00:00Z',
      timeframes: ['5m', '15m', '1h'],
      sessions: ['London', 'NY Open'],
    },
    {
      id: 'pb-breakout',
      name: 'HTF Range Breakout',
      description: 'Momentum expansion out of tight multi-day or overnight consolidation with catalyst or RVOL surge.',
      emoji: '⚡',
      color: '#0EA5E9',
      assetClasses: ['Stocks', 'Crypto', 'Forex', 'Futures'],
      setupRules: ['Tight base >= 3 sessions', 'Relative volume > 1.5x at break'],
      entryRules: ['Break above resistance with strong close', 'Optional retest add'],
      exitRules: ['Scale into measured move', 'Trail under 20 EMA'],
      riskRules: ['Never chase > 1.5 ATR extended', 'Cut immediately back inside base'],
      marketConditions: ['Expansion', 'Breakout'],
      targetRR: 2.4,
      missedTrades: [],
      isShared: false,
      createdAt: '2026-10-05T12:00:00Z',
      timeframes: ['15m', '1h', '1D'],
      sessions: ['Asian', 'London', 'NY Open'],
    },
  ];

  const journalEntries: DailyJournalEntry[] = [
    {
      date: '2026-12-22',
      preMarketPlan: 'Watch NIFTY VWAP reclaim above 24,260 and avoid forcing US holiday low-volume futures.',
      postMarketReview: 'Patient entry delivered clean +3.4R run. Closed early enough to protect green week.',
      rating: 5,
      mood: 'Patient',
      rulesFollowed: ['Waited for candle close', 'Respected daily stop', 'No overtrading'],
      rulesBroken: [],
      lessons: 'Letting the setup come to session VWAP beats chasing gap opens.',
      attachments: [],
      reviewed: true,
      marketBias: 'Bullish',
      energyLevel: 4,
      checklist: [
        { id: 'chk-1', label: 'Reviewed economic calendar', checked: true },
        { id: 'chk-2', label: 'Marked overnight highs & lows', checked: true },
        { id: 'chk-3', label: 'Defined max daily loss limit', checked: true },
      ],
    },
    {
      date: '2026-12-19',
      preMarketPlan: 'Look for relative strength leaders into Friday close; focus on MSFT and NVDA.',
      postMarketReview: 'Held MSFT through midday consolidation for clean power hour expansion.',
      rating: 5,
      mood: 'Focused',
      rulesFollowed: ['Defined risk upfront', 'Trailed stop cleanly'],
      rulesBroken: [],
      lessons: 'Relative strength during index pullbacks offers the cleanest risk-reward.',
      attachments: [],
      reviewed: true,
      marketBias: 'Bullish',
      energyLevel: 5,
    },
    {
      date: '2026-12-18',
      preMarketPlan: 'Gold swept Asian lows into NY open. Looking for reclaim long back to 2652.',
      postMarketReview: 'Solid execution on GC long. Did not press afternoon chop.',
      rating: 4,
      mood: 'Calm',
      rulesFollowed: ['Followed playbook checklist', 'Max 2 trades'],
      rulesBroken: [],
      lessons: 'Stopping after hitting daily R target preserves mental capital.',
      attachments: [],
      reviewed: true,
      marketBias: 'Bullish',
      energyLevel: 4,
    },
    {
      date: '2026-12-16',
      preMarketPlan: 'Gold extended near 2668. Watching for exhaustion signal.',
      postMarketReview: 'Moved stop on counter-trend short and paid full risk. Need to respect HTF trend.',
      rating: 2,
      mood: 'Frustrated',
      rulesFollowed: ['Logged mistake immediately'],
      rulesBroken: ['Moved Stop Loss'],
      lessons: 'Never widen stops on counter-trend fades.',
      attachments: [],
      reviewed: true,
      marketBias: 'Volatile',
      energyLevel: 3,
    },
    {
      date: '2026-12-11',
      preMarketPlan: 'NQ ORB breakout watch above 21,080.',
      postMarketReview: 'Second entry was impulsive after minor stop-out. Shut down terminal after loss.',
      rating: 2,
      mood: 'Impatient',
      rulesFollowed: ['Stopped trading after 2nd loss'],
      rulesBroken: ['No revenge entries'],
      lessons: 'Take a 10-minute reset timer between losing trades.',
      attachments: [],
      reviewed: true,
      marketBias: 'Rangebound',
      energyLevel: 2,
    },
    {
      date: '2026-12-03',
      preMarketPlan: 'ES holding above 6,000 psychological level. Favor longs on ORB break.',
      postMarketReview: 'Strong trend day execution; held runner cleanly.',
      rating: 5,
      mood: 'Disciplined',
      rulesFollowed: ['A+ setups only', 'Respected trailing stop'],
      rulesBroken: [],
      lessons: 'Best days feel boring and methodical.',
      attachments: [],
      reviewed: true,
      marketBias: 'Bullish',
      energyLevel: 5,
    },
  ];

  const notebookFolders: NotebookFolder[] = [
    { id: 'fld-daily', name: 'Daily Notes', icon: 'calendar', color: '#5B4AF6', isSystem: true, order: 0 },
    { id: 'fld-premarket', name: 'Pre-Market Plans', icon: 'sun', color: '#F59E0B', isSystem: true, order: 1 },
    { id: 'fld-reviews', name: 'Trade Reviews', icon: 'check-circle', color: '#10B981', isSystem: true, order: 2 },
    { id: 'fld-weekly', name: 'Weekly Recaps', icon: 'bar-chart-3', color: '#0EA5E9', isSystem: true, order: 3 },
    { id: 'fld-mistakes', name: 'Mistake Audits', icon: 'alert-triangle', color: '#EF4444', isSystem: true, order: 4 },
    { id: 'fld-playbooks', name: 'Playbook Specs', icon: 'target', color: '#8B5CF6', isSystem: true, order: 5 },
  ];

  const notebookNotes: NotebookNote[] = [
    {
      id: 'note-1',
      folderId: 'fld-weekly',
      title: 'Week of Dec 15–22 Recap',
      templateType: 'weekly_recap',
      tags: ['Recap', 'Q4'],
      linkedTradeIds: ['trd-010', 'trd-023', 'trd-028'],
      content: '## Weekly Summary\n- Best setup: **VWAP Reclaim & FVG Continuation**\n- Key leak: Counter-trend gold fade on Dec 16 (`trd-016`)\n\n> Rule reminder: Only risk full 1R with HTF alignment.',
      createdAt: '2026-12-22T18:00:00Z',
      updatedAt: '2026-12-22T18:30:00Z',
      pinned: true,
    },
    {
      id: 'note-2',
      folderId: 'fld-premarket',
      title: 'NQ Key Levels — Year End Week',
      templateType: 'daily_plan',
      tags: ['NQ', 'Levels'],
      linkedTradeIds: [],
      linkedDate: '2026-12-26',
      content: '### Key Zones\n- **Resistance:** 21,220 / 21,310\n- **Pivot:** 21,120 (Weekly VWAP)\n- **Support:** 20,980 / 20,860\n\nExpect lighter holiday volume; cut size by 50% if ATR drops.',
      createdAt: '2026-12-26T12:15:00Z',
      updatedAt: '2026-12-26T12:40:00Z',
      pinned: true,
    },
    {
      id: 'note-3',
      folderId: 'fld-mistakes',
      title: 'December Mistake Audit',
      templateType: 'mistake_audit',
      tags: ['Psychology', 'Audit'],
      linkedTradeIds: ['trd-009', 'trd-016'],
      content: '### Top Costly Habits\n1. **Moved Stop Loss** — 1 occurrence on XAUUSD\n2. **Revenge Trade** — 1 occurrence on NQ\n\n**Fix:** Hard broker-side SL orders + 15-minute cooldown after any red trade.',
      createdAt: '2026-12-20T16:00:00Z',
      updatedAt: '2026-12-20T16:20:00Z',
      pinned: false,
    },
    {
      id: 'note-4',
      folderId: 'fld-reviews',
      title: 'A+ Execution Study: NQ FVG Long',
      templateType: 'trade_review',
      tags: ['A+', 'ICT'],
      linkedTradeIds: ['trd-006'],
      content: 'Captured +$1,233 (+2.94R) by waiting patiently for displacement and entering at FVG midpoint. Zero urge to exit early.',
      createdAt: '2026-11-12T17:00:00Z',
      updatedAt: '2026-11-12T17:15:00Z',
      pinned: false,
    },
  ];

  const notebookTemplates: NotebookTemplate[] = [
    {
      id: 'ntpl-daily',
      name: 'Pre-Market Plan',
      description: 'Daily bias, key levels, news events, and max risk checklist.',
      templateType: 'daily_plan',
      icon: 'sun',
      content: '## Market Bias\n- HTF Trend:\n- Key Catalyst / News:\n\n## Key Levels\n- Resistance:\n- Support:\n\n## Execution Rules\n- Max Daily Loss:\n- A+ Setup Focus:',
    },
    {
      id: 'ntpl-review',
      name: 'Trade Deep Dive',
      description: 'Post-trade execution review with entry, management, and lesson.',
      templateType: 'trade_review',
      icon: 'check-circle',
      content: '## Setup & Thesis\n-\n\n## Execution Grade (1–5)\n-\n\n## What I Did Well\n-\n\n## Next Time Improvement\n-',
    },
    {
      id: 'ntpl-weekly',
      name: 'Weekly Performance Recap',
      description: 'Summarize weekly P&L, top playbooks, mistakes, and focus.',
      templateType: 'weekly_recap',
      icon: 'bar-chart-3',
      content: '## Weekly Metrics\n- Net P&L:\n- Win Rate:\n- Best Setup:\n\n## Goals for Next Week\n1.\n2.',
    },
    {
      id: 'ntpl-mistake',
      name: 'Mistake Audit',
      description: 'Root-cause analysis of rule breaks and emotional triggers.',
      templateType: 'mistake_audit',
      icon: 'alert-triangle',
      content: '## Trigger Event\n-\n\n## Emotional State\n-\n\n## Dollar Cost\n-\n\n## Preventive Guardrail\n-',
    },
    {
      id: 'ntpl-playbook',
      name: 'Playbook Specification',
      description: 'Document exact criteria for a new repeatable trading edge.',
      templateType: 'playbook_spec',
      icon: 'target',
      content: '## Market Condition\n-\n\n## Entry Trigger\n-\n\n## Stop Loss & Target\n-\n\n## Invalidation\n-',
    },
  ];

  const propAccounts: PropFirmAccount[] = [
    {
      id: 'prop-topstep-1',
      accountId: 'acc-topstep',
      firm: 'TopStep',
      program: '$100K Trading Combine',
      phase: 'Funded',
      accountSize: 100000,
      balance: accounts[0].balance,
      profitTarget: 6000,
      currentProfit: round2(accounts[0].balance - 100000),
      dailyLossLimit: 2000,
      currentDailyLoss: 0,
      maxDrawdown: 3000,
      currentDrawdown: 447,
      drawdownType: 'Trailing',
      minTradingDays: 5,
      tradingDaysCompleted: 9,
      consistencyPct: 24,
      maxConsistencyPct: 50,
      payouts: [
        { id: 'pay-1', date: '2026-11-28', amount: 2200, status: 'Paid', method: 'Wise' },
      ],
      startDate: '2026-10-01',
      status: 'Active',
      nextPayoutEligibleDate: '2027-01-04',
      passProbability: 86,
    },
    {
      id: 'prop-ftmo-1',
      accountId: 'acc-ftmo',
      firm: 'FTMO',
      program: '$100K Swing Challenge',
      phase: 'Phase 2',
      accountSize: 100000,
      balance: accounts[1].balance,
      profitTarget: 5000,
      currentProfit: round2(accounts[1].balance - 100000),
      dailyLossLimit: 5000,
      currentDailyLoss: 0,
      maxDrawdown: 10000,
      currentDrawdown: 547,
      drawdownType: 'Static',
      minTradingDays: 4,
      tradingDaysCompleted: 6,
      consistencyPct: 31,
      maxConsistencyPct: 45,
      payouts: [],
      startDate: '2026-10-10',
      status: 'Active',
      passProbability: 79,
    },
  ];

  const aiAgents: AIAgent[] = [
    {
      id: 'agent-tilt',
      name: 'Tilt Guard',
      category: 'Discipline',
      description: 'Detects consecutive losses or rapid re-entries within 15 minutes of a stop-out.',
      active: true,
      triggerRule: '2 consecutive losses within 30 minutes',
      actionMessage: 'Step away for 15 minutes. Re-read your morning plan before re-entering.',
      triggersCount: 3,
      lastTriggered: '2026-12-11T14:46:00Z',
      alerts: [
        {
          id: 'al-1',
          timestamp: '2026-12-11T14:46:00Z',
          severity: 'warning',
          message: 'Quick re-entry flagged on NQ after stop-out (Revenge Trade risk).',
          tradeId: 'trd-009',
          dismissed: false,
        },
      ],
    },
    {
      id: 'agent-drawdown',
      name: 'Prop Drawdown Sentinel',
      category: 'Guardrails',
      description: 'Monitors daily loss buffer and warns when exceeding 50% of daily prop limit.',
      active: true,
      triggerRule: 'Daily drawdown >= 50% of daily loss limit',
      actionMessage: 'Cut position size by 50% or lock platform for the remainder of the session.',
      triggersCount: 1,
      lastTriggered: '2026-11-19T15:06:00Z',
      alerts: [],
    },
    {
      id: 'agent-stop',
      name: 'Stop-Loss Integrity Monitor',
      category: 'Guardrails',
      description: 'Flags trades tagged with Moved Stop Loss or exceeding 1.15x planned initial risk.',
      active: true,
      triggerRule: 'Realized loss > 1.15R or Moved Stop Loss tag',
      actionMessage: 'Honor your hard invalidation price. Losses beyond 1R erode expectancy rapidly.',
      triggersCount: 2,
      lastTriggered: '2026-12-16T15:32:00Z',
      alerts: [
        {
          id: 'al-2',
          timestamp: '2026-12-16T15:32:00Z',
          severity: 'critical',
          message: 'XAUUSD short closed at -$547 with "Moved Stop Loss" tag.',
          tradeId: 'trd-016',
          dismissed: false,
        },
      ],
    },
    {
      id: 'agent-mindset',
      name: 'A+ Setup Coach',
      category: 'Mindset',
      description: 'Tracks performance gap between reviewed A+ playbook trades and impulsive entries.',
      active: false,
      triggerRule: 'Weekly review every Friday at 17:00 ET',
      actionMessage: 'Compare win rate and expectancy of A+ tagged trades vs off-plan trades.',
      triggersCount: 4,
      alerts: [],
    },
  ];

  const spaceRooms: SpaceRoom[] = [
    {
      id: 'room-futures',
      name: 'NY Futures Desk',
      description: 'NQ/ES opening range plans, live liquidity notes, and post-close reviews.',
      category: 'Futures',
      memberCount: 1248,
      emoji: '📈',
      color: '#5B4AF6',
      isPrivate: false,
      onlineCount: 64,
      tags: ['NQ', 'ES', 'ORB'],
    },
    {
      id: 'room-fx',
      name: 'London FX & Gold',
      description: 'EURUSD, GBPUSD, USDJPY & XAUUSD session sweeps and macro drivers.',
      category: 'Forex',
      memberCount: 892,
      emoji: '🌍',
      color: '#10B981',
      isPrivate: false,
      onlineCount: 41,
      tags: ['EURUSD', 'XAUUSD', 'MT5'],
    },
    {
      id: 'room-prop',
      name: 'Funded Traders Circle',
      description: 'Passing evaluations systematically, payout consistency & drawdown discipline.',
      category: 'Prop Firms',
      memberCount: 635,
      emoji: '🏆',
      color: '#F59E0B',
      isPrivate: true,
      onlineCount: 28,
      tags: ['TopStep', 'FTMO', 'Risk'],
    },
    {
      id: 'room-psych',
      name: 'Psychology & Review Lab',
      description: 'Weekly mistake audits, journaling prompts, and accountability check-ins.',
      category: 'Mindset',
      memberCount: 514,
      emoji: '🧠',
      color: '#0EA5E9',
      isPrivate: false,
      onlineCount: 19,
      tags: ['Journal', 'Discipline'],
    },
  ];

  const spacePosts: SpacePost[] = [
    {
      id: 'post-1',
      roomId: 'room-futures',
      authorName: 'Alex Rivera',
      authorHandle: '@arivera',
      authorRole: 'Funded Trader',
      authorInitials: 'AR',
      authorColor: '#5B4AF6',
      title: 'Clean NQ FVG continuation after London sweep',
      content: 'Patience paid off waiting for the 5m displacement candle before bidding the 50% CE. Zero drawdown heat after fill.',
      timestamp: '2026-12-22T16:10:00Z',
      tags: ['NQ', 'FVG', 'A+'],
      tradeSnapshot: {
        symbol: 'NQ',
        side: 'Long',
        assetClass: 'Futures',
        netPnl: 1233,
        realizedR: 2.94,
        setup: 'Bullish FVG Continuation',
        date: '2026-11-12',
      },
      likes: 42,
      comments: [
        {
          id: 'cmt-1',
          authorName: 'Priya Shah',
          authorRole: 'Mentor',
          authorInitials: 'PS',
          authorColor: '#10B981',
          content: 'Textbook patience on entry. Nice job leaving the runner to 20,952.',
          timestamp: '2026-12-22T16:28:00Z',
        },
      ],
      pinned: true,
    },
    {
      id: 'post-2',
      roomId: 'room-fx',
      authorName: 'Marcus Chen',
      authorHandle: '@mchenfx',
      authorRole: 'Mentor',
      authorInitials: 'MC',
      authorColor: '#0EA5E9',
      title: 'Why I stopped shorting Gold counter-trend before NY close',
      content: 'Reviewed 40+ XAUUSD trades this quarter: counter-trend fades had a 31% win rate vs 64% on VWAP pullbacks with trend.',
      timestamp: '2026-12-19T14:40:00Z',
      tags: ['XAUUSD', 'Review'],
      likes: 58,
      comments: [],
    },
    {
      id: 'post-3',
      roomId: 'room-prop',
      authorName: 'David Kim',
      authorHandle: '@dkimtrades',
      authorRole: 'Pro Member',
      authorInitials: 'DK',
      authorColor: '#F59E0B',
      title: 'First $2,200 TopStep payout secured with 24% consistency',
      content: 'Capping myself at 2 trades per morning and stepping away after +2R completely transformed my pass rate.',
      timestamp: '2026-12-14T19:05:00Z',
      tags: ['Payout', 'TopStep'],
      likes: 76,
      comments: [],
    },
  ];

  const totalNet = round2(trades.filter((t) => t.status !== 'Open' && !t.isBacktest).reduce((s, t) => s + t.netPnl, 0));
  const closedTrades = trades.filter((t) => t.status !== 'Open' && !t.isBacktest);
  const winCount = closedTrades.filter((t) => t.status === 'Win').length;
  const winRate = closedTrades.length ? round2((winCount / closedTrades.length) * 100) : 0;

  const leaderboard: LeaderboardEntry[] = [
    {
      rank: 1, traderName: 'Elena Vance', handle: '@evance', initials: 'EV', color: '#10B981',
      verified: true, style: 'NQ Momentum', netPnl: 28450, winRate: 64.2, profitFactor: 2.85,
      avgR: 1.42, consistencyScore: 92, tradesCount: 84, streak: 7,
    },
    {
      rank: 2, traderName: 'Marcus Chen', handle: '@mchenfx', initials: 'MC', color: '#0EA5E9',
      verified: true, style: 'FX & Gold SMC', netPnl: 21340, winRate: 61.5, profitFactor: 2.41,
      avgR: 1.24, consistencyScore: 88, tradesCount: 72, streak: 5,
    },
    {
      rank: 3, traderName: 'Saurav Sharma', handle: '@sauravpro', initials: 'SS', color: '#5B4AF6',
      verified: true, isCurrentUser: true, style: 'Multi-Asset Systematic', netPnl: totalNet, winRate,
      profitFactor: 2.15, avgR: 1.12, consistencyScore: 85, tradesCount: closedTrades.length, streak: 4,
    },
    {
      rank: 4, traderName: 'Priya Shah', handle: '@pshah', initials: 'PS', color: '#8B5CF6',
      verified: true, style: 'Equities Swing', netPnl: 12680, winRate: 58.9, profitFactor: 2.08,
      avgR: 0.96, consistencyScore: 81, tradesCount: 56, streak: 3,
    },
    {
      rank: 5, traderName: 'David Kim', handle: '@dkimtrades', initials: 'DK', color: '#F59E0B',
      verified: false, style: 'Futures Scalper', netPnl: 8920, winRate: 54.4, profitFactor: 1.72,
      avgR: 0.68, consistencyScore: 76, tradesCount: 118, streak: -1,
    },
  ];

  const mentorFeedback: MentorFeedback[] = [
    {
      id: 'mf-1',
      tradeId: 'trd-006',
      symbol: 'NQ',
      tradeDate: '2026-11-12',
      tradeNetPnl: 1233,
      mentorName: 'Priya Shah',
      mentorTitle: 'Senior Performance Coach',
      mentorInitials: 'PS',
      mentorColor: '#10B981',
      submittedAt: '2026-11-13T10:00:00Z',
      reviewedAt: '2026-11-13T16:30:00Z',
      status: 'Reviewed',
      rating: 5,
      summary: 'High-conviction FVG continuation executed strictly to plan.',
      strengths: ['Waited for liquidity sweep', 'Held winner to full liquidity target'],
      improvements: ['Log exact 1m confirmation screenshot next time'],
      mentorNote: 'Keep sizing consistent on this A+ setup — your expectancy is strongest here.',
    },
    {
      id: 'mf-2',
      tradeId: 'trd-016',
      symbol: 'XAUUSD',
      tradeDate: '2026-12-16',
      tradeNetPnl: -547,
      mentorName: 'Marcus Chen',
      mentorTitle: 'FX & Metals Mentor',
      mentorInitials: 'MC',
      mentorColor: '#0EA5E9',
      submittedAt: '2026-12-17T08:00:00Z',
      reviewedAt: '2026-12-17T14:20:00Z',
      status: 'Action Needed',
      rating: 2,
      summary: 'Widened stop loss against clear NY session momentum.',
      strengths: ['Honest self-tagging immediately after close'],
      improvements: ['Never trade counter-trend into active expansion', 'Use fixed server-side stop loss'],
      mentorNote: 'Review your last 10 XAUUSD trend vs counter-trend trades before next session.',
    },
    {
      id: 'mf-3',
      tradeId: 'trd-028',
      symbol: 'NIFTY',
      tradeDate: '2026-12-22',
      tradeNetPnl: 2119.1,
      mentorName: 'Priya Shah',
      mentorTitle: 'Senior Performance Coach',
      mentorInitials: 'PS',
      mentorColor: '#10B981',
      submittedAt: '2026-12-22T12:00:00Z',
      status: 'Pending',
      summary: 'Awaiting mentor review for NIFTY VWAP reclaim trade.',
      strengths: [],
      improvements: [],
      mentorNote: '',
    },
  ];

  const backtestSessions: BacktestSession[] = [
    {
      id: 'bt-nq-5m',
      name: 'NQ 5m Opening Range Drill',
      symbol: 'NQ',
      assetClass: 'Futures',
      timeframe: '5m',
      startDate: '2026-10-01',
      endDate: '2026-12-15',
      initialBalance: 100000,
      currentBalance: 101420,
      currentBarIndex: 135,
      speed: 1,
      trades: [
        {
          id: 'btt-1',
          side: 'Long',
          entryTime: Math.floor(new Date('2026-12-01T14:35:00Z').getTime() / 1000),
          exitTime: Math.floor(new Date('2026-12-01T15:20:00Z').getTime() / 1000),
          entryPrice: 21040,
          exitPrice: 21091,
          stopLoss: 21018,
          takeProfit: 21095,
          quantity: 1,
          pnl: 1020,
          realizedR: 2.32,
          status: 'Closed',
          notes: 'ORB break & hold above VWAP.',
        },
      ],
      indicators: [
        { id: 'ind-ema20', type: 'EMA', period: 20, color: '#3B82F6', visible: true },
        { id: 'ind-vwap', type: 'VWAP', color: '#EC4899', visible: true },
      ],
      drawings: [],
      status: 'Active',
      playbookId: 'pb-orb',
      updatedAt: '2026-12-26T15:00:00Z',
    },
    {
      id: 'bt-eur-15m',
      name: 'EURUSD London FVG Study',
      symbol: 'EURUSD',
      assetClass: 'Forex',
      timeframe: '15m',
      startDate: '2026-11-01',
      endDate: '2026-12-20',
      initialBalance: 50000,
      currentBalance: 50000,
      currentBarIndex: 120,
      speed: 1,
      trades: [],
      indicators: [
        { id: 'ind-ema50', type: 'EMA', period: 50, color: '#F59E0B', visible: true },
        { id: 'ind-fvg', type: 'FVG', color: '#10B981', visible: true },
      ],
      drawings: [],
      status: 'Paused',
      playbookId: 'pb-fvg',
      updatedAt: '2026-12-24T11:30:00Z',
    },
  ];

  const economicEvents: EconomicEvent[] = [
    { id: 'ev-1', date: '2026-12-28', time: '10:00 ET', currency: 'USD', impact: 'Medium', title: 'Pending Home Sales m/m', forecast: '0.7%', previous: '2.0%' },
    { id: 'ev-2', date: '2026-12-29', time: '09:00 ET', currency: 'USD', impact: 'Low', title: 'S&P/CS Composite-20 HPI y/y', forecast: '4.6%', previous: '4.6%' },
    { id: 'ev-3', date: '2026-12-30', time: '09:45 ET', currency: 'USD', impact: 'Medium', title: 'Chicago PMI', forecast: '42.5', previous: '40.2' },
    { id: 'ev-4', date: '2026-12-31', time: '08:30 ET', currency: 'USD', impact: 'High', title: 'Initial Jobless Claims', forecast: '222K', previous: '219K' },
    { id: 'ev-5', date: '2027-01-02', time: '08:30 ET', currency: 'EUR', impact: 'Medium', title: 'Final Manufacturing PMI', forecast: '45.2', previous: '45.2' },
    { id: 'ev-6', date: '2027-01-03', time: '10:00 ET', currency: 'USD', impact: 'High', title: 'ISM Manufacturing PMI', forecast: '48.6', previous: '48.4' },
    { id: 'ev-7', date: '2027-01-08', time: '14:00 ET', currency: 'USD', impact: 'High', title: 'FOMC Meeting Minutes', forecast: '—', previous: '—' },
    { id: 'ev-8', date: '2027-01-09', time: '08:30 ET', currency: 'USD', impact: 'High', title: 'Non-Farm Payrolls', forecast: '165K', previous: '227K' },
  ];

  const brokers: BrokerInfo[] = [
    { id: 'mt5', name: 'MetaTrader 5', shortName: 'MT5', category: 'Forex & CFD', syncType: 'Both', assetClasses: ['Forex', 'Futures', 'Crypto'], color: '#5B4AF6', popular: true, region: 'Global', description: 'Live EA / Python bridge or HTML & CSV History Report import.' },
    { id: 'tradovate', name: 'Tradovate', shortName: 'TV', category: 'Futures', syncType: 'Both', assetClasses: ['Futures'], color: '#2563EB', popular: true, region: 'US / Global', description: 'Direct futures execution CSV sync for NQ, ES, CL, GC.' },
    { id: 'ibkr', name: 'Interactive Brokers', shortName: 'IBKR', category: 'Stocks & Options', syncType: 'Both', assetClasses: ['Stocks', 'Options', 'Futures', 'Forex'], color: '#DC2626', popular: true, region: 'Global', description: 'Flex Query and Activity Statement imports.' },
    { id: 'zerodha', name: 'Zerodha Kite', shortName: 'Kite', category: 'India Equities', syncType: 'CSV Import', assetClasses: ['Stocks', 'Futures', 'Options'], color: '#F59E0B', popular: true, region: 'India', description: 'NSE/BSE tradebook CSV import for equities & FnO.' },
    { id: 'topstep', name: 'TopStepX', shortName: 'TSX', category: 'Prop Firm', syncType: 'CSV Import', assetClasses: ['Futures'], color: '#7C3AED', popular: true, region: 'Global', description: 'Import TopStep Combine & Express Funded executions.' },
    { id: 'ftmo', name: 'FTMO', shortName: 'FTMO', category: 'Prop Firm', syncType: 'Both', assetClasses: ['Forex', 'Futures', 'Crypto'], color: '#10B981', popular: true, region: 'Global', description: 'Sync FTMO MT5 Challenge & Funded accounts seamlessly.' },
    { id: 'ninjatrader', name: 'NinjaTrader 8', shortName: 'NT8', category: 'Futures', syncType: 'CSV Import', assetClasses: ['Futures'], color: '#0EA5E9', region: 'Global', description: 'Executions grid export from NT8 Control Center.' },
    { id: 'thinkorswim', name: 'Charles Schwab / thinkorswim', shortName: 'TOS', category: 'Stocks & Options', syncType: 'CSV Import', assetClasses: ['Stocks', 'Options', 'Futures'], color: '#059669', region: 'US', description: 'Account Statement trade history import.' },
    { id: 'binance', name: 'Binance Futures', shortName: 'BNB', category: 'Crypto', syncType: 'CSV Import', assetClasses: ['Crypto'], color: '#EAB308', region: 'Global', description: 'Spot and USD-M perpetual trade history CSV.' },
    { id: 'dhan', name: 'Dhan / Upstox', shortName: 'DHN', category: 'India Equities', syncType: 'CSV Import', assetClasses: ['Stocks', 'Futures', 'Options'], color: '#14B8A6', region: 'India', description: 'Indian equities and derivatives tradebook CSV.' },
  ];

  const dashboardTemplates: DashboardTemplate[] = [
    {
      id: 'tpl-default-pro',
      name: 'Default Pro',
      description: 'Balanced performance KPIs, Zella Score, cumulative P&L, calendar & recent trades.',
      widgets: [
        { id: 'w-kpi-1', type: 'kpi_net_pnl', title: 'Net P&L', visible: true, size: 'sm', order: 0, section: 'kpi' },
        { id: 'w-kpi-2', type: 'kpi_win_rate', title: 'Trade Win %', visible: true, size: 'sm', order: 1, section: 'kpi' },
        { id: 'w-kpi-3', type: 'kpi_profit_factor', title: 'Profit Factor', visible: true, size: 'sm', order: 2, section: 'kpi' },
        { id: 'w-kpi-4', type: 'kpi_day_win_rate', title: 'Day Win %', visible: true, size: 'sm', order: 3, section: 'kpi' },
        { id: 'w-kpi-5', type: 'kpi_avg_win_loss', title: 'Avg Win / Loss', visible: true, size: 'sm', order: 4, section: 'kpi' },
        { id: 'w-main-1', type: 'zella_score', title: 'Zella Score', visible: true, size: 'md', order: 0, section: 'main' },
        { id: 'w-main-2', type: 'cumulative_pnl', title: 'Daily Net Cumulative P&L', visible: true, size: 'lg', order: 1, section: 'main' },
        { id: 'w-main-3', type: 'daily_net_pnl', title: 'Net Daily P&L', visible: true, size: 'md', order: 2, section: 'main' },
        { id: 'w-main-4', type: 'recent_trades', title: 'Recent Trades', visible: true, size: 'lg', order: 3, section: 'main' },
        { id: 'w-main-5', type: 'calendar', title: 'Trading Calendar', visible: true, size: 'full', order: 4, section: 'main' },
        { id: 'w-main-6', type: 'progress_tracker', title: 'Progress Tracker', visible: true, size: 'md', order: 5, section: 'main' },
        { id: 'w-main-7', type: 'time_performance', title: 'Trade Time Performance', visible: true, size: 'md', order: 6, section: 'main' },
      ],
    },
    {
      id: 'tpl-execution',
      name: 'Execution Focus',
      description: 'Expectancy, hold time, drawdown curve and prop challenge monitor.',
      widgets: [
        { id: 'w2-kpi-1', type: 'kpi_expectancy', title: 'Expectancy', visible: true, size: 'sm', order: 0, section: 'kpi' },
        { id: 'w2-kpi-2', type: 'kpi_profit_factor', title: 'Profit Factor', visible: true, size: 'sm', order: 1, section: 'kpi' },
        { id: 'w2-kpi-3', type: 'kpi_drawdown', title: 'Max Drawdown', visible: true, size: 'sm', order: 2, section: 'kpi' },
        { id: 'w2-kpi-4', type: 'kpi_recovery_factor', title: 'Recovery Factor', visible: true, size: 'sm', order: 3, section: 'kpi' },
        { id: 'w2-main-1', type: 'drawdown_curve', title: 'Drawdown Curve', visible: true, size: 'lg', order: 0, section: 'main' },
        { id: 'w2-main-2', type: 'prop_challenge', title: 'Prop Challenge Tracker', visible: true, size: 'md', order: 1, section: 'main' },
        { id: 'w2-main-3', type: 'duration_performance', title: 'Trade Duration Performance', visible: true, size: 'md', order: 2, section: 'main' },
        { id: 'w2-main-4', type: 'report_snapshot', title: 'Playbook & Symbol Snapshot', visible: true, size: 'md', order: 3, section: 'main' },
      ],
    },
  ];

  const customTagCategories: CustomTagCategory[] = [
    { id: 'cat-quality', name: 'Setup Quality', color: '#5B4AF6', values: ['A+', 'B+', 'C'] },
    { id: 'cat-regime', name: 'Market Regime', color: '#10B981', values: ['Trending', 'Rangebound', 'News Volatility'] },
    { id: 'cat-session', name: 'Execution Context', color: '#0EA5E9', values: ['Clean Open', 'Midday Fade', 'Power Hour'] },
  ];

  return {
    version: 1,
    lastUpdatedAt: '2026-12-27T18:00:00Z',
    userProfile: {
      name: 'Saurav Sharma',
      handle: '@sauravpro',
      email: 'trader@tradezella.local',
      plan: 'Pro',
      initials: 'SS',
      timezone: 'America/New_York',
      tradingSince: '2022-03-01',
    },
    trades,
    accounts,
    journalEntries,
    playbooks,
    notebookFolders,
    notebookNotes,
    notebookTemplates,
    propAccounts,
    aiAgents,
    spaceRooms,
    spacePosts,
    leaderboard,
    mentorFeedback,
    backtestSessions,
    economicEvents,
    brokers,
    dashboardTemplates,
    activeTemplateId: 'tpl-default-pro',
    filters: { ...INITIAL_FILTERS, accountIds: [], assetClasses: [], sides: [], statuses: [], playbookIds: [], mistakes: [], tags: [] },
    settings: { ...DEFAULT_SETTINGS, sidebarOrder: [...DEFAULT_SETTINGS.sidebarOrder] },
    customTagCategories,
  };
}
