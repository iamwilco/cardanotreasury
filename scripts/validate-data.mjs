#!/usr/bin/env node
// Automated pre-commit & CI invariant verification for treasury.cardanodefi.io.
// Proves every entity total and person total reconciles 100% to its itemized proposals.

import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import assert from "node:assert/strict";

const require = createRequire(import.meta.url);
const accountApi = require("../api/account.js");

const TREASURY_PATH = new URL("../data/treasury.json", import.meta.url);
const DIRECTORY_PATH = new URL("../data/directory.json", import.meta.url);
const LOOKUP_PATH = new URL("../data/lookup.json", import.meta.url);
const DREPS_PATH = new URL("../data/dreps.json", import.meta.url);
const ENTITIES_CFG_PATH = new URL("../config/entities.json", import.meta.url);
const CHANGELOG_PATH = new URL("../config/changelog.json", import.meta.url);
const I18N_DIR = new URL("../assets/i18n/", import.meta.url);

let failures = 0;
function check(name, fn) {
  try {
    fn();
    console.log(`PASS ${name}`);
  } catch (e) {
    failures++;
    console.error(`FAIL ${name}: ${e.message}`);
  }
}

function assertFinite(obj, path = "root") {
  if (typeof obj === "number") {
    assert.ok(Number.isFinite(obj), `Non-finite number at ${path}: ${obj}`);
    return;
  }
  if (Array.isArray(obj)) obj.forEach((v, i) => assertFinite(v, `${path}[${i}]`));
  else if (obj && typeof obj === "object") {
    for (const [k, v] of Object.entries(obj)) assertFinite(v, `${path}.${k}`);
  }
}

const treasury = JSON.parse(await readFile(TREASURY_PATH, "utf8"));
const dir = JSON.parse(await readFile(DIRECTORY_PATH, "utf8"));
const lookupRaw = await readFile(LOOKUP_PATH, "utf8");
const lookup = JSON.parse(lookupRaw);
const dreps = JSON.parse(await readFile(DREPS_PATH, "utf8"));
const cfg = JSON.parse(await readFile(ENTITIES_CFG_PATH, "utf8"));
const changelog = JSON.parse(await readFile(CHANGELOG_PATH, "utf8"));
const langManifest = JSON.parse(await readFile(new URL("languages.json", I18N_DIR), "utf8"));
const i18nDicts = Object.fromEntries(await Promise.all(
  langManifest.languages.map(async (l) => [l.code, JSON.parse(await readFile(new URL(`${l.code}.json`, I18N_DIR), "utf8"))])
));

check("Schema & timestamps valid across treasury.json and directory.json", () => {
  assert.ok(!Number.isNaN(Date.parse(treasury.generatedAt)), "Invalid treasury.generatedAt");
  assert.equal(treasury.generatedAt, dir.generatedAt, "Timestamp mismatch between treasury.json and directory.json");
  assert.ok(treasury.macro?.treasuryBalanceAda > 1e8, "Unexpected treasuryBalanceAda");
  assert.ok(treasury.cip1694?.enactedCount >= 50, "Too few enacted CIP-1694 withdrawals");
  const resolvedTitles = (treasury.cip1694?.enacted || []).filter((p) => p.title && p.title !== p.id).length;
  assert.ok(resolvedTitles >= 60, `Too few CIP-1694 enacted proposals with resolved titles (${resolvedTitles}/${treasury.cip1694.enactedCount})`);
  assert.ok(treasury.intersect?.projectCount >= 40, "Too few Intersect/Sundae contracts");
  assert.ok(treasury.catalyst?.proposalCount >= 1000, "Too few Catalyst milestone proposals");
  assert.ok(Array.isArray(treasury.macro?.treasuryHistory) && treasury.macro.treasuryHistory.length >= 60, "Expected >= 60 epochs of treasury history");
  for (let i = 1; i < treasury.macro.treasuryHistory.length; i++) {
    assert.ok(treasury.macro.treasuryHistory[i].epoch > treasury.macro.treasuryHistory[i - 1].epoch, "treasuryHistory epochs must be strictly ascending");
  }
  assert.ok(Array.isArray(treasury.cip1694?.rejectedOrExpired) && treasury.cip1694.rejectedOrExpired.length >= 20, "Expected >= 20 historical rejected/expired CIP-1694 withdrawals");
  assert.ok(Array.isArray(treasury.intersect?.monthlyDisbursed) && treasury.intersect.monthlyDisbursed.length >= 3, "Expected monthlyDisbursed breakdown");
  assert.ok(treasury.catalyst?.poaSignoffsIndexed >= 1000, "Expected >= 1,000 indexed Catalyst PoA sign-offs");
});

