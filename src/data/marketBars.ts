/* ==========================================================================
   TradeZella Pro — Deterministic Market Bars, Replay Ticks, Order Book & Tape
   Seeded PRNG so charts, replay, and backtesting are repeatable per symbol/trade.
   ========================================================================== */

import type {
  AssetClass,
  OHLCVBar,
  OrderBook,
  OrderBookLevel,
  ReplayTick,
  TimeAndSalesPrint,
  Timeframe,
  Trade,
  TradeSide,
} from '../types/trading';

export interface SymbolProfile {
  symbol: string;
  name: string;
  assetClass: AssetClass;
  basePrice: number;
  volatilityPct: number;
  tickSize: number;
  tickValue: number;
  pipSize?: number;
  decimals: number;
  multiplier: number;
}

export interface GenerateBarsAnchor {
  entryPrice?: number;
  exitPrice?: number;
  side?: TradeSide;
  entryTime?: string;
  exitTime?: string;
}

export const SYMBOL_PROFILES: Record<string, SymbolProfile> = {
  NQ: {
    symbol: 'NQ',
    name: 'E-mini Nasdaq-100 Futures',
    assetClass: 'Futures',
    basePrice: 21150,
    volatilityPct: 0.0014,
    tickSize: 0.25,
    tickValue: 5,
    decimals: 2,
    multiplier: 20,
  },
  MNQ: {
    symbol: 'MNQ',
    name: 'Micro E-mini Nasdaq-100',
    assetClass: 'Futures',
    basePrice: 21150,
    volatilityPct: 0.0014,
    tickSize: 0.25,
    tickValue: 0.5,
    decimals: 2,
    multiplier: 2,
  },
  ES: {
    symbol: 'ES',
    name: 'E-mini S&P 500 Futures',
    assetClass: 'Futures',
    basePrice: 6045,
    volatilityPct: 0.001,
    tickSize: 0.25,
    tickValue: 12.5,
    decimals: 2,
    multiplier: 50,
  },
  MES: {
    symbol: 'MES',
    name: 'Micro E-mini S&P 500',
    assetClass: 'Futures',
    basePrice: 6045,
    volatilityPct: 0.001,
    tickSize: 0.25,
    tickValue: 1.25,
    decimals: 2,
    multiplier: 5,
  },
  CL: {
    symbol: 'CL',
    name: 'WTI Crude Oil Futures',
    assetClass: 'Futures',
    basePrice: 70.4,
    volatilityPct: 0.0022,
    tickSize: 0.01,
    tickValue: 10,
    decimals: 2,
    multiplier: 1000,
  },
  GC: {
    symbol: 'GC',
    name: 'COMEX Gold Futures',
    assetClass: 'Futures',
    basePrice: 2665,
    volatilityPct: 0.0013,
    tickSize: 0.1,
    tickValue: 10,
    decimals: 2,
    multiplier: 100,
  },
  NIFTY: {
    symbol: 'NIFTY',
    name: 'NIFTY 50 Index Futures',
    assetClass: 'Futures',
    basePrice: 24380,
    volatilityPct: 0.0016,
    tickSize: 0.05,
    tickValue: 1.25,
    decimals: 2,
    multiplier: 25,
  },
  EURUSD: {
    symbol: 'EURUSD',
    name: 'Euro / US Dollar',
    assetClass: 'Forex',
    basePrice: 1.0565,
    volatilityPct: 0.00055,
    tickSize: 0.00001,
    tickValue: 1,
    pipSize: 0.0001,
    decimals: 5,
    multiplier: 100000,
  },
  GBPUSD: {
    symbol: 'GBPUSD',
    name: 'British Pound / US Dollar',
    assetClass: 'Forex',
    basePrice: 1.263,
    volatilityPct: 0.00065,
    tickSize: 0.00001,
    tickValue: 1,
    pipSize: 0.0001,
    decimals: 5,
    multiplier: 100000,
  },
  USDJPY: {
    symbol: 'USDJPY',
    name: 'US Dollar / Japanese Yen',
    assetClass: 'Forex',
    basePrice: 154.2,
    volatilityPct: 0.0007,
    tickSize: 0.001,
    tickValue: 0.65,
    pipSize: 0.01,
    decimals: 3,
    multiplier: 100000,
  },
  XAUUSD: {
    symbol: 'XAUUSD',
    name: 'Gold Spot / US Dollar',
    assetClass: 'Forex',
    basePrice: 2658.5,
    volatilityPct: 0.0015,
    tickSize: 0.01,
    tickValue: 1,
    pipSize: 0.1,
    decimals: 2,
    multiplier: 100,
  },
  XAGUSD: {
    symbol: 'XAGUSD',
    name: 'Silver Spot / US Dollar',
    assetClass: 'Forex',
    basePrice: 30.85,
    volatilityPct: 0.0021,
    tickSize: 0.001,
    tickValue: 5,
    pipSize: 0.01,
    decimals: 3,
    multiplier: 5000,
  },
  BTCUSD: {
    symbol: 'BTCUSD',
    name: 'Bitcoin / US Dollar',
    assetClass: 'Crypto',
    basePrice: 96400,
    volatilityPct: 0.0034,
    tickSize: 1,
    tickValue: 1,
    decimals: 2,
    multiplier: 1,
  },
  ETHUSD: {
    symbol: 'ETHUSD',
    name: 'Ethereum / US Dollar',
    assetClass: 'Crypto',
    basePrice: 3420,
    volatilityPct: 0.0038,
    tickSize: 0.1,
    tickValue: 0.1,
    decimals: 2,
    multiplier: 1,
  },
  SOLUSD: {
    symbol: 'SOLUSD',
    name: 'Solana / US Dollar',
    assetClass: 'Crypto',
    basePrice: 198.5,
    volatilityPct: 0.0045,
    tickSize: 0.01,
    tickValue: 0.01,
    decimals: 2,
    multiplier: 1,
  },
  NVDA: {
    symbol: 'NVDA',
    name: 'NVIDIA Corporation',
    assetClass: 'Stocks',
    basePrice: 138.4,
    volatilityPct: 0.0031,
    tickSize: 0.01,
    tickValue: 0.01,
    decimals: 2,
    multiplier: 1,
  },
  AAPL: {
    symbol: 'AAPL',
    name: 'Apple Inc.',
    assetClass: 'Stocks',
    basePrice: 248.2,
    volatilityPct: 0.0017,
    tickSize: 0.01,
    tickValue: 0.01,
    decimals: 2,
    multiplier: 1,
  },
  TSLA: {
    symbol: 'TSLA',
    name: 'Tesla, Inc.',
    assetClass: 'Stocks',
    basePrice: 418.5,
    volatilityPct: 0.0042,
    tickSize: 0.01,
    tickValue: 0.01,
    decimals: 2,
    multiplier: 1,
  },
  SPY: {
    symbol: 'SPY',
    name: 'SPDR S&P 500 ETF Trust',
    assetClass: 'Stocks',
    basePrice: 601.8,
    volatilityPct: 0.0011,
    tickSize: 0.01,
    tickValue: 0.01,
    decimals: 2,
    multiplier: 1,
  },
  QQQ: {
    symbol: 'QQQ',
    name: 'Invesco QQQ Trust',
    assetClass: 'Stocks',
    basePrice: 522.4,
    volatilityPct: 0.0015,
    tickSize: 0.01,
    tickValue: 0.01,
    decimals: 2,
    multiplier: 1,
  },
  MSFT: {
    symbol: 'MSFT',
    name: 'Microsoft Corporation',
    assetClass: 'Stocks',
    basePrice: 438.9,
    volatilityPct: 0.0016,
    tickSize: 0.01,
    tickValue: 0.01,
    decimals: 2,
    multiplier: 1,
  },
  AMD: {
    symbol: 'AMD',
    name: 'Advanced Micro Devices',
    assetClass: 'Stocks',
    basePrice: 126.75,
    volatilityPct: 0.0033,
    tickSize: 0.01,
    tickValue: 0.01,
    decimals: 2,
    multiplier: 1,
  },
  META: {
    symbol: 'META',
    name: 'Meta Platforms, Inc.',
    assetClass: 'Stocks',
    basePrice: 608.3,
    volatilityPct: 0.0024,
    tickSize: 0.01,
    tickValue: 0.01,
    decimals: 2,
    multiplier: 1,
  },
  AMZN: {
    symbol: 'AMZN',
    name: 'Amazon.com, Inc.',
    assetClass: 'Stocks',
    basePrice: 224.6,
    volatilityPct: 0.0022,
    tickSize: 0.01,
    tickValue: 0.01,
    decimals: 2,
    multiplier: 1,
  },
};

