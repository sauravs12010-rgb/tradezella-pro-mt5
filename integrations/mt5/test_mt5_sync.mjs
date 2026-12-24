#!/usr/bin/env node
/**
 * TradeZella Pro — Real MetaTrader 5 End-to-End Integration Test Suite
 *
 * Usage:
 *   node integrations/mt5/test_mt5_sync.mjs
 *   TEST_PORT=8080 node integrations/mt5/test_mt5_sync.mjs
 *   TEST_URL=http://127.0.0.1:8080 node integrations/mt5/test_mt5_sync.mjs
 *   SKIP_HTTP=1 node integrations/mt5/test_mt5_sync.mjs   # unit-only parser tests
 *
 * Tests:
 *   1. UTF-16 LE MT5 HTML History Report parsing via ../../src/utils/mt5Core.mjs
 *      (deposits, withdrawals, partial closes, XAUUSD, EURUSD.raw, USDJPY, NAS100,
 *       inout reversal, open positions, space-separated numbers, dot timestamps,
 *       Orders SL/TP fallback, idempotent re-import deduplication)
 *   2. MT5 TSV and CSV Deals export parsing
 *   3. Live HTTP API verification against http://127.0.0.1:${TEST_PORT}:
 *      - POST/GET /api/mt5/connections
 *      - POST /api/mt5/sync with wrong key -> 401
 *      - POST /api/mt5/sync with right key -> 200 (with EA-matching schema!)
 *      - Duplicate resend -> skipped=N, imported=0
 *      - Open position closing -> transitions from Open to closed Win/Loss
 *      - POST /api/mt5/import-report (real UTF-16 LE HTML base64!)
 *      - GET /api/mt5/downloads/* (allowlisted files + traversal rejected)
 *      - GET /api/mt5/stream (SSE receives mt5_sync event live!)
 *      - Cleanup: DELETE /api/mt5/connections/:id?removeTrades=true
 */

import assert from 'node:assert/strict';
import http from 'node:http';
import {
  decodeBufferToText,
  detectMT5SymbolMeta,
  parseMT5Number,
  parseMT5Timestamp,
  parseMT5HTMLReport,
  parseMT5CSV,
  groupMT5DealsToTrades,
  parseAndConvertMT5Report,
} from '../../src/utils/mt5Core.mjs';

const TEST_PORT = Number(process.env.TEST_PORT || 8080);
const BASE_URL = (process.env.TEST_URL || `http://127.0.0.1:${TEST_PORT}`).replace(/\/+$/, '');
const SKIP_HTTP = process.env.SKIP_HTTP === '1';

let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    failed++;
    console.error(`  FAIL  ${name}`);
    console.error(`        ${err instanceof Error ? err.stack || err.message : String(err)}`);
  }
}

function encodeUtf16LeWithBom(str) {
  const bom = Buffer.from([0xff, 0xfe]);
  const body = Buffer.from(str, 'utf16le');
  return Buffer.concat([bom, body]);
}