check("Zero NaN / Infinity values in treasury.json, directory.json, lookup.json & dreps.json", () => {
  assertFinite(treasury);
  assertFinite(dir);
  assertFinite(lookup);
  assertFinite(dreps);
});

const propById = new Map(dir.proposals.map((p) => [p.id, p]));

check("Unique proposal IDs & valid HTTPS source URLs", () => {
  assert.equal(propById.size, dir.proposals.length, "Duplicate proposal IDs in directory.json");
  for (const p of dir.proposals) {
    assert.ok(["cip1694", "intersect", "catalyst"].includes(p.rail), `Invalid rail: ${p.rail}`);
    assert.ok(["ADA", "USD"].includes(p.currency), `Invalid currency on ${p.id}: ${p.currency}`);
    assert.ok(String(p.sourceUrl || "").startsWith("https://"), `Non-HTTPS sourceUrl on ${p.id}`);
  }
});

check("100% Itemized Entity Total Reconciliation (zero hidden math, zero Intersect double-counting)", () => {
  assert.ok(dir.entities.length >= 15, "Expected >= 15 matched entities");
  for (const e of dir.entities) {
    const cipSum = e.cip1694.proposalIds.reduce((s, id) => s + propById.get(id).awarded, 0);
    assert.equal(e.cip1694.enactedAda, cipSum, `CIP-1694 mismatch on ${e.id}`);
    assert.equal(e.cip1694.directAda + e.cip1694.sharedAda, cipSum, `CIP-1694 direct+shared mismatch on ${e.id}`);

    const interCon = e.intersect.proposalIds.reduce((s, id) => s + propById.get(id).awarded, 0);
    const interDis = e.intersect.proposalIds.reduce((s, id) => s + (propById.get(id).disbursed || 0), 0);
    assert.equal(e.intersect.contractedAda, interCon, `Intersect contracted mismatch on ${e.id}`);
    assert.equal(e.intersect.disbursedAda, interDis, `Intersect disbursed mismatch on ${e.id}`);

    const catAda = e.catalyst.proposalIds.filter((id) => propById.get(id).currency === "ADA").reduce((s, id) => s + propById.get(id).awarded, 0);
    const catUsd = e.catalyst.proposalIds.filter((id) => propById.get(id).currency === "USD").reduce((s, id) => s + propById.get(id).awarded, 0);
    assert.equal(e.catalyst.awardedAda, catAda, `Catalyst ADA mismatch on ${e.id}`);
    assert.equal(e.catalyst.awardedUsd, catUsd, `Catalyst USD mismatch on ${e.id}`);

    assert.equal(e.directAdaAwarded, e.cip1694.directAda + catAda, `directAdaAwarded must equal sole CIP-1694 + Catalyst ADA on ${e.id}`);
    assert.equal(e.proposalCount, e.proposalIds.length, `proposalCount mismatch on ${e.id}`);

    const catProps = e.catalyst.proposalIds.map((id) => propById.get(id));
    const comp = catProps.filter((p) => p.completed).length;
    const canc = catProps.filter((p) => p.cancelled).length;
    const act = catProps.length - comp - canc;
    assert.equal(e.catalyst.completedCount, comp, `Entity completedCount mismatch on ${e.id}`);
    assert.equal(e.catalyst.cancelledCount, canc, `Entity cancelledCount mismatch on ${e.id}`);
    assert.equal(e.catalyst.activeCount, act, `Entity activeCount mismatch on ${e.id}`);
    const expRate = (comp + canc) > 0 ? Number(((comp / (comp + canc)) * 100).toFixed(1)) : null;
    assert.equal(e.catalyst.completionRatePct, expRate, `Entity completionRatePct mismatch on ${e.id}`);
  }
});

