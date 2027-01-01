import { describe, expect, it } from "vitest";
import type { BriefFacts, ClusterFact, Comparison, SignalFact } from "../src/facts/types.ts";
import { renderBrief } from "../src/render/index.ts";

const signal = (overrides: Partial<SignalFact> = {}): SignalFact => ({
  ticker: "ACME",
  company: "Acme Corp",
  insiders: ["Doe Jane"],
  role: "CEO",
  valueUsd: "180000",
  pctIncrease: "12.5",
  newPosition: false,
  txnDate: "2026-11-24",
  filedAt: "2026-11-25",
  score: 62,
  scoreParts: [{ label: "CEO buy", points: 62 }],
  badges: [],
  heldVia: "direct",
  secUrl: "https://www.sec.gov/Archives/example",
  exposure: { state: "ranked", pct: "1.4349", viaFunds: [{ ticker: "VTI", pct: "1.1" }, { ticker: "VXUS", pct: "0.3349" }] },
  ...overrides,
});

const cluster: ClusterFact = {
  ticker: "BETA",
  company: "Beta Inc",
  windowStart: "2026-11-01",
  windowEnd: "2026-11-20",
  insiderCount: 3,
  totalValueUsd: "1234567",
  heldVia: null,
  exposure: { state: "not-held" },
};

const comparison: Comparison = {
  date: "2026-11-22",
  longGap: false,
  movers: [{ ticker: "AAA", previousPct: "10", currentPct: "10.3149", changePp: "0.3149" }],
  enteredTop25: [{ ticker: "NEW", previousRank: 31, currentRank: 24, previousPct: "0.4249", currentPct: "0.6149" }],
  leftTop25: [{ ticker: "SLIP", previousRank: 22, currentRank: 29, previousPct: "0.7", currentPct: "0.5" }],
  enteredTop50: [{ ticker: "FRESH", previousRank: null, currentRank: 47, previousPct: null, currentPct: "0.2" }],
  leftTop50: [{ ticker: "OLD", previousRank: 48, currentRank: null, previousPct: "0.2", currentPct: null }],
  climbers: [
    { ticker: "LLY", previousRank: 40, currentRank: 33, previousPct: "0.3", currentPct: "0.4" },
    { ticker: "COST", previousRank: 45, currentRank: 38, previousPct: "0.25", currentPct: "0.3" },
  ],
  fallers: [{ ticker: "PEP", previousRank: 10, currentRank: 15, previousPct: "1.1", currentPct: "0.9" }],
  concentration: { previousPct: "38.31", currentPct: "38.05", changePp: "-0.26" },
  sectorGaps: [{ name: "technology", previousGapPp: "11", currentGapPp: "11.6", changePp: "0.6" }],
  regionGaps: [],
  gapNote: null,
};

const facts = (overrides: Partial<BriefFacts> = {}): BriefFacts => ({
  generatedAt: "2026-11-29T18:00:00.000Z",
  date: "2026-11-29",
  stack: "sample",
  portfolioName: "Sample",
  benchmark: "SPY",
  signalDays: 7,
  clusterDays: 30,
  signals: [signal()],
  signalsTruncated: false,
  roundTripsExcluded: 0,
  clusters: [cluster],
  pastSignals: { state: "ok", benchmark: "SPY", lookBackDays: 400, truncated: false, horizons: [] },
  comparison,
  comparisonNote: null,
  drift: { breached: [], unknown: [], inRange: 6, total: 6 },
  health: {
    folioprism: {
      pricesAsOf: "2026-11-28 16:00 ET",
      staleTickers: [],
      unpricedTickers: [],
      oldestFundHoldings: { ticker: "VTI", asOf: "2026-09-30" },
      staleFundHoldings: [],
      unavailableFunds: [],
      lookThroughPct: "98.76",
      equityLookThroughPct: "99.5",
      fundCoveredPct: "100",
      stockSharePct: "89.4",
    },
    signalprism: { lastPollAt: "2026-11-29 13:00 ET", lastSuccessfulPollAt: "2026-11-29 13:00 ET", parseErrorsTotal: 2, lastError: null },
    warnings: [],
  },
  ...overrides,
});

const render = (overrides: Partial<BriefFacts> = {}) => renderBrief(facts(overrides), { version: "0.0.0-test", driftMinPp: "0.5", exposureMinPct: "0.01" });