function buildRealisticMt5Html() {
  return `<!DOCTYPE html>
<html>
<head><meta charset="utf-16"><title>Trade History Report</title></head>
<body>
<table>
  <tr><td>Name:</td><td><b>Alex Morgan</b></td></tr>
  <tr><td>Account:</td><td><b>77889900 (USD, ICMarketsSC-Live, real, 1:100)</b></td></tr>
  <tr><td>Company:</td><td><b>IC Markets Global Ltd</b></td></tr>
  <tr><td>Date:</td><td><b>2026.12.22 18:00:00</b></td></tr>
</table>
<table>
  <tr><th colspan="14"><b>Positions</b></th></tr>
  <tr>
    <td>Time</td><td>Position</td><td>Symbol</td><td>Type</td><td>Volume</td>
    <td>Price</td><td>S / L</td><td>T / P</td><td>Time</td><td>Price</td>
    <td>Commission</td><td>Swap</td><td>Profit</td><td>Comment</td>
  </tr>
  <tr>
    <td>2026.12.20 09:15:00</td><td>5001001</td><td>XAUUSD</td><td>buy</td><td>1.00</td>
    <td>2 640.50</td><td>2 630.00</td><td>2 670.00</td><td>2026.12.20 11:45:00</td><td>2 652.00</td>
    <td>-7.00</td><td>-1.50</td><td>1 150.00</td><td>Gold breakout</td>
  </tr>
  <tr>
    <td>2026.12.21 13:00:00</td><td>5001002</td><td>EURUSD.raw</td><td>sell</td><td>2.00</td>
    <td>1.08650</td><td>1.08900</td><td>1.08150</td><td>2026.12.21 16:20:00</td><td>1.08350</td>
    <td>-14.00</td><td>0.00</td><td>600.00</td><td>NY reversal</td>
  </tr>
  <tr>
    <td>2026.12.22 02:30:00</td><td>5001003</td><td>USDJPY</td><td>buy</td><td>1.00</td>
    <td>154.200</td><td>153.700</td><td>155.200</td><td>2026.12.22 06:00:00</td><td>153.950</td>
    <td>-5.25</td><td>0.00</td><td>-162.39</td><td>Tokyo pullback</td>
  </tr>
  <tr>
    <td>2026.12.22 06:00:00</td><td>5001004</td><td>USDJPY</td><td>sell</td><td>1.00</td>
    <td>153.950</td><td>0.000</td><td>0.000</td><td>2026.12.22 09:00:00</td><td>153.650</td>
    <td>-5.25</td><td>0.00</td><td>195.25</td><td>Flip short</td>
  </tr>
</table>
<table>
  <tr><th colspan="11"><b>Orders</b></th></tr>
  <tr>
    <td>Open Time</td><td>Order</td><td>Symbol</td><td>Type</td><td>Volume</td>
    <td>Price</td><td>S / L</td><td>T / P</td><td>Time</td><td>State</td><td>Comment</td>
  </tr>
  <tr>
    <td>2026.12.20 09:15:00</td><td>4001001</td><td>XAUUSD</td><td>buy</td><td>1.00 / 1.00</td>
    <td>2 640.50</td><td>2 630.00</td><td>2 670.00</td><td>2026.12.20 09:15:00</td><td>filled</td><td>Gold breakout</td>
  </tr>
  <tr>
    <td>2026.12.21 13:00:00</td><td>4001002</td><td>EURUSD.raw</td><td>sell</td><td>2.00 / 2.00</td>
    <td>1.08650</td><td>1.08900</td><td>1.08150</td><td>2026.12.21 13:00:00</td><td>filled</td><td>NY reversal</td>
  </tr>
  <tr>
    <td>2026.12.22 02:30:00</td><td>4001003</td><td>USDJPY</td><td>buy</td><td>1.00 / 1.00</td>
    <td>154.200</td><td>153.700</td><td>155.200</td><td>2026.12.22 02:30:00</td><td>filled</td><td>Tokyo pullback</td>
  </tr>
  <tr>
    <td>2026.12.22 14:35:00</td><td>4001004</td><td>NAS100</td><td>buy</td><td>0.50 / 0.50</td>
    <td>21 450.25</td><td>21 380.00</td><td>21 600.00</td><td>2026.12.22 14:35:00</td><td>filled</td><td>NQ open drive</td>
  </tr>
</table>
<table>
  <tr><th colspan="13"><b>Deals</b></th></tr>
  <tr>
    <td>Time</td><td>Deal</td><td>Symbol</td><td>Type</td><td>Direction</td><td>Volume</td>
    <td>Price</td><td>Order</td><td>Commission</td><td>Fee</td><td>Swap</td><td>Profit</td><td>Balance</td><td>Comment</td>
  </tr>
  <tr>
    <td>2026.12.19 08:00:00</td><td>3000001</td><td></td><td>balance</td><td></td><td></td>
    <td></td><td></td><td>0.00</td><td>0.00</td><td>0.00</td><td>10 000.00</td><td>10 000.00</td><td>Initial Deposit</td>
  </tr>
  <tr>
    <td>2026.12.19 18:00:00</td><td>3000002</td><td></td><td>balance</td><td></td><td></td>
    <td></td><td></td><td>0.00</td><td>0.00</td><td>0.00</td><td>-500.00</td><td>9 500.00</td><td>Partial Withdrawal</td>
  </tr>
  <tr>
    <td>2026.12.20 09:15:00</td><td>3001001</td><td>XAUUSD</td><td>buy</td><td>in</td><td>1.00</td>
    <td>2 640.50</td><td>4001001</td><td>-7.00</td><td>0.00</td><td>0.00</td><td>0.00</td><td>9 493.00</td><td>Gold breakout</td>
  </tr>
  <tr>
    <td>2026.12.20 10:30:00</td><td>3001002</td><td>XAUUSD</td><td>sell</td><td>out</td><td>0.40</td>
    <td>2 648.00</td><td>4001011</td><td>0.00</td><td>0.00</td><td>-0.50</td><td>300.00</td><td>9 792.50</td><td>TP1 partial</td>
  </tr>
  <tr>
    <td>2026.12.20 11:45:00</td><td>3001003</td><td>XAUUSD</td><td>sell</td><td>out</td><td>0.60</td>
    <td>2 654.67</td><td>4001012</td><td>0.00</td><td>0.00</td><td>-1.00</td><td>850.00</td><td>10 641.50</td><td>TP2 runner</td>
  </tr>
  <tr>
    <td>2026.12.21 13:00:00</td><td>3001004</td><td>EURUSD.raw</td><td>sell</td><td>in</td><td>2.00</td>
    <td>1.08650</td><td>4001002</td><td>-14.00</td><td>0.00</td><td>0.00</td><td>0.00</td><td>10 627.50</td><td>NY reversal</td>
  </tr>
  <tr>
    <td>2026.12.21 16:20:00</td><td>3001005</td><td>EURUSD.raw</td><td>buy</td><td>out</td><td>2.00</td>
    <td>1.08350</td><td>4001015</td><td>0.00</td><td>0.00</td><td>0.00</td><td>600.00</td><td>11 227.50</td><td></td>
  </tr>
  <tr>
    <td>2026.12.22 02:30:00</td><td>3001006</td><td>USDJPY</td><td>buy</td><td>in</td><td>1.00</td>
    <td>154.200</td><td>4001003</td><td>-3.50</td><td>-0.50</td><td>0.00</td><td>0.00</td><td>11 223.50</td><td>Tokyo pullback</td>
  </tr>
  <tr>
    <td>2026.12.22 06:00:00</td><td>3001007</td><td>USDJPY</td><td>sell</td><td>inout</td><td>2.00</td>
    <td>153.950</td><td>4001016</td><td>-3.50</td><td>0.00</td><td>0.00</td><td>-162.39</td><td>11 057.61</td><td>Flip short</td>
  </tr>
  <tr>
    <td>2026.12.22 09:00:00</td><td>3001008</td><td>USDJPY</td><td>buy</td><td>out</td><td>1.00</td>
    <td>153.650</td><td>4001017</td><td>-3.50</td><td>0.00</td><td>0.00</td><td>195.25</td><td>11 249.36</td><td>Cover short</td>
  </tr>
  <tr>
    <td>2026.12.22 14:35:00</td><td>3001009</td><td>NAS100</td><td>buy</td><td>in</td><td>0.50</td>
    <td>21 450.25</td><td>4001004</td><td>-2.00</td><td>0.00</td><td>0.00</td><td>0.00</td><td>11 247.36</td><td>NQ open drive</td>
  </tr>
</table>
<table>
  <tr><th colspan="12"><b>Open Positions</b></th></tr>
  <tr>
    <td>Time</td><td>Position</td><td>Symbol</td><td>Type</td><td>Volume</td>
    <td>Price</td><td>S / L</td><td>T / P</td><td>Market Price</td><td>Swap</td><td>Profit</td><td>Comment</td>
  </tr>
  <tr>
    <td>2026.12.22 14:35:00</td><td>3001009</td><td>NAS100</td><td>buy</td><td>0.50</td>
    <td>21 450.25</td><td>21 380.00</td><td>21 600.00</td><td>21 490.25</td><td>0.00</td><td>200.00</td><td>NQ open drive</td>
  </tr>
</table>
<table>
  <tr><td>Balance:</td><td><b>11 247.36</b></td><td>Equity:</td><td><b>11 447.36</b></td><td>Credit:</td><td><b>0.00</b></td></tr>
</table>
</body>
</html>`;
}

