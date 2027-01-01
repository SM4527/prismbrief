# PrismBrief

[![release](https://img.shields.io/github/v/release/SM4527/prismbrief?color=orange)](https://github.com/SM4527/prismbrief/releases)
[![ci](https://img.shields.io/github/actions/workflow/status/SM4527/prismbrief/ci.yml?branch=main&label=ci&logo=github)](https://github.com/SM4527/prismbrief/actions/workflows/ci.yml)
[![license](https://img.shields.io/github/license/SM4527/prismbrief?label=license&color=yellow)](LICENSE)

**A weekly brief on your portfolio: insider buys in what you hold, how your exposure moved, and which of your own rules broke. Plus a daily watchdog that only pings you when something breaks.**

PrismBrief is a scheduled local CLI that reads your self-hosted [FolioPrism](https://github.com/SM4527/folioprism) portfolio and [SignalPrism](https://github.com/SM4527/signalprism) insider data through [Prism MCP](https://github.com/SM4527/prism-mcp), and writes a weekly Markdown brief. It's deterministic: no AI model, no database, and only percentages of your portfolio.

![Sample PrismBrief weekly brief](docs/sample-brief.png)

*Sample data only: the image comes from fixtures and the sample stacks. Full text: [docs/sample-brief.md](docs/sample-brief.md).*

**New to the Prism apps?** Start with [FolioPrism](https://github.com/SM4527/folioprism), which works alone. PrismBrief is the add-on for when FolioPrism, SignalPrism and Prism MCP are already running. You can read a [full sample brief](docs/sample-brief.md) without installing anything.

## What's in a brief

- **Insider buys in stocks you hold,** with your look-through exposure (direct plus via funds), ranked by signal score. Same-day round trips are never counted as buys.
- **Insider clusters** over the last 30 days.
- **How your exposure moved** since the last snapshot: top movers, rank moves (entries, exits, climbers, fallers), sector and region gaps.
- **Your rules:** which of the targets and caps you set in FolioPrism are breached, and for how long.
- **How past signals did:** insider buys at your watch-list companies against SPY, 30 and 90 days after filing, by signal and by company. Past results, not a prediction.
- **Data health:** price and poll freshness, parse errors, fund-holdings age, look-through coverage and the stock share of the portfolio.

The **daily watchdog** checks that everything is running and fresh, and sends a Pushover alert only when a check fails, keeps failing or recovers, or when a portfolio rule is breached or back in range. More: [docs/BRIEF.md](docs/BRIEF.md).

## Try it

Needs Node 24+ and the rest of the suite on its sample data: the [FolioPrism](https://github.com/SM4527/folioprism) and [SignalPrism](https://github.com/SM4527/signalprism) sample stacks running (`./scripts/start.sh` in each), and [prism-mcp](https://github.com/SM4527/prism-mcp) cloned and built next to this repo.

```bash
git clone https://github.com/SM4527/prism-mcp.git
(cd prism-mcp && npm install && npm run build)
git clone https://github.com/SM4527/prismbrief.git
cd prismbrief
npm install && npm run build
node dist/cli.js run weekly --dry-run     # prints a brief; writes and sends nothing
```

With no config, PrismBrief uses [config.example.json](config.example.json): sample stacks only, never a real push.

Useful? A ⭐ helps other people find it. Something broken or confusing? [Tell me](https://github.com/SM4527/prismbrief/issues/new/choose).

## Use it for real

1. Write a config outside the repo with `"mode": "personal"` and absolute paths for the brief, state and prism-mcp folders.
2. For phone alerts, set `PUSHOVER_APP_TOKEN` and `PUSHOVER_USER_KEY` as environment variables (never in the config).
3. Register one daily task. On Windows:

   ```powershell
   powershell -File scripts\register-tasks.ps1 -ConfigPath C:\path\outside\repo\prismbrief.json
   ```

   On macOS or Linux, run `node dist/cli.js run daily --config /abs/path/prismbrief.json` from cron or a systemd timer.

One daily run is enough: it writes the weekly brief when one is due, then runs the watchdog. All settings, commands and scheduling details: [docs/CONFIGURATION.md](docs/CONFIGURATION.md).

## Privacy

- **Percent only:** PrismBrief refuses to start unless prism-mcp reports detail level `percent`. No dollar amounts of your portfolio appear in briefs, snapshots, logs or pushes. Public insider purchase amounts from SEC filings are shown.
- **Files stay local:** briefs, snapshots and logs are written to folders outside the repo. Logs never hold tool results, brief text or holdings.
- **Pushover is the one outside service:** pushes say counts only by default. Tickers and exposure percentages are added only if you choose `tickers` or `detail`. Full details: [docs/PRIVACY.md](docs/PRIVACY.md).

## How it works

```mermaid
flowchart LR
    FP[FolioPrism] --> MCP["prism-mcp (stdio)"]
    SP[SignalPrism] --> MCP
    MCP --> PB[PrismBrief CLI]
    PB --> MD[Weekly Brief .md]
    PB --> PO[Pushover Alerts]
```

PrismBrief only talks to prism-mcp over stdio, validates every result with `zod`, and does all the math with `decimal.js`, so the same inputs always give the same brief. Business days follow the NYSE calendar in `America/New_York`. Details: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

**Tech stack:** TypeScript (strict) on Node 24, the MCP TypeScript SDK, `zod`, `decimal.js` and Vitest. No database, no web framework, no Docker.

## The Prism suite

| App | Role |
|---|---|
| [FolioPrism](https://github.com/SM4527/folioprism) | Your real stock exposure across all your funds, plus your drift rules. |
| [SignalPrism](https://github.com/SM4527/signalprism) | Insider buys from SEC Form 4 filings. |
| [Prism MCP](https://github.com/SM4527/prism-mcp) | The read-only bridge PrismBrief uses to reach both apps. |

## Docs

- [The weekly brief and daily watchdog](docs/BRIEF.md): every section, watchdog checks, alert cadence, drift alerts
- [Configuration, personal setup and scheduling](docs/CONFIGURATION.md): version requirements, commands, config keys, Task Scheduler, cron, Pushover levels, troubleshooting
- [Privacy](docs/PRIVACY.md)
- [Architecture](docs/ARCHITECTURE.md) · [Development](docs/DEVELOPMENT.md) · [Sample brief](docs/sample-brief.md) · [Changelog](CHANGELOG.md)

## Disclaimer

PrismBrief is a personal research tool, not investment advice. Every brief repeats this in its footer.

## Built with Claude Code

PrismBrief was built with [Claude Code](https://claude.com/claude-code), one milestone at a time in plan mode, with tests, lint and a privacy scan at every step.

## Feedback

Running it on the sample stacks or your own? [Open an issue](https://github.com/SM4527/prismbrief/issues/new/choose) to report a bug, a brief section that reads wrong, or a feature you'd like. Please paste briefs from the sample stacks (`--dry-run`), not your personal ones.

## License

MIT. See [LICENSE](LICENSE).