check("100% Itemized People Total Reconciliation (exact source IDs, ADA vs USD separated)", () => {
  assert.ok(dir.people.length >= 500, `Expected >= 500 indexed people, got ${dir.people.length}`);
  for (const person of dir.people) {
    assert.equal(person.proposalCount, person.proposalIds.length, `proposalCount mismatch on ${person.id}`);
    assert.equal(person.soloOrLeadCount + person.coProposerCount, person.proposalCount, `Role count mismatch on ${person.id}`);
    const cipAda = person.proposalIds.filter((id) => propById.get(id).rail === "cip1694").reduce((s, id) => s + propById.get(id).awarded, 0);
    const catAda = person.proposalIds.filter((id) => propById.get(id).rail === "catalyst" && propById.get(id).currency === "ADA").reduce((s, id) => s + propById.get(id).awarded, 0);
    const catUsd = person.proposalIds.filter((id) => propById.get(id).rail === "catalyst" && propById.get(id).currency === "USD").reduce((s, id) => s + propById.get(id).awarded, 0);
    assert.equal(person.cip1694Ada, cipAda, `Person CIP-1694 ADA mismatch on ${person.id}`);
    assert.equal(person.catalystAdaAwarded, catAda, `Person Catalyst ADA mismatch on ${person.id}`);
    assert.equal(person.catalystUsdAwarded, catUsd, `Person Catalyst USD mismatch on ${person.id}`);
    const pCat = person.proposalIds.map((id) => propById.get(id)).filter((p) => p.rail === "catalyst");
    const pComp = pCat.filter((p) => p.completed).length;
    const pCanc = pCat.filter((p) => p.cancelled).length;
    assert.equal(person.completedCount, pComp, `Person completedCount mismatch on ${person.id}`);
    assert.equal(person.cancelledCount, pCanc, `Person cancelledCount mismatch on ${person.id}`);
    assert.equal(person.activeCount, pCat.length - pComp - pCanc, `Person activeCount mismatch on ${person.id}`);
  }
});

check("Catalyst currency totals & Intersect contract totals match macro summary", () => {
  const catAda = dir.proposals.filter((p) => p.rail === "catalyst" && p.currency === "ADA").reduce((s, p) => s + p.awarded, 0);
  const catUsd = dir.proposals.filter((p) => p.rail === "catalyst" && p.currency === "USD").reduce((s, p) => s + p.awarded, 0);
  assert.equal(treasury.catalyst.totalBudgetAda, catAda, "Catalyst macro ADA total mismatch");
  assert.equal(treasury.catalyst.totalBudgetUsd, catUsd, "Catalyst macro USD total mismatch");

  const interCon = dir.proposals.filter((p) => p.rail === "intersect").reduce((s, p) => s + p.awarded, 0);
  const interDis = dir.proposals.filter((p) => p.rail === "intersect").reduce((s, p) => s + (p.disbursed || 0), 0);
  assert.equal(treasury.intersect.totalContractedAda, interCon, "Intersect macro contracted total mismatch");
  assert.equal(treasury.intersect.totalDisbursedAda, interDis, "Intersect macro disbursed total mismatch");
  const monthlySum = treasury.intersect.monthlyDisbursed.reduce((s, m) => s + m.ada, 0);
  assert.ok(Math.abs(monthlySum - interDis) <= treasury.intersect.projectCount, `Monthly disbursed sum (${monthlySum}) diverged from totalDisbursedAda (${interDis})`);
});

