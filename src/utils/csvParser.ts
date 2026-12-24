import type {
  AssetClass,
  Execution,
  MarketSession,
  Trade,
  TradeSide,
  TradeStatus,
  TradingAccount,
} from '../types/trading';

export type DetectedBrokerFormat =
  | 'Generic'
  | 'IBKR'
  | 'Tradovate'
  | 'NinjaTrader'
  | 'MT4/MT5'
  | 'Webull'
  | 'Robinhood'
  | 'Zerodha Console';

export interface ParsedCSV {
  headers: string[];
  rows: string[][];
}

export interface ColumnMapping {
  symbol: number;
  side: number;
  quantity: number;
  entryPrice: number;
  exitPrice: number;
  openTime: number;
  closeTime: number;
  pnl: number;
  commissions: number;
  fees: number;
  swap: number;
  stopLoss: number;
  takeProfit: number;
  setup: number;
  mistakes: number;
  tags: number;
  notes: number;
  assetClass: number;
}

export interface BrokerDetectionResult {
  broker: DetectedBrokerFormat;
  confidence: number; // 0..1
  suggestedMapping: ColumnMapping;
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/**
 * Zero-dependency RFC-4180 CSV parser supporting quoted fields,
 * escaped quotes (""), embedded commas/newlines, CRLF/LF, and UTF-8 BOM.
 */
export function parseCSV(input: string): ParsedCSV {
  const text = input.replace(/^\uFEFF/, '');
  const records: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (ch === '"') {
        if (next === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field.trim());
      field = '';
    } else if (ch === '\r') {
      if (next === '\n') i += 1;
      row.push(field.trim());
      if (row.some((c) => c.length > 0)) {
        records.push(row);
      }
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field.trim());
      if (row.some((c) => c.length > 0)) {
        records.push(row);
      }
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field.trim());
    if (row.some((c) => c.length > 0)) {
      records.push(row);
    }
  }

  if (records.length === 0) {
    return { headers: [], rows: [] };
  }

  const headers = records[0];
  const rows = records.slice(1).map((r) => {
    if (r.length < headers.length) {
      return [...r, ...Array<string>(headers.length - r.length).fill('')];
    }
    return r;
  });

  return { headers, rows };
}

function findHeader(headers: string[], candidates: string[]): number {
  const norm = headers.map((h) => h.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim());
  for (const cand of candidates) {
    const cNorm = cand.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const exact = norm.findIndex((h) => h === cNorm);
    if (exact >= 0) return exact;
  }
  for (const cand of candidates) {
    const cNorm = cand.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const partial = norm.findIndex((h) => h.includes(cNorm));
    if (partial >= 0) return partial;
  }
  return -1;
}

export function buildSuggestedMapping(headers: string[]): ColumnMapping {
  return {
    symbol: findHeader(headers, ['symbol', 'contract', 'instrument', 'ticker', 'tradingsymbol', 'item']),
    side: findHeader(headers, ['side', 'direction', 'action', 'type', 'trade type', 'buy/sell', 'market pos']),
    quantity: findHeader(headers, ['quantity', 'qty', 'size', 'volume', 'filled qty', 'lots', 'contracts']),
    entryPrice: findHeader(headers, ['entry price', 'entryprice', 'buyprice', 'open price', 'avg price', 'avg entry', 'price']),
    exitPrice: findHeader(headers, ['exit price', 'exitprice', 'sellprice', 'close price', 'avg exit']),
    openTime: findHeader(headers, ['open time', 'opentime', 'bought timestamp', 'entry time', 'time', 'date', 'trade date', 'order execution time']),
    closeTime: findHeader(headers, ['close time', 'closetime', 'sold timestamp', 'exit time', 'settle date']),
    pnl: findHeader(headers, ['net pnl', 'pnl', 'realized p/l', 'profit', 'p&l', 'net profit']),
    commissions: findHeader(headers, ['commissions', 'commission', 'comm', 'brokerage', 'comm/fee']),
    fees: findHeader(headers, ['fees', 'fee', 'regulatory fee', 'total charges', 'exchange fee']),
    swap: findHeader(headers, ['swap', 'rollover', 'financing']),
    stopLoss: findHeader(headers, ['stop loss', 'sl', 's/l', 'stop']),
    takeProfit: findHeader(headers, ['take profit', 'tp', 't/p', 'target']),
    setup: findHeader(headers, ['setup', 'playbook', 'strategy']),
    mistakes: findHeader(headers, ['mistakes', 'mistake', 'error']),
    tags: findHeader(headers, ['tags', 'tag', 'labels']),
    notes: findHeader(headers, ['notes', 'note', 'comment', 'comments', 'description']),
    assetClass: findHeader(headers, ['asset class', 'asset', 'asset category', 'segment', 'product']),
  };
}

