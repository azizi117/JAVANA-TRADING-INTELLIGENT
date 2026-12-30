# JAVANA TRADING INTELLIGENT
**ANALYZE SMARTER. SIGNAL WITH DISCIPLINE.**

A market-analysis and paper-signal platform. It does not place orders and does not promise profitable predictions.

## Technology
React + TypeScript + Vite; Node.js + Express; PostgreSQL schema; Twelve Data API adapter; TradingView Lightweight Charts dependency.

## Requirements
Node.js 20+, npm 10+, PostgreSQL 15+, and a Twelve Data API key.

## Local setup
1. Copy `.env.example` to `.env`; set `TWELVE_DATA_API_KEY`, `DATABASE_URL`, and `CORS_ORIGIN`.
2. Install: `npm install`.
3. Apply schema: `psql "$DATABASE_URL" -f database/schema.sql`.
4. API: `npm run dev`.
5. Frontend in another terminal: `npm run dev:web`.
6. Checks: `npm test`, `npm run typecheck`, `npm run build`.

## API routes
- `GET /api/health`
- `GET /api/markets/search?q=EUR`
- `GET /api/markets/EUR%2FUSD/candles?interval=5min`
- `GET /api/analysis/EUR%2FUSD?timeframe=5min`

## Current implementation boundaries
- Thirty separately registered rule evaluators are present. Several advanced methods (SMC, OB, volume profile, multi-timeframe and divergence) are heuristic proxies; they are not equivalent to institutional-grade implementations or trained AI.
- The news provider is not connected. The critical news gate is fail-closed and therefore prevents signal approval.
- The API reads Twelve Data and, when DATABASE_URL is configured and the SQL schema is applied, persists candle history, market records, strategy definitions, strategy evaluations and system audit logs. User authentication, full CRUD and signal outcome tracking are not yet wired.
- The UI currently implements the dashboard and navigation shell. The twelve destinations are not yet twelve fully built pages; chart rendering, analytics, backtesting, adaptive learning, sentiment analysis and full economic calendar remain future milestones.
- Do not use for live-money decisions. No signal is guaranteed. Paper-test and independently validate before considering any use.

## Render
A starter Render Blueprint is in `render.yaml`. Review service settings and set the API key as a secret environment variable. Set `CORS_ORIGIN` to the deployed frontend origin. Apply `database/schema.sql` to the created PostgreSQL database.