check("v1.2 coverage, rejected-proposal isolation & public changelog", () => {
  assert.ok(dir.entities.length >= 115, `Expected >= 115 matched entities, got ${dir.entities.length}`);
  assert.equal(dir.counts.cip1694Mapped, dir.counts.cip1694Total, `Expected 100% CIP-1694 coverage (${dir.counts.cip1694Mapped}/${dir.counts.cip1694Total})`);
  assert.equal(dir.counts.intersectMapped, dir.counts.intersectTotal, `Expected 100% Intersect coverage (${dir.counts.intersectMapped}/${dir.counts.intersectTotal})`);
  const csLeft = dir.proposals.filter((p) => /challenge setting/i.test(p.challenge || ""));
  assert.equal(csLeft.length, 0, `Challenge Setting pool proposals must be excluded from direct grant totals (found ${csLeft.length})`);
  const mojibakeLeft = dir.proposals.filter((p) => /â‚|â€[śť]|&lt;|&gt;|&amp;/.test(p.title || ""));
  assert.equal(mojibakeLeft.length, 0, `Mojibake / raw HTML entities found in proposal titles (${mojibakeLeft.length})`);
  for (const r of treasury.cip1694.rejectedOrExpired) {
    assert.ok(!propById.has(r.id), `Rejected/expired CIP-1694 ${r.id} must NOT appear in awarded directory.proposals`);
  }
  assert.ok(Array.isArray(changelog.entries) && changelog.entries.length >= 3, "config/changelog.json must have >= 3 entries");
  for (const e of changelog.entries) {
    assert.ok(e.date && e.version && e.category && e.title && e.details, `Incomplete changelog entry: ${JSON.stringify(e)}`);
  }
});

check("v1.3 NCL headroom, recipient labels & public lookup.json embed index", () => {
  assert.ok(Array.isArray(treasury.cip1694?.nclPeriods) && treasury.cip1694.nclPeriods.length >= 2, "Expected >= 2 NCL periods");
  for (const period of treasury.cip1694.nclPeriods) {
    const inPeriod = treasury.cip1694.enacted.filter((p) => p.enactedEpoch >= period.startEpoch && p.enactedEpoch <= period.endEpoch);
    const sumAda = inPeriod.reduce((s, p) => s + p.ada, 0);
    assert.equal(period.enactedAda, sumAda, `NCL period ${period.id} enactedAda mismatch`);
    assert.equal(period.remainingAda, period.ceilingAda - sumAda, `NCL period ${period.id} remainingAda mismatch`);
  }
  const labeledRecipients = treasury.cip1694.recipients.filter((r) => Boolean(r.label)).length;
  assert.ok(labeledRecipients >= 8, `Expected >= 8 labeled recipients, got ${labeledRecipients}`);
  for (const r of treasury.cip1694.recipients) {
    assert.ok(String(r.dreptalkUrl || "").startsWith("https://dreptalk.com/treasury/recipients/stake1"), `Invalid dreptalkUrl on ${r.stakeAddress}`);
  }
  assert.equal(lookup.generatedAt, dir.generatedAt, "Timestamp mismatch on data/lookup.json");
  assert.ok(Buffer.byteLength(lookupRaw, "utf8") < 350 * 1024, `lookup.json unexpectedly large (${Buffer.byteLength(lookupRaw, "utf8")} bytes)`);
  assert.equal(Object.keys(lookup.entities).length, dir.entities.length, "lookup.entities count mismatch");
  for (const e of dir.entities) {
    const le = lookup.entities[e.id];
    assert.ok(le, `Missing entity ${e.id} in lookup.json`);
    assert.equal(le.cip1694.enactedAda, e.cip1694.enactedAda, `lookup CIP-1694 mismatch on ${e.id}`);
    assert.equal(le.catalyst.completedCount, e.catalyst.completedCount, `lookup Catalyst completedCount mismatch on ${e.id}`);
  }
  assert.ok(Object.keys(lookup.byActionId).length >= treasury.cip1694.enactedCount + treasury.cip1694.rejectedOrExpiredCount, "Missing CIP-1694 actions in lookup.byActionId");
  assert.ok(lookup.byProposerSlug["intersect"] === "intersect-mbo", "Missing DRepTalk proposer alias intersect -> intersect-mbo");
});

