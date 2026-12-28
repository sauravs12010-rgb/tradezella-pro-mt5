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
  const rounded = Math.round((n + (n >= 0 ? Number.EPSILON : -Number.EPSILON)) * 100) / 100;
  return rounded === 0 ? 0 : rounded;
}

let importIdCounter = 0;

function nextImportTradeId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `imp-${crypto.randomUUID()}`;
  }
  importIdCounter += 1;
  return `imp-${Date.now()}-${importIdCounter}`;
}

function detectDelimiter(text: string): ',' | ';' | '\t' {
  const counts: Record<',' | ';' | '\t', number> = { ',': 0, ';': 0, '\t': 0 };
  let inQuotes = false;
  let atFieldStart = true;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (ch === '"') {
        if (next === '"') {
          i += 1;
        } else {
          inQuotes = false;
        }
      }
      continue;
    }

    if (ch === '"' && atFieldStart) {
      inQuotes = true;
      atFieldStart = false;
    } else if (ch === '\r' || ch === '\n') {
      if (counts[','] > 0 || counts[';'] > 0 || counts['\t'] > 0) {
        break;
      }
      atFieldStart = true;
    } else if (ch === ',' || ch === ';' || ch === '\t') {
      counts[ch] += 1;
      atFieldStart = true;
    } else {
      atFieldStart = false;
    }
  }

  let best: ',' | ';' | '\t' = ',';
  if (counts[';'] > counts[best]) best = ';';
  if (counts['\t'] > counts[best]) best = '\t';
  return best;
}

/**
 * Zero-dependency RFC-4180 CSV parser supporting quoted fields,
 * escaped quotes (""), embedded delimiters/newlines, CRLF/LF,
 * UTF-8 BOM, and auto-detected delimiters (`,`, `;`, `\t`).
 */
