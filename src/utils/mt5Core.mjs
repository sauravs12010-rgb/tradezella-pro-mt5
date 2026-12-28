/**
 * Zero-dependency MetaTrader 5 parsing, symbol normalization, deal grouping,
 * and idempotent trade-sync engine shared between Node `server.js` and browser `bun build`.
 */

function roundTo(n, decimals = 2) {
  if (!Number.isFinite(n)) return 0;
  const f = 10 ** decimals;
  return Math.round((n + Number.EPSILON) * f) / f;
}

function round2(n) {
  return roundTo(n, 2);
}

/**
 * Decodes Buffer, Uint8Array, ArrayBuffer, or string to clean UTF-8 text.
 * Properly handles Windows MT5 Desktop UTF-16 LE/BE BOM reports as well as UTF-8 BOM.
 */
export function decodeBufferToText(input) {
  if (typeof input === 'string') {
    return input.replace(/^\uFEFF/, '').replace(/\u0000/g, '');
  }
  if (!input) return '';

  let bytes;
  if (input instanceof Uint8Array) {
    bytes = input;
  } else if (input instanceof ArrayBuffer) {
    bytes = new Uint8Array(input);
  } else if (ArrayBuffer.isView(input)) {
    bytes = new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  } else {
    return String(input);
  }

  if (bytes.length === 0) return '';

  // UTF-16 LE BOM (FF FE)
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    const slice = bytes.subarray(2);
    if (typeof TextDecoder !== 'undefined') {
      return new TextDecoder('utf-16le').decode(slice).replace(/^\uFEFF/, '').replace(/\u0000/g, '');
    }
    let out = '';
    for (let i = 0; i + 1 < slice.length; i += 2) {
      out += String.fromCharCode(slice[i] | (slice[i + 1] << 8));
    }
    return out.replace(/^\uFEFF/, '').replace(/\u0000/g, '');
  }

  // UTF-16 BE BOM (FE FF)
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    const slice = bytes.subarray(2);
    if (typeof TextDecoder !== 'undefined') {
      try {
        return new TextDecoder('utf-16be').decode(slice).replace(/^\uFEFF/, '').replace(/\u0000/g, '');
      } catch {
        // Fallback manual byte swap below
      }
    }
    let out = '';
    for (let i = 0; i + 1 < slice.length; i += 2) {
      out += String.fromCharCode((slice[i] << 8) | slice[i + 1]);
    }
    return out.replace(/^\uFEFF/, '').replace(/\u0000/g, '');
  }

  // UTF-8 BOM (EF BB BF)
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return new TextDecoder('utf-8').decode(bytes.subarray(3)).replace(/\u0000/g, '');
  }

  // Heuristic for BOM-less UTF-16 LE HTML reports
  const sampleLen = Math.min(bytes.length, 256);
  if (sampleLen >= 8) {
    let oddNulls = 0;
    let evenNulls = 0;
    for (let i = 0; i < sampleLen; i += 1) {
      if (bytes[i] === 0) {
        if (i % 2 === 1) oddNulls += 1;
        else evenNulls += 1;
      }
    }
    if (oddNulls > sampleLen * 0.22 && evenNulls < sampleLen * 0.05) {
      return new TextDecoder('utf-16le').decode(bytes).replace(/^\uFEFF/, '').replace(/\u0000/g, '');
    }
  }

  return new TextDecoder('utf-8').decode(bytes).replace(/^\uFEFF/, '').replace(/\u0000/g, '');
}

const FX_CURRENCIES = new Set([
  'EUR', 'USD', 'GBP', 'JPY', 'AUD', 'NZD', 'CAD', 'CHF',
  'SGD', 'HKD', 'SEK', 'NOK', 'DKK', 'ZAR', 'MXN', 'PLN',
  'TRY', 'CNH', 'INR', 'CZK', 'HUF', 'THB',
]);

const CRYPTO_BASES = [
  'BTC', 'ETH', 'SOL', 'XRP', 'LTC', 'ADA', 'DOGE', 'BNB',
  'DOT', 'AVAX', 'LINK', 'MATIC', 'UNI', 'BCH', 'SHIB', 'APT', 'SUI',
];

/**
 * Strips common MT5 broker suffixes (`.raw`, `.pro`, `.m`, `.ecn`, `.std`, `m`, `c`, `#`, `i`, `_i`)
 * and returns asset class, multiplier, pipSize, tickSize, tickValue, decimals.
 */
