# Finance Alert

[![ci](https://github.com/Milomitic/finance-alert/actions/workflows/ci.yml/badge.svg?branch=cloud)](https://github.com/Milomitic/finance-alert/actions/workflows/ci.yml)

A personal, single-user platform for researching and monitoring stocks. It
follows about 1,000 global stocks, scores them, detects technical signals and
then **measures how those signals actually turned out**.

FastAPI backend, React frontend, installable on a phone as a PWA. The interface
is in Italian.

> Personal project. Nothing here is investment advice.

## What it does

| Page | Content |
|---|---|
| **Dashboard** | Market breadth, movers, new signals on the stocks you follow, analyst actions |
| **Screener** | Filter and sort the whole catalog on fundamentals, technicals and scores; saved views |
| **Stock detail** | Interactive chart, fundamentals in their own currency, valuation, analysts, insiders, news, signal history |
| **Segnali** | Setups taking shape, signals fired, and how each one ended |
| **Studio** | Historical questions with their base rate: after a move, a signal, an earnings or macro release; seasonality, beta, stop vs target |
| **Mercati / Esplora** | Indices, commodities, crypto; sectors and industries |
| **Calendario** | Earnings and macro releases, with estimates and surprises |
| **Superinvestor** | 13F portfolios with quarter-over-quarter changes |
| **Posizioni** | Tracked trades, risk, and an optional read-only brokerage sync |
| **Diagnostica** | Health of data sources and jobs, performance of the signal engine |

It can also send a daily digest and alerts on Telegram, and
[`mcp/`](mcp/) contains a read-only MCP server to query the data from Claude.

## How it judges a stock

Three independent lenses, none of which adjusts another:

- **Qualità**: a 0–100 composite of company fundamentals.
- **Tecnico**: a 0–100 reading of price action.
- **Segnali**: 17 detectors. Each signal carries its *Forza* (how clean the
  pattern is) and its *Probabilità* (the historical hit rate of that detector,
  not a forecast for the single case).

**What the data says.** Seven studies on past data found no proven predictive
edge, so the engine is presented as a descriptor and an attention filter, not a
predictor. Rates are shown with their sample size, and no change that moves a
score ships without a new study.

## Tech stack

- **Backend:** Python 3.11, FastAPI, SQLAlchemy, Alembic, APScheduler, pandas
- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS, Radix UI, TanStack Query, lightweight-charts
- **Database:** SQLite locally, PostgreSQL in production, from the same codebase
- **Delivery:** Docker, Helm, Terraform, k3s, Argo CD, GitHub Actions

**Data sources:** Yahoo Finance, SEC EDGAR, FRED, Finnhub, Twelve Data,
Marketaux, Nasdaq, ForexFactory, Dataroma. API keys are optional: without one,
the feature that needs it falls back to another source or stays empty.

## Run it locally

You need Python 3.11.5+, Node.js 20.19+, [uv](https://docs.astral.sh/uv/) and
[just](https://github.com/casey/just).

```bash
git clone https://github.com/Milomitic/finance-alert.git
cd finance-alert
cp .env.example backend/.env    # PowerShell: Copy-Item .env.example backend/.env

just install                    # dependencies, database, stock catalog
just set-password               # choose the login password
just up                         # start backend and frontend
```

Then open <http://localhost:5173>. The first scan downloads years of price
history, so it takes a while.

Settings live in `backend/.env`, documented in [`.env.example`](.env.example).
That file holds secrets: it is ignored by git and must never be committed.

## Development

| Command | What it does |
|---|---|
| `just test` | Backend and frontend tests |
| `just lint` | Ruff, Pyright, ESLint |
| `just migrate "message"` | New Alembic migration |
| `just prod-local` | Build the frontend and serve everything from one process |

The suite has about 3,800 backend and 1,800 frontend tests, and the backend ones
never touch the network. CI also runs the backend on a real PostgreSQL, checks
layout and accessibility in a real browser, and scans dependencies and the image
for known vulnerabilities. A release happens only if everything passes.

```
backend/    API, services, signal engine, scheduled jobs, tests
frontend/   React app and browser tests
mcp/        read-only MCP server
charts/     Helm chart
infra/      infrastructure as code
docs/       design notes, studies and backlog (mostly in Italian)
```

## License

No license is granted for reuse or redistribution, and there is no warranty.
Market data belongs to its providers and is subject to their terms.