export function detectBrokerFormat(headers: string[]): BrokerDetectionResult {
  const joined = headers.map((h) => h.toLowerCase().trim());
  const compact = joined.map((h) => h.replace(/[^a-z0-9]/g, ''));
  const has = (token: string) => {
    const tLow = token.toLowerCase();
    const tComp = tLow.replace(/[^a-z0-9]/g, '');
    return joined.some((h) => h === tLow || h.includes(tLow)) || compact.some((h) => h.includes(tComp));
  };

  const suggestedMapping = buildSuggestedMapping(headers);

  if (has('bought timestamp') && has('sold timestamp') && has('buyprice') && has('sellprice')) {
    return { broker: 'Tradovate', confidence: 0.96, suggestedMapping };
  }
  if (has('market pos.') || (has('instrument') && has('entry time') && has('exit time') && has('cum. net profit'))) {
    return { broker: 'NinjaTrader', confidence: 0.94, suggestedMapping };
  }
  if (has('t. price') || has('comm/fee') || (has('asset category') && has('realized p/l'))) {
    return { broker: 'IBKR', confidence: 0.93, suggestedMapping };
  }
  if ((has('ticket') && has('lots') && has('s / l')) || (has('open price') && has('close price') && has('swap'))) {
    return { broker: 'MT4/MT5', confidence: 0.92, suggestedMapping };
  }
  if (has('tradingsymbol') || (has('isin') && has('trade_date')) || (has('segment') && has('auction'))) {
    return { broker: 'Zerodha Console', confidence: 0.94, suggestedMapping };
  }
  if (has('trans code') && has('activity date') && has('settle date')) {
    return { broker: 'Robinhood', confidence: 0.92, suggestedMapping };
  }
  if (has('filled') && has('avg price') && has('time-in-force')) {
    return { broker: 'Webull', confidence: 0.89, suggestedMapping };
  }

  return { broker: 'Generic', confidence: 0.65, suggestedMapping };
}

function parseNumeric(raw: string | undefined): number {
  if (!raw) return 0;
  const cleaned = raw
    .replace(/[$,€£₹\s]/g, '')
    .replace(/^\((.*)\)$/, '-$1');
  const num = Number.parseFloat(cleaned);
  return Number.isFinite(num) ? num : 0;
}

function inferSide(raw: string | undefined): TradeSide {
  const s = (raw ?? '').toLowerCase();
  if (s.includes('short') || s.includes('sell') || s === 's') return 'Short';
  return 'Long';
}

function inferAssetClass(raw: string | undefined, symbol: string, fallback: AssetClass): AssetClass {
  const s = (raw ?? '').toLowerCase();
  if (s.includes('fut')) return 'Futures';
  if (s.includes('opt')) return 'Options';
  if (s.includes('fx') || s.includes('forex') || s.includes('curr')) return 'Forex';
  if (s.includes('crypto') || s.includes('perp')) return 'Crypto';
  if (s.includes('stock') || s.includes('eq')) return 'Stocks';

  const sym = symbol.toUpperCase();
  if (/^(NQ|MNQ|ES|MES|YM|RTY|CL|GC|SI)/.test(sym)) return 'Futures';
  if (/^(EURUSD|GBPUSD|USDJPY|AUDUSD|USDCAD|XAUUSD)$/.test(sym)) return 'Forex';
  if (/^(BTC|ETH|SOL|AVAX)/.test(sym)) return 'Crypto';
  if (/\d+[CP]$/.test(sym)) return 'Options';
  return fallback;
}

