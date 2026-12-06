# Architecture

[← Back to README](../README.md)

## Overview

A scheduled local CLI that turns your [FolioPrism](https://github.com/SM4527/folioprism) portfolio and [SignalPrism](https://github.com/SM4527/signalprism) insider data into a weekly Markdown brief, with a daily watchdog that pushes only when something breaks.

- Lists new insider buys in stocks you hold, with your look-through exposure (direct plus via funds).
- Shows what changed in your exposure since the last snapshot, and which portfolio rules are breached.
- Checks data health: price and poll freshness, parse errors, fund-holdings age, look-through coverage.
- Runs a daily watchdog that pushes through Pushover only on failure, repeated failure or recovery.
- Deterministic and local: no model, no database, and only percentages of your portfolio.

## How it works

```mermaid
flowchart LR
    FP[FolioPrism] --> MCP["prism-mcp (stdio)"]
    SP[SignalPrism] --> MCP
    MCP --> PB[PrismBrief CLI]
    PB --> MD[Weekly Brief .md]
    PB --> PO[Pushover Alerts]
```

- **MCP-only data access.** PrismBrief starts prism-mcp over stdio as an MCP client and calls its tools in a fixed order. It never calls the apps' HTTP APIs and never opens their databases.
- **Deterministic math, strict validation.** Every result is read through `zod` schemas; every number, percentage-point difference and ranking is computed with `decimal.js`. The same inputs give the same brief. A schema failure in a core tool fails the run; it never produces a guessed brief. A schema failure in the exposure or drift tool degrades only that section ("exposure unavailable this week", "drift not available") and is flagged in Data health.
- **Market-aware calendar.** All time maths uses `America/New_York`, with a static NYSE holiday list for 2025 to 2030.

### Related apps

| App | Role |
|---|---|
| [prism-mcp](https://github.com/SM4527/prism-mcp) | Launched over stdio to call FolioPrism and SignalPrism tools. |
| [FolioPrism](https://github.com/SM4527/folioprism) | Holdings, look-through coverage, sector/region gaps and drift status (read via prism-mcp). |
| [SignalPrism](https://github.com/SM4527/signalprism) | Scored SEC Form 4 insider purchases, clusters and poll health (read via prism-mcp). |

### Tech stack

TypeScript (strict) on Node 24, the MCP TypeScript SDK, `zod`, `decimal.js` and Vitest. No database, no web framework, no Docker. Scheduling uses Windows Task Scheduler via the included PowerShell scripts; on macOS and Linux, set up `cron` or a `systemd` timer yourself (see [Scheduling](CONFIGURATION.md#scheduling)).