function buildSampleTsvDeals() {
  return [
    'Time\tDeal\tSymbol\tType\tDirection\tVolume\tPrice\tOrder\tCommission\tFee\tSwap\tProfit\tBalance\tComment',
    '2026.12.18 08:00:00\t900001\t\tbalance\t\t\t\t\t0.00\t0.00\t0.00\t5 000.00\t5 000.00\tDeposit',
    '2026.12.18 10:00:00\t900002\tEURUSD\tbuy\tin\t1.00\t1.08000\t800002\t-3.50\t0.00\t0.00\t0.00\t4 996.50\tLondon break',
    '2026.12.18 12:30:00\t900003\tEURUSD\tsell\tout\t1.00\t1.08420\t800003\t-3.50\t0.00\t0.00\t420.00\t5 413.00\tTarget hit',
    '2026.12.18 15:00:00\t900004\tUSDJPY.m\tsell\tin\t0.50\t155.100\t800004\t-1.75\t0.00\t0.00\t0.00\t5 411.25\tFade',
    '2026.12.18 16:00:00\t900005\tUSDJPY.m\tbuy\tout\t0.50\t155.400\t800005\t-1.75\t0.00\t-0.20\t-96.52\t5 312.78\tStop out',
  ].join('\n');
}

function buildSampleCsvDeals() {
  return [
    'Time,Deal,Symbol,Type,Direction,Volume,Price,Order,Commission,Fee,Swap,Profit,Balance,Comment',
    '2026.12.19 09:00:00,910001,XAUUSD,buy,in,0.20,2650.00,810001,-1.40,0,0,0,5311.38,Scalp',
    '2026.12.19 09:45:00,910002,XAUUSD,sell,out,0.20,2655.50,810002,-1.40,0,0,110.00,5419.98,Scalp TP',
  ].join('\n');
}

