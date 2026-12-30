import { z } from "zod";

export interface Candle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

const contractSchema = z.object({
  symbol: z.string(),
  status: z.string().optional(),
  quoteAsset: z.string().optional(),
  underlying: z.string().optional()
});
const exchangeInfoSchema = z.object({ contracts: z.array(z.unknown()).optional() });

export class ToobitMarketDataError extends Error {
  constructor(message: string, public code: string) { super(message); }
}

const intervals: Record<string, string> = {
  "1min": "1m", "5min": "5m", "15min": "15m", "30min": "30m",
  "1h": "1h", "4h": "4h", "1day": "1d"
};
const intervalMilliseconds: Record<string, number> = {
  "1min": 60_000, "5min": 300_000, "15min": 900_000, "30min": 1_800_000,
  "1h": 3_600_000, "4h": 14_400_000, "1day": 86_400_000
};

export class ToobitFuturesClient {
  constructor(private base = process.env.TOOBIT_API_BASE_URL ?? "https://api.toobit.com") {}

  private async get(path: string, params: Record<string, string> = {}): Promise<unknown> {
    const url = new URL(path, this.base);
    url.search = new URLSearchParams(params).toString();
    let response: Response;
    try {
      response = await fetch(url, { signal: AbortSignal.timeout(15000) });
    } catch {
      throw new ToobitMarketDataError("Unable to reach Toobit market-data API", "TOOBIT_NETWORK_ERROR");
    }
    if (!response.ok) throw new ToobitMarketDataError("Toobit HTTP " + response.status, "TOOBIT_UPSTREAM_HTTP");
    try { return await response.json(); }
    catch { throw new ToobitMarketDataError("Invalid JSON from Toobit", "TOOBIT_INVALID_RESPONSE"); }
  }

  async markets(query = "") {
    const raw = exchangeInfoSchema.safeParse(await this.get("/api/v1/exchangeInfo"));
    if (!raw.success) throw new ToobitMarketDataError("Toobit exchange information is malformed", "TOOBIT_INVALID_EXCHANGE_INFO");
    const q = query.trim().toUpperCase();
    return (raw.data.contracts ?? []).flatMap(item => {
      const parsed = contractSchema.safeParse(item);
      if (!parsed.success) return [];
      const c = parsed.data;
      if (c.status !== "TRADING" || c.quoteAsset !== "USDT" || !c.symbol.endsWith("-SWAP-USDT")) return [];
      if (q && !c.symbol.toUpperCase().includes(q) && !(c.underlying ?? "").toUpperCase().includes(q)) return [];
      return [{ symbol: c.symbol, underlying: c.underlying ?? c.symbol.split("-")[0], quoteAsset: "USDT", status: c.status }];
    });
  }

  async candles(symbol: string, timeframe = "5min", limit = 300): Promise<Candle[]> {
    if (!/^[A-Z0-9]+-SWAP-USDT$/i.test(symbol)) {
      throw new ToobitMarketDataError("Use a Toobit USDT-M contract symbol such as BTC-SWAP-USDT", "INVALID_TOOBIT_SYMBOL");
    }
    const interval = intervals[timeframe];
    if (!interval) throw new ToobitMarketDataError("Unsupported Toobit timeframe", "INVALID_TIMEFRAME");
    const boundedLimit = Math.min(Math.max(limit, 50), 1000);
    // Toobit returns only the newest candle when both time bounds are omitted,
    // even if limit is larger. Request an explicit historical window so the
    // analysis engine receives the full indicator warm-up dataset.
    const endTime = Date.now();
    const startTime = endTime - intervalMilliseconds[timeframe] * boundedLimit;
    const raw = await this.get("/quote/v1/klines", {
      symbol: symbol.toUpperCase(), interval,
      startTime: String(startTime), endTime: String(endTime), limit: String(boundedLimit)
    });
    if (!Array.isArray(raw)) throw new ToobitMarketDataError("Toobit returned an invalid candle payload", "TOOBIT_INVALID_CANDLES");
    const parsed: Candle[] = raw.flatMap((row): Candle[] => {
      if (!Array.isArray(row) || row.length < 6) return [];
      const [time, open, high, low, close, volume] = row;
      const candle = {
        time: Math.floor(Number(time) / 1000),
        open: Number(open), high: Number(high), low: Number(low),
        close: Number(close), volume: Number(volume)
      };
      if (![candle.time, candle.open, candle.high, candle.low, candle.close, candle.volume].every(Number.isFinite) ||
          candle.time <= 0 || candle.open <= 0 || candle.close <= 0 || candle.low <= 0 || candle.volume < 0 ||
          candle.high < Math.max(candle.open, candle.close) || candle.low > Math.min(candle.open, candle.close) ||
          candle.high < candle.low) return [];
      return [candle];
    });
    const unique = new Map<number, Candle>();
    for (const candle of parsed) unique.set(candle.time, candle);
    const candles = [...unique.values()].sort((a, b) => a.time - b.time);
    if (candles.length < 210) {
      throw new ToobitMarketDataError("Toobit returned fewer than 210 valid unique candles", "TOOBIT_INSUFFICIENT_DATA");
    }
    return candles;
  }
}