function getContractSpecs(symbol: string, assetClass: AssetClass): {
  multiplier: number;
  tickSize: number;
  tickValue: number;
  pipSize: number;
} {
  const sym = symbol.toUpperCase();
  if (assetClass === 'Futures') {
    if (sym.startsWith('MNQ')) return { multiplier: 2, tickSize: 0.25, tickValue: 0.5, pipSize: 1 };
    if (sym.startsWith('MES')) return { multiplier: 5, tickSize: 0.25, tickValue: 1.25, pipSize: 1 };
    if (sym.startsWith('NQ')) return { multiplier: 20, tickSize: 0.25, tickValue: 5, pipSize: 1 };
    if (sym.startsWith('ES')) return { multiplier: 50, tickSize: 0.25, tickValue: 12.5, pipSize: 1 };
    if (sym.startsWith('CL')) return { multiplier: 1000, tickSize: 0.01, tickValue: 10, pipSize: 0.01 };
    if (sym.startsWith('GC')) return { multiplier: 100, tickSize: 0.1, tickValue: 10, pipSize: 0.1 };
    return { multiplier: 10, tickSize: 0.25, tickValue: 2.5, pipSize: 1 };
  }
  if (assetClass === 'Options') {
    return { multiplier: 100, tickSize: 0.01, tickValue: 1, pipSize: 0.01 };
  }
  if (assetClass === 'Forex') {
    if (sym.includes('XAU')) return { multiplier: 100, tickSize: 0.01, tickValue: 1, pipSize: 0.1 };
    if (sym.includes('JPY')) return { multiplier: 100000, tickSize: 0.001, tickValue: 10, pipSize: 0.01 };
    return { multiplier: 100000, tickSize: 0.00001, tickValue: 1, pipSize: 0.0001 };
  }
  if (assetClass === 'Crypto') {
    return { multiplier: 1, tickSize: 0.1, tickValue: 0.1, pipSize: 1 };
  }
  return { multiplier: 1, tickSize: 0.01, tickValue: 0.01, pipSize: 0.01 };
}

