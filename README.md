# PrismBrief

A scheduled local CLI that calls FolioPrism and SignalPrism through prism-mcp and writes a weekly Markdown brief, with a daily watchdog that pushes only when something breaks. Percent only: no dollar amounts anywhere.

**Research tool, not investment advice.**

Status: milestone 0 (config guards and `prismbrief status`). The brief and watchdog are not built yet.

## Sample quick start

Needs Node 24, a built `prism-mcp` next to this repo, and the sample FolioPrism (`:8420`) and SignalPrism (`:8500`) stacks running.

```
npm install
npm run build
git config core.hooksPath .githooks
node dist/cli.js status
```

`PRISMBRIEF_CONFIG` points to another config file; the default is `config.example.json` (sample mode). Config paths resolve against the repo root, not the working directory. Personal mode needs absolute paths outside the repo, and `prism_status` must report `percent` and a stack that matches the mode.

## Privacy

Personal output stays outside the repo. A pre-push scan (`npm run privacy-scan`) blocks personal config, state, logs and secrets. The personal FolioPrism stack is on port 8430 and the personal SignalPrism stack on 8510; neither appears anywhere else in this repo. Pushover keys come only from `PUSHOVER_APP_TOKEN` and `PUSHOVER_USER_KEY`.

## Checks

`npm test`, `npm run lint`, `npm run build`.