const TIMEFRAME_SECONDS: Record<Timeframe, number> = {
  '1m': 60,
  '5m': 300,
  '15m': 900,
  '1h': 3600,
  '4h': 14400,
  '1D': 86400,
};

function hashSeed(input: string | number): number {
  const s = String(input ?? 'tz-default');
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

function createRng(seed: string | number): () => number {
  let state = hashSeed(seed) || 123456789;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function roundToTick(value: number, tickSize: number, decimals: number): number {
  const safeTick = tickSize > 0 ? tickSize : Math.pow(10, -decimals);
  const snapped = Math.round(value / safeTick) * safeTick;
  return Number(snapped.toFixed(Math.max(0, Math.min(8, decimals))));
}

function normalizeSymbolKey(raw: string): string {
  const cleaned = String(raw || '')
    .toUpperCase()
    .trim()
    .replace(/\.[A-Z0-9]+$/i, '')
    .replace(/(M|MICRO|PRO|ECN|RAW|CASH|_C)$/i, (m) => (m === 'M' && raw.length > 6 ? '' : m === 'M' ? m : ''))
    .replace(/[/_-]/g, '');
  if (SYMBOL_PROFILES[cleaned]) return cleaned;
  const upper = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  for (const key of Object.keys(SYMBOL_PROFILES)) {
    if (upper === key || upper.startsWith(key)) return key;
  }
  return upper || 'NQ';
}

export function getSymbolProfile(symbol: string, priceHint?: number): SymbolProfile {
  const key = normalizeSymbolKey(symbol);
  const found = SYMBOL_PROFILES[key];
  if (found) {
    if (Number.isFinite(priceHint) && (priceHint as number) > 0) {
      return { ...found, basePrice: priceHint as number };
    }
    return { ...found };
  }

  const cleanSym = String(symbol || 'SYM').toUpperCase().trim() || 'SYM';
  const base = Number.isFinite(priceHint) && (priceHint as number) > 0 ? (priceHint as number) : 100;
  const looksForex = /^[A-Z]{6}/.test(key) && base < 200;
  const looksJpy = /JPY/.test(key);
  const looksGold = /XAU|GOLD/.test(key);
  const looksCrypto = /BTC|ETH|SOL|USDT|CRYPTO/.test(key);

  if (looksGold) {
    return {
      symbol: cleanSym,
      name: `${cleanSym} Spot`,
      assetClass: 'Forex',
      basePrice: base,
      volatilityPct: 0.0015,
      tickSize: 0.01,
      tickValue: 1,
      pipSize: 0.1,
      decimals: 2,
      multiplier: 100,
    };
  }
  if (looksJpy) {
    return {
      symbol: cleanSym,
      name: `${cleanSym} FX Pair`,
      assetClass: 'Forex',
      basePrice: base,
      volatilityPct: 0.0007,
      tickSize: 0.001,
      tickValue: 0.65,
      pipSize: 0.01,
      decimals: 3,
      multiplier: 100000,
    };
  }
  if (looksForex && base < 10) {
    return {
      symbol: cleanSym,
      name: `${cleanSym} FX Pair`,
      assetClass: 'Forex',
      basePrice: base,
      volatilityPct: 0.0006,
      tickSize: 0.00001,
      tickValue: 1,
      pipSize: 0.0001,
      decimals: 5,
      multiplier: 100000,
    };
  }
  if (looksCrypto) {
    const decimals = base >= 100 ? 2 : 4;
    const tickSize = base >= 1000 ? 0.5 : base >= 10 ? 0.01 : 0.0001;
    return {
      symbol: cleanSym,
      name: `${cleanSym} Crypto`,
      assetClass: 'Crypto',
      basePrice: base,
      volatilityPct: 0.0035,
      tickSize,
      tickValue: tickSize,
      decimals,
      multiplier: 1,
    };
  }
  const decimals = base >= 1000 ? 2 : base < 10 ? 4 : 2;
  const tickSize = decimals >= 4 ? 0.0001 : 0.01;
  return {
    symbol: cleanSym,
    name: `${cleanSym} Market`,
    assetClass: 'Stocks',
    basePrice: base,
    volatilityPct: 0.002,
    tickSize,
    tickValue: tickSize,
    decimals,
    multiplier: 1,
  };
}

function parseIsoSec(iso: string | undefined, fallbackSec: number): number {
  if (!iso) return fallbackSec;
  const ms = new Date(iso).getTime();
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : fallbackSec;
}

export function generateBars(
  symbol: string,
  timeframe: Timeframe,
  count = 120,
  seed?: string | number,
  anchorPrice?: number,
  anchor?: GenerateBarsAnchor,
): OHLCVBar[] {
  const safeCount = Math.max(2, Math.min(2000, Math.floor(count || 120)));
  const stepSec = TIMEFRAME_SECONDS[timeframe] ?? 300;
  const refPrice = anchor?.entryPrice ?? anchorPrice;
  const profile = getSymbolProfile(symbol, refPrice);
  const rng = createRng(`${symbol}-${timeframe}-${safeCount}-${seed ?? 'seed'}`);

  const tfScale = Math.sqrt(stepSec / 300);
  const vol = Math.max(0.0002, profile.volatilityPct * tfScale);

  const entryIdx = Math.floor(safeCount * 0.35);
  const exitIdx = Math.floor(safeCount * 0.72);

  const defaultEndSec = Math.floor(new Date('2026-12-26T21:00:00Z').getTime() / 1000);
  const entrySec = parseIsoSec(anchor?.entryTime, defaultEndSec - (safeCount - entryIdx) * stepSec);
  const startSec = anchor?.entryTime ? entrySec - entryIdx * stepSec : defaultEndSec - safeCount * stepSec;

  const targetEntry = Number.isFinite(anchor?.entryPrice) && (anchor!.entryPrice as number) > 0
    ? (anchor!.entryPrice as number)
    : profile.basePrice;
  const hasExit = Number.isFinite(anchor?.exitPrice) && (anchor!.exitPrice as number) > 0;
  const targetExit = hasExit ? (anchor!.exitPrice as number) : targetEntry;

  const rawCloses = new Array<number>(safeCount);
  let price = targetEntry * (1 + (rng() - 0.5) * vol * 10);
  const driftBias = hasExit
    ? (targetExit - targetEntry) / Math.max(1, exitIdx - entryIdx)
    : 0;

  for (let i = 0; i < safeCount; i += 1) {
    const noise = (rng() - 0.5) * 2 * vol * price;
    const wave = Math.sin(i / 9 + rng() * 0.25) * vol * 0.35 * price;
    if (anchor) {
      if (i < entryIdx) {
        const pull = ((targetEntry - price) / Math.max(1, entryIdx - i)) * 0.38;
        price += pull + noise * 0.85;
      } else if (i === entryIdx) {
        price = targetEntry;
      } else if (hasExit && i < exitIdx) {
        const pull = ((targetExit - price) / Math.max(1, exitIdx - i)) * 0.45;
        price += pull + driftBias * 0.25 + noise * 0.8;
      } else if (hasExit && i === exitIdx) {
        price = targetExit;
      } else {
        price += noise + wave * 0.5;
      }
    } else {
      price += noise + wave * 0.3;
    }
    const minFloor = Math.max(profile.tickSize, profile.basePrice * 0.15);
    if (!Number.isFinite(price) || price < minFloor) {
      price = minFloor;
    }
    rawCloses[i] = price;
  }

  const bars: OHLCVBar[] = [];
  let prevClose = rawCloses[0] * (1 + (rng() - 0.5) * vol * 0.6);

  for (let i = 0; i < safeCount; i += 1) {
    const time = startSec + i * stepSec;
    const close = roundToTick(rawCloses[i], profile.tickSize, profile.decimals);
    const open = i === 0
      ? roundToTick(prevClose, profile.tickSize, profile.decimals)
      : roundToTick(prevClose, profile.tickSize, profile.decimals);

    const bodyMax = Math.max(open, close);
    const bodyMin = Math.min(open, close);
    const wickScale = Math.max(profile.tickSize * 2, Math.abs(close) * vol * (0.35 + rng() * 0.9));
    const upperWick = wickScale * (0.25 + rng() * 0.85);
    const lowerWick = wickScale * (0.25 + rng() * 0.85);

    const high = roundToTick(bodyMax + upperWick, profile.tickSize, profile.decimals);
    const low = roundToTick(Math.max(profile.tickSize, bodyMin - lowerWick), profile.tickSize, profile.decimals);
    const baseVol = profile.assetClass === 'Forex' ? 850 : profile.assetClass === 'Crypto' ? 420 : 12000;
    const rangeFactor = 1 + Math.abs(close - open) / Math.max(profile.tickSize, close * vol);
    const volume = Math.max(10, Math.round(baseVol * (0.45 + rng() * 1.15) * rangeFactor));

    bars.push({
      time,
      open,
      high: Math.max(high, bodyMax),
      low: Math.min(low, bodyMin),
      close,
      volume,
    });
    prevClose = close;
  }

  return bars;
}

export function generateReplayTicks(trade: Trade, count = 180): ReplayTick[] {
  const safeCount = Math.max(30, Math.min(1200, Math.floor(count || 180)));
  const profile = getSymbolProfile(trade.symbol, trade.avgEntry || trade.entryPrice);
  const rng = createRng(`replay-${trade.id}-${safeCount}`);

  const entryPrice = trade.avgEntry || trade.entryPrice || profile.basePrice;
  const exitPrice =
    trade.status === 'Open'
      ? trade.marketPrice ?? entryPrice
      : trade.avgExit ?? trade.exitPrice ?? entryPrice;

  const entryIdx = Math.max(5, Math.floor(safeCount * 0.16));
  const isOpen = trade.status === 'Open';
  const exitIdx = isOpen ? safeCount - 1 : Math.max(entryIdx + 10, Math.floor(safeCount * 0.82));
  const span = Math.max(1, exitIdx - entryIdx);

  const dir = trade.side === 'Long' ? 1 : -1;
  const denom = Math.max(0.0001, (trade.quantity || 1) * (trade.contractMultiplier || profile.multiplier || 1));
  const maeDist = Math.abs(trade.mae || 0) / denom;
  const mfeDist = Math.abs(trade.mfe || 0) / denom;

  const defaultMaeDist = Math.max(profile.tickSize * 6, entryPrice * profile.volatilityPct * 3);
  const defaultMfeDist = Math.max(profile.tickSize * 10, entryPrice * profile.volatilityPct * 5);

  const maePrice = entryPrice - dir * (maeDist > 0 ? maeDist : defaultMaeDist);
  const mfePrice = entryPrice + dir * (mfeDist > 0 ? mfeDist : defaultMfeDist);

  const winBias = (exitPrice - entryPrice) * dir >= 0;
  const maeIdx = entryIdx + Math.max(2, Math.floor(span * (winBias ? 0.28 : 0.65)));
  const mfeIdx = entryIdx + Math.max(2, Math.floor(span * (winBias ? 0.72 : 0.26)));

  const openSec = parseIsoSec(trade.openTime, Math.floor(new Date('2026-12-22T14:30:00Z').getTime() / 1000));
  const closeSec = isOpen
    ? openSec + Math.max(60, (trade.durationMinutes || 30) * 60)
    : parseIsoSec(trade.closeTime, openSec + Math.max(60, (trade.durationMinutes || 30) * 60));
  const barStep = Math.max(5, Math.round((closeSec - openSec) / span));
  const vol = Math.max(profile.tickSize * 2, entryPrice * profile.volatilityPct * 0.8);

  const keyframes: Array<{ idx: number; price: number }> = [
    { idx: 0, price: entryPrice * (1 - dir * profile.volatilityPct * 2.5) },
    { idx: entryIdx, price: entryPrice },
    maeIdx < mfeIdx ? { idx: maeIdx, price: maePrice } : { idx: mfeIdx, price: mfePrice },
    maeIdx < mfeIdx ? { idx: mfeIdx, price: mfePrice } : { idx: maeIdx, price: maePrice },
    { idx: exitIdx, price: exitPrice },
    { idx: safeCount - 1, price: exitPrice + (rng() - 0.5) * vol * 2.5 },
  ];

  const interpPrice = (idx: number): number => {
    for (let k = 0; k < keyframes.length - 1; k += 1) {
      const a = keyframes[k];
      const b = keyframes[k + 1];
      if (idx >= a.idx && idx <= b.idx) {
        const t = b.idx === a.idx ? 0 : (idx - a.idx) / (b.idx - a.idx);
        const smooth = t * t * (3 - 2 * t);
        return a.price + (b.price - a.price) * smooth;
      }
    }
    return exitPrice;
  };

  const ticks: ReplayTick[] = [];
  let prevClose = interpPrice(0);
  const startSec = openSec - entryIdx * barStep;
  const risk = trade.initialRisk > 0 ? trade.initialRisk : 500;
  const costDrag = (trade.commissions || 0) + (trade.fees || 0) - (trade.swap || 0);

  for (let i = 0; i < safeCount; i += 1) {
    const time = startSec + i * barStep;
    const timestamp = new Date(time * 1000).toISOString();
    const isExactKey = i === entryIdx || i === exitIdx || i === maeIdx || i === mfeIdx;
    const base = interpPrice(i);
    const jitter = isExactKey ? 0 : (rng() - 0.5) * vol * 1.1;
    const close = roundToTick(Math.max(profile.tickSize, base + jitter), profile.tickSize, profile.decimals);
    const open = roundToTick(prevClose, profile.tickSize, profile.decimals);

    const wickUp = Math.max(profile.tickSize, vol * (0.2 + rng() * 0.65));
    const wickDn = Math.max(profile.tickSize, vol * (0.2 + rng() * 0.65));
    const high = roundToTick(Math.max(open, close) + wickUp, profile.tickSize, profile.decimals);
    const low = roundToTick(Math.max(profile.tickSize, Math.min(open, close) - wickDn), profile.tickSize, profile.decimals);
    const volume = Math.max(5, Math.round((isExactKey ? 2.1 : 0.7 + rng() * 0.9) * 180));

    let phase: ReplayTick['phase'] = 'pre';
    let positionQty = 0;
    let floatingPnl = 0;
    let floatingR = 0;
    let eventLabel: string | undefined;

    if (i < entryIdx) {
      phase = 'pre';
    } else if (i === entryIdx) {
      phase = 'entry';
      positionQty = trade.quantity;
      floatingPnl = -costDrag * 0.5;
      floatingR = floatingPnl / risk;
      eventLabel = `${trade.side} Entry`;
    } else if (i < exitIdx) {
      phase = 'open';
      positionQty = trade.quantity;
      const rawMove = (close - entryPrice) * dir * (trade.quantity || 1) * (trade.contractMultiplier || profile.multiplier || 1);
      floatingPnl = Math.round((rawMove - costDrag) * 100) / 100;
      floatingR = Math.round((floatingPnl / risk) * 100) / 100;
      if (i === maeIdx) eventLabel = 'MAE Low/High';
      else if (i === mfeIdx) eventLabel = 'MFE Peak';
    } else if (i === exitIdx && !isOpen) {
      phase = 'exit';
      positionQty = 0;
      floatingPnl = trade.netPnl;
      floatingR = trade.realizedR;
      eventLabel = 'Exit Fill';
    } else if (isOpen) {
      phase = 'open';
      positionQty = trade.quantity;
      floatingPnl = trade.netPnl;
      floatingR = trade.realizedR;
    } else {
      phase = 'post';
      positionQty = 0;
      floatingPnl = trade.netPnl;
      floatingR = trade.realizedR;
    }

    ticks.push({
      index: i,
      time,
      timestamp,
      bar: { time, open, high, low, close, volume },
      floatingPnl,
      floatingR,
      positionQty,
      phase,
      eventLabel,
    });
    prevClose = close;
  }

  return ticks;
}

export function generateOrderBook(
  midPrice: number,
  spread: number,
  tickSize: number,
  seed: string | number,
  levels = 10,
): OrderBook {
  const safeLevels = Math.max(3, Math.min(30, Math.floor(levels || 10)));
  const safeTick = tickSize > 0 ? tickSize : 0.01;
  const decimals = Math.max(0, Math.min(6, Math.ceil(-Math.log10(safeTick)) || 2));
  const safeSpread = Math.max(safeTick, spread || safeTick * 2);
  const rng = createRng(`dom-${seed}`);

  const bestBid = roundToTick(midPrice - safeSpread / 2, safeTick, decimals);
  const bestAsk = roundToTick(midPrice + safeSpread / 2, safeTick, decimals);

  const bids: OrderBookLevel[] = [];
  const asks: OrderBookLevel[] = [];
  let bidCum = 0;
  let askCum = 0;

  for (let i = 0; i < safeLevels; i += 1) {
    const bidSize = Math.max(1, Math.round(8 + rng() * 48 * (1 + i * 0.14)));
    const askSize = Math.max(1, Math.round(8 + rng() * 48 * (1 + i * 0.14)));
    bidCum += bidSize;
    askCum += askSize;
    bids.push({
      price: roundToTick(Math.max(safeTick, bestBid - i * safeTick), safeTick, decimals),
      size: bidSize,
      total: bidCum,
      intensity: 0,
    });
    asks.push({
      price: roundToTick(bestAsk + i * safeTick, safeTick, decimals),
      size: askSize,
      total: askCum,
      intensity: 0,
    });
  }

  const maxTotal = Math.max(1, bidCum, askCum);
  for (const row of bids) row.intensity = Math.min(1, row.total / maxTotal);
  for (const row of asks) row.intensity = Math.min(1, row.total / maxTotal);

  const denom = Math.max(1, bidCum + askCum);
  const imbalancePct = Math.round(((bidCum - askCum) / denom) * 100);

  return {
    midPrice: roundToTick(midPrice, safeTick, decimals),
    spread: roundToTick(safeSpread, safeTick, decimals),
    bids,
    asks,
    totalBidSize: bidCum,
    totalAskSize: askCum,
    imbalancePct,
  };
}

export function generateTimeAndSales(
  midPrice: number,
  seed: string | number,
  tickSize: number,
  count = 40,
): TimeAndSalesPrint[] {
  const safeCount = Math.max(5, Math.min(200, Math.floor(count || 40)));
  const safeTick = tickSize > 0 ? tickSize : 0.01;
  const decimals = Math.max(0, Math.min(6, Math.ceil(-Math.log10(safeTick)) || 2));
  const rng = createRng(`tape-${seed}`);

  const baseSec = 9 * 3600 + 42 * 60 + Math.floor(rng() * 600);
  const prints: TimeAndSalesPrint[] = [];

  for (let i = 0; i < safeCount; i += 1) {
    const tSec = Math.max(0, baseSec - i * Math.max(1, Math.floor(1 + rng() * 3)));
    const hh = String(Math.floor(tSec / 3600) % 24).padStart(2, '0');
    const mm = String(Math.floor((tSec % 3600) / 60)).padStart(2, '0');
    const ss = String(tSec % 60).padStart(2, '0');

    const roll = rng();
    const side: TimeAndSalesPrint['side'] = roll < 0.46 ? 'Buy' : roll < 0.9 ? 'Sell' : 'Mid';
    const priceOffsetTicks = side === 'Buy' ? Math.round(rng() * 2) : side === 'Sell' ? -Math.round(rng() * 2) : 0;
    const price = roundToTick(Math.max(safeTick, midPrice + priceOffsetTicks * safeTick), safeTick, decimals);
    const aggressive = rng() > 0.78;
    const size = aggressive ? Math.round(15 + rng() * 65) : Math.max(1, Math.round(1 + rng() * 14));

    prints.push({
      id: `prt-${seed}-${i}`,
      time: `${hh}:${mm}:${ss}`,
      price,
      size,
      side,
      aggressive,
    });
  }

  return prints;
}
