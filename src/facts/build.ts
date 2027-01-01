import type { Client } from "@modelcontextprotocol/sdk/client/index.js";
import type { Config } from "../config.ts";
import * as mcp from "../mcp/client.ts";
import { startupGuards } from "../mcp/guards.ts";
import { type DriftState, emptyDriftState } from "../state/drift.ts";
import type { Previous, Snapshot } from "../state/snapshots.ts";
import { SNAPSHOT_VERSION } from "../state/snapshots.ts";
import { etDate } from "./dates.ts";
import { dec, str, strRecord } from "./decimal.ts";
import { compare } from "./diff.ts";
import { buildDriftFacts, readDrift } from "./drift.ts";
import { exposureFor, joinExposureOrUnavailable } from "./exposure.ts";
import { buildHealth, stockSharePct } from "./health.ts";
import { readPastSignals } from "./past-signals.ts";
import type { BriefFacts, ClusterFact, SignalFact } from "./types.ts";

export interface Built {
  facts: BriefFacts;
  /** Null when FolioPrism did not answer; nothing to save then. */
  snapshot: Snapshot | null;
}

const readFolio = async (client: Client) => ({
  summary: await mcp.folioprismSummary(client),
  quality: await mcp.folioprismDataQuality(client),
  top: await mcp.folioprismTopStocks(client, 50),
  allocation: (await mcp.folioprismAllocation(client)).sections.allocation,
  sectors: (await mcp.folioprismSectors(client)).sections.sectors,
  regions: (await mcp.folioprismRegions(client)).sections.regions,
});
type Folio = Awaited<ReturnType<typeof readFolio>>;

const readSignal = async (client: Client, config: Config) => ({
  status: await mcp.signalprismStatus(client),
  recent: await mcp.signalprismRecent(client, config.weekly.signalDays),
  clusters: await mcp.signalprismClusters(client, config.weekly.clusterDays),
});

/** Sectors compare on leaves, regions on groups. */
function toSnapshot(date: string, folio: Folio): Snapshot {
  const side = (pick: (b: { leaves: Record<string, number>; groups: Record<string, number> }) => Record<string, number>, view: Folio["sectors"]) => ({
    portfolio: strRecord(pick(view.portfolio)),
    benchmark: view.benchmark && strRecord(pick(view.benchmark)),
  });
  const { allocation } = folio;
  return {
    version: SNAPSHOT_VERSION,
    date,
    benchmark: folio.summary.benchmark,
    top10ConcentrationPct: str(dec(folio.summary.top10ConcentrationPct)),
    top50: folio.top.rows.map((row) => ({ ticker: row.ticker, pct: str(dec(row.portfolioPct)) })),
    allocation: { portfolio: strRecord(allocation.portfolio), benchmark: allocation.benchmark && strRecord(allocation.benchmark) },
    sectors: side((b) => b.leaves, folio.sectors),
    regions: side((b) => b.groups, folio.regions),
  };
}

/**
 * Call the tools in a fixed order and compute every fact in code. An app that prism-mcp reports as
 * down gets empty sections. An error or validation failure in exposure, drift or past returns degrades only that section
 * (one ticker, for a tool error in exposure) and is flagged in Data health; in any other tool it throws, so there is
 * never a guessed brief.
 */
export async function buildFacts(
  client: Client,
  config: Config,
  now: Date,
  previous: Previous,
  driftState: DriftState = emptyDriftState(),
): Promise<Built> {
  const status = await startupGuards(client, config);
  const up = (name: string) => status.apps.some((app) => app.app === name && app.enabled && app.reachable);
  const folio = up("folioprism") ? await readFolio(client) : null;
  const problems: string[] = [];
  const driftResult = folio ? await readDrift(client, problems) : null;
  const signal = up("signalprism") ? await readSignal(client, config) : null;
  const pastSignals = signal ? await readPastSignals(client, problems) : null;
  const date = etDate(now);

  const allSignals = signal?.recent.signals ?? [];
  const signals = allSignals.filter((s) => !s.round_trip).sort((a, b) => b.score - a.score);
  const clusters = signal?.clusters.clusters ?? [];
  const candidates = [...signals, ...clusters].map((item) => ({ ticker: item.ticker, heldVia: item.held_via }));
  const found = folio ? await joinExposureOrUnavailable(candidates, (ticker) => mcp.folioprismStockExposure(client, ticker), problems) : new Map();

  const snapshot = folio && toSnapshot(date, folio);
  const comparison = snapshot && previous.snapshot ? compare(previous.snapshot, snapshot, config.weekly) : null;

  const signalFacts: SignalFact[] = signals.map((s) => ({
    ticker: s.ticker,
    company: s.company,
    insiders: s.insiders,
    role: s.role,
    valueUsd: s.value_usd,
    pctIncrease: s.pct_increase,
    newPosition: s.new_position,
    txnDate: s.txn_date,
    filedAt: s.filed_at,
    score: s.score,
    scoreParts: s.score_parts,
    badges: s.badges,
    heldVia: s.held_via,
    secUrl: s.sec_url,
    exposure: exposureFor(found, s.ticker),
  }));
  const clusterFacts: ClusterFact[] = clusters.map((c) => ({
    ticker: c.ticker,
    company: c.company,
    windowStart: c.window_start,
    windowEnd: c.window_end,
    insiderCount: c.insider_count,
    totalValueUsd: c.total_value_usd,
    heldVia: c.held_via,
    exposure: exposureFor(found, c.ticker),
  }));

  const facts: BriefFacts = {
    generatedAt: now.toISOString(),
    date,
    stack: config.mode,
    portfolioName: folio?.summary.name ?? null,
    benchmark: folio?.summary.benchmark ?? null,
    signalDays: config.weekly.signalDays,
    clusterDays: config.weekly.clusterDays,
    signals: signal && signalFacts,
    signalsTruncated: signal?.recent.truncated ?? false,
    roundTripsExcluded: allSignals.length - signals.length,
    clusters: signal && clusterFacts,
    pastSignals,
    comparison,
    comparisonNote: folio ? previous.note : "FolioPrism did not answer; no comparison.",
    drift: driftResult && buildDriftFacts(driftResult, driftState, now),
    health: buildHealth(folio?.quality ?? null, signal?.status ?? null, {
      maxDays: config.weekly.fundHoldingsMaxDays,
      todayEt: date,
      minLookThroughPct: config.weekly.minLookThroughPct,
    }, folio && stockSharePct(folio.allocation.portfolio)),
  };
  facts.health.warnings.push(...problems);
  return { facts, snapshot };
}
