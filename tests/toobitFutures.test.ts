import test from "node:test";
import assert from "node:assert/strict";
import { ToobitFuturesClient } from "../backend/src/market-data/toobitFutures.js";

test("Toobit adapter rejects spot symbols for the futures feed", async () => {
  const client = new ToobitFuturesClient("https://unit.test");
  await assert.rejects(() => client.candles("BTCUSDT"), /USDT-M contract symbol/);
});

test("Toobit adapter maps timeframe and parses futures OHLCV rows", async () => {
  const rows = Array.from({ length: 220 }, (_, i) => [
    Date.UTC(2026, 0, 1, 0, i), "100", "102", "99", "101", "12"
  ]);
  const original = globalThis.fetch;
  let requested = "";
  globalThis.fetch = async (input) => {
    requested = String(input);
    return new Response(JSON.stringify(rows), { status: 200, headers: { "content-type": "application/json" } });
  };
  try {
    const client = new ToobitFuturesClient("https://unit.test");
    const candles = await client.candles("BTC-SWAP-USDT", "5min");
    assert.equal(candles.length, 220);
    assert.equal(candles[0].time, Date.UTC(2026, 0, 1, 0, 0) / 1000);
    assert.match(requested, /symbol=BTC-SWAP-USDT/);
    assert.match(requested, /interval=5m/);
    assert.match(requested, /limit=300/);
  } finally { globalThis.fetch = original; }
});

test("Toobit adapter filters inactive and non-USDT contracts", async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({
    contracts: [
      { symbol: "BTC-SWAP-USDT", status: "TRADING", quoteAsset: "USDT", underlying: "BTC" },
      { symbol: "ETH-SWAP-USDT", status: "OFFLINE", quoteAsset: "USDT", underlying: "ETH" },
      { symbol: "BTC-SWAP", status: "TRADING", quoteAsset: "BTC", underlying: "BTC" }
    ]
  }), { status: 200, headers: { "content-type": "application/json" } });
  try {
    const client = new ToobitFuturesClient("https://unit.test");
    assert.deepEqual(await client.markets(), [
      { symbol: "BTC-SWAP-USDT", underlying: "BTC", quoteAsset: "USDT", status: "TRADING" }
    ]);
  } finally { globalThis.fetch = original; }
});

test("Toobit adapter rejects fewer than 210 valid unique candles", async () => {
  const rows = Array.from({ length: 209 }, (_, i) => [
    Date.UTC(2026, 0, 1, 0, i), "100", "102", "99", "101", "12"
  ]);
  const original = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify(rows), { status: 200 });
  try {
    const client = new ToobitFuturesClient("https://unit.test");
    await assert.rejects(() => client.candles("BTC-SWAP-USDT"), /fewer than 210/);
  } finally { globalThis.fetch = original; }
});