function openSseListener(urlStr) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(urlStr);
    const events = [];
    const req = http.request(
      {
        hostname: parsed.hostname,
        port: parsed.port || 80,
        path: parsed.pathname + parsed.search,
        method: 'GET',
        headers: { Accept: 'text/event-stream' },
      },
      (res) => {
        if (res.statusCode !== 200) {
          res.resume();
          return reject(new Error(`SSE failed with HTTP ${res.statusCode}`));
        }
        let buf = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          buf += chunk;
          const parts = buf.split('\n\n');
          buf = parts.pop() || '';
          for (const block of parts) {
            if (!block.trim() || block.startsWith(':')) continue;
            let event = 'message';
            const dataLines = [];
            for (const line of block.split('\n')) {
              if (line.startsWith('event:')) event = line.slice(6).trim();
              else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
            }
            const rawData = dataLines.join('\n');
            let parsedData = rawData;
            try {
              parsedData = JSON.parse(rawData);
            } catch {
              // keep raw string
            }
            events.push({ event, data: parsedData });
          }
        });
        resolve({
          events,
          close: () => {
            req.destroy();
            res.destroy();
          },
          waitForEvent: async (eventName, timeoutMs = 4000) => {
            const deadline = Date.now() + timeoutMs;
            while (Date.now() < deadline) {
              const found = events.find((e) => e.event === eventName);
              if (found) return found;
              await new Promise((r) => setTimeout(r, 50));
            }
            throw new Error(`Timed out waiting for SSE event '${eventName}' (got: ${events.map((e) => e.event).join(', ')})`);
          },
        });
      }
    );
    req.on('error', reject);
    req.end();
  });
}

