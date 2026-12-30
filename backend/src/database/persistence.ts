import { createHash, randomUUID } from "node:crypto";
import { pool } from "./pool.js";
import type { AnalysisResult, Candle } from "../../../engine/types.js";

function assetClass(symbol: string): string {
  const value = symbol.toUpperCase();
  if (value.includes("XAU") || value.includes("XAG")) return "commodity";
  const pair = value.split("/");
  const fiat = new Set(["USD", "EUR", "GBP", "JPY", "CHF", "AUD", "CAD", "NZD", "SEK", "NOK", "SGD", "HKD"]);
  if (pair.length === 2 && fiat.has(pair[0]) && fiat.has(pair[1])) return "forex";
  if (value.includes("/") || value.endsWith("USDT") || value.endsWith("USD")) return "crypto";
  return "other";
}

export async function persistAnalysis(result: AnalysisResult, candles: Candle[]): Promise<void> {
  if (!pool) return;
  const client = await pool.connect();
  const runId = randomUUID();
  try {
    await client.query("BEGIN");
    const marketResult = await client.query(
      "INSERT INTO markets(symbol,asset_class,provider) VALUES($1,$2,'toobit_usdt_m') ON CONFLICT(symbol) DO UPDATE SET enabled=true,provider='toobit_usdt_m' RETURNING id",
      [result.symbol, assetClass(result.symbol)]
    );
    const marketId = marketResult.rows[0].id;

    for (const candle of candles) {
      await client.query(
        "INSERT INTO candles(market_id,timeframe,opened_at,open,high,low,close,volume) VALUES($1,$2,to_timestamp($3),$4,$5,$6,$7,$8) ON CONFLICT(market_id,timeframe,opened_at) DO UPDATE SET open=EXCLUDED.open,high=EXCLUDED.high,low=EXCLUDED.low,close=EXCLUDED.close,volume=EXCLUDED.volume",
        [marketId, result.timeframe, candle.time, candle.open, candle.high, candle.low, candle.close, candle.volume]
      );
    }

    for (const strategy of result.strategies) {
      await client.query(
        "INSERT INTO strategies(id,name,group_name,correlation_cluster) VALUES($1,$2,$3,$4) ON CONFLICT(id) DO UPDATE SET name=EXCLUDED.name,group_name=EXCLUDED.group_name,correlation_cluster=EXCLUDED.correlation_cluster",
        [strategy.id, strategy.name, strategy.group, strategy.cluster]
      );
      await client.query(
        "INSERT INTO strategy_results(market_id,strategy_id,side,available,reason,run_id) VALUES($1,$2,$3,$4,$5,$6)",
        [marketId, strategy.id, strategy.side, strategy.available, strategy.reason, runId]
      );
    }

    if (result.status === "APPROVED" && result.entry !== undefined && result.stopLoss !== undefined &&
        result.takeProfits?.length === 3 && result.riskReward !== undefined) {
      const dedupeKey = createHash("sha256")
        .update([result.symbol, result.timeframe, result.side, result.entry, result.stopLoss, candles.at(-1)?.time ?? "no-candle-time"].join("|"))
        .digest("hex");
      const inserted = await client.query(
        "INSERT INTO signals(market_id,side,timeframe,entry,stop_loss,tp1,tp2,tp3,tp4,tp5,rr,score,status,reason,dedupe_key) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'PAPER_APPROVED',$13,$14) ON CONFLICT(dedupe_key) DO NOTHING RETURNING id",
        [marketId, result.side, result.timeframe, result.entry, result.stopLoss,
          result.takeProfits[0], result.takeProfits[1], result.takeProfits[2], result.takeProfits[3], result.takeProfits[4],
          result.riskReward, result.score, JSON.stringify(result.reasons), dedupeKey]
      );
      const signalId = inserted.rows[0]?.id;
      if (signalId) {
        const usedClusters = new Set<string>();
        for (const strategy of result.strategies) {
          if (!strategy.available || strategy.side !== result.side || usedClusters.has(strategy.cluster)) continue;
          usedClusters.add(strategy.cluster);
          await client.query(
            "INSERT INTO signal_confirmations(signal_id,strategy_id,side,cluster) VALUES($1,$2,$3,$4)",
            [signalId, strategy.id, strategy.side, strategy.cluster]
          );
        }
      }
    }

    await client.query(
      "INSERT INTO system_logs(level,event,details) VALUES($1,$2,$3)",
      ["info", "market_analysis_persisted", { provider: "toobit_usdt_m", symbol: result.symbol, status: result.status, runId, candles: candles.length }]
    );
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally { client.release(); }
}