check("v1.5 Intersect / CDH off-chain archive reconciliation & strict isolation", () => {
  assert.ok(treasury.cdh && Array.isArray(treasury.cdh.records) && treasury.cdh.records.length >= 150, "Expected >= 150 archived CDH/Intersect records");
  const cdhById = new Map(treasury.cdh.records.map((r) => [r.id, r]));
  assert.equal(cdhById.size, treasury.cdh.records.length, "Duplicate CDH record IDs");
  for (const r of treasury.cdh.records) {
    assert.ok(!propById.has(r.id), `Off-chain CDH record ${r.id} must NOT appear in on-chain directory.proposals`);
    assert.ok(String(r.sourceUrl || "").startsWith("https://"), `Non-HTTPS sourceUrl on CDH ${r.id}`);
    assert.ok(String(r.disclaimer || "").length > 10, `Missing disclaimer on CDH ${r.id}`);
  }
  const sumRecs = (ids) => {
    const out = { ada: 0, usd: 0, eur: 0, gbp: 0 };
    for (const id of ids) {
      const r = cdhById.get(id);
      assert.ok(r, `Missing CDH record ${id}`);
      if (r.currency && typeof r.amount === "number") out[r.currency.toLowerCase()] += r.amount;
    }
    return out;
  };
  for (const e of dir.entities) {
    assert.equal(e.cdh.count, e.cdh.recordIds.length, `Entity CDH count mismatch on ${e.id}`);
    const s = sumRecs(e.cdh.recordIds);
    assert.equal(e.cdh.ada, s.ada, `Entity CDH ADA mismatch on ${e.id}`);
    assert.equal(e.cdh.usd, s.usd, `Entity CDH USD mismatch on ${e.id}`);
    assert.equal(e.cdh.eur, s.eur, `Entity CDH EUR mismatch on ${e.id}`);
    assert.equal(e.cdh.gbp, s.gbp, `Entity CDH GBP mismatch on ${e.id}`);
  }
  for (const p of dir.people) {
    assert.equal(p.cdh.count, p.cdh.recordIds.length, `Person CDH count mismatch on ${p.id}`);
    const s = sumRecs(p.cdh.recordIds);
    assert.equal(p.cdh.ada, s.ada, `Person CDH ADA mismatch on ${p.id}`);
    assert.equal(p.cdh.usd, s.usd, `Person CDH USD mismatch on ${p.id}`);
    assert.equal(p.cdh.eur, s.eur, `Person CDH EUR mismatch on ${p.id}`);
    assert.equal(p.cdh.gbp, s.gbp, `Person CDH GBP mismatch on ${p.id}`);
  }
});