export function detectMT5SymbolMeta(rawSymbol) {
  const original = String(rawSymbol || '').trim();
  let sym = original;

  // Strip bracketed or trailing whitespace annotations
  sym = sym.replace(/\s+.*$/, '');

  // Strip explicit dot/underscore/hash/plus suffixes repeatedly (e.g. EURUSD.pro.m, XAUUSD.pro, GBPUSD_i, US30.cash, BTCUSD#)
  let prevSym;
  do {
    prevSym = sym;
    sym = sym.replace(/[.#_+!-](?:raw|pro|ecn|std|micro|mini|cash|sb|zero|prime|cent|m|c|i|r|s|b|k|z)?$/i, '');
    sym = sym.replace(/[.#_+!-]+$/, '');
  } while (sym !== prevSym);

  // Strip trailing lowercase broker marker on uppercase base (e.g. EURUSDm, XAUUSDc, USDJPYi, GBPUSDpro)
  if (/^[A-Z0-9]{4,10}(?:pro|raw|ecn|std|micro|mini|m|c|i|r|s|k)$/.test(sym)) {
    sym = sym.replace(/(?:pro|raw|ecn|std|micro|mini|m|c|i|r|s|k)$/, '');
  }

  const normalized = sym.toUpperCase();

  // Gold / Silver (anchored so stocks like GOLD/SILVER/GOLDMAN are not misclassified)
  if (/^(?:XAU(?:[A-Z]{3})?|GOLD(?:USD|EUR|GBP|AUD|JPY|CHF|SPOT))$/.test(normalized)) {
    return {
      symbol: normalized.startsWith('GOLD') && normalized.length <= 7 ? 'XAUUSD' : normalized,
      rawSymbol: original,
      assetClass: 'Forex',
      contractMultiplier: 100,
      pipSize: 0.1,
      tickSize: 0.01,
      tickValue: 1,
      decimals: 2,
    };
  }
  if (/^(?:XAG(?:[A-Z]{3})?|SILVER(?:USD|EUR|GBP|AUD|JPY|CHF|SPOT))$/.test(normalized)) {
    return {
      symbol: normalized.startsWith('SILVER') && normalized.length <= 9 ? 'XAGUSD' : normalized,
      rawSymbol: original,
      assetClass: 'Forex',
      contractMultiplier: 5000,
      pipSize: 0.01,
      tickSize: 0.001,
      tickValue: 5,
      decimals: 3,
    };
  }

  // Energy / Oil
  if (/^(?:USOIL|UKOIL|WTI|BRENT|XTIUSD|XBRUSD|CL|CL[FGHJKMNQUVXZ]\d{1,2}|NGAS)$/.test(normalized)) {
    return {
      symbol: normalized,
      rawSymbol: original,
      assetClass: 'Futures',
      contractMultiplier: 1000,
      pipSize: 0.01,
      tickSize: 0.01,
      tickValue: 10,
      decimals: 2,
    };
  }

  // CME Futures / Global Index CFDs (anchored so stocks like ESS/NQX are not misclassified)
  if (/^MNQ(?:[FGHJKMNQUVXZ]\d{1,4}|[12]!)?$/.test(normalized)) {
    return { symbol: normalized, rawSymbol: original, assetClass: 'Futures', contractMultiplier: 2, pipSize: 1, tickSize: 0.25, tickValue: 0.5, decimals: 2 };
  }
  if (/^MES(?:[FGHJKMNQUVXZ]\d{1,4}|[12]!)?$/.test(normalized)) {
    return { symbol: normalized, rawSymbol: original, assetClass: 'Futures', contractMultiplier: 5, pipSize: 1, tickSize: 0.25, tickValue: 1.25, decimals: 2 };
  }
  if (/^NQ(?:[FGHJKMNQUVXZ]\d{1,4}|[12]!)?$/.test(normalized)) {
    return { symbol: normalized, rawSymbol: original, assetClass: 'Futures', contractMultiplier: 20, pipSize: 1, tickSize: 0.25, tickValue: 5, decimals: 2 };
  }
  if (/^ES(?:[FGHJKMNQUVXZ]\d{1,4}|[12]!)?$/.test(normalized)) {
    return { symbol: normalized, rawSymbol: original, assetClass: 'Futures', contractMultiplier: 50, pipSize: 1, tickSize: 0.25, tickValue: 12.5, decimals: 2 };
  }
  if (/^(?:BANKNIFTY|NIFTY)(?:\d{0,6}|FUT)?$/.test(normalized)) {
    const isBankNifty = normalized.startsWith('BANK');
    return { symbol: normalized, rawSymbol: original, assetClass: 'Futures', contractMultiplier: isBankNifty ? 15 : 25, pipSize: 1, tickSize: 0.05, tickValue: isBankNifty ? 0.75 : 1.25, decimals: 2 };
  }
  if (/^(?:US30|DJ30|WS30|NAS100|USTEC|US100|NDX100|SPX500|US500|SP500|GER40|GER30|DE40|DAX40|DAX|UK100|FTSE100|JP225|JPN225|NI225|FRA40|EU50|AUS200|HK50)(?:[FGHJKMNQUVXZ]\d{1,4})?$/.test(normalized)) {
    return {
      symbol: normalized,
      rawSymbol: original,
      assetClass: 'Futures',
      contractMultiplier: 1,
      pipSize: 1,
      tickSize: 0.01,
      tickValue: 0.01,
      decimals: 2,
    };
  }

  // Crypto pairs
  for (const base of CRYPTO_BASES) {
    if (
      normalized === base ||
      normalized === `${base}USD` ||
      normalized === `${base}USDT` ||
      normalized === `${base}USDC` ||
      normalized === `${base}EUR`
    ) {
      const lowPriced = base === 'XRP' || base === 'ADA' || base === 'DOGE' || base === 'SHIB' || base === 'MATIC' || base === 'SUI';
      const tickSize = lowPriced ? 0.0001 : base === 'BTC' ? 1 : 0.01;
      return {
        symbol: normalized,
        rawSymbol: original,
        assetClass: 'Crypto',
        contractMultiplier: 1,
        pipSize: lowPriced ? 0.001 : 1,
        tickSize,
        tickValue: tickSize,
        decimals: lowPriced ? 4 : 2,
      };
    }
  }

  // Forex 6-letter pairs (majors, crosses, JPY)
  if (/^[A-Z]{6}$/.test(normalized)) {
    const base = normalized.slice(0, 3);
    const quote = normalized.slice(3, 6);
    if (FX_CURRENCIES.has(base) && FX_CURRENCIES.has(quote)) {
      const isJpy = quote === 'JPY';
      return {
        symbol: normalized,
        rawSymbol: original,
        assetClass: 'Forex',
        contractMultiplier: 100000,
        pipSize: isJpy ? 0.01 : 0.0001,
        tickSize: isJpy ? 0.001 : 0.00001,
        tickValue: isJpy ? 0.65 : 1,
        decimals: isJpy ? 3 : 5,
      };
    }
  }

  // Stocks fallback
  return {
    symbol: normalized || 'UNKNOWN',
    rawSymbol: original,
    assetClass: 'Stocks',
    contractMultiplier: 1,
    pipSize: 0.01,
    tickSize: 0.01,
    tickValue: 0.01,
    decimals: 2,
  };
}

/**
 * Parses MT5 timestamps (`YYYY.MM.DD HH:MM:SS`, `YYYY.MM.DD HH:MM`, ISO strings, unix seconds/ms)
 * into ISO-8601 UTC strings, returning `null` if invalid or empty.
 */
export function parseMT5Timestamp(input) {
  if (input === null || input === undefined || input === '') return null;

  if (typeof input === 'number') {
    if (!Number.isFinite(input) || input <= 0) return null;
    const ms = input > 1e12 ? input : input * 1000;
    const dt = new Date(ms);
    return Number.isNaN(dt.getTime()) ? null : dt.toISOString();
  }

  const s = String(input).trim();
  if (!s) return null;

  // Numeric unix timestamp string
  if (/^\d{9,13}$/.test(s)) {
    const num = Number(s);
    const ms = num > 1e12 ? num : num * 1000;
    const dt = new Date(ms);
    return Number.isNaN(dt.getTime()) ? null : dt.toISOString();
  }

  // Validate calendar date round-trip and build ISO-8601 UTC string
  const buildValidatedIso = (yStr, mStr, dStr, hhStr = '00', mmStr = '00', ssStr = '00', fracStr = '', tz = 'Z') => {
    const y = Number.parseInt(yStr, 10);
    const m = Number.parseInt(mStr, 10);
    const d = Number.parseInt(dStr, 10);
    const hh = Number.parseInt(hhStr, 10);
    const mm = Number.parseInt(mmStr, 10);
    const ss = Number.parseInt(ssStr, 10);
    if (m < 1 || m > 12 || d < 1 || d > 31 || hh > 23 || mm > 59 || ss > 59) return null;

    const check = new Date(Date.UTC(y, m - 1, d, hh, mm, ss));
    if (
      check.getUTCFullYear() !== y ||
      check.getUTCMonth() !== m - 1 ||
      check.getUTCDate() !== d
    ) {
      return null;
    }

    const ms = fracStr ? Number.parseInt(fracStr.padEnd(3, '0').slice(0, 3), 10) : 0;
    const tzNorm = tz === 'Z' || tz === 'z'
      ? 'Z'
      : tz.includes(':')
        ? tz
        : `${tz.slice(0, 3)}:${tz.slice(3)}`;
    const pad2 = (n) => String(n).padStart(2, '0');
    const pad3 = (n) => String(n).padStart(3, '0');
    const iso = `${String(y).padStart(4, '0')}-${pad2(m)}-${pad2(d)}T${pad2(hh)}:${pad2(mm)}:${pad2(ss)}.${pad3(ms)}${tzNorm}`;
    const dt = new Date(iso);
    return Number.isNaN(dt.getTime()) ? null : dt.toISOString();
  };

  // MT5 format: YYYY.MM.DD HH:MM:SS (or / or - separators, 1-2 digit M/D/H, optional seconds & fractional ms)
  const ymd = s.match(/^(\d{4})[./-](\d{1,2})[./-](\d{1,2})(?:[T\s]+(\d{1,2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?)?\s*(Z|z|[+-]\d{2}:?\d{2})?$/);
  if (ymd) {
    const [, y, m, d, hh = '00', mm = '00', ss = '00', frac = '', tz = 'Z'] = ymd;
    return buildValidatedIso(y, m, d, hh, mm, ss, frac, tz);
  }

  // European DD.MM.YYYY HH:MM:SS (1-2 digit D/M/H, optional seconds & fractional ms)
  const dmy = s.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})(?:[\sT]+(\d{1,2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?)?\s*(Z|z|[+-]\d{2}:?\d{2})?$/);
  if (dmy) {
    const [, d, m, y, hh = '00', mm = '00', ss = '00', frac = '', tz = 'Z'] = dmy;
    return buildValidatedIso(y, m, d, hh, mm, ss, frac, tz);
  }

  // Interpret naive timestamps (without explicit Z/offset/GMT/UTC) consistently in UTC
  const hasExplicitTz = /(?:Z|z|[+-]\d{2}:?\d{2}|GMT|UTC)$/i.test(s);
  const fallback = new Date(hasExplicitTz ? s : `${s} UTC`);
  return Number.isNaN(fallback.getTime()) ? null : fallback.toISOString();
}

/**
 * Parses MT5 formatted numbers including space/NBSP thousands (`"10 450.25"`, `"-1\u00A0234.50"`),
 * Unicode minus signs, accounting parentheses, currency signs/ISO codes, scientific notation,
 * and unambiguous European decimal commas (with optional locale hint).
 */
export function parseMT5Number(input, locale) {
  if (typeof input === 'number') return Number.isFinite(input) ? input : 0;
  if (input === null || input === undefined) return 0;

  let s = String(input)
    .replace(/[\u00A0\u202F\u2009\s]/g, '')
    .replace(/[\u2212\u2013\u2014]/g, '-')
    .replace(/[$€£₹¥¢]/g, '')
    .trim();

  // Strip leading/trailing 3-letter ISO currency codes (e.g. "USD100.50", "100.50EUR", "(50.00)USD")
  s = s
    .replace(/^[A-Za-z]{3}(?=[+-]?[\d(])/, '')
    .replace(/(?<=\d)[A-Za-z]{3}$/, '')
    .replace(/(?<=\))[A-Za-z]{3}$/, '');

  if (!s || s === '-' || s === '+') return 0;

  let negative = false;
  if (s.startsWith('(') && s.endsWith(')')) {
    negative = true;
    s = s.slice(1, -1);
  }
  if (s.startsWith('-')) {
    negative = !negative;
    s = s.slice(1);
  } else if (s.startsWith('+')) {
    s = s.slice(1);
  }

  // Strip trailing ISO currency code inside accounting parens, e.g. "(100.50 USD)"
  s = s.replace(/[A-Za-z]{3}$/, '');
  if (!s) return 0;

  // Detach optional scientific notation exponent before decimal/thousands handling
  let expPart = '';
  const sciMatch = s.match(/([eE][+-]?\d+)$/);
  if (sciMatch) {
    expPart = sciMatch[1];
    s = s.slice(0, -expPart.length);
  }

  const hasComma = s.includes(',');
  const hasDot = s.includes('.');
  const isEuLocale = typeof locale === 'string' && /^(de|fr|es|it|nl|pt|ru|pl|sv|da|fi|no|tr|cs|hu)/i.test(locale);

  if (hasComma && hasDot) {
    if (s.lastIndexOf(',') > s.lastIndexOf('.')) {
      // European: 10.450,25
      s = s.replace(/\./g, '').replace(',', '.');
    } else {
      // US: 10,450.25
      s = s.replace(/,/g, '');
    }
  } else if (hasComma) {
    const commaCount = (s.match(/,/g) || []).length;
    if (commaCount > 1) {
      s = s.replace(/,/g, '');
    } else if (!isEuLocale && /^[1-9]\d{0,2},\d{3}$/.test(s)) {
      // e.g. 1,000 -> 1000
      s = s.replace(',', '');
    } else if (isEuLocale || /^0,\d+$/.test(s) || /,\d{1,2}$/.test(s) || /,\d{4,}$/.test(s) || /^\d{4,},\d+$/.test(s)) {
      s = s.replace(',', '.');
    } else {
      s = s.replace(',', '');
    }
  }

  // Strip stray non-numeric tail (e.g. "0.50 / 0.50" partial volume -> first number)
  const m = `${s}${expPart}`.match(/^\d*(?:\.\d+)?(?:[eE][+-]?\d+)?/);
  const val = m && m[0] ? Number.parseFloat(m[0]) : 0;
  if (!Number.isFinite(val)) return 0;
  return negative ? -val : val;
}

function decodeHtmlEntities(str) {
  return String(str || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(Number.parseInt(hex, 16)));
}

function stripTags(html) {
  return decodeHtmlEntities(String(html || '').replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

function normHeader(h) {
  return String(h || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function extractCells(trHtml) {
  const cells = [];
  const cellRe = /<(td|th)\b([^>]*)>([\s\S]*?)<\/\1>/gi;
  let match;
  while ((match = cellRe.exec(trHtml)) !== null) {
    const attrs = match[2] || '';
    const inner = match[3] || '';
    const isHidden = /\bclass\s*=\s*["'][^"']*\bhidden\b[^"']*["']/i.test(attrs);
    const colspanMatch = attrs.match(/\bcolspan\s*=\s*["']?(\d+)["']?/i);
    const rawColspan = colspanMatch ? Number.parseInt(colspanMatch[1], 10) : 1;
    const colspan = Number.isFinite(rawColspan) ? Math.min(100, Math.max(1, rawColspan)) : 1;
    cells.push({
      tag: match[1].toLowerCase(),
      text: stripTags(inner),
      hidden: isHidden,
      colspan,
    });
  }
  return cells;
}

function expandCells(cells) {
  return cells.flatMap((c) => [
    c.text,
    ...Array(Math.max(0, (c.colspan || 1) - 1)).fill(''),
  ]);
}

function parseAccountString(rawVal, account) {
  const s = String(rawVal || '').trim();
  const m = s.match(/^(\d{4,15})\s*(?:\(([^)]*)\)|-\s*(.*))?$/);
  if (m) {
    account.login = m[1];
    if (m[2]) {
      const parts = m[2].split(',').map((p) => p.trim()).filter(Boolean);
      for (const p of parts) {
        const levMatch = p.match(/^1\s*:\s*(\d+)$/);
        if (levMatch) account.leverage = Number.parseInt(levMatch[1], 10);
        else if (/^[A-Z]{3}$/.test(p)) account.currency = p;
        else if (/^(demo|real|contest)$/i.test(p)) account.tradeMode = p.toLowerCase();
        else if (!/^(hedge|netting)$/i.test(p) && !account.server) account.server = p;
      }
    } else if (m[3] && !account.name) {
      account.name = m[3].trim();
    }
  } else if (/^\d{4,15}$/.test(s)) {
    account.login = s;
  }
}

function mapRowByHeaders(headers, values) {
  const obj = {};
  for (let i = 0; i < headers.length; i += 1) {
    const key = headers[i];
    if (key) obj[key] = values[i] ?? '';
  }
  return obj;
}

function pickField(rowObj, aliases) {
  for (const a of aliases) {
    if (rowObj[a] !== undefined && rowObj[a] !== '') return rowObj[a];
  }
  const keys = Object.keys(rowObj);
  for (const a of aliases) {
    const escaped = a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(?:^| )${escaped}(?: |$)`);
    const hit = keys.find((k) => re.test(k));
    if (hit && rowObj[hit] !== undefined && rowObj[hit] !== '') return rowObj[hit];
  }
  return '';
}

function normalizeDirection(raw) {
  const s = String(raw || '').toLowerCase().trim();
  if (!s) return '';
  if (s.includes('in/out') || s === 'inout' || s === 'in_out') return 'inout';
  if (s.includes('out by') || s === 'out_by' || s === 'outby') return 'out_by';
  if (s === 'out' || s.includes('close')) return 'out';
  if (s === 'in' || s.includes('open')) return 'in';
  return s;
}

function normalizeDealType(raw) {
  const s = String(raw || '').toLowerCase().trim();
  if (s === 'buy' || s === 'long' || s.startsWith('buy')) return 'buy';
  if (s === 'sell' || s === 'short' || s.startsWith('sell')) return 'sell';
  if (s.includes('balance') || s.includes('deposit') || s.includes('withdraw')) return 'balance';
  if (s.includes('credit')) return 'credit';
  if (s.includes('bonus')) return 'bonus';
  if (s.includes('commission')) return 'commission';
  if (s.includes('charge') || s.includes('correction')) return s;
  return s;
}

/**
 * Pure regex/table-row parser for MetaTrader 5 HTML History Reports.
 * Zero DOMParser dependency — runs identically in Node and browser.
 */
export function parseMT5HTMLReport(htmlText) {
  const cleaned = String(htmlText || '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '');

  const account = {
    login: '',
    name: '',
    company: '',
    server: '',
    currency: 'USD',
    leverage: undefined,
    balance: undefined,
    equity: undefined,
    credit: undefined,
    margin: undefined,
    freeMargin: undefined,
    initialDeposit: undefined,
    tradeMode: 'real',
  };

  const positions = []; // open positions
  const closedPositions = []; // historical positions table rows
  const orders = [];
  const deals = [];

  let section = 'header';
  let activeHeaders = [];

  const trRe = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
  let trMatch;

  while ((trMatch = trRe.exec(cleaned)) !== null) {
    const rawCells = extractCells(trMatch[1]);
    if (rawCells.length === 0) continue;

    // Detect single-cell section header banners (e.g. "Positions", "Orders", "Deals", "Open Positions")
    const visibleCells = rawCells.filter((c) => !c.hidden);
    const nonEmptyVisible = visibleCells.filter((c) => c.text.length > 0);
    if (nonEmptyVisible.length === 1 && nonEmptyVisible[0].colspan >= 3) {
      const title = normHeader(nonEmptyVisible[0].text);
      if (title === 'positions' || title === 'closed positions') {
        section = 'positions';
        activeHeaders = [];
        continue;
      }
      if (title === 'open positions') {
        section = 'open_positions';
        activeHeaders = [];
        continue;
      }
      if (title === 'orders' || title === 'working orders') {
        section = 'orders';
        activeHeaders = [];
        continue;
      }
      if (title === 'deals') {
        section = 'deals';
        activeHeaders = [];
        continue;
      }
      if (title === 'results' || title === 'summary') {
        section = 'summary';
        activeHeaders = [];
        continue;
      }
    }

    // Detect header rows inside any section (<th> or known MT5 header labels)
    const headerCandidates = expandCells(visibleCells).map(normHeader);
    const isThRow = visibleCells.length >= 4 && visibleCells.every((c) => c.tag === 'th' || c.text === '');
    const looksLikeDealsHeader =
      headerCandidates.includes('deal') &&
      (headerCandidates.includes('direction') || headerCandidates.includes('entry')) &&
      headerCandidates.includes('volume');
    const looksLikePosHeader =
      headerCandidates.includes('position') && headerCandidates.includes('symbol') && headerCandidates.includes('volume');
    const looksLikeOrdersHeader =
      headerCandidates.includes('order') && headerCandidates.includes('symbol') && headerCandidates.includes('state');

    if (isThRow || looksLikeDealsHeader || looksLikePosHeader || looksLikeOrdersHeader) {
      if (looksLikeDealsHeader) section = 'deals';
      else if (looksLikeOrdersHeader) section = 'orders';
      else if (looksLikePosHeader && section !== 'open_positions') section = 'positions';
      activeHeaders = headerCandidates;
      continue;
    }

    // Parse key:value metadata in header / summary sections
    if (section === 'header' || section === 'summary') {
      for (let i = 0; i < visibleCells.length - 1; i += 1) {
        const label = normHeader(visibleCells[i].text);
        if (!label) continue;
        // Find next non-empty cell value
        let val = '';
        for (let j = i + 1; j < visibleCells.length; j += 1) {
          if (visibleCells[j].text.length > 0) {
            val = visibleCells[j].text;
            break;
          }
        }
        if (!val) continue;

        if (label === 'account' || label === 'login') parseAccountString(val, account);
        else if (label === 'name') account.name = val;
        else if (label === 'company' || label === 'broker') account.company = val;
        else if (label === 'server') account.server = val;
        else if (label === 'currency') account.currency = val.toUpperCase().slice(0, 3);
        else if (label === 'leverage') {
          const lm = val.match(/(\d+)\s*$/);
          if (lm) account.leverage = Number.parseInt(lm[1], 10);
        } else if (label === 'balance') account.balance = parseMT5Number(val);
        else if (label === 'equity') account.equity = parseMT5Number(val);
        else if (label === 'credit' || label === 'credit facility') account.credit = parseMT5Number(val);
        else if (label === 'margin') account.margin = parseMT5Number(val);
        else if (label === 'free margin') account.freeMargin = parseMT5Number(val);
        else if (label === 'initial deposit' || label === 'deposit') account.initialDeposit = parseMT5Number(val);
      }
      // Also parse single-line summary rows like "Name: John Doe" (exact match to avoid "Balance Drawdown Maximal")
      if (nonEmptyVisible.length >= 2) {
        const joinedLabel = normHeader(nonEmptyVisible[0].text);
        const val = nonEmptyVisible[1].text;
        if ((joinedLabel === 'account' || joinedLabel === 'login') && !account.login) parseAccountString(val, account);
        if ((joinedLabel === 'company' || joinedLabel === 'broker') && !account.company) account.company = val;
        if (joinedLabel === 'balance' && account.balance === undefined) account.balance = parseMT5Number(val);
        if (joinedLabel === 'equity' && account.equity === undefined) account.equity = parseMT5Number(val);
      }
      continue;
    }

    // Parse data rows (expand colspan so empty merged cells in balance/deposit rows don't shift columns)
    if (activeHeaders.length === 0) continue;
    const values = expandCells(visibleCells);
    if (values.length < 4) continue;

    // MT5 sometimes repeats closing Time / Price columns in Positions table ("Time", "Position", "Symbol", "Type", "Volume", "Price", "S / L", "T / P", "Time", "Price", "Commission", "Swap", "Profit")
    if (section === 'positions') {
      const timeIndices = [];
      const priceIndices = [];
      activeHeaders.forEach((h, idx) => {
        if (h === 'time') timeIndices.push(idx);
        if (h === 'price') priceIndices.push(idx);
      });
      const row = mapRowByHeaders(activeHeaders, values);
      const openTimeStr = timeIndices.length > 0 ? values[timeIndices[0]] : pickField(row, ['open time', 'time']);
      const closeTimeStr = timeIndices.length > 1 ? values[timeIndices[1]] : pickField(row, ['close time']);
      const openPriceStr = priceIndices.length > 0 ? values[priceIndices[0]] : pickField(row, ['open price', 'price']);
      const closePriceStr = priceIndices.length > 1 ? values[priceIndices[1]] : pickField(row, ['close price']);
      const posId = pickField(row, ['position', 'ticket']);
      const symbol = pickField(row, ['symbol']);
      const openIso = parseMT5Timestamp(openTimeStr);
      if (!posId || !symbol || !openIso) continue;

      const closeIso = parseMT5Timestamp(closeTimeStr);
      const hiddenComment = rawCells.find((c) => c.hidden && c.text)?.text || '';
      const entryObj = {
        positionId: String(posId).trim(),
        ticket: String(posId).trim(),
        symbol: symbol.trim(),
        type: normalizeDealType(pickField(row, ['type'])),
        volume: parseMT5Number(pickField(row, ['volume'])),
        openTime: openIso,
        openPrice: parseMT5Number(openPriceStr),
        sl: parseMT5Number(pickField(row, ['s l', 'sl', 'stop loss'])) || undefined,
        tp: parseMT5Number(pickField(row, ['t p', 'tp', 'take profit'])) || undefined,
        closeTime: closeIso || undefined,
        closePrice: closePriceStr ? parseMT5Number(closePriceStr) : undefined,
        commission: parseMT5Number(pickField(row, ['commission'])),
        fee: parseMT5Number(pickField(row, ['fee'])),
        swap: parseMT5Number(pickField(row, ['swap'])),
        profit: parseMT5Number(pickField(row, ['profit'])),
        comment: pickField(row, ['comment']) || hiddenComment,
      };
      if (closeIso) closedPositions.push(entryObj);
      else positions.push({ ...entryObj, marketPrice: entryObj.closePrice || entryObj.openPrice });
      continue;
    }

    if (section === 'open_positions') {
      const row = mapRowByHeaders(activeHeaders, values);
      const timeIndices = [];
      const priceIndices = [];
      activeHeaders.forEach((h, idx) => {
        if (h === 'time') timeIndices.push(idx);
        if (h === 'price') priceIndices.push(idx);
      });
      const posId = pickField(row, ['position', 'ticket']);
      const symbol = pickField(row, ['symbol']);
      const openTimeStr = timeIndices.length > 0 ? values[timeIndices[0]] : pickField(row, ['open time', 'time']);
      const openIso = parseMT5Timestamp(openTimeStr);
      if (!symbol || !openIso) continue;
      positions.push({
        positionId: String(posId || `${symbol}-${openIso}`).trim(),
        ticket: String(posId || '').trim(),
        symbol: symbol.trim(),
        type: normalizeDealType(pickField(row, ['type'])),
        volume: parseMT5Number(pickField(row, ['volume'])),
        openTime: openIso,
        openPrice: parseMT5Number(priceIndices.length > 0 ? values[priceIndices[0]] : pickField(row, ['open price', 'price'])),
        marketPrice: parseMT5Number(priceIndices.length > 1 ? values[priceIndices[1]] : pickField(row, ['market price', 'current price', 'price'])),
        sl: parseMT5Number(pickField(row, ['s l', 'sl', 'stop loss'])) || undefined,
        tp: parseMT5Number(pickField(row, ['t p', 'tp', 'take profit'])) || undefined,
        swap: parseMT5Number(pickField(row, ['swap'])),
        profit: parseMT5Number(pickField(row, ['profit'])),
        commission: parseMT5Number(pickField(row, ['commission'])),
        comment: pickField(row, ['comment']),
      });
      continue;
    }

    if (section === 'orders') {
      const row = mapRowByHeaders(activeHeaders, values);
      const orderId = pickField(row, ['order', 'ticket']);
      if (!orderId || !/^\d+$/.test(String(orderId).trim())) continue;
      orders.push({
        orderId: String(orderId).trim(),
        openTime: parseMT5Timestamp(pickField(row, ['open time', 'time'])),
        symbol: pickField(row, ['symbol']).trim(),
        type: normalizeDealType(pickField(row, ['type'])),
        volume: parseMT5Number(pickField(row, ['volume'])),
        price: parseMT5Number(pickField(row, ['price'])),
        sl: parseMT5Number(pickField(row, ['s l', 'sl', 'stop loss'])) || undefined,
        tp: parseMT5Number(pickField(row, ['t p', 'tp', 'take profit'])) || undefined,
        timeDone: parseMT5Timestamp(pickField(row, ['time done', 'done'])),
        state: pickField(row, ['state']),
        comment: pickField(row, ['comment']),
      });
      continue;
    }

    if (section === 'deals') {
      const row = mapRowByHeaders(activeHeaders, values);
      const dealId = pickField(row, ['deal', 'ticket']);
      const timeIso = parseMT5Timestamp(pickField(row, ['time']));
      const type = normalizeDealType(pickField(row, ['type']));
      if (!dealId || !timeIso || !type) continue;
      // Ignore summary total rows that don't have numeric deal ticket
      if (!/^\d+$/.test(String(dealId).trim())) continue;

      const rawOrder = String(pickField(row, ['order'])).trim();
      const rawPosId = String(pickField(row, ['position', 'position id'])).trim();
      const balanceVal = pickField(row, ['balance']);
      deals.push({
        deal: String(dealId).trim(),
        ticket: String(dealId).trim(),
        order: rawOrder && rawOrder !== '0' ? rawOrder : undefined,
        positionId: rawPosId && rawPosId !== '0' ? rawPosId : undefined,
        time: timeIso,
        symbol: pickField(row, ['symbol']).trim(),
        type,
        direction: normalizeDirection(pickField(row, ['direction', 'entry'])),
        volume: parseMT5Number(pickField(row, ['volume'])),
        price: parseMT5Number(pickField(row, ['price'])),
        commission: parseMT5Number(pickField(row, ['commission'])),
        fee: parseMT5Number(pickField(row, ['fee'])),
        swap: parseMT5Number(pickField(row, ['swap'])),
        profit: parseMT5Number(pickField(row, ['profit'])),
        balance: balanceVal !== '' && balanceVal !== null && balanceVal !== undefined ? parseMT5Number(balanceVal) : undefined,
        sl: parseMT5Number(pickField(row, ['s l', 'sl', 'stop loss'])) || undefined,
        tp: parseMT5Number(pickField(row, ['t p', 'tp', 'take profit'])) || undefined,
        comment: pickField(row, ['comment']),
      });
    }
  }

  return {
    source: 'html',
    account,
    positions,
    closedPositions,
    orders,
    deals,
  };
}

function splitDelimitedLine(line, delimiter) {
  const fields = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    const next = line[i + 1];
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
    } else if (ch === delimiter) {
      fields.push(field.trim());
      field = '';
    } else {
      field += ch;
    }
  }
  fields.push(field.trim());
  return fields;
}

/**
 * Parses MT5 CSV / TSV exports (auto-detecting tab, semicolon, or comma delimiters).
 * Handles both Deals and Positions export schemas.
 */
export function parseMT5CSV(text) {
  const clean = decodeBufferToText(text);
  const rawLines = clean
    .split(/\r\n|\r|\n/)
    .map((l) => l.trimEnd())
    .filter((l) => l.trim().length > 0);

  const account = { currency: 'USD', tradeMode: 'real' };
  const dataLines = [];
  for (const line of rawLines) {
    if (line.trim().startsWith('#')) {
      const m = line.match(/^#\s*([^:]+):\s*(.*)$/);
      if (m) {
        const k = normHeader(m[1]);
        const v = m[2].trim();
        if (k === 'login' || k === 'account') parseAccountString(v, account);
        else if (k === 'broker' || k === 'company') account.company = v;
        else if (k === 'server') account.server = v;
        else if (k === 'currency') account.currency = v.toUpperCase().slice(0, 3);
        else if (k === 'balance') account.balance = parseMT5Number(v);
        else if (k === 'equity') account.equity = parseMT5Number(v);
      }
      continue;
    }
    dataLines.push(line);
  }

  if (dataLines.length < 2) {
    return { source: 'csv', account, positions: [], closedPositions: [], orders: [], deals: [] };
  }

  // Pick delimiter with highest count in header line
  const firstLine = dataLines[0];
  const counts = [
    ['\t', (firstLine.match(/\t/g) || []).length],
    [';', (firstLine.match(/;/g) || []).length],
    [',', (firstLine.match(/,/g) || []).length],
  ].sort((a, b) => b[1] - a[1]);
  const delimiter = counts[0][1] > 0 ? counts[0][0] : ',';

  const headers = splitDelimitedLine(firstLine, delimiter).map(normHeader);
  const hasPosTimeHeaders = headers.includes('open time') || headers.includes('close time');
  const isDeals = headers.includes('deal') || ((headers.includes('direction') || headers.includes('entry')) && !hasPosTimeHeaders);
  const deals = [];
  const closedPositions = [];
  const positions = [];

  for (let i = 1; i < dataLines.length; i += 1) {
    const vals = splitDelimitedLine(dataLines[i], delimiter);
    if (vals.length < 3) continue;

    if (isDeals) {
      const row = mapRowByHeaders(headers, vals);
      const timeIso = parseMT5Timestamp(pickField(row, ['time', 'date']));
      const type = normalizeDealType(pickField(row, ['type', 'action', 'side']));
      if (!timeIso || !type) continue;
      const dealId = String(pickField(row, ['deal', 'ticket', 'id']) || i).trim();
      const rawOrder = String(pickField(row, ['order'])).trim();
      const rawPosId = String(pickField(row, ['position', 'position id'])).trim();
      const balStr = pickField(row, ['balance']);
      deals.push({
        deal: dealId,
        ticket: dealId,
        order: rawOrder && rawOrder !== '0' ? rawOrder : undefined,
        positionId: rawPosId && rawPosId !== '0' ? rawPosId : undefined,
        time: timeIso,
        symbol: pickField(row, ['symbol', 'instrument']).trim(),
        type,
        direction: normalizeDirection(pickField(row, ['direction', 'entry'])),
        volume: parseMT5Number(pickField(row, ['volume', 'lots', 'size', 'qty'])),
        price: parseMT5Number(pickField(row, ['price'])),
        commission: parseMT5Number(pickField(row, ['commission', 'comm'])),
        fee: parseMT5Number(pickField(row, ['fee', 'fees'])),
        swap: parseMT5Number(pickField(row, ['swap'])),
        profit: parseMT5Number(pickField(row, ['profit', 'pnl'])),
        balance: balStr !== '' && balStr !== null && balStr !== undefined ? parseMT5Number(balStr) : undefined,
        sl: parseMT5Number(pickField(row, ['s l', 'sl', 'stop loss'])) || undefined,
        tp: parseMT5Number(pickField(row, ['t p', 'tp', 'take profit'])) || undefined,
        comment: pickField(row, ['comment']),
      });
    } else {
      const timeIdx = [];
      const priceIdx = [];
      headers.forEach((h, idx) => {
        if (h === 'time' || h === 'open time' || h === 'close time') timeIdx.push({ h, idx });
        if (h === 'price' || h === 'open price' || h === 'close price') priceIdx.push({ h, idx });
      });
      const row = mapRowByHeaders(headers, vals);
      const openTimeStr = pickField(row, ['open time']) || (timeIdx[0] ? vals[timeIdx[0].idx] : '');
      const closeTimeStr = pickField(row, ['close time']) || (timeIdx[1] ? vals[timeIdx[1].idx] : '');
      const openPriceStr = pickField(row, ['open price']) || (priceIdx[0] ? vals[priceIdx[0].idx] : '');
      const closePriceStr = pickField(row, ['close price']) || (priceIdx[1] ? vals[priceIdx[1].idx] : '');
      const openIso = parseMT5Timestamp(openTimeStr);
      const symbol = pickField(row, ['symbol', 'instrument']).trim();
      if (!openIso || !symbol) continue;

      const closeIso = parseMT5Timestamp(closeTimeStr);
      const posId = String(pickField(row, ['position', 'position id', 'ticket', 'id']) || `${symbol}-${i}`).trim();
      const rec = {
        positionId: posId,
        ticket: posId,
        symbol,
        type: normalizeDealType(pickField(row, ['type', 'side', 'direction'])),
        volume: parseMT5Number(pickField(row, ['volume', 'lots', 'size', 'qty'])),
        openTime: openIso,
        openPrice: parseMT5Number(openPriceStr),
        closeTime: closeIso || undefined,
        closePrice: closePriceStr ? parseMT5Number(closePriceStr) : undefined,
        sl: parseMT5Number(pickField(row, ['s l', 'sl', 'stop loss'])) || undefined,
        tp: parseMT5Number(pickField(row, ['t p', 'tp', 'take profit'])) || undefined,
        commission: parseMT5Number(pickField(row, ['commission', 'comm'])),
        fee: parseMT5Number(pickField(row, ['fee', 'fees'])),
        swap: parseMT5Number(pickField(row, ['swap'])),
        profit: parseMT5Number(pickField(row, ['profit', 'pnl'])),
        comment: pickField(row, ['comment']),
      };
      if (closeIso) closedPositions.push(rec);
      else positions.push({ ...rec, marketPrice: rec.closePrice || rec.openPrice });
    }
  }

  return { source: 'csv', account, positions, closedPositions, orders: [], deals };
}

const nySessionFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  hour: 'numeric',
  minute: 'numeric',
  hour12: false,
});

function getMarketSessionFromIso(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'NY Open';
  const parts = nySessionFormatter.formatToParts(d);
  const hourRaw = Number.parseInt(parts.find((p) => p.type === 'hour')?.value ?? '0', 10);
  const minute = Number.parseInt(parts.find((p) => p.type === 'minute')?.value ?? '0', 10);
  const hour = hourRaw === 24 ? 0 : hourRaw;
  const etTotalMin = hour * 60 + minute;
  if (etTotalMin >= 18 * 60 || etTotalMin < 3 * 60) return 'Asian';
  if (etTotalMin >= 3 * 60 && etTotalMin < 9 * 60 + 30) return 'London';
  if (etTotalMin >= 9 * 60 + 30 && etTotalMin < 11 * 60 + 30) return 'NY Open';
  if (etTotalMin >= 11 * 60 + 30 && etTotalMin < 14 * 60 + 30) return 'NY Midday';
  if (etTotalMin >= 14 * 60 + 30 && etTotalMin < 16 * 60) return 'NY Close';
  return 'After Hours';
}

function isNonTradeDeal(deal) {
  const t = normalizeDealType(deal.type);
  if (t === 'buy' || t === 'sell') return false;
  return true;
}

function normalizeDealItem(raw, idx) {
  const timeIso = parseMT5Timestamp(raw.time ?? raw.timestamp);
  if (!timeIso) return null;
  const dealId = String(raw.deal ?? raw.ticket ?? raw.id ?? `d-${idx}`).trim();
  const rawOrder = raw.order ?? raw.orderId;
  const orderStr = rawOrder !== undefined && rawOrder !== null ? String(rawOrder).trim() : '';
  const orderId = orderStr !== '' && orderStr !== '0' ? orderStr : undefined;
  const rawPosId = raw.positionId ?? raw.position ?? raw.position_id;
  const posIdStr = rawPosId !== undefined && rawPosId !== null ? String(rawPosId).trim() : '';
  const positionId = posIdStr !== '' && posIdStr !== '0' ? posIdStr : undefined;
  return {
    deal: dealId,
    ticket: dealId,
    order: orderId,
    positionId,
    time: timeIso,
    symbol: String(raw.symbol || '').trim(),
    type: normalizeDealType(raw.type),
    direction: normalizeDirection(raw.direction ?? raw.entry),
    volume: Math.abs(parseMT5Number(raw.volume ?? raw.lots)),
    price: parseMT5Number(raw.price),
    commission: parseMT5Number(raw.commission),
    fee: parseMT5Number(raw.fee),
    swap: parseMT5Number(raw.swap),
    profit: parseMT5Number(raw.profit),
    balance: raw.balance !== undefined && raw.balance !== null && raw.balance !== '' ? parseMT5Number(raw.balance) : undefined,
    sl: raw.sl !== undefined && raw.sl !== null && raw.sl !== '' && parseMT5Number(raw.sl) > 0 ? parseMT5Number(raw.sl) : undefined,
    tp: raw.tp !== undefined && raw.tp !== null && raw.tp !== '' && parseMT5Number(raw.tp) > 0 ? parseMT5Number(raw.tp) : undefined,
    magic: raw.magic !== undefined ? Number(raw.magic) || 0 : undefined,
    comment: String(raw.comment || '').trim(),
  };
}

function buildTradeFromAgg(agg, accountId, accountLogin, breakevenThreshold, tradeModeFlags = {}) {
  const isDemo = Boolean(tradeModeFlags.isDemo);
  const isReal = tradeModeFlags.isReal !== undefined ? Boolean(tradeModeFlags.isReal) : !isDemo;
  const meta = detectMT5SymbolMeta(agg.symbol);
  const side = agg.side === 'Short' ? 'Short' : 'Long';
  const dir = side === 'Long' ? 1 : -1;
  const isOpen = !agg.closeTime;

  const qty = Math.max(0.0001, roundTo(agg.quantity, 4));
  const avgEntry = roundTo(agg.avgEntry, meta.decimals);
  const avgExit = isOpen ? undefined : roundTo(agg.avgExit, meta.decimals);
  const marketPrice = isOpen ? roundTo(agg.marketPrice || avgEntry, meta.decimals) : undefined;
  const refExit = isOpen ? marketPrice : avgExit;

  // Commissions & fees are stored as positive costs subtracted from grossPnl (negative for rebates)
  const commissions = round2(agg.commissions);
  const fees = round2(agg.fees);
  const swap = round2(agg.swap);

  // MT5 broker-settled profit is authoritative when non-zero or explicitly closed
  const hasBrokerProfit = agg.hasBrokerProfit;
  const rawPriceDiff = (refExit - avgEntry) * dir;
  const computedGross = rawPriceDiff * qty * meta.contractMultiplier;
  const grossPnl = round2(hasBrokerProfit ? agg.grossPnl : computedGross);
  const netPnl = round2(grossPnl - commissions - fees + swap);

  const stopLoss = agg.sl && agg.sl > 0 ? roundTo(agg.sl, meta.decimals) : undefined;
  const takeProfit = agg.tp && agg.tp > 0 ? roundTo(agg.tp, meta.decimals) : undefined;

  // Initial risk: derive from SL when available (handle non-USD FX quote scaling safely)
  let initialRisk = 0;
  if (stopLoss !== undefined) {
    const slDist = Math.abs(avgEntry - stopLoss);
    if (meta.assetClass === 'Forex' && !meta.symbol.endsWith('USD')) {
      if (Math.abs(rawPriceDiff) > 0 && Math.abs(grossPnl) > 0) {
        // Derive empirical pip value in account currency directly from broker-settled profit!
        const impliedPerPrice = Math.abs(grossPnl / rawPriceDiff);
        initialRisk = slDist * impliedPerPrice;
      } else if (meta.symbol.startsWith('USD') && avgEntry > 0) {
        // Approximate USD risk for USDxxx pairs (e.g. USDJPY, USDCHF, USDCAD) when grossPnl is 0
        initialRisk = (slDist * qty * meta.contractMultiplier) / avgEntry;
      } else {
        initialRisk = slDist * qty * meta.contractMultiplier;
      }
    } else {
      initialRisk = slDist * qty * meta.contractMultiplier;
    }
  }
  const riskFloor = stopLoss !== undefined ? 0.01 : 1;
  if (!Number.isFinite(initialRisk) || initialRisk < riskFloor) {
    initialRisk = Math.max(25, Math.abs(netPnl) * 0.6 || avgEntry * qty * 0.01);
  }
  initialRisk = round2(initialRisk);

  const plannedR = takeProfit !== undefined && stopLoss !== undefined && Math.abs(avgEntry - stopLoss) > 0
    ? round2(Math.abs(takeProfit - avgEntry) / Math.abs(avgEntry - stopLoss))
    : 2;
  const realizedR = initialRisk > 0 ? round2(netPnl / initialRisk) : 0;

  const notional = Math.max(100, avgEntry * qty * meta.contractMultiplier);
  const roiPct = round2((netPnl / notional) * 100);

  const points = roundTo(rawPriceDiff, meta.decimals);
  const ticks = Math.round(rawPriceDiff / meta.tickSize);
  const pips = roundTo(rawPriceDiff / meta.pipSize, 1);

  // Conservative synthetic MAE/MFE envelope since MT5 reports lack tick-level intra-trade path
  const mae = round2(Math.min(0, netPnl) - Math.max(0, initialRisk * 0.12));
  const mfe = round2(Math.max(0, netPnl) + Math.max(0, initialRisk * 0.18));
  const maePct = round2((mae / notional) * 100);
  const mfePct = round2((mfe / notional) * 100);
  let perPriceValue;
  if (Math.abs(rawPriceDiff) > 0 && Math.abs(grossPnl) > 0) {
    perPriceValue = Math.abs(grossPnl / rawPriceDiff);
  } else if (meta.assetClass === 'Forex' && meta.symbol.startsWith('USD') && !meta.symbol.endsWith('USD') && avgEntry > 0) {
    perPriceValue = (qty * meta.contractMultiplier) / avgEntry;
  } else {
    perPriceValue = Math.max(1e-6, qty * meta.contractMultiplier);
  }
  const bestExitPrice = roundTo(
    avgEntry + dir * (mfe / Math.max(1e-6, perPriceValue)),
    meta.decimals,
  );
  const bestExitPnl = round2(Math.max(netPnl, mfe - commissions - fees + swap));
  const span = mfe - mae;
  const zellaScale = span > 0 ? Math.max(0, Math.min(100, Math.round(((netPnl - mae) / span) * 100))) : 50;

  let status = 'Open';
  if (!isOpen) {
    if (netPnl > breakevenThreshold) status = 'Win';
    else if (netPnl < -breakevenThreshold) status = 'Loss';
    else status = 'Breakeven';
  }

  const openMs = new Date(agg.openTime).getTime();
  const closeMs = agg.closeTime ? new Date(agg.closeTime).getTime() : Date.now();
  const durationMinutes = Math.max(1, Math.round(Math.max(60000, closeMs - openMs) / 60000));

  const posIdStr = String(agg.positionId);
  const id = `mt5-${accountLogin || accountId}-${posIdStr}`.replace(/[^a-zA-Z0-9_-]/g, '_');

  return {
    id,
    accountId,
    symbol: meta.symbol,
    assetClass: meta.assetClass,
    side,
    status,
    openTime: agg.openTime,
    closeTime: agg.closeTime || undefined,
    durationMinutes,
    entryPrice: avgEntry,
    exitPrice: isOpen ? undefined : avgExit,
    avgEntry,
    avgExit,
    marketPrice,
    quantity: qty,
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
    executions: agg.executions,
    mistakes: [],
    tags: ['MT5 Live', meta.assetClass],
    customTags: {},
    rating: 3,
    emotion: 'Focused',
    notes: agg.comment || '',
    attachments: [],
    reviewed: false,
    isBacktest: false,
    contractMultiplier: meta.contractMultiplier,
    tickSize: meta.tickSize,
    tickValue: meta.tickValue,
    pipSize: meta.pipSize,
    session: getMarketSessionFromIso(agg.openTime),
    mt5PositionId: posIdStr,
    mt5Ticket: String(agg.ticket || posIdStr),
    mt5OrderId: agg.orderId ? String(agg.orderId) : undefined,
    mt5AccountLogin: accountLogin ? String(accountLogin) : undefined,
    mt5Magic: agg.magic,
    isReal,
    isDemo,
  };
}

function finalizeLeg(leg, positionId, ordersById, posSlTpByPosId) {
  const inVol = leg.inExecs.reduce((s, e) => s + e.quantity, 0);
  const outVol = leg.outExecs.reduce((s, e) => s + e.quantity, 0);
  const qty = Math.max(inVol, outVol, leg.quantity || 0);
  if (qty <= 0) return null;

  const orderFallback = leg.orderId ? ordersById.get(leg.orderId) : undefined;
  const posFallback = posSlTpByPosId.get(positionId);
  const avgEntry = inVol > 0
    ? leg.inExecs.reduce((s, e) => s + e.price * e.quantity, 0) / inVol
    : leg.avgEntry || posFallback?.openPrice || 0;
  const avgExit = outVol > 0
    ? leg.outExecs.reduce((s, e) => s + e.price * e.quantity, 0) / outVol
    : leg.avgExit || avgEntry;

  const sl = leg.sl || posFallback?.sl || orderFallback?.sl;
  const tp = leg.tp || posFallback?.tp || orderFallback?.tp;

  const isClosed = outVol > 0 && outVol >= inVol - 1e-6;
  const remainingQty = isClosed ? 0 : Math.max(0, roundTo(inVol - outVol, 4));
  const executions = [...leg.inExecs, ...leg.outExecs].sort(
    (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime(),
  );

  return {
    positionId,
    ticket: leg.ticket || positionId,
    orderId: leg.orderId,
    symbol: leg.symbol,
    side: leg.side,
    quantity: qty,
    remainingQty,
    avgEntry,
    avgExit: isClosed ? avgExit : undefined,
    openTime: leg.openTime,
    closeTime: isClosed ? leg.closeTime : undefined,
    commissions: leg.commissions,
    fees: leg.fees,
    swap: leg.swap,
    grossPnl: leg.grossPnl,
    hasBrokerProfit: leg.hasBrokerProfit,
    sl,
    tp,
    magic: leg.magic,
    comment: leg.comment,
    inExecs: leg.inExecs,
    outExecs: leg.outExecs,
    executions,
  };
}

function makeFreshLeg(deal, side, volume, posId) {
  return {
    positionId: posId,
    ticket: deal.deal,
    orderId: deal.order,
    symbol: deal.symbol,
    side,
    openTime: deal.time,
    closeTime: undefined,
    commissions: 0,
    fees: 0,
    swap: 0,
    grossPnl: 0,
    hasBrokerProfit: false,
    sl: deal.sl,
    tp: deal.tp,
    magic: deal.magic,
    comment: deal.comment || '',
    inExecs: [],
    outExecs: [],
  };
}

function mergePreservedAnnotations(existing, incoming) {
  return {
    ...incoming,
    id: existing.id,
    playbookId: existing.playbookId ?? incoming.playbookId,
    setup: existing.setup ?? incoming.setup,
    mistakes: existing.mistakes?.length ? existing.mistakes : incoming.mistakes,
    tags: existing.tags?.length ? existing.tags : incoming.tags,
    customTags: existing.customTags && Object.keys(existing.customTags).length ? existing.customTags : incoming.customTags,
    rating: existing.rating ?? incoming.rating,
    emotion: existing.emotion ?? incoming.emotion,
    notes: existing.notes || incoming.notes,
    attachments: existing.attachments?.length ? existing.attachments : incoming.attachments,
    reviewed: existing.reviewed ?? incoming.reviewed,
  };
}

function tradeHasMaterialChange(existing, incoming) {
  if (existing.status !== incoming.status) return true;
  if (Math.abs((existing.netPnl || 0) - (incoming.netPnl || 0)) > 0.01) return true;
  if (Math.abs((existing.grossPnl || 0) - (incoming.grossPnl || 0)) > 0.01) return true;
  if (Math.abs((existing.quantity || 0) - (incoming.quantity || 0)) > 0.0001) return true;
  if (Math.abs((existing.swap || 0) - (incoming.swap || 0)) > 0.01) return true;
  if (Math.abs((existing.commissions || 0) - (incoming.commissions || 0)) > 0.01) return true;
  if (Math.abs((existing.fees || 0) - (incoming.fees || 0)) > 0.01) return true;
  if (Math.abs((existing.entryPrice || 0) - (incoming.entryPrice || 0)) > 1e-6) return true;
  if (Math.abs((existing.exitPrice || 0) - (incoming.exitPrice || 0)) > 1e-6) return true;
  if ((existing.closeTime || '') !== (incoming.closeTime || '')) return true;
  if ((existing.stopLoss || 0) !== (incoming.stopLoss || 0)) return true;
  if ((existing.takeProfit || 0) !== (incoming.takeProfit || 0)) return true;
  if ((existing.executions?.length || 0) !== (incoming.executions?.length || 0)) return true;
  if (incoming.status === 'Open' && Math.abs((existing.marketPrice || 0) - (incoming.marketPrice || 0)) > 1e-6) return true;
  return false;
}

const DIRECTION_RANK = {
  in: 0,
  inout: 1,
  out: 2,
  out_by: 3,
};

function compareMT5Deals(a, b) {
  const ta = new Date(a.time).getTime();
  const tb = new Date(b.time).getTime();
  if (ta !== tb) return ta - tb;

  const ra = DIRECTION_RANK[a.direction] ?? 4;
  const rb = DIRECTION_RANK[b.direction] ?? 4;
  if (ra !== rb) return ra - rb;

  const da = String(a.deal ?? a.ticket ?? '');
  const db = String(b.deal ?? b.ticket ?? '');
  if (/^\d+$/.test(da) && /^\d+$/.test(db)) {
    const na = BigInt(da);
    const nb = BigInt(db);
    if (na !== nb) return na < nb ? -1 : 1;
  }
  return da.localeCompare(db);
}

/**
 * Groups MT5 deals (`in`, `out`, `inout`, `out_by`), closedPositions, and open positions
 * into mathematically exact TradeZella `Trade` objects, ignoring deposits/withdrawals,
 * and deduplicating idempotently against `existingTrades`.
 */
export function groupMT5DealsToTrades(payload, existingTrades = [], accountId = 'acc-mt5', options = {}) {
  const breakevenThreshold = options.breakevenThreshold ?? 1;
  const account = payload?.account || {};
  const accountLogin = String(account.login || options.accountLogin || '').trim();
  const tradeModeLower = String(account.tradeMode || '').toLowerCase().trim();
  const isDemo = tradeModeLower === 'demo';
  const isReal = !isDemo;
  const rawDeals = Array.isArray(payload?.deals) ? payload.deals : [];
  const rawOrders = Array.isArray(payload?.orders) ? payload.orders : [];
  const rawClosedPos = Array.isArray(payload?.closedPositions) ? payload.closedPositions : [];
  const rawOpenPos = Array.isArray(payload?.positions) ? payload.positions : [];

  // Index order SL/TP fallbacks
  const ordersById = new Map();
  for (const o of rawOrders) {
    const id = String(o.orderId ?? o.order ?? o.ticket ?? '').trim();
    if (!id || id === '0') continue;
    ordersById.set(id, {
      sl: parseMT5Number(o.sl) || undefined,
      tp: parseMT5Number(o.tp) || undefined,
    });
  }

  // Index position SL/TP (and optional openTime/openPrice) fallbacks from closedPositions and open positions
  const posSlTpByPosId = new Map();
  for (const p of [...rawClosedPos, ...rawOpenPos]) {
    const pid = String(p.positionId ?? p.ticket ?? p.position ?? '').trim();
    if (!pid || pid === '0') continue;
    const prev = posSlTpByPosId.get(pid) || {};
    const slVal = parseMT5Number(p.sl) || undefined;
    const tpVal = parseMT5Number(p.tp) || undefined;
    const openPriceVal = parseMT5Number(p.openPrice ?? p.priceOpen) || undefined;
    const openTimeVal = parseMT5Timestamp(p.openTime ?? p.time) || undefined;
    if (slVal || tpVal || openPriceVal || openTimeVal) {
      posSlTpByPosId.set(pid, {
        sl: slVal || prev.sl,
        tp: tpVal || prev.tp,
        openPrice: openPriceVal || prev.openPrice,
        openTime: openTimeVal || prev.openTime,
      });
    }
  }

  // Separate balance/deposit/withdrawal/standalone fee deals from trade deals
  const normalizedDeals = rawDeals
    .map((d, i) => normalizeDealItem(d, i))
    .filter(Boolean)
    .sort(compareMT5Deals);

  let deposits = 0;
  let withdrawals = 0;
  let standaloneCommissions = 0;
  let standaloneFees = 0;
  const tradeDeals = [];

  for (const d of normalizedDeals) {
    if (isNonTradeDeal(d)) {
      if (d.type === 'balance') {
        if (d.profit >= 0) deposits += d.profit;
        else withdrawals += Math.abs(d.profit);
      } else if (d.type === 'commission') {
        standaloneCommissions += -(d.profit || d.commission || 0);
      } else if (d.type === 'fee' || d.type === 'charge') {
        standaloneFees += -(d.profit || d.fee || d.commission || 0);
      } else {
        if (d.commission) standaloneCommissions += -d.commission;
        if (d.fee) standaloneFees += -d.fee;
      }
      continue;
    }
    if (!d.symbol) continue;
    tradeDeals.push(d);
  }

  deposits = round2(deposits);
  withdrawals = round2(withdrawals);

  const aggregates = [];
  const closedPosIds = new Set();
  const activeReversedKeyByBasePosId = new Map();

  // Prefer Deals grouping when deals have real `direction` or `positionId`
  const dealsHavePosIds = tradeDeals.some((d) => Boolean(d.positionId));
  if (tradeDeals.length > 0 && (dealsHavePosIds || rawClosedPos.length === 0)) {
    const byPosKey = new Map();
    const openFifoBySymbol = new Map();

    const pushDeal = (key, dealObj) => {
      const list = byPosKey.get(key) || [];
      list.push(dealObj);
      byPosKey.set(key, list);
    };

    for (const d of tradeDeals) {
      if (d.positionId) {
        pushDeal(d.positionId, d);
        continue;
      }

      // FIFO fallback when older MT5 HTML reports omit Position column in Deals
      const dealSide = d.type === 'sell' ? 'Short' : 'Long';
      const q = openFifoBySymbol.get(d.symbol) || [];

      let effectiveDir = d.direction;
      if (!effectiveDir) {
        if (q.length === 0) effectiveDir = 'in';
        else if (q[0].side === dealSide) effectiveDir = 'in';
        else effectiveDir = 'out';
      }

      const isExit = effectiveDir === 'out' || effectiveDir === 'out_by' || effectiveDir === 'inout';
      if (!isExit) {
        const key = `${d.symbol}-${d.deal}`;
        q.push({ key, remaining: roundTo(d.volume, 4), side: dealSide });
        openFifoBySymbol.set(d.symbol, q);
        pushDeal(key, { ...d, direction: effectiveDir });
        continue;
      }

      if (q.length === 0) {
        // Orphan closing deal with no open FIFO lot: do NOT push into open queue
        pushDeal(`${d.symbol}-${d.deal}`, { ...d, direction: effectiveDir });
        continue;
      }

      const totalDealVol = d.volume;
      let volLeft = roundTo(totalDealVol, 4);
      const closingSlices = [];

      while (volLeft > 1e-6 && q.length > 0) {
        // Prefer oldest lot on the opposite side; fall back to head of queue
        let matchIdx = q.findIndex((entry) => entry.side !== dealSide);
        if (matchIdx < 0) matchIdx = 0;
        const head = q[matchIdx];
        const takeVol = roundTo(Math.min(head.remaining, volLeft), 4);
        closingSlices.push({ key: head.key, vol: takeVol });
        head.remaining = roundTo(head.remaining - takeVol, 4);
        volLeft = roundTo(volLeft - takeVol, 4);
        if (head.remaining <= 1e-6) {
          q.splice(matchIdx, 1);
        }
      }
      openFifoBySymbol.set(d.symbol, q);

      const totalCloseVol = closingSlices.reduce((s, sl) => s + sl.vol, 0);
      const hasReversalOpen = effectiveDir === 'inout' && volLeft > 1e-6;
      const totalSlices = closingSlices.length + (hasReversalOpen ? 1 : 0);

      if (totalSlices === 1 && !hasReversalOpen && closingSlices.length === 1) {
        pushDeal(closingSlices[0].key, { ...d, direction: effectiveDir === 'inout' ? 'out' : effectiveDir });
      } else {
        let allocProfit = 0;
        let allocSwap = 0;
        let allocComm = 0;
        let allocFee = 0;

        for (let sIdx = 0; sIdx < closingSlices.length; sIdx += 1) {
          const sl = closingSlices[sIdx];
          const isLastClose = sIdx === closingSlices.length - 1;
          const isLastTotal = isLastClose && !hasReversalOpen;
          const closeRatio = totalCloseVol > 0 ? sl.vol / totalCloseVol : 1;
          const commRatio = totalDealVol > 0 ? sl.vol / totalDealVol : closeRatio;

          const sliceProfit = isLastClose ? d.profit - allocProfit : d.profit * closeRatio;
          const sliceSwap = isLastClose ? d.swap - allocSwap : d.swap * closeRatio;
          const sliceComm = isLastTotal ? d.commission - allocComm : d.commission * commRatio;
          const sliceFee = isLastTotal ? d.fee - allocFee : d.fee * commRatio;

          allocProfit += sliceProfit;
          allocSwap += sliceSwap;
          allocComm += sliceComm;
          allocFee += sliceFee;

          pushDeal(sl.key, {
            ...d,
            deal: sIdx === 0 ? d.deal : `${d.deal}-f${sIdx + 1}`,
            ticket: sIdx === 0 ? d.ticket : `${d.ticket}-f${sIdx + 1}`,
            direction: effectiveDir === 'inout' ? 'out' : effectiveDir,
            volume: sl.vol,
            profit: sliceProfit,
            swap: sliceSwap,
            commission: sliceComm,
            fee: sliceFee,
          });
        }

        if (hasReversalOpen) {
          const revKey = `${d.symbol}-${d.deal}-r`;
          q.push({ key: revKey, remaining: volLeft, side: dealSide });
          openFifoBySymbol.set(d.symbol, q);
          pushDeal(revKey, {
            ...d,
            deal: `${d.deal}-r`,
            ticket: `${d.ticket}-r`,
            direction: 'in',
            volume: volLeft,
            profit: 0,
            swap: 0,
            commission: d.commission - allocComm,
            fee: d.fee - allocFee,
          });
        } else if (volLeft > 1e-6 && effectiveDir !== 'inout') {
          // Excess closing volume with no remaining open lot: record as orphan out
          pushDeal(`${d.symbol}-${d.deal}-rem`, {
            ...d,
            deal: `${d.deal}-rem`,
            ticket: `${d.ticket}-rem`,
            direction: effectiveDir,
            volume: volLeft,
            profit: d.profit - allocProfit,
            swap: d.swap - allocSwap,
            commission: d.commission - allocComm,
            fee: d.fee - allocFee,
          });
        }
      }
    }

    for (const [posId, posDeals] of byPosKey.entries()) {
      posDeals.sort(compareMT5Deals);

      let activeLeg = null;
      let activeRemaining = 0;
      let legCounter = 0;

      for (const d of posDeals) {
        const dealSide = d.type === 'sell' ? 'Short' : 'Long';
        let effectiveDir = d.direction;
        if (!effectiveDir) {
          if (!activeLeg) effectiveDir = 'in';
          else if (dealSide === activeLeg.side) effectiveDir = 'in';
          else if (d.volume > activeRemaining + 1e-6) effectiveDir = 'inout';
          else effectiveDir = 'out';
        }
        const isIn = effectiveDir === 'in';
        const isOut = effectiveDir === 'out' || effectiveDir === 'out_by';
        const isInOut = effectiveDir === 'inout';
        const execAction = d.type === 'sell' ? 'Sell' : 'Buy';
        // Preserve sign: negative MT5 commission/fee -> positive cost, positive MT5 rebate -> negative cost
        const commCost = -d.commission;
        const feeCost = -d.fee;

        if (isInOut && activeLeg && activeRemaining > 0) {
          // Split reversal deal into closing leg (activeRemaining) + opening new opposite leg
          const closeQty = Math.min(activeRemaining, d.volume);
          const openQty = Math.max(0, roundTo(d.volume - closeQty, 4));
          const closeRatio = d.volume > 0 ? closeQty / d.volume : 1;

          activeLeg.outExecs.push({
            id: `mt5-ex-${d.deal}-out`,
            timestamp: d.time,
            action: execAction,
            quantity: closeQty,
            price: d.price,
            fee: round2((commCost + feeCost) * closeRatio),
          });
          activeLeg.commissions += commCost * closeRatio;
          activeLeg.fees += feeCost * closeRatio;
          activeLeg.swap += d.swap;
          activeLeg.grossPnl += d.profit;
          activeLeg.hasBrokerProfit = true;
          activeLeg.closeTime = d.time;
          if (!activeLeg.sl && d.sl) activeLeg.sl = d.sl;
          if (!activeLeg.tp && d.tp) activeLeg.tp = d.tp;

          const legId = legCounter === 0 ? posId : `${posId}-r${legCounter}`;
          const fin = finalizeLeg(activeLeg, legId, ordersById, posSlTpByPosId);
          if (fin) {
            aggregates.push(fin);
            closedPosIds.add(legId);
            closedPosIds.add(posId);
          }

          legCounter += 1;
          if (openQty > 1e-6) {
            const openRatio = d.volume > 0 ? openQty / d.volume : 0;
            activeLeg = makeFreshLeg(d, dealSide, openQty, `${posId}-r${legCounter}`);
            activeLeg.inExecs.push({
              id: `mt5-ex-${d.deal}-in`,
              timestamp: d.time,
              action: execAction,
              quantity: openQty,
              price: d.price,
              fee: round2((commCost + feeCost) * openRatio),
            });
            activeLeg.commissions += commCost * openRatio;
            activeLeg.fees += feeCost * openRatio;
            activeRemaining = openQty;
          } else {
            activeLeg = null;
            activeRemaining = 0;
          }
          continue;
        }

        // Orphan closing deal without a prior opening deal: preserve original trade side & close state
        if ((isOut || isInOut) && !activeLeg) {
          const originalSide = d.type === 'sell' ? 'Long' : 'Short';
          const legKey = legCounter === 0 ? posId : `${posId}-r${legCounter}`;
          const posFallback = posSlTpByPosId.get(posId);
          const orphanLeg = makeFreshLeg(d, originalSide, d.volume, legKey);
          orphanLeg.avgEntry = posFallback?.openPrice || d.price;
          orphanLeg.openTime = posFallback?.openTime || d.time;
          orphanLeg.closeTime = d.time;
          orphanLeg.outExecs.push({
            id: `mt5-ex-${d.deal}`,
            timestamp: d.time,
            action: execAction,
            quantity: d.volume,
            price: d.price,
            fee: round2(commCost + feeCost),
          });
          orphanLeg.commissions += commCost;
          orphanLeg.fees += feeCost;
          orphanLeg.swap += d.swap;
          orphanLeg.grossPnl += d.profit;
          orphanLeg.hasBrokerProfit = true;
          const fin = finalizeLeg(orphanLeg, legKey, ordersById, posSlTpByPosId);
          if (fin) {
            aggregates.push(fin);
            closedPosIds.add(fin.positionId);
            closedPosIds.add(posId);
          }
          legCounter += 1;
          continue;
        }

        if (isIn || !activeLeg) {
          if (!activeLeg) {
            const legKey = legCounter === 0 ? posId : `${posId}-r${legCounter}`;
            activeLeg = makeFreshLeg(d, dealSide, d.volume, legKey);
          }
          activeLeg.inExecs.push({
            id: `mt5-ex-${d.deal}`,
            timestamp: d.time,
            action: execAction,
            quantity: d.volume,
            price: d.price,
            fee: round2(commCost + feeCost),
          });
          activeLeg.commissions += commCost;
          activeLeg.fees += feeCost;
          activeLeg.swap += d.swap;
          if (d.profit !== 0) {
            activeLeg.grossPnl += d.profit;
            activeLeg.hasBrokerProfit = true;
          }
          if (!activeLeg.sl && d.sl) activeLeg.sl = d.sl;
          if (!activeLeg.tp && d.tp) activeLeg.tp = d.tp;
          if (!activeLeg.comment && d.comment) activeLeg.comment = d.comment;
          activeRemaining = roundTo(activeRemaining + d.volume, 4);
        } else if (isOut) {
          activeLeg.outExecs.push({
            id: `mt5-ex-${d.deal}`,
            timestamp: d.time,
            action: execAction,
            quantity: d.volume,
            price: d.price,
            fee: round2(commCost + feeCost),
          });
          activeLeg.commissions += commCost;
          activeLeg.fees += feeCost;
          activeLeg.swap += d.swap;
          activeLeg.grossPnl += d.profit;
          activeLeg.hasBrokerProfit = true;
          activeLeg.closeTime = d.time;
          if (!activeLeg.sl && d.sl) activeLeg.sl = d.sl;
          if (!activeLeg.tp && d.tp) activeLeg.tp = d.tp;
          activeRemaining = roundTo(Math.max(0, activeRemaining - d.volume), 4);

          if (activeRemaining <= 1e-6) {
            const fin = finalizeLeg(activeLeg, activeLeg.positionId, ordersById, posSlTpByPosId);
            if (fin) {
              aggregates.push(fin);
              closedPosIds.add(fin.positionId);
              closedPosIds.add(posId);
            }
            legCounter += 1;
            activeLeg = null;
            activeRemaining = 0;
          }
        }
      }

      // If leg still open at end of deal stream, record it (may be enriched by rawOpenPos below)
      if (activeLeg) {
        const fin = finalizeLeg(activeLeg, activeLeg.positionId, ordersById, posSlTpByPosId);
        if (fin) {
          aggregates.push(fin);
          if (fin.positionId !== posId) {
            activeReversedKeyByBasePosId.set(posId, fin.positionId);
          }
        }
      }
    }
  } else if (rawClosedPos.length > 0) {
    // Fallback: HTML/CSV Positions export without Deals
    for (const p of rawClosedPos) {
      const pid = String(p.positionId ?? p.ticket ?? '').trim();
      const side = normalizeDealType(p.type) === 'sell' ? 'Short' : 'Long';
      const qty = Math.abs(parseMT5Number(p.volume));
      const openIso = parseMT5Timestamp(p.openTime);
      const closeIso = parseMT5Timestamp(p.closeTime);
      if (!pid || pid === '0' || !openIso || !closeIso || qty <= 0) continue;
      closedPosIds.add(pid);
      const posComm = -parseMT5Number(p.commission);
      let posFee = -parseMT5Number(p.fee);
      if (posFee === 0 && tradeDeals.length > 0) {
        const pNormSym = detectMT5SymbolMeta(p.symbol).symbol;
        const pType = side === 'Short' ? 'sell' : 'buy';
        const openMs = new Date(openIso).getTime();
        const closeMs = new Date(closeIso).getTime();
        for (const d of tradeDeals) {
          if (!d.fee) continue;
          if (detectMT5SymbolMeta(d.symbol).symbol !== pNormSym) continue;
          const dMs = new Date(d.time).getTime();
          const matchesOpen = dMs === openMs && d.type === pType && (d.direction === 'in' || d.direction === 'inout' || !d.direction);
          const matchesClose = dMs === closeMs && d.type !== pType && (d.direction === 'out' || d.direction === 'out_by' || d.direction === 'inout' || !d.direction);
          if (matchesOpen || matchesClose) {
            const ratio = d.direction === 'inout' && d.volume > 0 ? Math.min(1, qty / d.volume) : 1;
            posFee += -d.fee * ratio;
          }
        }
      }
      const totalPosCost = round2(posComm + posFee);
      const halfCostIn = round2(totalPosCost / 2);
      const halfCostOut = round2(totalPosCost - halfCostIn);
      aggregates.push({
        positionId: pid,
        ticket: String(p.ticket || pid),
        symbol: p.symbol,
        side,
        quantity: qty,
        avgEntry: parseMT5Number(p.openPrice),
        avgExit: parseMT5Number(p.closePrice),
        openTime: openIso,
        closeTime: closeIso,
        commissions: posComm,
        fees: posFee,
        swap: parseMT5Number(p.swap),
        grossPnl: parseMT5Number(p.profit),
        hasBrokerProfit: true,
        sl: parseMT5Number(p.sl) || undefined,
        tp: parseMT5Number(p.tp) || undefined,
        comment: String(p.comment || '').trim(),
        executions: [
          { id: `mt5-pos-${pid}-in`, timestamp: openIso, action: side === 'Long' ? 'Buy' : 'Sell', quantity: qty, price: parseMT5Number(p.openPrice), fee: halfCostIn },
          { id: `mt5-pos-${pid}-out`, timestamp: closeIso, action: side === 'Long' ? 'Sell' : 'Buy', quantity: qty, price: parseMT5Number(p.closePrice), fee: halfCostOut },
        ],
      });
    }
  }

  // Merge live Open Positions (skipping any already closed in this payload, except active inout reversals)
  const openPosSeen = new Set();
  for (const p of rawOpenPos) {
    const rawPid = String(p.positionId ?? p.ticket ?? p.position ?? '').trim();
    if (!rawPid || rawPid === '0') continue;
    const mappedRevPid = activeReversedKeyByBasePosId.get(rawPid);
    const pid = mappedRevPid || rawPid;
    if (!mappedRevPid && closedPosIds.has(pid)) continue;

    const side = normalizeDealType(p.type) === 'sell' ? 'Short' : 'Long';
    const qty = Math.abs(parseMT5Number(p.volume));
    const openIso = parseMT5Timestamp(p.openTime ?? p.time);
    if (!p.symbol || !openIso || qty <= 0) continue;

    const openPrice = parseMT5Number(p.openPrice ?? p.priceOpen ?? p.price);
    const marketPrice = parseMT5Number(p.marketPrice ?? p.priceCurrent ?? p.currentPrice) || openPrice;
    const liveComm = -parseMT5Number(p.commission);
    const liveFee = -parseMT5Number(p.fee);
    const liveSwap = parseMT5Number(p.swap);
    const hasLiveProfit = p.profit !== undefined && p.profit !== null && String(p.profit).trim() !== '';
    const liveProfit = hasLiveProfit ? parseMT5Number(p.profit) : 0;
    const liveSl = parseMT5Number(p.sl) || undefined;
    const liveTp = parseMT5Number(p.tp) || undefined;

    const normSym = detectMT5SymbolMeta(p.symbol).symbol;
    const openMs = new Date(openIso).getTime();
    let existingOpenAggIdx = aggregates.findIndex((a) => a.positionId === pid && !a.closeTime);
    if (existingOpenAggIdx < 0) {
      const pTicket = String(p.ticket || '').trim();
      existingOpenAggIdx = aggregates.findIndex((a) => {
        if (a.closeTime) return false;
        if (pTicket && pTicket !== '0' && (a.ticket === pTicket || a.positionId === pTicket || a.orderId === pTicket)) {
          return true;
        }
        const aNormSym = detectMT5SymbolMeta(a.symbol).symbol;
        if (aNormSym !== normSym || a.side !== side) return false;
        const aOpenMs = new Date(a.openTime).getTime();
        const timeClose = Number.isFinite(aOpenMs) && Number.isFinite(openMs) && Math.abs(aOpenMs - openMs) <= 120000;
        const qtyClose = Math.abs((a.remainingQty ?? a.quantity ?? 0) - qty) <= 1e-4
          || Math.abs((a.quantity || 0) - qty) <= 1e-4;
        return timeClose && qtyClose;
      });
    }

    if (existingOpenAggIdx >= 0) {
      const existing = aggregates[existingOpenAggIdx];
      openPosSeen.add(existing.positionId);
      const realizedGross = existing.hasBrokerProfit ? (existing.grossPnl || 0) : 0;
      const mergedGross = hasLiveProfit ? realizedGross + liveProfit : existing.grossPnl;
      const mergedSwap = (existing.swap || 0) + liveSwap;
      aggregates[existingOpenAggIdx] = {
        ...existing,
        marketPrice,
        quantity: qty,
        remainingQty: qty,
        avgEntry: existing.avgEntry > 0 ? existing.avgEntry : openPrice,
        commissions: existing.commissions !== 0 ? existing.commissions : liveComm,
        fees: existing.fees !== 0 ? existing.fees : liveFee,
        swap: mergedSwap,
        grossPnl: mergedGross,
        hasBrokerProfit: existing.hasBrokerProfit || hasLiveProfit,
        sl: liveSl ?? existing.sl,
        tp: liveTp ?? existing.tp,
        magic: existing.magic ?? (p.magic !== undefined ? Number(p.magic) || 0 : undefined),
        comment: existing.comment || String(p.comment || '').trim(),
      };
    } else {
      openPosSeen.add(pid);
      aggregates.push({
        positionId: pid,
        ticket: String(p.ticket || pid),
        symbol: String(p.symbol).trim(),
        side,
        quantity: qty,
        remainingQty: qty,
        avgEntry: openPrice,
        marketPrice,
        openTime: openIso,
        closeTime: undefined,
        commissions: liveComm,
        fees: liveFee,
        swap: liveSwap,
        grossPnl: liveProfit,
        hasBrokerProfit: hasLiveProfit,
        sl: liveSl,
        tp: liveTp,
        magic: p.magic !== undefined ? Number(p.magic) || 0 : undefined,
        comment: String(p.comment || '').trim(),
        executions: [
          { id: `mt5-open-${pid}`, timestamp: openIso, action: side === 'Long' ? 'Buy' : 'Sell', quantity: qty, price: openPrice, fee: round2(liveComm + liveFee) },
        ],
      });
    }
  }

  // Convert aggregates -> Trade[]
  const candidateTrades = aggregates.map((agg) =>
    buildTradeFromAgg(agg, accountId, accountLogin, breakevenThreshold, { isReal, isDemo }),
  );

  // Deduplicate idempotently against existingTrades and within the same batch
  const existingByPosId = new Map();
  const existingByTicket = new Map();
  for (const et of existingTrades) {
    if (et.accountId && et.accountId !== accountId) {
      continue;
    }
    if (et.mt5PositionId) existingByPosId.set(`${accountId}:${et.mt5PositionId}`, et);
    if (et.mt5Ticket) existingByTicket.set(`${accountId}:${et.mt5Ticket}`, et);
  }

  const newTrades = [];
  const updatedTrades = [];
  let skippedCount = 0;

  for (const ct of candidateTrades) {
    const posKey = ct.mt5PositionId ? `${accountId}:${ct.mt5PositionId}` : '';
    const ticketKey = ct.mt5Ticket ? `${accountId}:${ct.mt5Ticket}` : '';
    const existing =
      (posKey && existingByPosId.get(posKey)) ||
      (ticketKey && existingByTicket.get(ticketKey));

    if (!existing) {
      newTrades.push(ct);
      if (posKey) existingByPosId.set(posKey, ct);
      if (ticketKey) existingByTicket.set(ticketKey, ct);
      continue;
    }

    if (tradeHasMaterialChange(existing, ct)) {
      const merged = mergePreservedAnnotations(existing, ct);
      updatedTrades.push(merged);
      if (posKey) existingByPosId.set(posKey, merged);
      if (ticketKey) existingByTicket.set(ticketKey, merged);
    } else {
      skippedCount += 1;
    }
  }

  const closedCandidates = candidateTrades.filter((t) => t.status !== 'Open');
  const openPositionsCount = Math.max(openPosSeen.size, candidateTrades.filter((t) => t.status === 'Open').length);
  const grossPnl = round2(closedCandidates.reduce((s, t) => s + t.grossPnl, 0));
  const netPnl = round2(closedCandidates.reduce((s, t) => s + t.netPnl, 0));
  const commissions = round2(closedCandidates.reduce((s, t) => s + t.commissions, 0) + standaloneCommissions);
  const fees = round2(closedCandidates.reduce((s, t) => s + t.fees, 0) + standaloneFees);
  const swap = round2(closedCandidates.reduce((s, t) => s + t.swap, 0));
  const symbols = [...new Set(candidateTrades.map((t) => t.symbol))].sort();

  const lastBalanceDeal = [...normalizedDeals].reverse().find((d) => d.balance !== undefined);
  const hasAccountBalance =
    account.balance !== undefined && account.balance !== null && String(account.balance).trim() !== '';
  const resolvedBalance = hasAccountBalance
    ? round2(parseMT5Number(account.balance))
    : lastBalanceDeal
      ? round2(lastBalanceDeal.balance)
      : undefined;

  const hasAccountEquity =
    account.equity !== undefined && account.equity !== null && String(account.equity).trim() !== '';
  const resolvedEquity = hasAccountEquity ? round2(parseMT5Number(account.equity)) : undefined;

  const hasInitialDeposit =
    account.initialDeposit !== undefined &&
    account.initialDeposit !== null &&
    String(account.initialDeposit).trim() !== '';
  const parsedInitialDeposit = hasInitialDeposit ? parseMT5Number(account.initialDeposit) : 0;
  const initialBalance =
    parsedInitialDeposit > 0
      ? round2(parsedInitialDeposit)
      : deposits > 0
        ? deposits
        : resolvedBalance !== undefined
          ? round2(Math.max(0, resolvedBalance - netPnl))
          : 0;

  const accountPatch = {
    ...(account.company ? { broker: String(account.company) } : {}),
    ...(account.currency ? { currency: String(account.currency).toUpperCase().slice(0, 3) } : {}),
    ...(resolvedBalance !== undefined ? { balance: resolvedBalance } : {}),
    ...(resolvedEquity !== undefined ? { equity: resolvedEquity } : {}),
    ...(initialBalance > 0 ? { initialBalance } : {}),
    ...(accountLogin ? { accountNumber: accountLogin, mt5Login: accountLogin } : {}),
    ...(account.server ? { mt5Server: String(account.server) } : {}),
    ...(account.leverage ? { leverage: Number(account.leverage) } : {}),
    ...(account.tradeMode ? { tradeMode: String(account.tradeMode) } : {}),
    lastSyncedAt: new Date().toISOString(),
    isReal,
    isDemo,
  };

  return {
    newTrades,
    updatedTrades,
    skippedCount,
    openPositionsCount,
    accountPatch,
    summary: {
      imported: newTrades.length,
      updated: updatedTrades.length,
      skipped: skippedCount,
      openPositions: openPositionsCount,
      deposits,
      withdrawals,
      grossPnl,
      netPnl,
      commissions,
      fees,
      swap,
      symbols,
    },
  };
}

/**
 * Auto-detects HTML vs CSV/TSV (including Windows UTF-16 LE HTML reports)
 * and converts directly into deduplicated TradeZella trades.
 */
export function parseAndConvertMT5Report(textOrBuffer, existingTrades = [], accountId = 'acc-mt5', options = {}) {
  const text = decodeBufferToText(textOrBuffer);
  const isHtml = /<(?:!doctype|html|table|thead|tbody|tr|td|th)\b/i.test(text);
  const parsed = isHtml ? parseMT5HTMLReport(text) : parseMT5CSV(text);
  const converted = groupMT5DealsToTrades(parsed, existingTrades, accountId, options);
  return {
    ...converted,
    format: isHtml ? 'html' : 'csv',
    account: parsed.account,
  };
}