function parseTimestamp(raw: string | undefined, fallbackIso: string): string {
  if (!raw) return fallbackIso;
  const parsed = new Date(raw);
  if (!Number.isNaN(parsed.getTime())) return parsed.toISOString();
  // Try YYYY.MM.DD HH:MM:SS (MT4/MT5)
  const mtMatch = raw.match(/^(\d{4})\.(\d{2})\.(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/);
  if (mtMatch) {
    const [, y, m, d, hh, mm, ss = '00'] = mtMatch;
    return new Date(`${y}-${m}-${d}T${hh}:${mm}:${ss}Z`).toISOString();
  }
  return fallbackIso;
}

function deriveSession(iso: string): MarketSession {
  const d = new Date(iso);
  const etHour = ((d.getUTCHours() - 5) + 24) % 24;
  if (etHour >= 18 || etHour < 3) return 'Asian';
  if (etHour >= 3 && etHour < 9) return 'London';
  if (etHour >= 9 && etHour < 12) return 'NY Open';
  if (etHour >= 12 && etHour < 15) return 'NY Midday';
  if (etHour >= 15 && etHour < 16) return 'NY Close';
  return 'After Hours';
}

export function mapCSVRowsToTrades(
  _headers: string[],
  rows: string[][],
  mapping: ColumnMapping,
  accountId: string,
  defaultAssetClass: AssetClass = 'Stocks',
  breakevenThreshold = 10,
): Trade[] {
  const nowIso = new Date().toISOString();
  const get = (row: string[], idx: number) => (idx >= 0 && idx < row.length ? row[idx] : '');

  const imported: Trade[] = [];
  rows.forEach((row, index) => {
    const symbol = (get(row, mapping.symbol) || 'UNKNOWN').toUpperCase().trim();
    if (!symbol || symbol === 'UNKNOWN') return;

    const quantity = Math.abs(parseNumeric(get(row, mapping.quantity))) || 1;
    const entryPrice = parseNumeric(get(row, mapping.entryPrice));
    const exitPriceRaw = get(row, mapping.exitPrice);
    const hasExit = exitPriceRaw !== '' && parseNumeric(exitPriceRaw) > 0;
    const exitPrice = hasExit ? parseNumeric(exitPriceRaw) : undefined;
    const side = inferSide(get(row, mapping.side));
    const assetClass = inferAssetClass(get(row, mapping.assetClass), symbol, defaultAssetClass);
    const specs = getContractSpecs(symbol, assetClass);

    const openTime = parseTimestamp(get(row, mapping.openTime), nowIso);
    const closeTime = hasExit
      ? parseTimestamp(get(row, mapping.closeTime), openTime)
      : undefined;

    const durationMinutes = closeTime
      ? Math.max(1, Math.round((new Date(closeTime).getTime() - new Date(openTime).getTime()) / 60000))
      : 0;

    const dir = side === 'Long' ? 1 : -1;
    const rawDiff = exitPrice !== undefined ? (exitPrice - entryPrice) * dir : 0;
    const providedPnl = mapping.pnl >= 0 && get(row, mapping.pnl) !== ''
      ? parseNumeric(get(row, mapping.pnl))
      : undefined;

    const commissions = Math.abs(parseNumeric(get(row, mapping.commissions)));
    const fees = Math.abs(parseNumeric(get(row, mapping.fees)));
    const swap = parseNumeric(get(row, mapping.swap));

    const grossPnl = providedPnl !== undefined
      ? round2(providedPnl + commissions + fees - swap)
      : round2(rawDiff * quantity * specs.multiplier);
    const netPnl = round2(grossPnl - commissions - fees + swap);

    const stopLossVal = parseNumeric(get(row, mapping.stopLoss));
    const takeProfitVal = parseNumeric(get(row, mapping.takeProfit));
    const stopLoss = stopLossVal > 0 ? stopLossVal : undefined;
    const takeProfit = takeProfitVal > 0 ? takeProfitVal : undefined;

    const initialRisk = stopLoss !== undefined
      ? Math.max(1, round2(Math.abs(entryPrice - stopLoss) * quantity * specs.multiplier))
      : Math.max(50, round2(Math.abs(netPnl) * 0.5 || entryPrice * quantity * 0.01));

    const plannedR = takeProfit !== undefined
      ? round2(Math.abs(takeProfit - entryPrice) * quantity * specs.multiplier / initialRisk)
      : 2;
    const realizedR = initialRisk > 0 ? round2(netPnl / initialRisk) : 0;

    const notional = Math.max(1, entryPrice * quantity * specs.multiplier);
    const roiPct = round2((netPnl / notional) * 100);

    const points = round2(rawDiff);
    const ticks = Math.round(rawDiff / specs.tickSize);
    const pips = round2(rawDiff / specs.pipSize);

    const mae = round2(Math.min(0, netPnl) - Math.abs(initialRisk * 0.15));
    const mfe = round2(Math.max(0, netPnl) + Math.abs(initialRisk * 0.25));
    const maePct = round2((mae / notional) * 100);
    const mfePct = round2((mfe / notional) * 100);
    const bestExitPrice = round2(
      entryPrice + dir * (mfe / (quantity * specs.multiplier)),
    );
    const bestExitPnl = round2(Math.max(netPnl, mfe - commissions - fees + swap));
    const denom = mfe - mae;
    const zellaScale = denom > 0 ? Math.max(0, Math.min(100, Math.round(((netPnl - mae) / denom) * 100))) : 50;

    let status: TradeStatus = 'Open';
    if (closeTime) {
      if (netPnl > breakevenThreshold) status = 'Win';
      else if (netPnl < -breakevenThreshold) status = 'Loss';
      else status = 'Breakeven';
    }

    const mistakes = get(row, mapping.mistakes)
      .split(/[;|]/)
      .map((s) => s.trim())
      .filter(Boolean);
    const tags = get(row, mapping.tags)
      .split(/[;|]/)
      .map((s) => s.trim())
      .filter(Boolean);

    const tradeId = `imp-${Date.now()}-${index}`;
    const executions: Execution[] = [
      {
        id: `${tradeId}-e1`,
        timestamp: openTime,
        action: side === 'Long' ? 'Buy' : 'Sell',
        quantity,
        price: entryPrice,
        fee: round2(commissions / 2),
      },
    ];
    if (closeTime && exitPrice !== undefined) {
      executions.push({
        id: `${tradeId}-e2`,
        timestamp: closeTime,
        action: side === 'Long' ? 'Sell' : 'Buy',
        quantity,
        price: exitPrice,
        fee: round2(commissions / 2 + fees),
      });
    }

    imported.push({
      id: tradeId,
      accountId,
      symbol,
      assetClass,
      side,
      status,
      openTime,
      closeTime,
      durationMinutes,
      entryPrice,
      exitPrice,
      avgEntry: entryPrice,
      avgExit: exitPrice,
      quantity,
      commissions,
      fees,
      swap,
      grossPnl,
      netPnl,
      roiPct,
      initialRisk,
      stopLoss,
      takeProfit,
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
      setup: get(row, mapping.setup) || undefined,
      mistakes,
      tags,
      customTags: {},
      rating: 3,
      emotion: 'Focused',
      notes: get(row, mapping.notes) || '',
      attachments: [],
      reviewed: false,
      isBacktest: false,
      contractMultiplier: specs.multiplier,
      tickSize: specs.tickSize,
      tickValue: specs.tickValue,
      pipSize: specs.pipSize,
      session: deriveSession(openTime),
    });
  });

  return imported;
}

function escapeCSVField(value: string | number | boolean | undefined): string {
  if (value === undefined || value === null) return '';
  const str = String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Serializes Trade[] into an RFC-4180 compliant CSV string ready for download.
 */
export function tradesToCSV(trades: Trade[], accounts: TradingAccount[] = []): string {
  const accountMap = new Map(accounts.map((a) => [a.id, a.name]));
  const headers = [
    'ID',
    'Account',
    'Symbol',
    'Asset Class',
    'Side',
    'Status',
    'Open Time',
    'Close Time',
    'Duration (m)',
    'Quantity',
    'Entry Price',
    'Exit Price',
    'Stop Loss',
    'Take Profit',
    'Gross P&L',
    'Commissions',
    'Fees',
    'Swap',
    'Net P&L',
    'ROI %',
    'Initial Risk',
    'Realized R',
    'Planned R',
    'Points',
    'Ticks',
    'Pips',
    'MAE',
    'MFE',
    'Zella Scale',
    'Setup',
    'Mistakes',
    'Tags',
    'Rating',
    'Emotion',
    'Reviewed',
    'Notes',
  ];

  const lines = [headers.map(escapeCSVField).join(',')];
  for (const t of trades) {
    lines.push(
      [
        t.id,
        accountMap.get(t.accountId) ?? t.accountId,
        t.symbol,
        t.assetClass,
        t.side,
        t.status,
        t.openTime,
        t.closeTime ?? '',
        t.durationMinutes,
        t.quantity,
        t.avgEntry,
        t.avgExit ?? '',
        t.stopLoss ?? '',
        t.takeProfit ?? '',
        t.grossPnl,
        t.commissions,
        t.fees,
        t.swap,
        t.netPnl,
        t.roiPct,
        t.initialRisk,
        t.realizedR,
        t.plannedR,
        t.points,
        t.ticks,
        t.pips,
        t.mae,
        t.mfe,
        t.zellaScale,
        t.setup ?? '',
        t.mistakes.join('; '),
        t.tags.join('; '),
        t.rating,
        t.emotion,
        t.reviewed ? 'Yes' : 'No',
        t.notes,
      ]
        .map(escapeCSVField)
        .join(','),
    );
  }
  return lines.join('\r\n');
}

export function getSampleCSV(broker: DetectedBrokerFormat = 'Generic'): string {
  if (broker === 'Tradovate') {
    return [
      'symbol,qty,buyPrice,sellPrice,pnl,boughtTimestamp,soldTimestamp,commission',
      'NQH27,2,21420.50,21456.25,1430.00,2026-12-21T14:35:00Z,2026-12-21T15:18:00Z,8.40',
      'ESH27,3,6012.25,6006.75,-825.00,2026-12-21T16:10:00Z,2026-12-21T16:44:00Z,12.60',
    ].join('\n');
  }
  return [
    'Symbol,Asset Class,Side,Quantity,Entry Price,Exit Price,Open Time,Close Time,Commissions,Fees,Stop Loss,Take Profit,Setup,Mistakes,Tags,Notes',
    'NQ,Futures,Long,2,21420.50,21456.25,2026-12-21T14:35:00Z,2026-12-21T15:18:00Z,8.40,1.20,21402.00,21465.00,Opening Range Breakout (ORB),,A+; NY Open,"Clean break and retest of OR high"',
    'NVDA,Stocks,Long,100,138.40,141.15,2026-12-21T15:00:00Z,2026-12-21T17:10:00Z,1.00,0.45,137.10,142.00,VWAP Pullback Continuation,,Momentum,"Strong bid holding VWAP"',
    'EURUSD,Forex,Short,1,1.04820,1.04960,2026-12-21T08:15:00Z,2026-12-21T09:05:00Z,7.00,0.00,1.04960,1.04540,ICT Silver Bullet FVG,FOMO Entry,London,"Entered slightly early before displacement"',
  ].join('\n');
}
