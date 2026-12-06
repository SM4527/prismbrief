# Privacy

[← Back to README](../README.md)

- **Percent only.** At start-up PrismBrief checks that prism-mcp reports detail level `percent` and exits with code 2 otherwise. No dollar amounts of your portfolio appear in briefs, snapshots, logs or pushes. Public insider amounts from SignalPrism (such as the value of a purchase) are shown.
- **Files stay local.** Briefs, snapshots (percentages and tickers only, last 12) and logs are written to folders outside the repo. Logs hold run type, tool names, durations and check results, never tool results, brief text or holdings.
- **Pushover is an outside service.** `pushover.detail` is `counts` (default), `tickers` or `detail`. With `tickers` or `detail`, tickers and your exposure percentages leave this machine; consider Pushover's end-to-end encryption. Failures are high priority, never emergency. Tokens come only from environment variables.
- A pre-push scan (`npm run privacy-scan`) blocks personal config, state, logs and secrets. Enable the hook once per clone with `git config core.hooksPath .githooks`. The personal stack ports appear at most once, in the README, and nowhere else in this repo.