check("v1.6 Treasury health, all-time history, contract inactivity, recipient stables & DRep concentration", () => {
  assert.ok(Array.isArray(treasury.macro?.treasuryHistoryAll) && treasury.macro.treasuryHistoryAll.length >= 400, "Expected >= 400 all-time epochs in treasuryHistoryAll");
  assert.ok(treasury.macro.treasuryHistoryAll[0].epoch <= 215, "treasuryHistoryAll must start near Shelley launch (<= epoch 215)");
  for (let i = 1; i < treasury.macro.treasuryHistoryAll.length; i++) {
    assert.ok(treasury.macro.treasuryHistoryAll[i].epoch > treasury.macro.treasuryHistoryAll[i - 1].epoch, "treasuryHistoryAll epochs must be strictly ascending");
  }
  const pp = treasury.health?.purchasingPower;
  assert.ok(pp && pp.enactedAda === treasury.cip1694.totalEnactedAda, "health.purchasingPower.enactedAda mismatch");
  assert.equal(pp.enactedUsdAtAuth, treasury.cip1694.totalEnactedUsd, "health.purchasingPower.enactedUsdAtAuth mismatch");
  assert.equal(pp.contractsRemainingAda, treasury.intersect.totalRemainingAda, "health.purchasingPower.contractsRemainingAda mismatch");
  assert.equal(pp.contractsCancelledAda, treasury.intersect.totalCancelledAda, "health.purchasingPower.contractsCancelledAda mismatch");
  assert.equal(pp.contractsUnspentAndCancelledAda, treasury.intersect.totalRemainingAda + treasury.intersect.totalCancelledAda, "contractsUnspentAndCancelledAda sum mismatch");

  const ch = treasury.intersect?.contractHealth;
  assert.ok(ch, "Missing intersect.contractHealth");
  const open = treasury.intersect.contracts.filter((c) => c.remainingAda > 0 && c.status !== "Completed" && c.status !== "Closed (partial/cancelled)");
  assert.equal(ch.openWithRemainingCount, open.length, "contractHealth.openWithRemainingCount mismatch");
  assert.equal(ch.idle90To179Count, open.filter((c) => c.stalledTier === "idle90").length, "contractHealth.idle90To179Count mismatch");
  assert.equal(ch.idle180PlusCount, open.filter((c) => c.stalledTier === "idle180").length, "contractHealth.idle180PlusCount mismatch");
  assert.equal(ch.idle90PlusCount, ch.idle90To179Count + ch.idle180PlusCount, "contractHealth.idle90PlusCount mismatch");
  assert.equal(ch.pendingZeroCount, open.filter((c) => c.stalledTier === "pending0").length, "contractHealth.pendingZeroCount mismatch");
  assert.equal(ch.cancelledAda, treasury.intersect.totalCancelledAda, "contractHealth.cancelledAda mismatch");

  const recStableSum = treasury.cip1694.recipients.reduce((s, r) => s + (r.totalObservedStablesUsd || 0), 0);
  assert.equal(treasury.cip1694.recipientSummary.observedStablesUsd, recStableSum, "recipientSummary.observedStablesUsd mismatch");
  assert.ok(String(treasury.cip1694.recipientSummary.stablesCaveat || "").length > 20, "Missing recipientSummary.stablesCaveat");

  const gov = treasury.health?.governance;
  assert.ok(gov && gov.registeredDreps >= 500, "Expected >= 500 registered DReps");
  assert.ok(gov.nakamoto50Count >= 1 && gov.nakamoto50Count <= gov.supermajority67Count, "Invalid DRep quorum counts");
  assert.ok(gov.supermajority67Count <= gov.activeDrepsWithStake && gov.activeDrepsWithStake <= gov.registeredDreps, "DRep hierarchy mismatch");
});

check("i18n dictionaries 100% key & placeholder parity across all supported languages", () => {
  const en = i18nDicts.en;
  const enKeys = Object.keys(en).sort();
  assert.ok(enKeys.length >= 200, `Expected >= 200 i18n keys in en.json, got ${enKeys.length}`);
  const placeholders = (str) => [...String(str).matchAll(/\{([a-zA-Z0-9_]+)\}/g)].map((m) => m[1]).sort();
  for (const { code } of langManifest.languages) {
    const dict = i18nDicts[code];
    assert.ok(dict, `Missing dictionary for ${code}`);
    const keys = Object.keys(dict).sort();
    const missing = enKeys.filter((k) => !Object.hasOwn(dict, k));
    const extra = keys.filter((k) => !Object.hasOwn(en, k));
    assert.deepEqual(missing, [], `${code}.json missing keys: ${missing.join(", ")}`);
    assert.deepEqual(extra, [], `${code}.json has extra keys: ${extra.join(", ")}`);
    for (const k of enKeys) {
      assert.ok(typeof dict[k] === "string" && dict[k].trim().length > 0, `${code}.json empty value for ${k}`);
      assert.deepEqual(placeholders(dict[k]), placeholders(en[k]), `${code}.json placeholder mismatch on ${k}`);
    }
  }
});

