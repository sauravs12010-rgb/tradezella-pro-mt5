import type {
  AssetClass,
  MT5AccountInfo,
  MT5Deal,
  MT5ImportResult,
  MT5Order,
  MT5Position,
  MT5SymbolMeta,
  MT5SyncPayload,
  Trade,
  TradingAccount,
} from '../types/trading';
import {
  decodeBufferToText as decodeBufferToTextRaw,
  detectMT5SymbolMeta as detectMT5SymbolMetaRaw,
  groupMT5DealsToTrades as groupMT5DealsToTradesRaw,
  parseAndConvertMT5Report as parseAndConvertMT5ReportRaw,
  parseMT5CSV as parseMT5CSVRaw,
  parseMT5HTMLReport as parseMT5HTMLReportRaw,
  parseMT5Number as parseMT5NumberRaw,
  parseMT5Timestamp as parseMT5TimestampRaw,
} from './mt5Core.mjs';

export interface MT5GroupOptions {
  breakevenThreshold?: number;
  accountLogin?: string;
}

export interface MT5ParsedDocument {
  source: 'html' | 'csv';
  account: MT5AccountInfo;
  positions: MT5Position[];
  closedPositions: MT5Position[];
  orders: MT5Order[];
  deals: MT5Deal[];
}

export function decodeBufferToText(
  input: ArrayBuffer | Uint8Array | ArrayBufferView | string,
): string {
  return decodeBufferToTextRaw(input);
}

export function detectMT5SymbolMeta(symbol: string): MT5SymbolMeta {
  return detectMT5SymbolMetaRaw(symbol) as unknown as MT5SymbolMeta;
}

export function parseMT5Timestamp(input: string | number | null | undefined): string | null {
  return parseMT5TimestampRaw(input);
}

export function parseMT5Number(
  input: string | number | null | undefined,
  locale?: string,
): number {
  return parseMT5NumberRaw(input, locale);
}

export function parseMT5HTMLReport(htmlText: string): MT5ParsedDocument {
  return parseMT5HTMLReportRaw(htmlText) as unknown as MT5ParsedDocument;
}

export function parseMT5CSV(text: string): MT5ParsedDocument {
  return parseMT5CSVRaw(text) as unknown as MT5ParsedDocument;
}

export function groupMT5DealsToTrades(
  payload: MT5SyncPayload,
  existingTrades: Trade[] = [],
  accountId = 'acc-mt5',
  options: MT5GroupOptions = {},
): MT5ImportResult & { accountPatch: Partial<TradingAccount> } {
  return groupMT5DealsToTradesRaw(
    payload,
    existingTrades,
    accountId,
    options,
  ) as unknown as MT5ImportResult & {
    accountPatch: Partial<TradingAccount>;
  };
}

export function parseAndConvertMT5Report(
  textOrBuffer: ArrayBuffer | Uint8Array | ArrayBufferView | string,
  existingTrades: Trade[] = [],
  accountId = 'acc-mt5',
  options: MT5GroupOptions = {},
): MT5ImportResult & {
  accountPatch: Partial<TradingAccount>;
  format: 'html' | 'csv';
  account: MT5AccountInfo;
} {
  return parseAndConvertMT5ReportRaw(
    textOrBuffer,
    existingTrades,
    accountId,
    options,
  ) as unknown as MT5ImportResult & {
    accountPatch: Partial<TradingAccount>;
    format: 'html' | 'csv';
    account: MT5AccountInfo;
  };
}

export type {
  AssetClass,
  MT5AccountInfo,
  MT5Deal,
  MT5ImportResult,
  MT5Order,
  MT5Position,
  MT5SymbolMeta,
  MT5SyncPayload,
};
