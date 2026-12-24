#!/usr/bin/env python3
"""
TradeZella Pro — MetaTrader 5 Local Python Sync Bridge (Windows).

Uses the official `MetaTrader5` Python package and Python stdlib only
(`urllib.request`, `json`, `argparse`, `datetime`, `time`, `os`, `sys`).
Zero extra HTTP dependencies required.

Usage:
    pip install MetaTrader5
    python mt5_local_sync.py --url http://127.0.0.1:8080/api/mt5/sync --key tz_mt5_...

Optional environment variables for headless/auto-login:
    MT5_LOGIN      Numeric MT5 account login
    MT5_PASSWORD   MT5 investor (read-only) password recommended
    MT5_SERVER     Broker server name (e.g. ICMarketsSC-Demo)
    MT5_PATH       Optional path to terminal64.exe
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import signal
import sys
import time
import urllib.error
import urllib.request
from typing import Any

# Graceful shutdown flag for Ctrl+C / SIGTERM
_RUNNING = True


def _handle_signal(signum: int, _frame: Any) -> None:
    global _RUNNING
    _RUNNING = False
    print(f"\n[mt5-bridge] Received signal {signum}, stopping cleanly...", flush=True)


def _import_mt5():
    """Import MetaTrader5 package with a friendly cross-platform error."""
    try:
        import MetaTrader5 as mt5  # type: ignore[import-not-found]
        return mt5
    except ImportError:
        print(
            "[mt5-bridge] ERROR: The 'MetaTrader5' Python package is not installed or unavailable on this OS.\n"
            "  • The official MetaTrader5 package only runs on 64-bit Windows with MetaTrader 5 Desktop installed.\n"
            "  • Install on Windows: pip install MetaTrader5\n"
            "  • On macOS/Linux (or VPS), use the TradeZellaBridge.mq5 Expert Advisor or upload an MT5 HTML/CSV report.",
            file=sys.stderr,
        )
        return None


def _format_timestamp(unix_seconds: int | float | None) -> str:
    """Format MT5 unix seconds into standard MT5 dot timestamp (YYYY.MM.DD HH:MM:SS)."""
    if not unix_seconds or unix_seconds <= 0:
        return ""
    return dt.datetime.fromtimestamp(float(unix_seconds), tz=dt.timezone.utc).strftime(
        "%Y.%m.%d %H:%M:%S"
    )


def _map_trade_mode(mt5: Any, mode: int | None) -> str:
    if mode == getattr(mt5, "ACCOUNT_TRADE_MODE_REAL", 2):
        return "real"
    if mode == getattr(mt5, "ACCOUNT_TRADE_MODE_CONTEST", 1):
        return "contest"
    return "demo"


def _map_deal_type(mt5: Any, dtype: int | None) -> str:
    mapping = {
        getattr(mt5, "DEAL_TYPE_BUY", 0): "buy",
        getattr(mt5, "DEAL_TYPE_SELL", 1): "sell",
        getattr(mt5, "DEAL_TYPE_BALANCE", 2): "balance",
        getattr(mt5, "DEAL_TYPE_CREDIT", 3): "credit",
        getattr(mt5, "DEAL_TYPE_CHARGE", 4): "charge",
        getattr(mt5, "DEAL_TYPE_CORRECTION", 5): "correction",
        getattr(mt5, "DEAL_TYPE_BONUS", 6): "bonus",
        getattr(mt5, "DEAL_TYPE_COMMISSION", 7): "commission",
        getattr(mt5, "DEAL_TYPE_COMMISSION_DAILY", 8): "commission",
        getattr(mt5, "DEAL_TYPE_COMMISSION_MONTHLY", 9): "commission",
        getattr(mt5, "DEAL_TYPE_COMMISSION_AGENT_DAILY", 10): "commission",
        getattr(mt5, "DEAL_TYPE_COMMISSION_AGENT_MONTHLY", 11): "commission",
        getattr(mt5, "DEAL_TYPE_INTEREST", 12): "interest",
        getattr(mt5, "DEAL_TYPE_BUY_CANCELED", 13): "canceled",
        getattr(mt5, "DEAL_TYPE_SELL_CANCELED", 14): "canceled",
    }
    return mapping.get(dtype, "other")


def _map_deal_entry(mt5: Any, entry: int | None) -> str:
    mapping = {
        getattr(mt5, "DEAL_ENTRY_IN", 0): "in",
        getattr(mt5, "DEAL_ENTRY_OUT", 1): "out",
        getattr(mt5, "DEAL_ENTRY_INOUT", 2): "inout",
        getattr(mt5, "DEAL_ENTRY_OUT_BY", 3): "out_by",
    }
    return mapping.get(entry, "in")


def _safe_float(value: Any, digits: int | None = None) -> float:
    try:
        num = float(value or 0.0)
        if num != num or num in (float("inf"), float("-inf")):
            return 0.0
        return round(num, digits) if digits is not None else num
    except (TypeError, ValueError):
        return 0.0


def init_mt5_terminal(mt5: Any, debug: bool = False) -> bool:
    """Initialize MT5 terminal using optional MT5_LOGIN/MT5_PASSWORD/MT5_SERVER env vars."""
    init_kwargs: dict[str, Any] = {}
    terminal_path = os.environ.get("MT5_PATH", "").strip()
    if terminal_path:
        init_kwargs["path"] = terminal_path

    raw_login = os.environ.get("MT5_LOGIN", "").strip()
    password = os.environ.get("MT5_PASSWORD", "")
    server = os.environ.get("MT5_SERVER", "").strip()

    if raw_login or password or server:
        if not (raw_login and password and server):
            print(
                "[mt5-bridge] WARNING: Partial MT5_LOGIN/MT5_PASSWORD/MT5_SERVER env vars set. "
                "Provide all three, or unset all three to attach to the already logged-in terminal.",
                file=sys.stderr,
            )
        else:
            try:
                init_kwargs["login"] = int(raw_login)
                init_kwargs["password"] = password
                init_kwargs["server"] = server
            except ValueError:
                print(
                    f"[mt5-bridge] ERROR: MT5_LOGIN must be numeric (got invalid value).",
                    file=sys.stderr,
                )
                return False

    if debug:
        safe_keys = {k: ("***" if k == "password" else v) for k, v in init_kwargs.items()}
        print(f"[mt5-bridge] Calling mt5.initialize({safe_keys})", flush=True)

    if not mt5.initialize(**init_kwargs):
        err = mt5.last_error()
        print(
            f"[mt5-bridge] ERROR: Failed to initialize MetaTrader 5 terminal: {err}\n"
            "  • Ensure MetaTrader 5 Desktop is open and logged in on this Windows machine.\n"
            "  • If using MT5_PATH, verify it points to terminal64.exe.",
            file=sys.stderr,
        )
        return False

    return True


def build_account_payload(mt5: Any) -> dict[str, Any]:
    info = mt5.account_info()
    if info is None:
        raise RuntimeError(f"mt5.account_info() returned None: {mt5.last_error()}")

    return {
        "login": str(getattr(info, "login", "")),
        "name": str(getattr(info, "name", "") or ""),
        "company": str(getattr(info, "company", "") or ""),
        "server": str(getattr(info, "server", "") or ""),
        "currency": str(getattr(info, "currency", "USD") or "USD"),
        "leverage": int(getattr(info, "leverage", 0) or 0),
        "balance": _safe_float(getattr(info, "balance", 0.0), 2),
        "equity": _safe_float(getattr(info, "equity", 0.0), 2),
        "margin": _safe_float(getattr(info, "margin", 0.0), 2),
        "freeMargin": _safe_float(getattr(info, "margin_free", 0.0), 2),
        "tradeMode": _map_trade_mode(mt5, getattr(info, "trade_mode", None)),
    }


def build_positions_payload(mt5: Any) -> list[dict[str, Any]]:
    raw_positions = mt5.positions_get()
    if raw_positions is None:
        return []

    positions: list[dict[str, Any]] = []
    pos_type_sell = getattr(mt5, "POSITION_TYPE_SELL", 1)

    for p in raw_positions:
        ticket = getattr(p, "ticket", 0)
        pos_id = getattr(p, "identifier", ticket)
        positions.append(
            {
                "ticket": str(ticket),
                "positionId": str(pos_id),
                "symbol": str(getattr(p, "symbol", "") or ""),
                "type": "sell" if getattr(p, "type", 0) == pos_type_sell else "buy",
                "volume": _safe_float(getattr(p, "volume", 0.0), 4),
                "openPrice": _safe_float(getattr(p, "price_open", 0.0), 8),
                "marketPrice": _safe_float(getattr(p, "price_current", 0.0), 8),
                "sl": _safe_float(getattr(p, "sl", 0.0), 8),
                "tp": _safe_float(getattr(p, "tp", 0.0), 8),
                "profit": _safe_float(getattr(p, "profit", 0.0), 2),
                "swap": _safe_float(getattr(p, "swap", 0.0), 2),
                "commission": 0.0,
                "openTime": _format_timestamp(getattr(p, "time", 0)),
                "comment": str(getattr(p, "comment", "") or ""),
                "magic": int(getattr(p, "magic", 0) or 0),
            }
        )

    return positions


def build_deals_payload(
    mt5: Any, lookback_days: int
) -> list[dict[str, Any]]:
    now_utc = dt.datetime.now(dt.timezone.utc)
    if lookback_days <= 0:
        from_dt = dt.datetime(2000, 1, 1, tzinfo=dt.timezone.utc)
    else:
        from_dt = now_utc - dt.timedelta(days=lookback_days)
    # +1 day buffer avoids broker timezone shifts dropping recent deals
    to_dt = now_utc + dt.timedelta(days=1)

    # Fetch historical orders for SL/TP fallback lookup
    order_sltp: dict[str, tuple[float, float]] = {}
    raw_orders = mt5.history_orders_get(from_dt, to_dt)
    if raw_orders:
        for o in raw_orders:
            oticket = str(getattr(o, "ticket", ""))
            sl = _safe_float(getattr(o, "sl", 0.0), 8)
            tp = _safe_float(getattr(o, "tp", 0.0), 8)
            if oticket and (sl > 0.0 or tp > 0.0):
                order_sltp[oticket] = (sl, tp)

    raw_deals = mt5.history_deals_get(from_dt, to_dt)
    if raw_deals is None:
        raise RuntimeError(f"mt5.history_deals_get() failed: {mt5.last_error()}")

    deals: list[dict[str, Any]] = []
    for d in raw_deals:
        ticket = str(getattr(d, "ticket", ""))
        order = str(getattr(d, "order", ""))
        sl, tp = order_sltp.get(order, (0.0, 0.0))

        deals.append(
            {
                "deal": ticket,
                "ticket": ticket,
                "order": order,
                "positionId": str(getattr(d, "position_id", "")),
                "symbol": str(getattr(d, "symbol", "") or ""),
                "type": _map_deal_type(mt5, getattr(d, "type", None)),
                "direction": _map_deal_entry(mt5, getattr(d, "entry", None)),
                "volume": _safe_float(getattr(d, "volume", 0.0), 4),
                "price": _safe_float(getattr(d, "price", 0.0), 8),
                "sl": sl,
                "tp": tp,
                "profit": _safe_float(getattr(d, "profit", 0.0), 2),
                "commission": _safe_float(getattr(d, "commission", 0.0), 2),
                "fee": _safe_float(getattr(d, "fee", 0.0), 2),
                "swap": _safe_float(getattr(d, "swap", 0.0), 2),
                "time": _format_timestamp(getattr(d, "time", 0)),
                "comment": str(getattr(d, "comment", "") or ""),
                "magic": int(getattr(d, "magic", 0) or 0),
            }
        )

    return deals


def post_payload(
    url: str,
    api_key: str,
    payload: dict[str, Any],
    timeout_sec: int = 15,
    debug: bool = False,
) -> dict[str, Any]:
    body = json.dumps(payload, separators=(",", ":")).encode("utf-8")
    req = urllib.request.Request(
        url=url,
        data=body,
        method="POST",
        headers={
            "Content-Type": "application/json",
            "X-MT5-Key": api_key,
            "User-Agent": "TradeZella-MT5-PythonBridge/1.0",
        },
    )

    if debug:
        print(
            f"[mt5-bridge] POST {url} bytes={len(body)} deals={len(payload.get('deals', []))} "
            f"positions={len(payload.get('positions', []))} final={payload.get('isFinalBatch')}",
            flush=True,
        )

    try:
        with urllib.request.urlopen(req, timeout=timeout_sec) as resp:
            raw = resp.read().decode("utf-8", errors="replace")
            return json.loads(raw) if raw.strip() else {"ok": True}
    except urllib.error.HTTPError as exc:
        err_body = exc.read().decode("utf-8", errors="replace")[:300]
        if exc.code in (401, 403):
            raise RuntimeError(
                f"Authentication failed (HTTP {exc.code}). Verify --key matches your TradeZella MT5 Sync Key."
            ) from exc
        raise RuntimeError(f"Server returned HTTP {exc.code}: {err_body}") from exc
    except urllib.error.URLError as exc:
        raise RuntimeError(f"Cannot reach {url}: {exc.reason}") from exc


def run_sync_cycle(
    mt5: Any,
    url: str,
    api_key: str,
    lookback_days: int,
    batch_size: int,
    include_deals: bool = True,
    debug: bool = False,
) -> None:
    account = build_account_payload(mt5)
    positions = build_positions_payload(mt5)
    deals = build_deals_payload(mt5, lookback_days) if include_deals else []

    if not deals:
        payload = {
            "source": "python",
            "isFinalBatch": True,
            "account": account,
            "positions": positions,
            "deals": [],
        }
        res = post_payload(url, api_key, payload, debug=debug)
        print(
            f"[mt5-bridge] Heartbeat OK | login={account['login']} bal={account['balance']} "
            f"eq={account['equity']} openPos={len(positions)} imported={res.get('imported', 0)} "
            f"updated={res.get('updated', 0)}",
            flush=True,
        )
        return

    step = max(1, min(1000, batch_size))
    total_imported = 0
    total_updated = 0
    total_skipped = 0

    for start in range(0, len(deals), step):
        chunk = deals[start : start + step]
        is_final = (start + step) >= len(deals)
        payload = {
            "source": "python",
            "isFinalBatch": is_final,
            "account": account,
            "positions": positions if is_final else [],
            "deals": chunk,
        }
        res = post_payload(url, api_key, payload, debug=debug)
        total_imported += int(res.get("imported", 0) or 0)
        total_updated += int(res.get("updated", 0) or 0)
        total_skipped += int(res.get("skipped", 0) or 0)

    print(
        f"[mt5-bridge] Sync OK | login={account['login']} deals={len(deals)} openPos={len(positions)} "
        f"imported={total_imported} updated={total_updated} skipped={total_skipped} "
        f"bal={account['balance']} {account['currency']}",
        flush=True,
    )


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Sync MetaTrader 5 Desktop account & trade history to TradeZella Pro."
    )
    parser.add_argument(
        "--url",
        default=os.environ.get("MT5_SYNC_URL", "http://127.0.0.1:8080/api/mt5/sync"),
        help="TradeZella MT5 sync endpoint URL (default: http://127.0.0.1:8080/api/mt5/sync)",
    )
    parser.add_argument(
        "--key",
        default=os.environ.get("MT5_SYNC_KEY", ""),
        help="TradeZella MT5 Sync API key (or set MT5_SYNC_KEY env var)",
    )
    parser.add_argument(
        "--lookback-days",
        type=int,
        default=365,
        help="Initial history lookback window in days; 0 = all history (default: 365)",
    )
    parser.add_argument(
        "--interval",
        type=int,
        default=15,
        help="Polling interval in seconds (default: 15)",
    )
    parser.add_argument(
        "--once",
        action="store_true",
        help="Perform a single sync pass and exit",
    )
    parser.add_argument(
        "--batch-size",
        type=int,
        default=200,
        help="Number of deals per HTTP request batch (default: 200)",
    )
    parser.add_argument(
        "--debug",
        action="store_true",
        help="Enable verbose debug logging",
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)

    if not args.key.strip():
        print(
            "[mt5-bridge] ERROR: Missing API key. Pass --key tz_mt5_... or set MT5_SYNC_KEY env var.\n"
            "  Never enter your MT5 master password into TradeZella — only use the Sync API Key.",
            file=sys.stderr,
        )
        return 2

    if not args.url.strip().startswith(("http://", "https://")):
        print(
            f"[mt5-bridge] ERROR: Invalid --url '{args.url}'. Must start with http:// or https://",
            file=sys.stderr,
        )
        return 2

    mt5 = _import_mt5()
    if mt5 is None:
        return 1

    signal.signal(signal.SIGINT, _handle_signal)
    if hasattr(signal, "SIGTERM"):
        signal.signal(signal.SIGTERM, _handle_signal)

    if not init_mt5_terminal(mt5, debug=args.debug):
        return 1

    try:
        term = mt5.terminal_info()
        print(
            f"[mt5-bridge] Connected to MT5 terminal "
            f"(build={getattr(term, 'build', '?')}, connected={getattr(term, 'connected', '?')})",
            flush=True,
        )

        # First pass: full lookback history
        run_sync_cycle(
            mt5=mt5,
            url=args.url.strip(),
            api_key=args.key.strip(),
            lookback_days=args.lookback_days,
            batch_size=args.batch_size,
            include_deals=True,
            debug=args.debug,
        )

        if args.once:
            return 0

        interval = max(2, args.interval)
        print(
            f"[mt5-bridge] Polling every {interval}s (Ctrl+C to stop). Recent deals window: 7 days.",
            flush=True,
        )

        while _RUNNING:
            for _ in range(interval * 2):
                if not _RUNNING:
                    break
                time.sleep(0.5)
            if not _RUNNING:
                break
            try:
                run_sync_cycle(
                    mt5=mt5,
                    url=args.url.strip(),
                    api_key=args.key.strip(),
                    lookback_days=7,
                    batch_size=args.batch_size,
                    include_deals=True,
                    debug=args.debug,
                )
            except Exception as exc:  # keep polling across transient network hiccups
                print(f"[mt5-bridge] Sync error (will retry): {exc}", file=sys.stderr, flush=True)

        return 0
    except Exception as exc:
        print(f"[mt5-bridge] FATAL: {exc}", file=sys.stderr)
        return 1
    finally:
        mt5.shutdown()
        print("[mt5-bridge] MT5 terminal connection closed.", flush=True)


if __name__ == "__main__":
    sys.exit(main())