describe("renderBrief", () => {
  it("rounds percentages to one decimal and shows the fund breakdown", () => {
    const text = render();
    expect(text).toContain("1.4% of portfolio · via VTI 1.1%, VXUS 0.3%");
    expect(text).toContain("AAA: 10.0% to 10.3% (+0.3 pp)");
    expect(text).toContain("Top-10 concentration: 38.3% to 38.1% (−0.2 pp)");
    expect(text).not.toContain("1.4349");
  });

  it("shows the change as the difference of the rounded values", () => {
    const text = render({
      comparison: {
        ...comparison,
        movers: [{ ticker: "MSFT", previousPct: "7.96", currentPct: "8.84", changePp: "0.88" }],
        concentration: { previousPct: "37.96", currentPct: "38.84", changePp: "0.88" },
        sectorGaps: [{ name: "technology", previousGapPp: "10.96", currentGapPp: "11.84", changePp: "0.88" }],
      },
    });
    expect(text).toContain("MSFT: 8.0% to 8.8% (+0.8 pp)");
    expect(text).toContain("Top-10 concentration: 38.0% to 38.8% (+0.8 pp)");
    expect(text).toContain("technology: gap +11.0 pp to +11.8 pp (+0.8 pp)");
  });

  it("shows a direct holding first, then funds", () => {
    const viaFunds = [{ ticker: "QQQ", pct: "2.0" }, { ticker: "ACME", pct: "6.2287" }];
    const text = render({ signals: [signal({ exposure: { state: "ranked", pct: "8.2", viaFunds } })] });
    expect(text).toContain("8.2% of portfolio · direct 6.2% · via QQQ 2.0%");
    const fundsOnly = render({ signals: [signal({ exposure: { state: "ranked", pct: "2", viaFunds: [{ ticker: "QQQ", pct: "2" }] } })] });
    expect(fundsOnly).toContain("2.0% of portfolio · via QQQ 2.0%");
    expect(fundsOnly).not.toContain("· direct ");
  });

  it("shows equity and whole-portfolio coverage, with n/a for null and no equity line when missing", () => {
    const health = facts().health;
    const withEquity = (equityLookThroughPct: string | null | undefined) =>
      render({ health: { ...health, folioprism: { ...health.folioprism!, equityLookThroughPct } } });
    const both = withEquity("99.5");
    expect(both).toContain("- Equity look-through coverage: 99.5%");
    expect(both).toContain("- Look-through coverage (whole portfolio): 98.8%");
    expect(withEquity(null)).toContain("- Equity look-through coverage: n/a (no stocks held)");
    const missing = withEquity(undefined);
    expect(missing).not.toContain("Equity look-through coverage");
    expect(missing).toContain("- Look-through coverage (whole portfolio): 98.8%");
  });

  it("words the stake, the score parts and the poll", () => {
    const text = render({ signals: [signal({ scoreParts: [{ label: "CEO", points: 3 }, { label: "Stake +10%", points: 1 }] })] });
    expect(text).toContain("insider's stake +12.5%");
    expect(render({ signals: [signal({ newPosition: true })] })).toContain("insider's new position");
    expect(text).toContain("score 62 (CEO +3, Stake +10% +1)");
    expect(text).toContain("SignalPrism last good poll");
  });

  it("says when no gap change passes the configured threshold", () => {
    expect(render({ comparison: { ...comparison, sectorGaps: [] } })).toContain("No sector or region gap changes ≥ 0.5 pp");
    expect(render()).not.toContain("No sector or region gap changes");
    const skipped = render({ comparison: { ...comparison, sectorGaps: [], gapNote: "Benchmark changed; gaps skipped." } });
    expect(skipped).not.toContain("No sector or region gap changes");
    expect(renderBrief(facts({ comparison: { ...comparison, sectorGaps: [] } }), { version: "v", driftMinPp: "0.75", exposureMinPct: "0.01" })).toContain("≥ 0.75 pp");
  });

  describe("trace exposure", () => {
    const ranked = (pct: string, viaFunds: { ticker: string; pct: string }[]) => ({ state: "ranked", pct, viaFunds }) as const;
    const exposureLine = (exposure: SignalFact["exposure"], overrides: Partial<SignalFact> = {}) =>
      render({ signals: [signal({ exposure, ...overrides })] }).split("\n").find((line) => line.includes("Your exposure:"));

    it("shows trace and no fund list below the floor, and keeps the signal", () => {
      const text = render({ signals: [signal({ exposure: ranked("0.0042", [{ ticker: "VTI", pct: "0.003" }, { ticker: "FXAIX", pct: "0.0012" }]) })] });
      expect(text).toContain("  Your exposure: trace, index funds only");
      expect(text).not.toContain("VTI 0");
      expect(text).toContain("**ACME**");
    });

    it("shows trace for a stock ranked beyond the top 50 (FolioPrism 1.5.0), the cluster row too", () => {
      const beyond = ranked("0.0042", [{ ticker: "VTI", pct: "0.003" }, { ticker: "FXAIX", pct: "0.0012" }]);
      const text = render({ signals: [], clusters: [{ ...cluster, exposure: beyond }] });
      expect(text).toContain("  Your exposure: trace, index funds only");
    });

    it("says direct holding when there is one", () => {
      expect(exposureLine(ranked("0.005", [{ ticker: "ACME", pct: "0.005" }]))).toBe("  Your exposure: trace, direct holding");
    });

    it("treats a total exactly at the floor as above it", () => {
      expect(exposureLine(ranked("0.01", [{ ticker: "VTI", pct: "0.01" }]))).toBe("  Your exposure: <0.1% of portfolio");
    });

    it("compares the total, not a single fund", () => {
      const line = exposureLine(ranked("0.3", [{ ticker: "VTI", pct: "0.004" }, { ticker: "QQQ", pct: "0.2" }]));
      expect(line).toBe("  Your exposure: 0.3% of portfolio · via QQQ 0.2%");
    });

    it("leaves out funds that round to 0.0% and keeps a direct holding", () => {
      const funds = [{ ticker: "QQQ", pct: "0.2" }, { ticker: "VTI", pct: "0.049" }, { ticker: "ACME", pct: "0.01" }];
      expect(exposureLine(ranked("0.26", funds))).toBe("  Your exposure: 0.3% of portfolio · direct <0.1% · via QQQ 0.2%");
    });

    it("shows at most 3 funds, then how many more", () => {
      const fund = (ticker: string) => ({ ticker, pct: "0.5" });
      const four = ranked("2", ["A", "B", "C", "D"].map(fund));
      expect(exposureLine(four)).toBe("  Your exposure: 2.0% of portfolio · via A 0.5%, B 0.5%, C 0.5%, +1 more");
      const six = ranked("3", ["A", "B", "C", "D", "E", "F"].map(fund));
      expect(exposureLine(six)).toContain("C 0.5%, +3 more");
      expect(exposureLine(ranked("1.5", ["A", "B", "C"].map(fund)))).not.toContain("more");
    });

    it("does not count a direct holding among the 3 funds", () => {
      const funds = [{ ticker: "ACME", pct: "1" }, ...["A", "B", "C"].map((ticker) => ({ ticker, pct: "0.5" }))];
      expect(exposureLine(ranked("2.5", funds))).toBe("  Your exposure: 2.5% of portfolio · direct 1.0% · via A 0.5%, B 0.5%, C 0.5%");
    });

    it("keeps the exposure of a stock in old FolioPrism that has no percentage", () => {
      expect(exposureLine({ state: "below-top50" })).toBe("  Your exposure: held, below top 50");
    });
  });

  it("says when exposure could not be read this week", () => {
    expect(render({ signals: [signal({ exposure: { state: "unavailable" } })] })).toContain("Your exposure: exposure unavailable this week");
  });

  it("shows a tiny positive exposure above the floor as <0.1%, without funds that round to 0.0%", () => {
    const text = render({ signals: [signal({ exposure: { state: "ranked", pct: "0.04", viaFunds: [{ ticker: "VTI", pct: "0.04" }] } })] });
    expect(text).toContain("Your exposure: <0.1% of portfolio\n");
  });

  it("says none for the climbers and fallers when nobody qualifies", () => {
    const text = render({ comparison: { ...comparison, climbers: [], fallers: [] } });
    expect(text).toContain("- Climbers: none");
    expect(text).toContain("- Fallers: none");
  });

  it("says so when no stock entered or left the top 25 or the top 50", () => {
    const none = { ...comparison, enteredTop25: [], leftTop25: [], enteredTop50: [], leftTop50: [] };
    const text = render({ comparison: none });
    expect(text).toContain("- No stocks entered or left the top 25");
    expect(text).toContain("- No stocks entered or left the top 50");
    expect(text).not.toContain("Entered top");
    const onlyLeft = render({ comparison: { ...none, leftTop25: comparison.leftTop25 } });
    expect(onlyLeft).toContain("- Left top 25: SLIP");
    expect(onlyLeft).not.toContain("No stocks entered or left the top 25");
  });

  it("shows the stock share and the coverage lines", () => {
    const text = render();
    expect(text).toContain("- Stock share of portfolio (look-through): 89.4%");
    expect(text).toContain("- Look-through coverage (whole portfolio): 98.8%");
  });

  it("shows public insider amounts and names the comparison date", () => {
    const text = render();
    expect(text).toContain("bought $180,000 on 2026-11-24");
    expect(text).toContain("$1.2M total");
    expect(text).toContain("changes since Sun Nov 22");
    expect(text).toContain("- Entered top 25: NEW #31 → #24 (+7), 0.42% → 0.61%");
    expect(text).toContain("- Left top 25: SLIP #22 → #29 (−7), 0.70% → 0.50%");
    expect(text).toContain("- Entered top 50: FRESH new → #47 (0.20%)");
    expect(text).toContain("- Left top 50: OLD #48 → out (was 0.20%)");
    expect(text).toContain("- Climbers: LLY #40 → #33 (+7), 0.30% → 0.40%; COST #45 → #38 (+7), 0.25% → 0.30%");
    expect(text).toContain("- Fallers: PEP #10 → #15 (−5), 1.10% → 0.90%");
    expect(text).toContain("Rank changes with no trades usually mean relative price moves.");
    expect(text).toContain("technology: gap +11.0 pp to +11.6 pp (+0.6 pp)");
  });

  it("flags a longer gap", () => {
    expect(render({ comparison: { ...comparison, longGap: true } })).toContain("(longer gap than usual)");
  });

  it("says so on a first run and passes on a note otherwise", () => {
    expect(render({ comparison: null })).toContain("First brief; changes start next week.");
    expect(render({ comparison: null, comparisonNote: "No comparable snapshot: x" })).toContain("No comparable snapshot: x");
  });

  it("covers empty and missing sections", () => {
    expect(render({ signals: [] })).toContain("No qualifying buys this week.");
    expect(render({ signals: [] })).not.toContain("round-trip");
    expect(render({ signals: [], roundTripsExcluded: 2 })).toContain("2 round-trip trades (bought and sold the same day) not counted as buys.");
    expect(render({ clusters: [] })).toContain("No active clusters.");
    const down = render({ signals: null, clusters: null });
    expect(down.match(/SignalPrism did not answer\./g)).toHaveLength(2);
  });

  it("renders every exposure state", () => {
    const states = [{ state: "below-top50" }, { state: "not-held" }, { state: "not-looked-up" }] as const;
    const text = render({ signals: states.map((exposure) => signal({ exposure })) });
    expect(text).toContain("held, below top 50");
    expect(text).toContain("Your exposure: not held · on your watchlist");
    expect(text).toContain("exposure not looked up");
  });

  it("flags warnings and notes truncation", () => {
    const base = facts();
    const text = render({ signalsTruncated: true, health: { ...base.health, warnings: ["Stale prices: ACME"] } });
    expect(text).toContain("- ⚠ Stale prices: ACME");
    expect(text).toContain("The list was truncated");
    expect(render()).toContain("All checks OK.");
  });

  it("names the apps that answered when one is down", () => {
    const base = facts();
    const text = render({ health: { ...base.health, folioprism: null, warnings: ["FolioPrism did not answer."] } });
    expect(text).toContain("apps answered: SignalPrism");
  });

  it("escapes Markdown in names from outside data", () => {
    const name = "A|B *Holdings* [Co]";
    const text = render({
      signals: [signal({ company: name, insiders: [name], exposure: { state: "ranked", pct: "1", viaFunds: [{ ticker: name, pct: "1" }] } })],
      clusters: [{ ...cluster, company: name }],
    });
    const escaped = "A\\|B \\*Holdings\\* \\[Co\\]";
    expect(text).toContain(`via ${escaped} 1.0%`);
    expect(text).toContain(`**ACME** ${escaped} · ${escaped} (CEO)`);
    expect(text).toContain(`**BETA** ${escaped}`);
    expect(text).not.toContain(name);
  });

  it("ends with the disclaimer and the injected version", () => {
    const text = render();
    expect(text).toContain("not investment advice. PrismBrief 0.0.0-test");
    expect(text.endsWith("\n")).toBe(true);
  });
});