async function runUnitTests() {
  console.log('\n[1] MT5 Core Parser Unit Tests (src/utils/mt5Core.mjs)');

  await test('parseMT5Number handles spaces, NBSP, and European decimals', () => {
    assert.equal(parseMT5Number('10 450.25'), 10450.25);
    assert.equal(parseMT5Number('-1\u00A0234.50'), -1234.5);
    assert.equal(parseMT5Number('1.234,56'), 1234.56);
    assert.equal(parseMT5Number('2 640,50'), 2640.5);
  });

  await test('parseMT5Timestamp handles MT5 dot timestamps and ISO', () => {
    assert.equal(parseMT5Timestamp('2026.12.22 14:30:00'), '2026-12-22T14:30:00.000Z');
    assert.ok(parseMT5Timestamp('2026.12.22 14:30')?.startsWith('2026-12-22T14:30'));
    assert.equal(parseMT5Timestamp('not-a-date'), null);
  });

  await test('detectMT5SymbolMeta strips broker suffixes and identifies classes', () => {
    assert.equal(detectMT5SymbolMeta('EURUSD.raw').assetClass, 'Forex');
    assert.equal(detectMT5SymbolMeta('EURUSD.raw').symbol, 'EURUSD');
    assert.equal(detectMT5SymbolMeta('USDJPY.m').pipSize, 0.01);
    assert.equal(detectMT5SymbolMeta('XAUUSD').assetClass, 'Forex');
    assert.equal(detectMT5SymbolMeta('XAUUSD').contractMultiplier, 100);
    assert.equal(detectMT5SymbolMeta('NAS100').assetClass, 'Futures');
  });

  let utf16Result;
  await test('UTF-16 LE HTML History Report decodes & converts accurately', () => {
    const html = buildRealisticMt5Html();
    const buf = encodeUtf16LeWithBom(html);
    const decoded = decodeBufferToText(buf);
    assert.ok(decoded.includes('IC Markets Global Ltd'), 'Decoded HTML should contain broker name');

    const rawParsed = parseMT5HTMLReport(decoded);
    assert.equal(String(rawParsed.account?.login), '77889900');
    assert.ok(rawParsed.deals.length >= 10, `Expected >= 10 deals, got ${rawParsed.deals.length}`);
    assert.ok(rawParsed.orders.length >= 4, `Expected >= 4 orders, got ${rawParsed.orders.length}`);

    utf16Result = parseAndConvertMT5Report(buf, [], 'acc-unit-mt5', { breakevenThreshold: 5 });
    const allTrades = [...utf16Result.newTrades, ...utf16Result.updatedTrades];
    const symbols = new Set(allTrades.map((t) => t.symbol));
    assert.ok(symbols.has('XAUUSD'), 'Should include XAUUSD');
    assert.ok(symbols.has('EURUSD'), 'Should include normalized EURUSD');
    assert.ok(symbols.has('USDJPY'), 'Should include USDJPY');
    assert.ok(symbols.has('NAS100'), 'Should include NAS100');

    // Deposits & withdrawals MUST NOT appear as trades
    assert.equal(utf16Result.summary.deposits, 10000);
    assert.equal(utf16Result.summary.withdrawals, 500);
    assert.ok(allTrades.every((t) => t.symbol && t.symbol.length > 0), 'No blank/balance trades');
    assert.ok(allTrades.every((t) => t.isReal === true), 'Every trade tagged isReal: true');

    // Partial close XAUUSD (0.4 + 0.6 = 1.0 lot, gross 300+850 = 1150)
    const gold = allTrades.find((t) => t.symbol === 'XAUUSD');
    assert.ok(gold, 'Gold trade must exist');
    assert.equal(gold.status, 'Win');
    assert.equal(gold.grossPnl, 1150);
    assert.equal(gold.quantity, 1);
    assert.equal(gold.swap, -1.5);
    assert.ok(gold.stopLoss === 2630, `Expected SL 2630 from Orders fallback, got ${gold.stopLoss}`);

    // Open position NAS100
    const nas = allTrades.find((t) => t.symbol === 'NAS100');
    assert.ok(nas, 'NAS100 open position must exist');
    assert.equal(nas.status, 'Open');
    assert.equal(utf16Result.openPositionsCount, 1);
  });

  await test('Re-importing identical UTF-16 LE HTML report is idempotent (skipped=N, imported=0)', () => {
    const buf = encodeUtf16LeWithBom(buildRealisticMt5Html());
    const second = parseAndConvertMT5Report(buf, utf16Result.newTrades, 'acc-unit-mt5', {
      breakevenThreshold: 5,
    });
    assert.equal(second.newTrades.length, 0, `Expected 0 new trades, got ${second.newTrades.length}`);
    assert.equal(second.updatedTrades.length, 0, `Expected 0 updated trades, got ${second.updatedTrades.length}`);
    assert.equal(second.skippedCount, utf16Result.newTrades.length);
  });

  await test('MT5 TSV Deals export parses cleanly and excludes deposits', () => {
    const tsv = buildSampleTsvDeals();
    const parsed = parseMT5CSV(tsv);
    assert.equal(parsed.deals.length, 5);
    const res = parseAndConvertMT5Report(tsv, [], 'acc-unit-tsv');
    assert.equal(res.summary.deposits, 5000);
    assert.equal(res.newTrades.length, 2);
    const eur = res.newTrades.find((t) => t.symbol === 'EURUSD');
    const jpy = res.newTrades.find((t) => t.symbol === 'USDJPY');
    assert.ok(eur && eur.status === 'Win');
    assert.ok(jpy && jpy.status === 'Loss');
  });

  await test('MT5 CSV Deals export parses cleanly', () => {
    const csv = buildSampleCsvDeals();
    const res = parseAndConvertMT5Report(csv, [], 'acc-unit-csv');
    assert.equal(res.newTrades.length, 1);
    assert.equal(res.newTrades[0].symbol, 'XAUUSD');
    assert.equal(res.newTrades[0].grossPnl, 110);
  });

  await test('groupMT5DealsToTrades transitions open position -> closed Win on closing deal', () => {
    const openPayload = {
      source: 'ea',
      isFinalBatch: true,
      account: { login: '991122', company: 'TestBroker', currency: 'USD', balance: 10000, equity: 10120 },
      positions: [
        {
          ticket: '777001',
          positionId: '777001',
          symbol: 'EURUSD',
          type: 'buy',
          volume: 1.0,
          openPrice: 1.085,
          marketPrice: 1.0862,
          sl: 1.082,
          tp: 1.091,
          profit: 120,
          swap: 0,
          commission: 0,
          openTime: '2026.12.22 10:00:00',
        },
      ],
      deals: [
        {
          deal: '888001',
          ticket: '888001',
          order: '666001',
          positionId: '777001',
          symbol: 'EURUSD',
          type: 'buy',
          direction: 'in',
          volume: 1.0,
          price: 1.085,
          sl: 1.082,
          tp: 1.091,
          profit: 0,
          commission: -3.5,
          fee: 0,
          swap: 0,
          time: '2026.12.22 10:00:00',
        },
      ],
    };
    const r1 = groupMT5DealsToTrades(openPayload, [], 'acc-unit-trans');
    assert.equal(r1.newTrades.length, 1);
    assert.equal(r1.newTrades[0].status, 'Open');
    assert.equal(r1.newTrades[0].stopLoss, 1.082);

    const closePayload = {
      source: 'ea',
      isFinalBatch: true,
      account: { login: '991122', company: 'TestBroker', currency: 'USD', balance: 10443, equity: 10443 },
      positions: [],
      deals: [
        ...openPayload.deals,
        {
          deal: '888002',
          ticket: '888002',
          order: '666002',
          positionId: '777001',
          symbol: 'EURUSD',
          type: 'sell',
          direction: 'out',
          volume: 1.0,
          price: 1.0895,
          sl: 0,
          tp: 0,
          profit: 450,
          commission: -3.5,
          fee: 0,
          swap: 0,
          time: '2026.12.22 14:00:00',
        },
      ],
    };
    const r2 = groupMT5DealsToTrades(closePayload, r1.newTrades, 'acc-unit-trans');
    assert.equal(r2.newTrades.length, 0);
    assert.equal(r2.updatedTrades.length, 1);
    assert.equal(r2.updatedTrades[0].status, 'Win');
    assert.equal(r2.updatedTrades[0].netPnl, 443);
    assert.equal(r2.updatedTrades[0].stopLoss, 1.082);
  });

  await test('groupMT5DealsToTrades merges partial closes and splits inout reversal by positionId', () => {
    const res = groupMT5DealsToTrades(
      {
        source: 'python',
        isFinalBatch: true,
        account: { login: '887766', company: 'TestBroker', currency: 'USD', balance: 11200, equity: 11200 },
        positions: [],
        deals: [
          { deal: '101', ticket: '101', order: '11', positionId: '501', symbol: 'XAUUSD', type: 'buy', direction: 'in', volume: 1.0, price: 2640, sl: 2630, tp: 2670, profit: 0, commission: -7, fee: 0, swap: 0, time: '2026.12.20 09:00:00' },
          { deal: '102', ticket: '102', order: '12', positionId: '501', symbol: 'XAUUSD', type: 'sell', direction: 'out', volume: 0.4, price: 2648, profit: 320, commission: 0, fee: 0, swap: -0.5, time: '2026.12.20 10:00:00' },
          { deal: '103', ticket: '103', order: '13', positionId: '501', symbol: 'XAUUSD', type: 'sell', direction: 'out', volume: 0.6, price: 2655, profit: 900, commission: 0, fee: 0, swap: -1.0, time: '2026.12.20 11:00:00' },
          { deal: '201', ticket: '201', order: '21', positionId: '601', symbol: 'USDJPY', type: 'buy', direction: 'in', volume: 1.0, price: 154.2, sl: 153.7, profit: 0, commission: -3.5, fee: 0, swap: 0, time: '2026.12.21 02:00:00' },
          { deal: '202', ticket: '202', order: '22', positionId: '601', symbol: 'USDJPY', type: 'sell', direction: 'inout', volume: 2.0, price: 153.95, profit: -162.39, commission: -3.5, fee: 0, swap: 0, time: '2026.12.21 05:00:00' },
          { deal: '203', ticket: '203', order: '23', positionId: '601', symbol: 'USDJPY', type: 'buy', direction: 'out', volume: 1.0, price: 153.65, profit: 195.25, commission: -3.5, fee: 0, swap: 0, time: '2026.12.21 08:00:00' },
        ],
      },
      [],
      'acc-unit-rev'
    );
    const gold = res.newTrades.find((t) => t.symbol === 'XAUUSD');
    const jpyLegs = res.newTrades.filter((t) => t.symbol === 'USDJPY');
    assert.ok(gold && gold.executions.length === 3 && gold.grossPnl === 1220 && gold.stopLoss === 2630);
    assert.equal(jpyLegs.length, 2, `Expected inout reversal to split into 2 USDJPY trades, got ${jpyLegs.length}`);
  });
}

