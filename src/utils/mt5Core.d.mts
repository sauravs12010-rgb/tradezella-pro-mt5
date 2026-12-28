import type {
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

export interface MT5GroupOptions {
  breakevenThreshold?: number;
  accountLogin?: string;
  source?: string;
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
  input: ArrayBuffer | Uint8Array | ArrayBufferView | string | null | undefined,
): string;

export function detectMT5SymbolMeta(rawSymbol: string): MT5SymbolMeta;

export function parseMT5Timestamp(input: string | number | null | undefined): string | null;

export function parseMT5Number(input: string | number | null | undefined): number;

export function parseMT5HTMLReport(htmlText: string): MT5ParsedDocument;

export function parseMT5CSV(text: ArrayBuffer | Uint8Array | ArrayBufferView | string): MT5ParsedDocument;

export function groupMT5DealsToTrades(
  payload: MT5SyncPayload,
  existingTrades?: Trade[],
  accountId?: string,
  options?: MT5GroupOptions,
): MT5ImportResult & { accountPatch: Partial<TradingAccount> };

export function parseAndConvertMT5Report(
  textOrBuffer: ArrayBuffer | Uint8Array | ArrayBufferView | string,
  existingTrades?: Trade[],
  accountId?: string,
  options?: MT5GroupOptions,
): MT5ImportResult & {
  accountPatch: Partial<TradingAccount>;
  format: 'html' | 'csv';
  account: MT5AccountInfo;
};