check("config/entities.json valid HTTPS evidence & unique IDs", () => {
  const seen = new Set();
  for (const e of cfg.entities) {
    assert.ok(e.id && !seen.has(e.id), `Duplicate or missing entity id: ${e.id}`);
    seen.add(e.id);
    assert.ok(String(e.evidenceUrl || "").startsWith("https://"), `Non-HTTPS evidenceUrl on ${e.id}`);
  }
});

check("DRep ledger (data/dreps.json) reconciliation, denominators & URL safety", () => {
  const s = dreps.summary;
  assert.ok(!Number.isNaN(Date.parse(dreps.generatedAt)), "Invalid dreps.generatedAt");
  assert.ok(s.totalRegistered >= 500, "Expected >= 500 registered DReps");
  assert.ok(s.activeWithStakeCount >= 100, "Expected >= 100 active DReps with stake");
  assert.equal(s.withdrawalDenominatorAda, s.activeNamedStakeAda + s.alwaysNoConfidenceAda, "withdrawalDenominatorAda mismatch");
  assert.ok(s.named.nakamoto50Count >= 1 && s.named.nakamoto50Count <= s.named.supermajority67Count, "Invalid named quorum counts");
  assert.ok(s.withdrawalAdjusted.nakamoto50Count >= s.named.nakamoto50Count, "Adjusted quorum cannot be smaller than named quorum");
  if (s.retiredDelegatorCount > 0) {
    assert.equal(s.retiredDelegatedAda, null, "retiredDelegatedAda must be null (not 0) when retiredDelegatorCount > 0");
  }

  const swr = s.stakeWeightedRationale;
  assert.equal(
    swr.high75PlusAda + swr.mid1To74Ada + swr.zeroAda + swr.noVotesAda,
    s.activeNamedStakeAda,
    "stakeWeightedRationale ADA buckets must sum exactly to activeNamedStakeAda"
  );

  const actionVotesSum = dreps.actions.reduce((acc, a) => acc + a.drepTotalVotes, 0);
  const actionRatSum = dreps.actions.reduce((acc, a) => acc + a.drepWithRationale, 0);
  assert.equal(s.voting.totalDrepVotesCast, actionVotesSum, "totalDrepVotesCast mismatch vs actions sum");
  assert.equal(s.voting.totalVotesWithRationale, actionRatSum, "totalVotesWithRationale mismatch vs actions sum");

  const drepVotesSum = dreps.dreps.reduce((acc, d) => acc + d.votesCast, 0);
  assert.equal(drepVotesSum, actionVotesSum, "Sum of DRep votesCast must equal sum of action drepTotalVotes");

  const activeStakeSum = dreps.dreps.filter((d) => d.active && (d.votingPowerAda || 0) > 0).reduce((acc, d) => acc + d.votingPowerAda, 0);
  assert.equal(activeStakeSum, s.activeNamedStakeAda, "Sum of active DRep votingPowerAda must equal activeNamedStakeAda");

  const seenDreps = new Set();
  for (const d of dreps.dreps) {
    assert.ok(d.id && !seenDreps.has(d.id), `Duplicate or missing DRep id: ${d.id}`);
    seenDreps.add(d.id);
    assert.equal(d.votes.length, d.votesCast, `votes.length mismatch on ${d.id}`);
    assert.equal(d.yesCount + d.noCount + d.abstainCount, d.votesCast, `Y/N/A sum mismatch on ${d.id}`);
    if (d.participationPct != null) {
      assert.ok(d.participationPct >= 0 && d.participationPct <= 100, `participationPct out of range on ${d.id}: ${d.participationPct}`);
    }
    if (!d.registered && d.delegators > 0) {
      assert.notEqual(d.votingPowerAda, 0, `Retired DRep ${d.id} with delegators must not display 0 ADA`);
    }
    let checkRat = 0;
    let checkEnactedYesAda = 0;
    const seenActions = new Set();
    for (const [aIdx, code, , metaUrl] of d.votes) {
      assert.ok(!seenActions.has(aIdx), `Duplicate vote on action ${aIdx} for ${d.id}`);
      seenActions.add(aIdx);
      const a = dreps.actions[aIdx];
      assert.ok(a, `Invalid action index ${aIdx} on ${d.id}`);
      if (metaUrl) {
        assert.ok(/^(https?:\/\/|ipfs:\/\/)/i.test(metaUrl), `Unsafe metaUrl on ${d.id}: ${metaUrl}`);
        checkRat++;
      }
      if (a.type === "TreasuryWithdrawals" && a.outcome === "Enacted" && code === "Y") {
        checkEnactedYesAda += (a.ada || 0);
      }
    }
    assert.equal(d.votesWithRationale, checkRat, `votesWithRationale mismatch on ${d.id}`);
    assert.equal(d.treasury.enactedYesAda, checkEnactedYesAda, `treasury.enactedYesAda mismatch on ${d.id}`);
  }

  // Guard against Koios /drep_metadata node-cache flakes & /proposal_votes retired-DRep omission
  const activeWithMeta = dreps.dreps.filter((d) => d.active && d.metaUrl);
  const activeWithName = activeWithMeta.filter((d) => Boolean(d.name));
  const resolvedPct = activeWithMeta.length ? (activeWithName.length / activeWithMeta.length) * 100 : 100;
  assert.ok(resolvedPct >= 88, `Too many active DReps with metaUrl missing resolved name: ${activeWithName.length}/${activeWithMeta.length} (${resolvedPct.toFixed(1)}%)`);
  for (const top of dreps.dreps.filter((d) => d.active && d.metaUrl).slice(0, 10)) {
    assert.ok(Boolean(top.name), `Top-10 active DRep ${top.id} has metaUrl but missing resolved name`);
  }
  const retiredWithVotes = dreps.dreps.filter((d) => d.status === "Retired" && d.votesCast > 0).length;
  assert.ok(retiredWithVotes >= 50, `Expected >= 50 retired DReps with preserved historical votes (got ${retiredWithVotes})`);
  const topRetired = dreps.dreps.filter((d) => d.status === "Retired").sort((a, b) => b.delegators - a.delegators)[0];
  assert.ok(topRetired && topRetired.delegators > 1000 && topRetired.name && topRetired.votesCast > 0,
    `Top retired DRep (${topRetired?.id}) missing recovered name or historical votes`);
});