async function runHttpTests() {
  console.log(`\n[2] Live HTTP API Tests (${BASE_URL})`);

  let connectionId = null;
  let apiKey = null;
  let accountId = null;
  let sse = null;

  try {
    await test('GET /api/health returns 200 ok', async () => {
      const res = await fetch(`${BASE_URL}/api/health`);
      assert.equal(res.status, 200);
      const data = await res.json();
      assert.equal(data.ok, true);
    });

    await test('POST /api/mt5/connections creates connection & reveals one-time key', async () => {
      const res = await fetch(`${BASE_URL}/api/mt5/connections`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'E2E Test MT5 Account',
          broker: 'IC Markets Test',
        }),
      });
      assert.ok(res.status === 200 || res.status === 201, `Expected 200/201, got ${res.status}`);
      const data = await res.json();
      assert.ok(data.connection?.id, 'connection.id required');
      assert.ok(data.apiKey && data.apiKey.startsWith('tz_mt5_'), 'apiKey must start with tz_mt5_');
      connectionId = data.connection.id;
      accountId = data.connection.accountId;
      apiKey = data.apiKey;
    });

    await test('GET /api/mt5/connections lists safe masked key (never plaintext)', async () => {
      const res = await fetch(`${BASE_URL}/api/mt5/connections`);
      assert.equal(res.status, 200);
      const data = await res.json();
      const list = Array.isArray(data) ? data : data.connections || [];
      const found = list.find((c) => c.id === connectionId);
      assert.ok(found, 'Created connection must appear in list');
      const preview = found.apiKeyPreview || found.keyPreview;
      assert.ok(preview && preview !== apiKey, 'apiKeyPreview must be masked');
      assert.ok(!found.apiKeyHash, 'apiKeyHash must never leak in GET');
      assert.ok(!JSON.stringify(found).includes(apiKey), 'Plaintext key must never leak in GET');
    });

    await test('POST /api/mt5/sync rejects wrong key with 401', async () => {
      const res = await fetch(`${BASE_URL}/api/mt5/sync`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-MT5-Key': 'tz_mt5_wrong_key_0000' },
        body: JSON.stringify({
          source: 'ea',
          isFinalBatch: true,
          account: { login: '123456', balance: 10000, equity: 10000 },
          positions: [],
          deals: [],
        }),
      });
      assert.equal(res.status, 401);
    });

    await test('POST /api/mt5/sync rejects missing key with 401', async () => {
      const res = await fetch(`${BASE_URL}/api/mt5/sync`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ source: 'ea', isFinalBatch: true, account: {}, positions: [], deals: [] }),
      });
      assert.equal(res.status, 401);
    });

    // Open SSE listener BEFORE live sync
    sse = await openSseListener(`${BASE_URL}/api/mt5/stream`);

    const syncDeals = [
      {
        deal: '995001',
        ticket: '995001',
        order: '994001',
        positionId: '993001',
        symbol: 'XAUUSD',
        type: 'buy',
        direction: 'in',
        volume: 0.5,
        price: 2650.0,
        sl: 2640.0,
        tp: 2675.0,
        profit: 0,
        commission: -3.5,
        fee: 0,
        swap: 0,
        time: '2026.12.22 09:00:00',
        comment: 'E2E closed win',
        magic: 42,
      },
      {
        deal: '995002',
        ticket: '995002',
        order: '994002',
        positionId: '993001',
        symbol: 'XAUUSD',
        type: 'sell',
        direction: 'out',
        volume: 0.5,
        price: 2662.0,
        sl: 0,
        tp: 0,
        profit: 600.0,
        commission: -3.5,
        fee: 0,
        swap: 0,
        time: '2026.12.22 10:30:00',
        comment: 'TP',
        magic: 42,
      },
      {
        deal: '995003',
        ticket: '995003',
        order: '994003',
        positionId: '993002',
        symbol: 'EURUSD',
        type: 'sell',
        direction: 'in',
        volume: 1.0,
        price: 1.087,
        sl: 1.0895,
        tp: 1.082,
        profit: 0,
        commission: -3.5,
        fee: 0,
        swap: 0,
        time: '2026.12.22 11:00:00',
        comment: 'E2E open->closed',
        magic: 42,
      },
    ];

    const openPos = [
      {
        ticket: '993002',
        positionId: '993002',
        symbol: 'EURUSD',
        type: 'sell',
        volume: 1.0,
        openPrice: 1.087,
        marketPrice: 1.086,
        sl: 1.0895,
        tp: 1.082,
        profit: 100.0,
        swap: 0,
        commission: 0,
        openTime: '2026.12.22 11:00:00',
        comment: 'E2E open->closed',
        magic: 42,
      },
    ];

    await test('POST /api/mt5/sync with valid X-MT5-Key -> 200 & broadcasts SSE mt5_sync', async () => {
      const res = await fetch(`${BASE_URL}/api/mt5/sync`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-MT5-Key': apiKey },
        body: JSON.stringify({
          source: 'ea',
          isFinalBatch: true,
          account: {
            login: '55443322',
            name: 'E2E Trader',
            company: 'IC Markets Test',
            server: 'ICMarketsSC-Demo',
            currency: 'USD',
            leverage: 100,
            balance: 10593.0,
            equity: 10693.0,
            margin: 250.0,
            freeMargin: 10443.0,
            tradeMode: 'demo',
          },
          positions: openPos,
          deals: syncDeals,
        }),
      });
      assert.equal(res.status, 200);
      const data = await res.json();
      assert.equal(data.ok, true);
      assert.equal(data.imported, 2, `Expected 2 imported (1 closed + 1 open), got ${JSON.stringify(data)}`);
      assert.equal(data.openPositions, 1);

      const sseEvt = await sse.waitForEvent('mt5_sync', 4000);
      assert.ok(sseEvt, 'Expected SSE mt5_sync event');
    });

    await test('POST /api/mt5/sync duplicate resend -> skipped=2, imported=0', async () => {
      const res = await fetch(`${BASE_URL}/api/mt5/sync`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-MT5-Key': apiKey },
        body: JSON.stringify({
          source: 'ea',
          isFinalBatch: true,
          account: {
            login: '55443322',
            name: 'E2E Trader',
            company: 'IC Markets Test',
            server: 'ICMarketsSC-Demo',
            currency: 'USD',
            leverage: 100,
            balance: 10593.0,
            equity: 10693.0,
            margin: 250.0,
            freeMargin: 10443.0,
            tradeMode: 'demo',
          },
          positions: openPos,
          deals: syncDeals,
        }),
      });
      assert.equal(res.status, 200);
      const data = await res.json();
      assert.equal(data.imported, 0);
      assert.equal(data.updated, 0);
      assert.equal(data.skipped, 2);
    });

    await test('Open position closing transitions to closed Win in /api/state', async () => {
      const closingDeal = {
        deal: '995004',
        ticket: '995004',
        order: '994004',
        positionId: '993002',
        symbol: 'EURUSD',
        type: 'buy',
        direction: 'out',
        volume: 1.0,
        price: 1.084,
        sl: 0,
        tp: 0,
        profit: 300.0,
        commission: -3.5,
        fee: 0,
        swap: 0,
        time: '2026.12.22 12:30:00',
        comment: 'TP close',
        magic: 42,
      };
      const res = await fetch(`${BASE_URL}/api/mt5/sync`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-MT5-Key': apiKey },
        body: JSON.stringify({
          source: 'ea',
          isFinalBatch: true,
          account: {
            login: '55443322',
            company: 'IC Markets Test',
            server: 'ICMarketsSC-Demo',
            currency: 'USD',
            balance: 10889.5,
            equity: 10889.5,
          },
          positions: [],
          deals: [...syncDeals, closingDeal],
        }),
      });
      assert.equal(res.status, 200);
      const data = await res.json();
      assert.equal(data.imported, 0);
      assert.equal(data.updated, 1);
      assert.equal(data.openPositions, 0);

      const stateRes = await fetch(`${BASE_URL}/api/state`);
      assert.equal(stateRes.status, 200);
      const state = await stateRes.json();
      const transitioned = (state.trades || []).find(
        (t) => t.accountId === accountId && String(t.mt5PositionId) === '993002'
      );
      assert.ok(transitioned, 'Transitioned trade must exist in /api/state');
      assert.equal(transitioned.status, 'Win');
      assert.equal(transitioned.netPnl, 293);
    });

    await test('POST /api/mt5/import-report accepts base64 UTF-16 LE HTML report', async () => {
      const buf = encodeUtf16LeWithBom(buildRealisticMt5Html());
      const res = await fetch(`${BASE_URL}/api/mt5/import-report`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          connectionId,
          accountId,
          accountName: 'E2E Test MT5 Account',
          broker: 'IC Markets Test',
          contentBase64: buf.toString('base64'),
          hideDemoTrades: false,
        }),
      });
      assert.equal(res.status, 200);
      const data = await res.json();
      assert.equal(data.ok, true);
      assert.ok(data.newTradesCount >= 4, `Expected >= 4 imported trades, got ${JSON.stringify(data)}`);
    });

    await test('GET /api/mt5/downloads/* serves allowlisted files and blocks traversal', async () => {
      for (const file of ['TradeZellaBridge.mq5', 'mt5_local_sync.py', 'README.md']) {
        const res = await fetch(`${BASE_URL}/api/mt5/downloads/${file}`);
        assert.equal(res.status, 200, `Download failed for ${file}`);
        const text = await res.text();
        assert.ok(text.length > 200, `File ${file} looks unexpectedly empty`);
      }
      const bad = await fetch(`${BASE_URL}/api/mt5/downloads/..%2F..%2Fserver.js`);
      assert.ok(bad.status === 400 || bad.status === 403 || bad.status === 404, `Traversal should be rejected, got ${bad.status}`);
      const unknown = await fetch(`${BASE_URL}/api/mt5/downloads/test_mt5_sync.mjs`);
      assert.ok(unknown.status === 403 || unknown.status === 404, `Non-allowlisted file should be rejected, got ${unknown.status}`);
    });
  } finally {
    if (sse) sse.close();
    if (connectionId) {
      await test('Cleanup: DELETE /api/mt5/connections/:id?removeTrades=true', async () => {
        const res = await fetch(`${BASE_URL}/api/mt5/connections/${connectionId}?removeTrades=true`, {
          method: 'DELETE',
        });
        assert.equal(res.status, 200);
      });
    }
  }
}

async function main() {
  console.log('=== TradeZella Pro MT5 Integration Test Suite ===');
  await runUnitTests();
  if (!SKIP_HTTP) {
    await runHttpTests();
  } else {
    console.log('\n[2] Skipping live HTTP tests (SKIP_HTTP=1)');
  }
  console.log(`\nResults: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error('Fatal test runner error:', err);
  process.exit(1);
});
