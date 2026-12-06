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
  exposure: { state: "top50", pct: "1.4349", viaFunds: [{ ticker: "VTI", pct: "1.1" }, { ticker: "VXUS", pct: "0.3349" }] },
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
  enteredTop25: [{ ticker: "NEW", previousRank: 31, currentRank: 24 }],
  leftTop25: [{ ticker: "SLIP", previousRank: 22, currentRank: 29 }],
  enteredTop50: [{ ticker: "FRESH", previousRank: null, currentRank: 47 }],
  leftTop50: [{ ticker: "OLD", previousRank: 48, currentRank: null }],
  climbers: [
    { ticker: "LLY", previousRank: 40, currentRank: 33 },
    { ticker: "COST", previousRank: 45, currentRank: 38 },
  ],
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
    },
    signalprism: { lastPollAt: "2026-11-29 13:00 ET", lastSuccessfulPollAt: "2026-11-29 13:00 ET", parseErrorsTotal: 2, lastError: null },
    warnings: [],
  },
  ...overrides,
});

const render = (overrides: Partial<BriefFacts> = {}) => renderBrief(facts(overrides), { version: "0.0.0-test", driftMinPp: "0.5" });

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
    const text = render({ signals: [signal({ exposure: { state: "top50", pct: "8.2", viaFunds } })] });
    expect(text).toContain("8.2% of portfolio · direct 6.2% · via QQQ 2.0%");
    const fundsOnly = render({ signals: [signal({ exposure: { state: "top50", pct: "2", viaFunds: [{ ticker: "QQQ", pct: "2" }] } })] });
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
    expect(renderBrief(facts({ comparison: { ...comparison, sectorGaps: [] } }), { version: "v", driftMinPp: "0.75" })).toContain("≥ 0.75 pp");
  });

  it("says when exposure could not be read this week", () => {
    expect(render({ signals: [signal({ exposure: { state: "unavailable" } })] })).toContain("Your exposure: exposure unavailable this week");
  });

  it("shows a tiny positive exposure as <0.1%", () => {
    const text = render({ signals: [signal({ exposure: { state: "top50", pct: "0.04", viaFunds: [{ ticker: "VTI", pct: "0.04" }] } })] });
    expect(text).toContain("<0.1% of portfolio · via VTI <0.1%");
  });

  it("omits the Climbing line when nobody qualifies", () => {
    expect(render({ comparison: { ...comparison, climbers: [] } })).not.toContain("Climbing");
  });

  it("shows public insider amounts and names the comparison date", () => {
    const text = render();
    expect(text).toContain("bought $180,000 on 2026-11-24");
    expect(text).toContain("$1.2M total");
    expect(text).toContain("changes since Sun Nov 22");
    expect(text).toContain("Entered top 25: NEW (#31 → #24)");
    expect(text).toContain("Left top 25: SLIP (#22 → #29)");
    expect(text).toContain("Entered top 50: FRESH (new → #47)");
    expect(text).toContain("Left top 50: OLD (#48 → out)");
    expect(text).toContain("Climbing: LLY #40 → #33, COST #45 → #38");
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
      signals: [signal({ company: name, insiders: [name], exposure: { state: "top50", pct: "1", viaFunds: [{ ticker: name, pct: "1" }] } })],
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
