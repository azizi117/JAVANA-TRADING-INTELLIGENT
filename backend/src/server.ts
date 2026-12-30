import "dotenv/config";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import { z } from "zod";
import { ToobitFuturesClient, ToobitMarketDataError } from "./market-data/toobitFutures.js";
import { analyzeMarket } from "../../engine/confirmation/engine.js";
import { persistAnalysis } from "./database/persistence.js";
import { pool } from "./database/pool.js";

const app = express();
const market = new ToobitFuturesClient();
const port = Number(process.env.PORT ?? 10000);
const timeframes = ["1min", "5min", "15min", "30min", "1h", "4h", "1day"] as const;

app.use(helmet());
const allowedOrigins = new Set([
  "https://azizi117.github.io",
  "http://localhost:5173",
  "http://127.0.0.1:5173",
  ...(process.env.CORS_ORIGIN ?? "").split(",").map(value => value.trim()).filter(Boolean)
]);
app.use(cors({
  origin: (origin, callback) => {
    if (!origin || allowedOrigins.has(origin)) return callback(null, true);
    return callback(new Error("Origin is not allowed by CORS"));
  }
}));
app.use(express.json({ limit: "32kb" }));

// Root and short health aliases make the deployed API easy to verify in a browser.
const healthHandler = async (_q: express.Request, r: express.Response) => {
  let database: "connected" | "not_configured" | "unavailable" = "not_configured";
  if (pool) {
    try { await pool.query("SELECT 1"); database = "connected"; }
    catch { database = "unavailable"; }
  }
  const ready = database === "connected";
  r.status(200).json({
    ok: true,
    ready,
    service: "JAVANA TRADING INTELLIGENT",
    mode: "PAPER_ONLY",
    marketDataProvider: "TOOBIT_USDT_M_FUTURES",
    marketDataPublicApi: true,
    database,
    endpoints: ["/api/health", "/health", "/api/markets", "/api/analysis/:symbol"],
    time: new Date().toISOString()
  });
};
app.get("/", healthHandler);
app.get("/health", healthHandler);
app.get("/api/health", healthHandler);

/* previous health handler removed */
/*
app.get("/api/health", async (_q, r) => {
  let database: "connected" | "not_configured" | "unavailable" = "not_configured";
  if (pool) {
    try { await pool.query("SELECT 1"); database = "connected"; }
    catch { database = "unavailable"; }
  }
  const ready = database === "connected";
  // Liveness must remain healthy while optional dependencies recover; report DB readiness separately.
  r.status(200).json({
    ok: true,
    ready,
    service: "JAVANA TRADING INTELLIGENT",
    mode: "PAPER_ONLY",
    marketDataProvider: "TOOBIT_USDT_M_FUTURES",
    marketDataPublicApi: true,
    database,
    time: new Date().toISOString()
  });
});
*/

app.get("/api/markets", async (_q, r, n) => {
  try { r.json({ source: "Toobit USDT-M Futures", markets: await market.markets() }); }
  catch (e) { n(e); }
});

app.get("/api/markets/search", async (q, r, n) => {
  try {
    const query = z.string().max(30).default("").parse(q.query.q);
    r.json({ source: "Toobit USDT-M Futures", markets: await market.markets(query) });
  } catch (e) { n(e); }
});

app.get("/api/markets/:symbol/candles", async (q, r, n) => {
  try {
    const symbol = z.string().min(8).max(40).parse(q.params.symbol);
    const tf = z.enum(timeframes).default("5min").parse(q.query.interval);
    const candles = await market.candles(symbol, tf);
    r.json({ symbol, timeframe: tf, source: "Toobit USDT-M Futures", candles });
  } catch (e) { n(e); }
});

app.get("/api/analysis/:symbol", async (q, r, n) => {
  try {
    const symbol = z.string().min(8).max(40).parse(q.params.symbol);
    const tf = z.enum(timeframes).default("5min").parse(q.query.timeframe);
    const candles = await market.candles(symbol, tf);
    // Keep approval blocked until a real, validated economic-news provider is connected.
    const analysis = analyzeMarket(symbol, tf, candles, {
      newsClear: false,
      ...(process.env.MARKET_MAX_AGE_SECONDS ? { maxAgeSeconds: Number(process.env.MARKET_MAX_AGE_SECONDS) } : {})
    });
    await persistAnalysis(analysis, candles);
    r.json({ ...analysis, marketDataSource: "Toobit USDT-M Futures", executionMode: "PAPER_ONLY" });
  } catch (e) { n(e); }
});

app.use((e: unknown, _q: express.Request, r: express.Response, _n: express.NextFunction) =>
  r.status(e instanceof z.ZodError ? 400 : e instanceof ToobitMarketDataError ? 502 : 500).json({
    error: e instanceof Error ? e.message : "Unexpected server error",
    code: e instanceof ToobitMarketDataError ? e.code : "REQUEST_FAILED"
  })
);

app.listen(port, "0.0.0.0", () => console.log("JAVANA API listening on " + port + " — Toobit USDT-M Futures / PAPER_ONLY"));