export function parseCSV(input: string): ParsedCSV {
  const text = input.replace(/^\uFEFF/, '');
  const delimiter = detectDelimiter(text);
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

    if (ch === '"' && field.length === 0) {
      inQuotes = true;
    } else if (ch === delimiter) {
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

function normalizeHeader(header: string): string {
  return header.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function matchesWordBoundary(normalizedHeader: string, normalizedToken: string): boolean {
  if (!normalizedHeader || !normalizedToken) return false;
  if (normalizedHeader === normalizedToken) return true;
  return ` ${normalizedHeader} `.includes(` ${normalizedToken} `);
}

const EXACT_ONLY_STEMS = new Set(['comm', 'tag', 't p', 's l', 'p l', 'tp', 'sl']);

export function findHeader(
  headers: string[],
  candidates: string[],
  exclude: string[] = [],
): number {
  const norm = headers.map(normalizeHeader);
  const exclNorm = exclude.map(normalizeHeader).filter(Boolean);
  const isExcluded = (h: string) => exclNorm.some((ex) => matchesWordBoundary(h, ex));

  for (const cand of candidates) {
    const cNorm = normalizeHeader(cand);
    if (!cNorm) continue;
    const exact = norm.findIndex((h) => !isExcluded(h) && h === cNorm);
    if (exact >= 0) return exact;
  }

  for (const cand of candidates) {
    const cNorm = normalizeHeader(cand);
    if (!cNorm || EXACT_ONLY_STEMS.has(cNorm)) continue;
    const partial = norm.findIndex((h) => !isExcluded(h) && matchesWordBoundary(h, cNorm));
    if (partial >= 0) return partial;
  }

  return -1;
}

export function buildSuggestedMapping(headers: string[]): ColumnMapping {
  return {
    symbol: findHeader(headers, ['symbol', 'contract', 'instrument', 'ticker', 'tradingsymbol', 'item']),
    side: findHeader(headers, ['side', 'direction', 'action', 'type', 'trade type', 'buy/sell', 'market pos']),
    quantity: findHeader(headers, ['quantity', 'qty', 'size', 'volume', 'filled qty', 'lots', 'contracts']),
    entryPrice: findHeader(
      headers,
      ['entry price', 'entryprice', 'buy price', 'buyprice', 'open price', 'avg price', 'avg entry', 'price'],
      ['exit price', 'exitprice', 'sell price', 'sellprice', 'close price', 'avg exit', 'stop loss', 'take profit'],
    ),
    exitPrice: findHeader(
      headers,
      ['exit price', 'exitprice', 'sell price', 'sellprice', 'close price', 'avg exit'],
      ['entry price', 'entryprice', 'buy price', 'buyprice', 'open price', 'avg entry', 'stop loss', 'take profit'],
    ),
    openTime: findHeader(
      headers,
      ['open time', 'opentime', 'bought timestamp', 'boughttimestamp', 'entry time', 'time', 'date', 'trade date', 'order execution time'],
      ['close time', 'closetime', 'sold timestamp', 'soldtimestamp', 'exit time', 'settle date'],
    ),
    closeTime: findHeader(
      headers,
      ['close time', 'closetime', 'sold timestamp', 'soldtimestamp', 'exit time', 'settle date'],
      ['open time', 'opentime', 'bought timestamp', 'boughttimestamp', 'entry time', 'trade date'],
    ),
    pnl: findHeader(
      headers,
      [
        'net p l',
        'net pnl',
        'net profit',
        'cum net profit',
        'realized p/l',
        'realized pnl',
        'gross p l',
        'gross pnl',
        'gross profit',
        'pnl',
        'p&l',
        'profit loss',
        'profit',
      ],
      ['take profit', 'stop loss', 'tp', 'sl', 't p', 's l', 'target', 'profit factor'],
    ),
    commissions: findHeader(
      headers,
      ['commissions', 'commission', 'brokerage', 'comm/fee', 'comm'],
      ['comment', 'comments'],
    ),
    fees: findHeader(
      headers,
      ['fees', 'fee', 'regulatory fee', 'total charges', 'exchange fee'],
      ['comm/fee'],
    ),
    swap: findHeader(headers, ['swap', 'rollover', 'financing']),
    stopLoss: findHeader(headers, ['stop loss', 'stoploss', 's/l', 'sl', 'stop price', 'stop']),
    takeProfit: findHeader(headers, ['take profit', 'takeprofit', 't/p', 'tp', 'target price', 'target']),
    setup: findHeader(headers, ['setup', 'playbook', 'strategy']),
    mistakes: findHeader(headers, ['mistakes', 'mistake', 'error']),
    tags: findHeader(headers, ['tags', 'labels', 'tag']),
    notes: findHeader(headers, ['notes', 'note', 'comment', 'comments', 'description']),
    assetClass: findHeader(headers, ['asset class', 'asset category', 'asset', 'segment', 'product']),
  };
}

export function detectBrokerFormat(headers: string[]): BrokerDetectionResult {
  const norm = headers.map(normalizeHeader);
  const hasExact = (token: string) => {
    const tNorm = normalizeHeader(token);
    return norm.some((h) => h === tNorm);
  };
  const hasToken = (token: string) => {
    const tNorm = normalizeHeader(token);
    return norm.some((h) => matchesWordBoundary(h, tNorm));
  };

  const suggestedMapping = buildSuggestedMapping(headers);

  if (
    (hasExact('bought timestamp') || hasExact('boughttimestamp')) &&
    (hasExact('sold timestamp') || hasExact('soldtimestamp')) &&
    (hasExact('buy price') || hasExact('buyprice')) &&
    (hasExact('sell price') || hasExact('sellprice'))
  ) {
    return { broker: 'Tradovate', confidence: 0.96, suggestedMapping };
  }
  if (
    hasExact('market pos.') ||
    (hasToken('instrument') && hasToken('entry time') && hasToken('exit time') && hasExact('cum. net profit'))
  ) {
    return { broker: 'NinjaTrader', confidence: 0.94, suggestedMapping };
  }
  if (hasExact('t. price') || hasExact('comm/fee') || (hasExact('asset category') && hasExact('realized p/l'))) {
    return { broker: 'IBKR', confidence: 0.93, suggestedMapping };
  }
  if (
    (hasExact('ticket') && hasExact('lots') && hasExact('s / l')) ||
    (hasExact('open price') && hasExact('close price') && hasExact('swap'))
  ) {
    return { broker: 'MT4/MT5', confidence: 0.92, suggestedMapping };
  }
  if (
    hasExact('tradingsymbol') ||
    (hasExact('isin') && hasExact('trade_date')) ||
    (hasExact('segment') && hasExact('auction'))
  ) {
    return { broker: 'Zerodha Console', confidence: 0.94, suggestedMapping };
  }
  if (hasExact('trans code') && hasExact('activity date') && hasExact('settle date')) {
    return { broker: 'Robinhood', confidence: 0.92, suggestedMapping };
  }
  if (hasExact('filled') && hasExact('avg price') && hasExact('time-in-force')) {
    return { broker: 'Webull', confidence: 0.89, suggestedMapping };
  }

  return { broker: 'Generic', confidence: 0.65, suggestedMapping };
}

function tryParseNumeric(raw: string | undefined): number | null {
  if (raw === undefined || raw === null) return null;
  let s = raw.trim();
  if (!s) return null;

  // Normalize unicode minus and remove regular/non-breaking spaces and Swiss apostrophes
  s = s.replace(/\u2212/g, '-').replace(/[\s\u00A0\u202F'’]/g, '');

  // Strip currency codes (e.g. CHF, USD, EUR, JPY) and symbols (e.g. A$, C$, S$, $, €, £, ₹, ¥)
  const currencyPattern = /^(?:(?:US|CA|AU|NZ|HK|SG|[ACSR])\$|(?:USD|EUR|GBP|INR|CHF|JPY|AUD|CAD|NZD|SGD|HKD|SEK|NOK|DKK|CNY|CNH)|[$€£₹¥₩₽₺₪])+/i;
  const currencySuffixPattern = /(?:(?:US|CA|AU|NZ|HK|SG|[ACSR])\$|(?:USD|EUR|GBP|INR|CHF|JPY|AUD|CAD|NZD|SGD|HKD|SEK|NOK|DKK|CNY|CNH)|[$€£₹¥₩₽₺₪])+$/i;

  let negative = false;
  if (s.startsWith('(') && s.endsWith(')')) {
    negative = true;
    s = s.slice(1, -1);
  }

  // Handle leading/trailing sign before currency prefix (e.g. "-CHF 1'234.56", "-$100")
  if (s.startsWith('-')) {
    negative = !negative;
    s = s.slice(1);
  } else if (s.startsWith('+')) {
    s = s.slice(1);
  }

  s = s.replace(currencyPattern, '').replace(currencySuffixPattern, '');

  // Handle currency outside accounting parens, e.g. $(123.45)
  if (s.startsWith('(') && s.endsWith(')')) {
    negative = !negative;
    s = s.slice(1, -1);
    s = s.replace(currencyPattern, '').replace(currencySuffixPattern, '');
  }

  // Handle sign after currency prefix or trailing minus (e.g. "CHF -1'234.56", "123.45-")
  if (s.endsWith('-')) {
    negative = !negative;
    s = s.slice(0, -1);
  } else if (s.startsWith('-')) {
    negative = !negative;
    s = s.slice(1);
  } else if (s.startsWith('+')) {
    s = s.slice(1);
  }

  if (!s) return null;

  const lastComma = s.lastIndexOf(',');
  const lastDot = s.lastIndexOf('.');

  if (lastComma >= 0 && lastDot >= 0) {
    if (lastComma > lastDot) {
      // European format: 1.234,56 -> 1234.56
      s = s.replace(/\./g, '').replace(',', '.');
    } else {
      // US/UK format: 1,234.56 -> 1234.56
      s = s.replace(/,/g, '');
    }
  } else if (lastComma >= 0) {
    const parts = s.split(',');
    if (parts.length > 2) {
      // Multiple commas: thousands separators (1,234,567)
      s = parts.join('');
    } else {
      const [intPart, fracPart] = parts;
      // Single comma with exactly 3 trailing digits and non-zero integer part -> thousands separator
      if (fracPart.length === 3 && intPart !== '0' && intPart.length >= 1) {
        s = `${intPart}${fracPart}`;
      } else {
        // Decimal comma (123,45 | 1,5 | 0,123 | 1,04825)
        s = `${intPart}.${fracPart}`;
      }
    }
  } else if (lastDot >= 0) {
    const parts = s.split('.');
    if (parts.length > 2) {
      // Multiple dots: thousands separators (1.234.567)
      s = parts.join('');
    }
  }

  if (!/^(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(s)) {
    return null;
  }

  const num = Number(s);
  if (!Number.isFinite(num)) return null;
  const signed = negative ? -num : num;
  return signed === 0 ? 0 : signed;
}

export function parseNumeric(raw: string | undefined): number {
  return tryParseNumeric(raw) ?? 0;
}

function inferSide(raw: string | undefined): TradeSide {
  const s = (raw ?? '')
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!s) return 'Long';

  if (
    s === 'sell to close' ||
    s === 'stc' ||
    s === 'buy to cover' ||
    s === 'buy to open' ||
    s === 'bto' ||
    s === 'buy' ||
    s === 'bot' ||
    s === 'long' ||
    s === 'l' ||
    s === 'b' ||
    s.includes('sell to close')
  ) {
    return 'Long';
  }

  if (
    s === 's' ||
    s === 'ss' ||
    s === 'sld' ||
    s === 'sto' ||
    s === 'short' ||
    s === 'sell' ||
    s === 'sell short' ||
    s === 'sell to open' ||
    /\b(short|sell)\b/.test(s)
  ) {
    return 'Short';
  }

  return 'Long';
}

function inferFillAction(raw: string | undefined): 'Buy' | 'Sell' {
  const s = (raw ?? '')
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (
    s === 's' ||
    s === 'ss' ||
    s === 'sld' ||
    s === 'sto' ||
    s === 'stc' ||
    s === 'short' ||
    s === 'sell' ||
    s === 'sell short' ||
    s === 'sell to open' ||
    s === 'sell to close' ||
    /\b(sell|short)\b/.test(s)
  ) {
    return 'Sell';
  }
  return 'Buy';
}

const FX_CODES = new Set([
  'USD', 'EUR', 'GBP', 'JPY', 'AUD', 'NZD', 'CAD', 'CHF',
  'XAU', 'XAG', 'XPT', 'XPD',
  'SGD', 'HKD', 'SEK', 'NOK', 'DKK', 'ZAR', 'MXN', 'PLN', 'TRY', 'CNH', 'CNY', 'INR',
]);

function normalizeForexSymbol(symbol: string): string {
  let sym = symbol.trim().toUpperCase();
  // Strip common broker suffixes (.m, .pro, .raw, .ecn, # , +)
  sym = sym.replace(/[.#+].*$/, '');
  sym = sym.replace(/[\/\-_\s]/g, '');
  // Handle single-char account suffix like EURUSDm / EURUSDc / EURUSDi
  if (sym.length === 7 && FX_CODES.has(sym.slice(0, 3)) && FX_CODES.has(sym.slice(3, 6))) {
    sym = sym.slice(0, 6);
  }
  return sym;
}

const FUTURES_SYMBOL_RE = /^\/?(MNQ|MES|MYM|M2K|MCL|MGC|NQ|ES|YM|RTY|CL|GC|SI)(?:[FGHJKMNQUVXZ]\d{1,4}|[12]!)?$/;
const FUTURES_ROOT_RE = /^\/?(MNQ|MES|MYM|M2K|MCL|MGC|NQ|ES|YM|RTY|CL|GC|SI)(?:$|[FGHJKMNQUVXZ]\d{1,4}$|[12]!$)/;
const CRYPTO_SYMBOL_RE = /^(BTC|ETH|SOL|AVAX|XRP|DOGE|ADA|BNB|DOT|LINK|LTC)(?:[-/_]?(?:USD[TC]?|BUSD|EUR|GBP|BTC|ETH|PERP))?$/;

function inferAssetClass(raw: string | undefined, symbol: string, fallback: AssetClass): AssetClass {
  const s = (raw ?? '').toLowerCase();
  if (s.includes('fut')) return 'Futures';
  if (s.includes('opt')) return 'Options';
  if (s.includes('fx') || s.includes('forex') || s.includes('curr')) return 'Forex';
  if (s.includes('crypto') || s.includes('perp')) return 'Crypto';
  if (s.includes('stock') || s.includes('eq')) return 'Stocks';

  const sym = symbol.trim().toUpperCase();
  if (FUTURES_SYMBOL_RE.test(sym)) return 'Futures';

  const fxNorm = normalizeForexSymbol(sym);
  if (fxNorm.length === 6 && FX_CODES.has(fxNorm.slice(0, 3)) && FX_CODES.has(fxNorm.slice(3, 6)) && fxNorm.slice(0, 3) !== fxNorm.slice(3, 6)) {
    return 'Forex';
  }

  if (CRYPTO_SYMBOL_RE.test(sym)) return 'Crypto';
  if (/\d+[CP]$/.test(sym)) return 'Options';
  return fallback;
}

function getContractSpecs(symbol: string, assetClass: AssetClass): {
  multiplier: number;
  tickSize: number;
  tickValue: number;
  pipSize: number;
} {
  const sym = symbol.trim().toUpperCase();
  if (assetClass === 'Futures') {
    const rootMatch = sym.match(FUTURES_ROOT_RE);
    const root = rootMatch ? rootMatch[1] : '';
    switch (root) {
      case 'MNQ': return { multiplier: 2, tickSize: 0.25, tickValue: 0.5, pipSize: 1 };
      case 'MES': return { multiplier: 5, tickSize: 0.25, tickValue: 1.25, pipSize: 1 };
      case 'MYM': return { multiplier: 0.5, tickSize: 1, tickValue: 0.5, pipSize: 1 };
      case 'M2K': return { multiplier: 5, tickSize: 0.1, tickValue: 0.5, pipSize: 0.1 };
      case 'MCL': return { multiplier: 100, tickSize: 0.01, tickValue: 1, pipSize: 0.01 };
      case 'MGC': return { multiplier: 10, tickSize: 0.1, tickValue: 1, pipSize: 0.1 };
      case 'NQ': return { multiplier: 20, tickSize: 0.25, tickValue: 5, pipSize: 1 };
      case 'ES': return { multiplier: 50, tickSize: 0.25, tickValue: 12.5, pipSize: 1 };
      case 'YM': return { multiplier: 5, tickSize: 1, tickValue: 5, pipSize: 1 };
      case 'RTY': return { multiplier: 50, tickSize: 0.1, tickValue: 5, pipSize: 0.1 };
      case 'CL': return { multiplier: 1000, tickSize: 0.01, tickValue: 10, pipSize: 0.01 };
      case 'GC': return { multiplier: 100, tickSize: 0.1, tickValue: 10, pipSize: 0.1 };
      case 'SI': return { multiplier: 5000, tickSize: 0.005, tickValue: 25, pipSize: 0.01 };
      default: return { multiplier: 10, tickSize: 0.25, tickValue: 2.5, pipSize: 1 };
    }
  }
  if (assetClass === 'Options') {
    return { multiplier: 100, tickSize: 0.01, tickValue: 1, pipSize: 0.01 };
  }
  if (assetClass === 'Forex') {
    const fx = normalizeForexSymbol(sym);
    if (fx.includes('XAU')) return { multiplier: 100, tickSize: 0.01, tickValue: 1, pipSize: 0.1 };
    if (fx.includes('XAG')) return { multiplier: 5000, tickSize: 0.001, tickValue: 5, pipSize: 0.01 };
    if (fx.includes('JPY')) return { multiplier: 100000, tickSize: 0.001, tickValue: 10, pipSize: 0.01 };
    return { multiplier: 100000, tickSize: 0.00001, tickValue: 1, pipSize: 0.0001 };
  }
  if (assetClass === 'Crypto') {
    return { multiplier: 1, tickSize: 0.1, tickValue: 0.1, pipSize: 1 };
  }
  return { multiplier: 1, tickSize: 0.01, tickValue: 0.01, pipSize: 0.01 };
}

function buildValidUtcIso(
  year: number,
  month: number,
  day: number,
  hour = 0,
  minute = 0,
  second = 0,
  ms = 0,
): string | null {
  if (
    month < 1 || month > 12 ||
    day < 1 || day > 31 ||
    hour < 0 || hour > 23 ||
    minute < 0 || minute > 59 ||
    second < 0 || second > 59 ||
    ms < 0 || ms > 999
  ) {
    return null;
  }
  const dt = new Date(Date.UTC(year, month - 1, day, hour, minute, second, ms));
  if (
    Number.isNaN(dt.getTime()) ||
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month - 1 ||
    dt.getUTCDate() !== day
  ) {
    return null;
  }
  try {
    return dt.toISOString();
  } catch {
    return null;
  }
}

function tryParseTimestamp(raw: string | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Reject plain bare numeric strings (e.g. "100", "12345", "-5")
  if (/^[+-]?\d+(?:\.\d+)?$/.test(trimmed)) return null;

  // 1. MT4/MT5 dot format: YYYY.MM.DD [HH:MM[:SS]] as UTC
  const mtMatch = trimmed.match(/^(\d{4})\.(\d{2})\.(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?$/);
  if (mtMatch) {
    const [, y, m, d, hh = '0', mm = '0', ss = '0'] = mtMatch;
    return buildValidUtcIso(Number(y), Number(m), Number(d), Number(hh), Number(mm), Number(ss));
  }

  // 2. ISO date/datetime without explicit timezone -> treat as UTC
  const isoNoTz = trimmed.match(
    /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?)?$/,
  );
  if (isoNoTz) {
    const [, y, m, d, hh = '0', mm = '0', ss = '0', frac = '0'] = isoNoTz;
    const ms = Number(frac.padEnd(3, '0'));
    return buildValidUtcIso(Number(y), Number(m), Number(d), Number(hh), Number(mm), Number(ss), ms);
  }

  // 3. ISO datetime with explicit timezone (Z or ±HH:MM / ±HHMM) -> validate calendar date first
  const isoWithTz = trimmed.match(
    /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/i,
  );
  if (isoWithTz) {
    const [, y, m, d, hh, mm, ss = '0'] = isoWithTz;
    if (!buildValidUtcIso(Number(y), Number(m), Number(d), Number(hh), Number(mm), Number(ss))) {
      return null;
    }
    try {
      const parsed = new Date(trimmed.replace(' ', 'T'));
      return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
    } catch {
      return null;
    }
  }

  // 4. DD/MM/YYYY (or DD-MM-YYYY / DD.MM.YYYY), falling back to MM/DD/YYYY only when second part > 12
  const dmyMatch = trimmed.match(
    /^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/,
  );
  if (dmyMatch) {
    const [, p1, p2, y, hh = '0', mm = '0', ss = '0'] = dmyMatch;
    const n1 = Number(p1);
    const n2 = Number(p2);
    const day = n1 <= 12 && n2 > 12 ? n2 : n1;
    const month = n1 <= 12 && n2 > 12 ? n1 : n2;
    return buildValidUtcIso(Number(y), month, day, Number(hh), Number(mm), Number(ss));
  }

  // 5. Fallback for remaining human-readable formats (e.g. "Dec 21, 2026 14:35 UTC")
  try {
    const parsed = new Date(trimmed);
    return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
  } catch {
    return null;
  }
}

function parseTimestamp(raw: string | undefined, fallbackIso: string): string {
  return tryParseTimestamp(raw) ?? fallbackIso;
}

const NY_HOUR_FORMATTER = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  hour: 'numeric',
  hour12: false,
});

function deriveSession(iso: string): MarketSession {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'After Hours';
  const rawHour = Number(NY_HOUR_FORMATTER.format(d));
  const etHour = Number.isFinite(rawHour) ? rawHour % 24 : 0;
  if (etHour >= 18 || etHour < 3) return 'Asian';
  if (etHour >= 3 && etHour < 9) return 'London';
  if (etHour >= 9 && etHour < 12) return 'NY Open';
  if (etHour >= 12 && etHour < 15) return 'NY Midday';
  if (etHour >= 15 && etHour < 16) return 'NY Close';
  return 'After Hours';
}

const SUMMARY_SYMBOLS = new Set([
  'UNKNOWN',
  'TOTAL',
  'TOTALS',
  'SUBTOTAL',
  'SUMMARY',
  'BALANCE',
  'DEPOSIT',
  'DEPOSITS',
  'WITHDRAWAL',
  'WITHDRAWALS',
  'DIVIDEND',
  'INTEREST',
  'CREDIT',
  'ACCOUNT SUMMARY',
  'CASH BALANCE',
  'NET LIQUIDATING VALUE',
]);

function isSummaryRow(symbol: string): boolean {
  const upper = symbol.trim().toUpperCase();
  if (!upper) return true;
  if (SUMMARY_SYMBOLS.has(upper)) return true;
  if (/^(TOTAL|SUBTOTAL|BALANCE|DEPOSIT|WITHDRAWAL|SUMMARY)\b/.test(upper)) return true;
  return false;
}

const GROSS_PNL_BROKERS = new Set<DetectedBrokerFormat>(['Tradovate', 'MT4/MT5', 'NinjaTrader']);

function shouldTreatPnlAsGross(broker: DetectedBrokerFormat, pnlHeaderNorm: string): boolean {
  if (pnlHeaderNorm.includes('net')) return false;
  if (pnlHeaderNorm.includes('gross')) return true;
  if (GROSS_PNL_BROKERS.has(broker)) return true;
  if (
    pnlHeaderNorm === 'pnl' ||
    pnlHeaderNorm === 'p l' ||
    pnlHeaderNorm === 'profit' ||
    pnlHeaderNorm === 'realized p l' ||
    pnlHeaderNorm === 'realized pnl' ||
    pnlHeaderNorm === 'profit loss'
  ) {
    return true;
  }
  return false;
}

interface FillRecord {
  index: number;
  symbol: string;
  assetClass: AssetClass;
  action: 'Buy' | 'Sell';
  quantity: number;
  remainingQty: number;
  price: number;
  timestamp: string;
  timestampMs: number;
  commissions: number;
  fees: number;
  swap: number;
  stopLoss?: number;
  takeProfit?: number;
  setup?: string;
  mistakes: string[];
  tags: string[];
  notes: string;
  specs: ReturnType<typeof getContractSpecs>;
}

function buildTradeRecord(params: {
  accountId: string;
  symbol: string;
  assetClass: AssetClass;
  side: TradeSide;
  openTime: string;
  closeTime?: string;
  entryPrice: number;
  exitPrice?: number;
  quantity: number;
  commissions: number;
  fees: number;
  swap: number;
  providedPnl?: number;
  treatPnlAsGross: boolean;
  stopLoss?: number;
  takeProfit?: number;
  setup?: string;
  mistakes: string[];
  tags: string[];
  notes: string;
  specs: ReturnType<typeof getContractSpecs>;
  breakevenThreshold: number;
  executions?: Execution[];
}): Trade {
  const {
    accountId,
    symbol,
    assetClass,
    side,
    openTime,
    closeTime,
    entryPrice,
    exitPrice,
    quantity,
    commissions,
    fees,
    swap,
    providedPnl,
    treatPnlAsGross,
    stopLoss,
    takeProfit,
    setup,
    mistakes,
    tags,
    notes,
    specs,
    breakevenThreshold,
  } = params;

  const durationMinutes = closeTime
    ? Math.max(0, Math.round((new Date(closeTime).getTime() - new Date(openTime).getTime()) / 60000))
    : 0;

  const dir = side === 'Long' ? 1 : -1;
  const rawDiff = exitPrice !== undefined ? (exitPrice - entryPrice) * dir : 0;

  let grossPnl: number;
  let netPnl: number;
  if (providedPnl !== undefined) {
    if (treatPnlAsGross) {
      grossPnl = round2(providedPnl);
      netPnl = round2(grossPnl - commissions - fees + swap);
    } else {
      netPnl = round2(providedPnl);
      grossPnl = round2(netPnl + commissions + fees - swap);
    }
  } else {
    grossPnl = round2(rawDiff * quantity * specs.multiplier);
    netPnl = round2(grossPnl - commissions - fees + swap);
  }

  const initialRisk = stopLoss !== undefined && entryPrice > 0
    ? round2(Math.abs(entryPrice - stopLoss) * quantity * specs.multiplier)
    : 0;

  const plannedR = takeProfit !== undefined && initialRisk > 0
    ? round2((Math.abs(takeProfit - entryPrice) * quantity * specs.multiplier) / initialRisk)
    : 0;
  const realizedR = initialRisk > 0 ? round2(netPnl / initialRisk) : 0;

  const notional = entryPrice > 0 ? entryPrice * quantity * specs.multiplier : 0;
  const roiPct = notional > 0 ? round2((netPnl / notional) * 100) : 0;

  const points = round2(rawDiff);
  const ticks = specs.tickSize > 0 ? Math.round(rawDiff / specs.tickSize) : 0;
  const pips = specs.pipSize > 0 ? round2(rawDiff / specs.pipSize) : 0;

  const mae = round2(Math.min(0, netPnl) - Math.abs(initialRisk * 0.15));
  const mfe = round2(Math.max(0, netPnl) + Math.abs(initialRisk * 0.25));
  const maePct = notional > 0 ? round2((mae / notional) * 100) : 0;
  const mfePct = notional > 0 ? round2((mfe / notional) * 100) : 0;
  const bestExitPrice = quantity > 0 && specs.multiplier > 0
    ? round2(entryPrice + dir * (mfe / (quantity * specs.multiplier)))
    : entryPrice;
  const bestExitPnl = round2(Math.max(netPnl, mfe - commissions - fees + swap));
  const denom = mfe - mae;
  const zellaScale = denom > 0 ? Math.max(0, Math.min(100, Math.round(((netPnl - mae) / denom) * 100))) : 50;

  let status: TradeStatus = 'Open';
  if (closeTime) {
    if (netPnl > breakevenThreshold) status = 'Win';
    else if (netPnl < -breakevenThreshold) status = 'Loss';
    else status = 'Breakeven';
  }

  const tradeId = nextImportTradeId();
  const executions: Execution[] = params.executions
    ? params.executions.map((e, i) => ({ ...e, id: `${tradeId}-e${i + 1}` }))
    : [
        {
          id: `${tradeId}-e1`,
          timestamp: openTime,
          action: side === 'Long' ? 'Buy' : 'Sell',
          quantity,
          price: entryPrice,
          fee: round2(closeTime ? commissions / 2 : commissions),
        },
        ...(closeTime && exitPrice !== undefined
          ? [
              {
                id: `${tradeId}-e2`,
                timestamp: closeTime,
                action: (side === 'Long' ? 'Sell' : 'Buy') as 'Buy' | 'Sell',
                quantity,
                price: exitPrice,
                fee: round2(commissions / 2 + fees),
              },
            ]
          : []),
      ];

  return {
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
    setup: setup || undefined,
    mistakes,
    tags,
    customTags: {},
    rating: 3,
    emotion: 'Focused',
    notes,
    attachments: [],
    reviewed: false,
    isBacktest: false,
    contractMultiplier: specs.multiplier,
    tickSize: specs.tickSize,
    tickValue: specs.tickValue,
    pipSize: specs.pipSize,
    session: deriveSession(openTime),
  };
}

function pairFillsFIFO(
  fills: FillRecord[],
  accountId: string,
  breakevenThreshold: number,
): Trade[] {
  const bySymbol = new Map<string, FillRecord[]>();
  for (const fill of fills) {
    const list = bySymbol.get(fill.symbol);
    if (list) list.push(fill);
    else bySymbol.set(fill.symbol, [fill]);
  }

  const trades: Trade[] = [];

  for (const group of bySymbol.values()) {
    group.sort((a, b) => a.timestampMs - b.timestampMs || a.index - b.index);
    const openLots: FillRecord[] = [];

    for (const fill of group) {
      while (fill.remainingQty > 0 && openLots.length > 0 && openLots[0].action !== fill.action) {
        const lot = openLots[0];
        const matchedQty = Math.min(lot.remainingQty, fill.remainingQty);
        const lotRatio = lot.quantity > 0 ? matchedQty / lot.quantity : 0;
        const fillRatio = fill.quantity > 0 ? matchedQty / fill.quantity : 0;

        const commissions = round2(lot.commissions * lotRatio + fill.commissions * fillRatio);
        const fees = round2(lot.fees * lotRatio + fill.fees * fillRatio);
        const swap = round2(lot.swap * lotRatio + fill.swap * fillRatio);

        const mistakes = Array.from(new Set([...lot.mistakes, ...fill.mistakes]));
        const tags = Array.from(new Set([...lot.tags, ...fill.tags]));
        const notes = [lot.notes, fill.notes].filter(Boolean).join(' | ');

        trades.push(
          buildTradeRecord({
            accountId,
            symbol: lot.symbol,
            assetClass: lot.assetClass,
            side: lot.action === 'Buy' ? 'Long' : 'Short',
            openTime: lot.timestamp,
            closeTime: fill.timestamp,
            entryPrice: lot.price,
            exitPrice: fill.price,
            quantity: matchedQty,
            commissions,
            fees,
            swap,
            treatPnlAsGross: true,
            stopLoss: lot.stopLoss,
            takeProfit: lot.takeProfit,
            setup: lot.setup ?? fill.setup,
            mistakes,
            tags,
            notes,
            specs: lot.specs,
            breakevenThreshold,
            executions: [
              {
                id: 'e1',
                timestamp: lot.timestamp,
                action: lot.action,
                quantity: matchedQty,
                price: lot.price,
                fee: round2((lot.commissions + lot.fees) * lotRatio),
              },
              {
                id: 'e2',
                timestamp: fill.timestamp,
                action: fill.action,
                quantity: matchedQty,
                price: fill.price,
                fee: round2((fill.commissions + fill.fees) * fillRatio),
              },
            ],
          }),
        );

        lot.remainingQty = Math.round((lot.remainingQty - matchedQty) * 1e8) / 1e8;
        fill.remainingQty = Math.round((fill.remainingQty - matchedQty) * 1e8) / 1e8;
        if (lot.remainingQty <= 0) openLots.shift();
      }

      if (fill.remainingQty > 0) {
        openLots.push(fill);
      }
    }

    for (const lot of openLots) {
      const ratio = lot.quantity > 0 ? lot.remainingQty / lot.quantity : 0;
      trades.push(
        buildTradeRecord({
          accountId,
          symbol: lot.symbol,
          assetClass: lot.assetClass,
          side: lot.action === 'Buy' ? 'Long' : 'Short',
          openTime: lot.timestamp,
          entryPrice: lot.price,
          quantity: lot.remainingQty,
          commissions: round2(lot.commissions * ratio),
          fees: round2(lot.fees * ratio),
          swap: round2(lot.swap * ratio),
          treatPnlAsGross: true,
          stopLoss: lot.stopLoss,
          takeProfit: lot.takeProfit,
          setup: lot.setup,
          mistakes: lot.mistakes,
          tags: lot.tags,
          notes: lot.notes,
          specs: lot.specs,
          breakevenThreshold,
          executions: [
            {
              id: 'e1',
              timestamp: lot.timestamp,
              action: lot.action,
              quantity: lot.remainingQty,
              price: lot.price,
              fee: round2((lot.commissions + lot.fees) * ratio),
            },
          ],
        }),
      );
    }
  }

  return trades;
}

function splitList(raw: string): string[] {
  return raw
    .split(/[;|]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function mapCSVRowsToTrades(
  headers: string[],
  rows: string[][],
  mapping: ColumnMapping,
  accountId: string,
  defaultAssetClass: AssetClass = 'Stocks',
  breakevenThreshold = 10,
): Trade[] {
  const nowIso = new Date().toISOString();
  const get = (row: string[], idx: number) => (idx >= 0 && idx < row.length ? row[idx] : '');
  const getHeaderNorm = (idx: number) => (idx >= 0 && idx < headers.length ? normalizeHeader(headers[idx]) : '');

  const broker = headers.length > 0 ? detectBrokerFormat(headers).broker : 'Generic';
  const pnlHeaderNorm = getHeaderNorm(mapping.pnl);
  const treatPnlAsGross = shouldTreatPnlAsGross(broker, pnlHeaderNorm);

  const openHeaderNorm = getHeaderNorm(mapping.openTime);
  const closeHeaderNorm = getHeaderNorm(mapping.closeTime);
  const entryHeaderNorm = getHeaderNorm(mapping.entryPrice);
  const exitHeaderNorm = getHeaderNorm(mapping.exitPrice);

  const isBoughtSoldPair =
    (openHeaderNorm === 'bought timestamp' || openHeaderNorm === 'boughttimestamp') &&
    (closeHeaderNorm === 'sold timestamp' || closeHeaderNorm === 'soldtimestamp');
  const isBuySellPricePair =
    (entryHeaderNorm === 'buy price' || entryHeaderNorm === 'buyprice') &&
    (exitHeaderNorm === 'sell price' || exitHeaderNorm === 'sellprice');

  // Detect fill-level execution exports (no exit price/close time/PnL column and alternating buy/sell sides)
  const canTryFifo =
    mapping.exitPrice < 0 &&
    mapping.closeTime < 0 &&
    mapping.side >= 0 &&
    mapping.pnl < 0;

  if (canTryFifo) {
    const fills: FillRecord[] = [];
    const sidesBySymbol = new Map<string, Set<'Buy' | 'Sell'>>();

    rows.forEach((row, index) => {
      const symbol = get(row, mapping.symbol).toUpperCase().trim();
      if (isSummaryRow(symbol)) return;
      const qtyParsed = tryParseNumeric(get(row, mapping.quantity));
      if (qtyParsed === null || qtyParsed === 0) return;
      const quantity = Math.abs(qtyParsed);
      const price = parseNumeric(get(row, mapping.entryPrice));
      const action = inferFillAction(get(row, mapping.side));
      const assetClass = inferAssetClass(get(row, mapping.assetClass), symbol, defaultAssetClass);
      const specs = getContractSpecs(symbol, assetClass);
      const timestamp = parseTimestamp(get(row, mapping.openTime), nowIso);
      const stopLossVal = parseNumeric(get(row, mapping.stopLoss));
      const takeProfitVal = parseNumeric(get(row, mapping.takeProfit));

      const set = sidesBySymbol.get(symbol);
      if (set) set.add(action);
      else sidesBySymbol.set(symbol, new Set([action]));

      fills.push({
        index,
        symbol,
        assetClass,
        action,
        quantity,
        remainingQty: quantity,
        price,
        timestamp,
        timestampMs: new Date(timestamp).getTime(),
        commissions: Math.abs(parseNumeric(get(row, mapping.commissions))),
        fees: Math.abs(parseNumeric(get(row, mapping.fees))),
        swap: parseNumeric(get(row, mapping.swap)),
        stopLoss: stopLossVal > 0 ? stopLossVal : undefined,
        takeProfit: takeProfitVal > 0 ? takeProfitVal : undefined,
        setup: get(row, mapping.setup) || undefined,
        mistakes: splitList(get(row, mapping.mistakes)),
        tags: splitList(get(row, mapping.tags)),
        notes: get(row, mapping.notes) || '',
        specs,
      });
    });

    const hasAlternatingSides = Array.from(sidesBySymbol.values()).some((set) => set.size > 1);
    if (hasAlternatingSides && fills.length > 0) {
      return pairFillsFIFO(fills, accountId, breakevenThreshold);
    }
  }

  const imported: Trade[] = [];
  rows.forEach((row) => {
    const symbol = get(row, mapping.symbol).toUpperCase().trim();
    if (isSummaryRow(symbol)) return;

    const quantity = Math.abs(parseNumeric(get(row, mapping.quantity))) || 1;
    let entryPrice = parseNumeric(get(row, mapping.entryPrice));
    const exitPriceParsed = tryParseNumeric(get(row, mapping.exitPrice));
    const hasExitPrice = exitPriceParsed !== null && exitPriceParsed >= 0;
    let exitPrice = hasExitPrice ? exitPriceParsed : undefined;

    const explicitOpenTime = tryParseTimestamp(get(row, mapping.openTime));
    const explicitCloseTime = tryParseTimestamp(get(row, mapping.closeTime));
    let openTime = explicitOpenTime ?? nowIso;
    let closeTime = explicitCloseTime ?? (hasExitPrice ? openTime : undefined);

    let side = inferSide(get(row, mapping.side));

    // Tradovate-style boughtTimestamp/soldTimestamp when side column is absent:
    // infer side and true open/close order from whichever timestamp occurred earlier.
    if (mapping.side < 0 && isBoughtSoldPair && explicitOpenTime && explicitCloseTime) {
      const boughtMs = new Date(explicitOpenTime).getTime();
      const soldMs = new Date(explicitCloseTime).getTime();
      if (soldMs < boughtMs) {
        side = 'Short';
        openTime = explicitCloseTime;
        closeTime = explicitOpenTime;
        if (isBuySellPricePair && exitPrice !== undefined) {
          const tmp = entryPrice;
          entryPrice = exitPrice;
          exitPrice = tmp;
        }
      } else {
        side = 'Long';
      }
    }

    const assetClass = inferAssetClass(get(row, mapping.assetClass), symbol, defaultAssetClass);
    const specs = getContractSpecs(symbol, assetClass);

    const pnlParsed = mapping.pnl >= 0 ? tryParseNumeric(get(row, mapping.pnl)) : null;
    const providedPnl = pnlParsed !== null ? pnlParsed : undefined;

    const commissions = Math.abs(parseNumeric(get(row, mapping.commissions)));
    const fees = Math.abs(parseNumeric(get(row, mapping.fees)));
    const swap = parseNumeric(get(row, mapping.swap));

    const stopLossVal = parseNumeric(get(row, mapping.stopLoss));
    const takeProfitVal = parseNumeric(get(row, mapping.takeProfit));
    const stopLoss = stopLossVal > 0 ? stopLossVal : undefined;
    const takeProfit = takeProfitVal > 0 ? takeProfitVal : undefined;

    imported.push(
      buildTradeRecord({
        accountId,
        symbol,
        assetClass,
        side,
        openTime,
        closeTime,
        entryPrice,
        exitPrice,
        quantity,
        commissions,
        fees,
        swap,
        providedPnl,
        treatPnlAsGross,
        stopLoss,
        takeProfit,
        setup: get(row, mapping.setup) || undefined,
        mistakes: splitList(get(row, mapping.mistakes)),
        tags: splitList(get(row, mapping.tags)),
        notes: get(row, mapping.notes) || '',
        specs,
        breakevenThreshold,
      }),
    );
  });

  return imported;
}

const FORMULA_INJECTION_RE = /^[=+\-@\t\r]/;
const PLAIN_NUMERIC_STR_RE = /^[+-]?(?:\d+\.?\d*|\.\d+)$/;

function escapeCSVField(value: string | number | boolean | undefined): string {
  if (value === undefined || value === null) return '';
  let str = String(value);
  if (typeof value === 'string' && FORMULA_INJECTION_RE.test(str) && !PLAIN_NUMERIC_STR_RE.test(str)) {
    str = `'${str}`;
  }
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