check("Account lookup API validation & Conway reward-block classification", () => {
  assert.equal(accountApi.validateAddress("stake179d6k9z6t6fvsetj2djmerargk475lef9gfvshy4rwh4h7srcktu9").ok, true);
  assert.equal(accountApi.validateAddress("addr1zysundaev4jxq60ehm8tlz6v8nk6lpxpnvgfa2jeszs55f4uzrlrz2kdd83wzt9u9n9qt2swgvhrmmn96k55nq6yuj4qeujly6").ok, true);
  assert.equal(accountApi.validateAddress("javascript:alert(1)").ok, false);
  assert.equal(accountApi.validateAddress("").ok, false);

  assert.equal(accountApi.classifyAccount({ status: "registered", delegated_drep: null }, null).rewardsBlocked, true);
  assert.equal(accountApi.classifyAccount({ status: "registered", delegated_drep: "drep_always_abstain" }, null).rewardsBlocked, false);
  assert.equal(accountApi.classifyAccount({ status: "registered", delegated_drep: "drep_always_no_confidence" }, null).rewardsBlocked, false);
  assert.equal(accountApi.classifyAccount({ status: "registered", delegated_drep: "drep1abc" }, { drep_status: "retired", active: false }).rewardsBlocked, true);
  assert.equal(accountApi.classifyAccount({ status: "registered", delegated_drep: "drep1abc" }, { drep_status: "registered", active: false }).rewardStatus, "inactive_drep");
  assert.equal(accountApi.classifyAccount({ status: "registered", delegated_drep: "drep1abc" }, { drep_status: "registered", active: true }).rewardsBlocked, false);
});

if (failures > 0) {
  console.error(`\nValidation failed with ${failures} error(s).`);
  process.exit(1);
}
console.log("\nAll treasury.cardanodefi.io data & reconciliation invariants PASSED.");
