#!/usr/bin/env node
// Builds data/dreps.json and data/drep-votes-cache.json for treasury.cardanodefi.io.
// 100% public, zero-API-key, zero-npm-dependency Koios pipeline cross-joined with
// data/treasury.json and data/directory.json.
//
// Design guarantees:
//   - Pulls ALL DRep votes from Koios /vote_list (unlike /proposal_votes, /vote_list
//     preserves historical votes cast by retired DReps such as Yoroi and EMURGO).
//   - Incrementally fetches only votes with block_time >= maxCachedBlockTime - 3600
//     on subsequent runs so 6-hour refreshes finish in ~10 seconds.
//   - Deduplicates re-votes per (proposal_id, voter_id) by latest block_time.
//   - Caches parsed CIP-119 profiles keyed by on-chain meta_hash (plus multi-pass Koios
//     retry and bounded HTTPS fallback) so load-balanced Koios nodes with stale metadata
//     caches never blank out DRep names (e.g. Cardano Foundation, Everstake).
//   - Recovers pre-retirement CIP-119 names/metadata for retired DReps via /drep_updates.
//   - Computes fair registration-window participation (only actions open during each
//     DRep's registration span) and separates named stake from Always No Confidence and
//     Always Abstain.

import { readFile, writeFile } from "node:fs/promises";

const TREASURY_PATH = new URL("../data/treasury.json", import.meta.url);
const DIRECTORY_PATH = new URL("../data/directory.json", import.meta.url);
const DREPS_OUT = new URL("../data/dreps.json", import.meta.url);
const VOTES_CACHE_PATH = new URL("../data/drep-votes-cache.json", import.meta.url);

const SHELLEY_EPOCH = 208;
const SHELLEY_START = 1596059091;
const EPOCH_LEN = 432000;

const epochStart = (e) => SHELLEY_START + (e - SHELLEY_EPOCH) * EPOCH_LEN;
const timeToEpoch = (t) => SHELLEY_EPOCH + Math.floor((Number(t) - SHELLEY_START) / EPOCH_LEN);
const toDay = (t) => new Date(Number(t) * 1000).toISOString().slice(0, 10);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const cleanText = (s) => String(s || "")
  .replace(/â‚ł/g, "₳")
  .replace(/â€ś/g, "“")
  .replace(/â€ť/g, "”")
  .replace(/\s+/g, " ")
  .trim();

function unwrapJsonLd(val) {
  if (val == null) return "";
  if (typeof val === "string") return cleanText(val);
  if (typeof val === "number" || typeof val === "boolean") return String(val);
  if (typeof val === "object") {
    if (typeof val["@value"] === "string") return cleanText(val["@value"]);
    if (typeof val.value === "string") return cleanText(val.value);
    if (typeof val.label === "string") return cleanText(val.label);
  }
  return "";
}

function truncate(s, max = 500) {
  const text = cleanText(s);
  if (!text) return null;
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

function safeUri(raw, allowIpfs = true) {
  const s = String(raw || "").trim();
  if (!s || s.length > 512) return null;
  if (allowIpfs && /^ipfs:\/\/[a-zA-Z0-9._\-/?=&%]+$/.test(s)) return s;
  try {
    const u = new URL(s);
    if (u.protocol === "https:" || u.protocol === "http:") return u.toString();
  } catch {}
  return null;
}

async function getJSON(url, tries = 4) {
  for (let i = 1; ; i++) {
    try {
      const res = await fetch(url, {
        signal: AbortSignal.timeout(25000),
        headers: { accept: "application/json", "user-agent": "treasury.cardanodefi.io-dreps" },
      });
      if (res.status === 429 || res.status >= 500) throw new Error(`HTTP ${res.status}`);
      if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`);
      return await res.json();
    } catch (e) {
      if (i >= tries) throw e;
      await sleep(1200 * i);
    }
  }
}

async function postJSON(url, body, tries = 4) {
  for (let i = 1; ; i++) {
    try {
      const res = await fetch(url, {
        method: "POST",
        signal: AbortSignal.timeout(30000),
        headers: {
          "content-type": "application/json",
          accept: "application/json",
          "user-agent": "treasury.cardanodefi.io-dreps",
        },
        body: JSON.stringify(body),
      });
      if (res.status === 429 || res.status >= 500) throw new Error(`HTTP ${res.status}`);
      if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`);
      return await res.json();
    } catch (e) {
      if (i >= tries) throw e;
      await sleep(1200 * i);
    }
  }
}

async function fetchDirectMetaJson(rawUrl) {
  const safe = safeUri(rawUrl, false);
  if (!safe || !safe.startsWith("https://")) return null;
  try {
    const res = await fetch(safe, {
      signal: AbortSignal.timeout(5000),
      headers: { accept: "application/json, application/ld+json, text/plain, */*", "user-agent": "treasury.cardanodefi.io-dreps" },
    });
    if (!res.ok) return null;
    const text = await res.text();
    if (!text || text.length > 512 * 1024) return null;
    return JSON.parse(text);
  } catch {
    return null;
  }
}

async function paginateGet(baseUrl, pageSize = 1000) {
  const out = [];
  for (let offset = 0; ; offset += pageSize) {
    const sep = baseUrl.includes("?") ? "&" : "?";
    const rows = await getJSON(`${baseUrl}${sep}limit=${pageSize}&offset=${offset}`);
    if (!Array.isArray(rows) || !rows.length) break;
    out.push(...rows);
    if (rows.length < pageSize) break;
    await sleep(90);
  }
  return out;
}

async function batchPost(url, key, ids, chunkSize = 60) {
  const out = [];
  for (let i = 0; i < ids.length; i += chunkSize) {
    const chunk = ids.slice(i, i + chunkSize);
    const rows = await postJSON(url, { [key]: chunk });
    if (Array.isArray(rows)) out.push(...rows);
    if (i + chunkSize < ids.length) await sleep(120);
  }
  return out;
}

async function runPool(items, concurrency, fn) {
  let idx = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (idx < items.length) {
      const i = idx++;
      await fn(items[i], i);
    }
  });
  await Promise.all(workers);
}

function calcThresholds(sortedAda, denominatorAda) {
  if (!denominatorAda || denominatorAda <= 0) {
    return {
      nakamoto50Count: 0,
      nakamoto50SharePct: 0,
      supermajority67Count: 0,
      supermajority67SharePct: 0,
      top10Ada: 0,
      top10SharePct: 0,
    };
  }
  let cum = 0;
  let n50 = 0, s50 = 0, n67 = 0, s67 = 0;
  for (let i = 0; i < sortedAda.length; i++) {
    cum += sortedAda[i];
    const pct = (cum / denominatorAda) * 100;
    if (!n50 && pct >= 50) {
      n50 = i + 1;
      s50 = Number(pct.toFixed(1));
    }
    if (!n67 && pct >= 67) {
      n67 = i + 1;
      s67 = Number(pct.toFixed(1));
      break;
    }
  }
  const top10Ada = Math.round(sortedAda.slice(0, 10).reduce((s, v) => s + v, 0));
  const top10SharePct = Number(((top10Ada / denominatorAda) * 100).toFixed(1));
  return {
    nakamoto50Count: n50,
    nakamoto50SharePct: s50,
    supermajority67Count: n67,
    supermajority67SharePct: s67,
    top10Ada,
    top10SharePct,
  };
}

function parseMetaJson(metaJson) {
  const body = metaJson?.body;
  if (!body || typeof body !== "object") {
    return {
      givenName: null,
      objectives: null,
      motivations: null,
      qualifications: null,
      references: [],
      hasProfile: false,
    };
  }
  const givenName = truncate(unwrapJsonLd(body.givenName), 90);
  const objectives = truncate(unwrapJsonLd(body.objectives), 520);
  const motivations = truncate(unwrapJsonLd(body.motivations), 520);
  const qualifications = truncate(unwrapJsonLd(body.qualifications), 520);
  const rawRefs = Array.isArray(body.references) ? body.references : [];
  const references = [];
  for (const r of rawRefs) {
    if (references.length >= 6) break;
    const uri = safeUri(unwrapJsonLd(r?.uri), false);
    if (!uri) continue;
    const label = truncate(unwrapJsonLd(r?.label) || new URL(uri).hostname.replace(/^www\./, ""), 60);
    references.push({ label, uri });
  }
  return {
    givenName,
    objectives,
    motivations,
    qualifications,
    references,
    hasProfile: Boolean(givenName || objectives || motivations || qualifications || references.length),
  };
}

const EMPTY_PROFILE = {
  givenName: null,
  objectives: null,
  motivations: null,
  qualifications: null,
  references: [],
  hasProfile: false,
};

async function main() {
  const startedAt = new Date().toISOString();
  const t0 = Date.now();
  console.log(`[build-dreps] Starting at ${startedAt}`);

  const [treasury, directory] = await Promise.all([
    readFile(TREASURY_PATH, "utf8").then(JSON.parse),
    readFile(DIRECTORY_PATH, "utf8").then(JSON.parse),
  ]);

  let cache = {
    version: 2,
    updatedAt: null,
    maxBlockTime: 0,
    votesByProposal: {},
    profilesByHash: {},
    retiredMetaByDrep: {},
  };
  try {
    const existing = JSON.parse(await readFile(VOTES_CACHE_PATH, "utf8"));
    if (existing && existing.version === 2 && typeof existing.votesByProposal === "object") {
      cache = {
        version: 2,
        updatedAt: existing.updatedAt || null,
        maxBlockTime: Number(existing.maxBlockTime || 0),
        votesByProposal: existing.votesByProposal || {},
        profilesByHash: existing.profilesByHash || {},
        retiredMetaByDrep: existing.retiredMetaByDrep || {},
      };
    }
  } catch {}

  // Exact lookup tables from treasury.json + directory.json for cross-joins
  const enactedById = new Map((treasury.cip1694?.enacted || []).map((p) => [p.id, p]));
  const expiredById = new Map((treasury.cip1694?.rejectedOrExpired || []).map((p) => [p.id, p]));
  const activeById = new Map((treasury.cip1694?.active || []).map((p) => [p.id, p]));
  const entityIdsByProposal = new Map();
  for (const e of directory.entities || []) {
    for (const pid of e.cip1694?.proposalIds || []) {
      if (!entityIdsByProposal.has(pid)) entityIdsByProposal.set(pid, []);
      entityIdsByProposal.get(pid).push(e.id);
    }
  }

  // 1. Live chain tip + full DRep list + registration/deregistration timelines + all governance actions
  const [tipArr, drepList, regUpdates, deregUpdates, allProposals] = await Promise.all([
    getJSON("https://api.koios.rest/api/v1/tip"),
    paginateGet("https://api.koios.rest/api/v1/drep_list"),
    paginateGet("https://api.koios.rest/api/v1/drep_updates?action=eq.registered&select=drep_id,block_time&order=block_time.asc"),
    paginateGet("https://api.koios.rest/api/v1/drep_updates?action=eq.deregistered&select=drep_id,block_time&order=block_time.asc"),
    paginateGet("https://api.koios.rest/api/v1/proposal_list?select=proposal_id,proposal_type,block_time,proposed_epoch,ratified_epoch,enacted_epoch,dropped_epoch,expired_epoch,expiration,meta_url,meta_hash,meta_json,withdrawal"),
  ]);

  const currentEpoch = Number(tipArr?.[0]?.epoch_no ?? treasury.macro?.epoch ?? 677);
  console.log(`[build-dreps] Epoch ${currentEpoch}: ${drepList.length} DReps in /drep_list, ${allProposals.length} on-chain actions`);

  // Index earliest registration epoch and latest deregistration epoch per DRep
  const firstRegEpochByDrep = new Map();
  for (const u of regUpdates) {
    if (!u.drep_id || !u.block_time) continue;
    const ep = timeToEpoch(u.block_time);
    if (!firstRegEpochByDrep.has(u.drep_id) || ep < firstRegEpochByDrep.get(u.drep_id)) {
      firstRegEpochByDrep.set(u.drep_id, ep);
    }
  }
  const lastDeregEpochByDrep = new Map();
  for (const u of deregUpdates) {
    if (!u.drep_id || !u.block_time) continue;
    const ep = timeToEpoch(u.block_time);
    if (!lastDeregEpochByDrep.has(u.drep_id) || ep > lastDeregEpochByDrep.get(u.drep_id)) {
      lastDeregEpochByDrep.set(u.drep_id, ep);
    }
  }

  // 2. Fetch /drep_info for all DReps + special auto-DReps (Always Abstain, Always No Confidence)
  //    AND pull DRep votes via /vote_list (full on cold build, delta window on incremental builds)
  const allDrepIds = drepList.map((d) => d.drep_id);
  const specialIds = ["drep_always_abstain", "drep_always_no_confidence"];
  const voteQueryBase = cache.maxBlockTime > 0
    ? `https://api.koios.rest/api/v1/vote_list?voter_role=eq.DRep&select=proposal_id,voter_id,block_time,vote,meta_url&block_time=gte.${Math.max(0, cache.maxBlockTime - 3600)}&order=block_time.asc`
    : "https://api.koios.rest/api/v1/vote_list?voter_role=eq.DRep&select=proposal_id,voter_id,block_time,vote,meta_url&order=block_time.asc";

  const [allInfos, specialInfos, fetchedVotes] = await Promise.all([
    batchPost("https://api.koios.rest/api/v1/drep_info", "_drep_ids", allDrepIds, 80),
    postJSON("https://api.koios.rest/api/v1/drep_info", { _drep_ids: specialIds }),
    paginateGet(voteQueryBase, 1000),
  ]);

  // Merge fetched votes into cache.votesByProposal, deduplicating re-votes by latest block_time
  let maxBlockTime = cache.maxBlockTime;
  for (const v of fetchedVotes) {
    if (!v.proposal_id || !v.voter_id) continue;
    const bt = Number(v.block_time || 0);
    if (bt > maxBlockTime) maxBlockTime = bt;
    const code = v.vote === "Yes" ? "Y" : v.vote === "No" ? "N" : "A";
    const url = safeUri(v.meta_url, true);
    if (!cache.votesByProposal[v.proposal_id]) cache.votesByProposal[v.proposal_id] = {};
    const prev = cache.votesByProposal[v.proposal_id][v.voter_id];
    if (!prev || bt >= prev[1]) {
      cache.votesByProposal[v.proposal_id][v.voter_id] = url ? [code, bt, url] : [code, bt];
    }
  }
  cache.maxBlockTime = maxBlockTime;
  console.log(
    `[build-dreps] Synced /vote_list (${cache.maxBlockTime ? "incremental/synced" : "cold"}: ${fetchedVotes.length} raw vote rows fetched)`
  );

  const infoById = new Map(allInfos.map((d) => [d.drep_id, d]));
  const specialById = new Map((specialInfos || []).map((d) => [d.drep_id, d]));
  const alwaysAbstainAda = Math.round(Number(specialById.get("drep_always_abstain")?.amount || 0) / 1e6);
  const alwaysNoConfidenceAda = Math.round(Number(specialById.get("drep_always_no_confidence")?.amount || 0) / 1e6);

  // 3. Build canonical governance action list + aggregate votes per DRep
  const sortedProposals = [...allProposals].sort((a, b) => (a.block_time || 0) - (b.block_time || 0));
  const actions = [];
  const votesByActionIdx = [];
  const votesByDrep = new Map();

  for (let idx = 0; idx < sortedProposals.length; idx++) {
    const p = sortedProposals[idx];
    const id = p.proposal_id;
    const outcome = p.enacted_epoch
      ? "Enacted"
      : p.ratified_epoch
        ? "Ratified"
        : p.expired_epoch
          ? "Expired"
          : p.dropped_epoch
            ? "Dropped"
            : "Open";

    const propVotesMap = cache.votesByProposal[id] || {};
    const rawVotes = Object.entries(propVotesMap).map(([voterId, tup]) => ({
      id: voterId,
      v: tup[0],
      bt: tup[1],
      u: tup[2] || null,
    }));

    const enactedRec = enactedById.get(id);
    const expiredRec = expiredById.get(id);
    const activeRec = activeById.get(id);
    const fallbackTitle = cleanText(unwrapJsonLd(p.meta_json?.body?.title)) || id;
    const title = enactedRec?.title || expiredRec?.title || activeRec?.title || fallbackTitle;
    const ada = p.proposal_type === "TreasuryWithdrawals"
      ? (enactedRec?.ada ?? expiredRec?.ada ?? activeRec?.ada ??
        Math.round((p.withdrawal || []).reduce((s, w) => s + Number(w.amount || 0), 0) / 1e6))
      : null;
    const usdAtEnactment = enactedRec?.usdAtEnactment ?? null;
    const proposedEpoch = Number(p.proposed_epoch ?? timeToEpoch(p.block_time));
    const resolvedEpoch = p.enacted_epoch || p.ratified_epoch || p.expired_epoch || p.dropped_epoch || null;
    const expirationEpoch = p.expiration ? Number(p.expiration) : null;
    const windowEndEpoch = resolvedEpoch || Math.min(expirationEpoch || currentEpoch, currentEpoch);
    const date = enactedRec?.date || expiredRec?.date || toDay(p.block_time || epochStart(proposedEpoch));

    let yesCount = 0, noCount = 0, abstainCount = 0, withRationale = 0;
    for (const v of rawVotes) {
      if (v.v === "Y") yesCount++;
      else if (v.v === "N") noCount++;
      else abstainCount++;
      if (v.u) withRationale++;

      if (!votesByDrep.has(v.id)) votesByDrep.set(v.id, []);
      // Compact 3-tuple without rationale, 4-tuple with rationale
      votesByDrep.get(v.id).push(v.u ? [idx, v.v, v.bt, v.u] : [idx, v.v, v.bt]);
    }

    actions.push({
      idx,
      id,
      type: p.proposal_type,
      title,
      outcome,
      proposedEpoch,
      resolvedEpoch,
      expirationEpoch,
      windowEndEpoch,
      date,
      ada,
      usdAtEnactment,
      drepYesCount: yesCount,
      drepNoCount: noCount,
      drepAbstainCount: abstainCount,
      drepTotalVotes: rawVotes.length,
      drepWithRationale: withRationale,
      rationalePct: rawVotes.length ? Number(((withRationale / rawVotes.length) * 100).toFixed(1)) : 0,
      entityIds: entityIdsByProposal.get(id) || [],
      cardanoscanUrl: `https://cardanoscan.io/govAction/${id}`,
      topVotes: [], // populated after DRep metadata & stake are resolved
    });
    votesByActionIdx.push(rawVotes);
  }

  // Decide which DReps to include:
  // All registered DReps + any retired DRep with >= 1 vote OR >= 1 delegator.
  const listById = new Map(drepList.map((d) => [d.drep_id, d]));
  const registeredList = drepList.filter((d) => d.registered);
  const retiredList = drepList.filter((d) => !d.registered);
  const includedIds = [];
  const includedSet = new Set();

  for (const d of drepList) {
    const info = infoById.get(d.drep_id);
    const hasVotes = (votesByDrep.get(d.drep_id)?.length || 0) > 0;
    const hasDelegators = Number(info?.live_delegator_count || 0) > 0;
    if (d.registered || hasVotes || hasDelegators) {
      includedIds.push(d.drep_id);
      includedSet.add(d.drep_id);
    }
  }
  for (const voterId of votesByDrep.keys()) {
    if (!includedSet.has(voterId)) {
      includedIds.push(voterId);
      includedSet.add(voterId);
    }
  }

  // 4. Resolve CIP-119 metadata with cryptographic meta_hash caching, multi-pass Koios retry,
  //    direct HTTPS fallback for active/high-impact DReps, and /drep_updates recovery for retired DReps.
  const profileByDrep = new Map();
  const metaUrlByDrep = new Map();

  // 4a. Hydrate from meta_hash cache first
  const needKoiosMeta = [];
  for (const id of includedIds) {
    const info = infoById.get(id);
    const hash = info?.meta_hash || null;
    const url = safeUri(info?.meta_url, true);
    if (url) metaUrlByDrep.set(id, url);

    if (hash && cache.profilesByHash[hash]) {
      profileByDrep.set(id, cache.profilesByHash[hash]);
    } else if (url || hash) {
      needKoiosMeta.push(id);
    }
  }

  // 4b. Multi-pass /drep_metadata fetch (Koios load-balanced nodes have independent off-chain caches)
  let pendingMeta = needKoiosMeta;
  for (let pass = 1; pass <= 3 && pendingMeta.length > 0; pass++) {
    const chunkSize = pass === 1 ? 60 : 30;
    console.log(`[build-dreps] /drep_metadata pass ${pass}: fetching ${pendingMeta.length} DReps...`);
    const rows = await batchPost("https://api.koios.rest/api/v1/drep_metadata", "_drep_ids", pendingMeta, chunkSize);
    const stillMissing = [];
    const rowById = new Map(rows.map((r) => [r.drep_id, r]));
    for (const id of pendingMeta) {
      const row = rowById.get(id);
      const parsed = parseMetaJson(row?.meta_json);
      if (parsed.hasProfile) {
        profileByDrep.set(id, parsed);
        const h = row?.meta_hash || infoById.get(id)?.meta_hash;
        if (h) cache.profilesByHash[h] = parsed;
      } else {
        stillMissing.push(id);
      }
    }
    pendingMeta = stillMissing;
    if (pendingMeta.length > 0 && pass < 3) await sleep(600);
  }

  // 4c. Direct HTTPS fallback for remaining active/voted DReps whose Koios nodes lacked meta_json
  const directCandidates = pendingMeta.filter((id) => {
    const info = infoById.get(id);
    const url = metaUrlByDrep.get(id);
    return url && url.startsWith("https://") && (info?.active || (votesByDrep.get(id)?.length || 0) > 0);
  });
  if (directCandidates.length > 0) {
    console.log(`[build-dreps] Direct HTTPS metadata fallback for ${directCandidates.length} DReps...`);
    let recovered = 0;
    await runPool(directCandidates, 8, async (id) => {
      const url = metaUrlByDrep.get(id);
      const json = await fetchDirectMetaJson(url);
      const parsed = parseMetaJson(json);
      if (parsed.hasProfile) {
        profileByDrep.set(id, parsed);
        const h = infoById.get(id)?.meta_hash;
        if (h) cache.profilesByHash[h] = parsed;
        recovered++;
      }
    });
    console.log(`[build-dreps] Direct HTTPS fallback recovered ${recovered}/${directCandidates.length} profiles.`);
  }

  // 4d. Recover historical pre-retirement names/metadata for retired DReps via /drep_updates
  const retiredNeedMeta = [];
  for (const id of includedIds) {
    const listRow = listById.get(id);
    const isRegistered = Boolean(listRow ? listRow.registered : infoById.get(id)?.drep_status === "registered");
    if (isRegistered) continue;
    if (profileByDrep.has(id)) continue;

    const cached = cache.retiredMetaByDrep[id];
    if (cached !== undefined) {
      if (cached && cached.profile?.hasProfile) profileByDrep.set(id, cached.profile);
      if (cached && cached.metaUrl && !metaUrlByDrep.has(id)) metaUrlByDrep.set(id, cached.metaUrl);
      continue;
    }

    const delegators = Number(infoById.get(id)?.live_delegator_count || 0);
    const votesCount = votesByDrep.get(id)?.length || 0;
    if (delegators > 0 || votesCount > 0) retiredNeedMeta.push(id);
  }

  if (retiredNeedMeta.length > 0) {
    console.log(`[build-dreps] Recovering pre-retirement metadata via /drep_updates for ${retiredNeedMeta.length} retired DReps...`);
    const directRetired = [];
    for (let i = 0; i < retiredNeedMeta.length; i += 25) {
      const chunk = retiredNeedMeta.slice(i, i + 25);
      const rows = await getJSON(
        `https://api.koios.rest/api/v1/drep_updates?drep_id=in.(${chunk.join(",")})&select=drep_id,action,block_time,meta_url,meta_hash,meta_json&order=block_time.desc`
      );
      const byDrep = new Map();
      for (const r of rows || []) {
        if (!byDrep.has(r.drep_id)) byDrep.set(r.drep_id, []);
        byDrep.get(r.drep_id).push(r);
      }
      for (const id of chunk) {
        const hist = byDrep.get(id) || [];
        let chosenUrl = null;
        let chosenHash = null;
        let chosenProfile = null;
        for (const h of hist) {
          const u = safeUri(h.meta_url, true);
          if (!chosenUrl && u) {
            chosenUrl = u;
            chosenHash = h.meta_hash || null;
          }
          if (h.meta_hash && cache.profilesByHash[h.meta_hash]?.hasProfile) {
            chosenProfile = cache.profilesByHash[h.meta_hash];
            chosenUrl = u || chosenUrl;
            chosenHash = h.meta_hash;
            break;
          }
          if (h.meta_json) {
            const p = parseMetaJson(h.meta_json);
            if (p.hasProfile) {
              chosenProfile = p;
              chosenUrl = u || chosenUrl;
              chosenHash = h.meta_hash || chosenHash;
              if (chosenHash) cache.profilesByHash[chosenHash] = p;
              break;
            }
          }
        }
        if (chosenProfile?.hasProfile) {
          profileByDrep.set(id, chosenProfile);
          if (chosenUrl) metaUrlByDrep.set(id, chosenUrl);
          cache.retiredMetaByDrep[id] = { metaUrl: chosenUrl, metaHash: chosenHash, profile: chosenProfile };
        } else if (chosenUrl && chosenUrl.startsWith("https://")) {
          if (chosenUrl) metaUrlByDrep.set(id, chosenUrl);
          directRetired.push({ id, url: chosenUrl, hash: chosenHash });
        } else {
          cache.retiredMetaByDrep[id] = chosenUrl ? { metaUrl: chosenUrl, metaHash: chosenHash, profile: null } : null;
        }
      }
      if (i + 25 < retiredNeedMeta.length) await sleep(100);
    }

    if (directRetired.length > 0) {
      await runPool(directRetired, 8, async ({ id, url, hash }) => {
        const json = await fetchDirectMetaJson(url);
        const parsed = parseMetaJson(json);
        if (parsed.hasProfile) {
          profileByDrep.set(id, parsed);
          if (hash) cache.profilesByHash[hash] = parsed;
          cache.retiredMetaByDrep[id] = { metaUrl: url, metaHash: hash, profile: parsed };
        } else {
          cache.retiredMetaByDrep[id] = { metaUrl: url, metaHash: hash, profile: null };
        }
      });
    }
  }

  // Ecosystem-wide active named voting power (matching treasury.json / annual report)
  let activeNamedStakeAda = 0;
  let activeCount = 0;
  let activeWithStakeCount = 0;
  let inactiveCount = 0;
  let expiringSoonCount = 0;
  let scriptDrepCount = 0;
  let retiredDelegatorCount = 0;

  for (const d of registeredList) {
    const info = infoById.get(d.drep_id);
    const stakeAda = Math.round(Number(info?.amount || 0) / 1e6);
    if (info?.has_script) scriptDrepCount++;
    if (info?.active) {
      activeCount++;
      if (stakeAda > 0) {
        activeWithStakeCount++;
        activeNamedStakeAda += stakeAda;
      }
      if (info.expires_epoch_no != null && Number(info.expires_epoch_no) <= currentEpoch + 3) {
        expiringSoonCount++;
      }
    } else {
      inactiveCount++;
    }
  }
  for (const d of retiredList) {
    const info = infoById.get(d.drep_id);
    retiredDelegatorCount += Number(info?.live_delegator_count || 0);
  }

  // 5. Build canonical DRep records
  const dreps = [];
  for (const drepId of includedIds) {
    const listRow = listById.get(drepId);
    const info = infoById.get(drepId);
    const profile = profileByDrep.get(drepId) || EMPTY_PROFILE;

    const registered = Boolean(listRow ? listRow.registered : info?.drep_status === "registered");
    const active = Boolean(registered && info?.active);
    const status = !registered ? "Retired" : active ? "Active" : "Inactive";
    // Koios /drep_info zeroes amount once retired; never present 0 as actual retired stake when delegators exist
    const delegators = Number(info?.live_delegator_count || 0);
    const rawStakeAda = Math.round(Number(info?.amount || 0) / 1e6);
    const votingPowerAda = !registered && rawStakeAda === 0 && delegators > 0 ? null : rawStakeAda;
    const sharePct = active && votingPowerAda > 0 && activeNamedStakeAda > 0
      ? Number(((votingPowerAda / activeNamedStakeAda) * 100).toFixed(2))
      : 0;
    const expiresEpoch = info?.expires_epoch_no != null ? Number(info.expires_epoch_no) : null;
    const epochsUntilExpiry = active && expiresEpoch != null ? expiresEpoch - currentEpoch : null;

    const votes = (votesByDrep.get(drepId) || []).sort((a, b) => b[2] - a[2]); // newest first
    const earliestVoteEpoch = votes.length ? Math.min(...votes.map((v) => timeToEpoch(v[2]))) : null;
    const regEpochRaw = firstRegEpochByDrep.get(drepId) ?? null;
    const firstRegisteredEpoch = regEpochRaw != null && earliestVoteEpoch != null
      ? Math.min(regEpochRaw, earliestVoteEpoch)
      : (regEpochRaw ?? earliestVoteEpoch);
    const retiredEpoch = !registered ? (lastDeregEpochByDrep.get(drepId) ?? null) : null;

    // Fair registration-window denominator: actions whose voting window overlapped this DRep's active span
    let eligibleActions = 0;
    let eligibleTreasury = 0;
    if (firstRegisteredEpoch != null) {
      const endBound = retiredEpoch ?? currentEpoch;
      for (const a of actions) {
        if (a.windowEndEpoch >= firstRegisteredEpoch && a.proposedEpoch <= endBound) {
          eligibleActions++;
          if (a.type === "TreasuryWithdrawals") eligibleTreasury++;
        }
      }
    }
    eligibleActions = Math.max(eligibleActions, votes.length);

    let yesCount = 0, noCount = 0, abstainCount = 0, votesWithRationale = 0;
    let treasuryVotesCast = 0, treasuryYesCount = 0, treasuryNoCount = 0, treasuryAbstainCount = 0, treasuryWithRationale = 0;
    let enactedYesCount = 0, enactedYesAda = 0, enactedYesUsd = 0;
    let enactedNoCount = 0, enactedNoAda = 0, enactedAbstainCount = 0;
    let expiredYesCount = 0, expiredYesAda = 0, expiredNoCount = 0, expiredNoAda = 0;
    let openVotedCount = 0;
    const approvedEntityAda = new Map();

    for (const tup of votes) {
      const [actionIdx, voteCode, , metaUrl] = tup;
      const a = actions[actionIdx];
      if (voteCode === "Y") yesCount++;
      else if (voteCode === "N") noCount++;
      else abstainCount++;
      if (metaUrl) votesWithRationale++;
      if (a.outcome === "Open") openVotedCount++;

      if (a.type === "TreasuryWithdrawals") {
        treasuryVotesCast++;
        if (voteCode === "Y") treasuryYesCount++;
        else if (voteCode === "N") treasuryNoCount++;
        else treasuryAbstainCount++;
        if (metaUrl) treasuryWithRationale++;

        const adaVal = a.ada || 0;
        if (a.outcome === "Enacted") {
          if (voteCode === "Y") {
            enactedYesCount++;
            enactedYesAda += adaVal;
            enactedYesUsd += (a.usdAtEnactment || 0);
            for (const eid of a.entityIds) {
              approvedEntityAda.set(eid, (approvedEntityAda.get(eid) || 0) + adaVal);
            }
          } else if (voteCode === "N") {
            enactedNoCount++;
            enactedNoAda += adaVal;
          } else {
            enactedAbstainCount++;
          }
        } else if (a.outcome === "Expired" || a.outcome === "Dropped") {
          if (voteCode === "Y") {
            expiredYesCount++;
            expiredYesAda += adaVal;
          } else if (voteCode === "N") {
            expiredNoCount++;
            expiredNoAda += adaVal;
          }
        }
      }
    }

    eligibleTreasury = Math.max(eligibleTreasury, treasuryVotesCast);
    const votesCast = votes.length;
    const participationPct = eligibleActions > 0 ? Number(((votesCast / eligibleActions) * 100).toFixed(1)) : null;
    const treasuryParticipationPct = eligibleTreasury > 0 ? Number(((treasuryVotesCast / eligibleTreasury) * 100).toFixed(1)) : null;
    const rationalePct = votesCast > 0 ? Number(((votesWithRationale / votesCast) * 100).toFixed(1)) : null;
    const treasuryRationalePct = treasuryVotesCast > 0 ? Number(((treasuryWithRationale / treasuryVotesCast) * 100).toFixed(1)) : null;
    const lastVoteDate = votes.length ? toDay(votes[0][2]) : null;

    const entityIds = [...approvedEntityAda.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([eid]) => eid);

    dreps.push({
      id: drepId,
      name: profile.givenName || null,
      status,
      registered,
      active,
      hasScript: Boolean(info?.has_script),
      votingPowerAda,
      sharePct,
      delegators,
      expiresEpoch,
      epochsUntilExpiry,
      firstRegisteredEpoch,
      retiredEpoch,
      lastVoteDate,
      metaUrl: metaUrlByDrep.get(drepId) || null,
      hasProfile: profile.hasProfile,
      profile: profile.hasProfile ? {
        objectives: profile.objectives,
        motivations: profile.motivations,
        qualifications: profile.qualifications,
        references: profile.references,
      } : null,
      votesCast,
      eligibleActions,
      participationPct,
      yesCount,
      noCount,
      abstainCount,
      votesWithRationale,
      rationalePct,
      treasury: {
        votesCast: treasuryVotesCast,
        eligibleActions: eligibleTreasury,
        participationPct: treasuryParticipationPct,
        yesCount: treasuryYesCount,
        noCount: treasuryNoCount,
        abstainCount: treasuryAbstainCount,
        withRationale: treasuryWithRationale,
        rationalePct: treasuryRationalePct,
        enactedYesCount,
        enactedYesAda,
        enactedYesUsd,
        enactedNoCount,
        enactedNoAda,
        enactedAbstainCount,
        expiredYesCount,
        expiredYesAda,
        expiredNoCount,
        expiredNoAda,
        openVotedCount,
        entityIds,
      },
      // Compact 3-or-4 tuple: [actionIdx, "Y"|"N"|"A", blockTime] or [actionIdx, "Y"|"N"|"A", blockTime, metaUrl]
      votes,
    });
  }

  // Sort DReps: Active by votingPower desc, then Inactive by votingPower desc, then Retired by delegators/votesCast desc
  const statusRank = { Active: 0, Inactive: 1, Retired: 2 };
  dreps.sort((a, b) => {
    if (statusRank[a.status] !== statusRank[b.status]) return statusRank[a.status] - statusRank[b.status];
    const pa = a.votingPowerAda ?? -1;
    const pb = b.votingPowerAda ?? -1;
    if (pb !== pa) return pb - pa;
    if (b.delegators !== a.delegators) return b.delegators - a.delegators;
    return b.votesCast - a.votesCast;
  });

  // Populate topVotes (top 12 voters by active votingPower) on each governance action for Proposal Drawers
  const drepById = new Map(dreps.map((d) => [d.id, d]));
  for (let idx = 0; idx < actions.length; idx++) {
    const rawVotes = votesByActionIdx[idx];
    const enriched = rawVotes.map((v) => {
      const dr = drepById.get(v.id);
      return {
        drepId: v.id,
        name: dr?.name || null,
        status: dr?.status || "Unknown",
        votingPowerAda: dr?.votingPowerAda ?? 0,
        vote: v.v,
        date: toDay(v.bt),
        metaUrl: v.u,
      };
    }).sort((a, b) => (b.votingPowerAda - a.votingPowerAda) || a.drepId.localeCompare(b.drepId));
    actions[idx].topVotes = enriched.slice(0, 12);
  }

  // Ecosystem summary metrics
  const activeWithStake = dreps.filter((d) => d.active && (d.votingPowerAda || 0) > 0);
  const sortedActiveStake = activeWithStake.map((d) => d.votingPowerAda).sort((a, b) => b - a);
  const withdrawalDenominatorAda = activeNamedStakeAda + alwaysNoConfidenceAda;
  const namedThresholds = calcThresholds(sortedActiveStake, activeNamedStakeAda);
  const adjustedThresholds = calcThresholds(sortedActiveStake, withdrawalDenominatorAda);

  const totalDrepVotesCast = actions.reduce((s, a) => s + a.drepTotalVotes, 0);
  const totalVotesWithRationale = actions.reduce((s, a) => s + a.drepWithRationale, 0);
  const treasuryActions = actions.filter((a) => a.type === "TreasuryWithdrawals");
  const treasuryVotesCast = treasuryActions.reduce((s, a) => s + a.drepTotalVotes, 0);
  const treasuryVotesWithRationale = treasuryActions.reduce((s, a) => s + a.drepWithRationale, 0);

  let high75PlusAda = 0, mid1To74Ada = 0, zeroAda = 0, noVotesAda = 0;
  for (const d of activeWithStake) {
    const stake = d.votingPowerAda;
    if (d.votesCast === 0) noVotesAda += stake;
    else if ((d.rationalePct || 0) >= 75) high75PlusAda += stake;
    else if ((d.rationalePct || 0) > 0) mid1To74Ada += stake;
    else zeroAda += stake;
  }
  const pctOfNamed = (v) => activeNamedStakeAda > 0 ? Number(((v / activeNamedStakeAda) * 100).toFixed(1)) : 0;

  const actionsByType = {};
  for (const a of actions) {
    actionsByType[a.type] = (actionsByType[a.type] || 0) + 1;
  }

  const generatedAt = new Date().toISOString();
  const payload = {
    generatedAt,
    treasuryGeneratedAt: treasury.generatedAt,
    epoch: currentEpoch,
    summary: {
      totalRegistered: registeredList.length,
      activeCount,
      activeWithStakeCount,
      inactiveCount,
      retiredCount: retiredList.length,
      includedCount: dreps.length,
      expiringSoonCount,
      scriptDrepCount,
      retiredDelegatorCount,
      retiredDelegatedAda: null,
      retiredDelegatedAdaNote: "Koios /drep_info reports 0 delegated stake once a DRep deregisters; affected delegators must re-delegate to withdraw staking rewards.",
      activeNamedStakeAda,
      alwaysNoConfidenceAda,
      alwaysAbstainAda,
      withdrawalDenominatorAda,
      named: namedThresholds,
      withdrawalAdjusted: adjustedThresholds,
      actions: {
        total: actions.length,
        open: actions.filter((a) => a.outcome === "Open").length,
        enacted: actions.filter((a) => a.outcome === "Enacted").length,
        expiredOrDropped: actions.filter((a) => a.outcome === "Expired" || a.outcome === "Dropped").length,
        treasuryWithdrawals: treasuryActions.length,
        byType: actionsByType,
      },
      voting: {
        totalDrepVotesCast,
        totalVotesWithRationale,
        overallRationalePct: totalDrepVotesCast ? Number(((totalVotesWithRationale / totalDrepVotesCast) * 100).toFixed(1)) : 0,
        treasuryVotesCast,
        treasuryVotesWithRationale,
        treasuryRationalePct: treasuryVotesCast ? Number(((treasuryVotesWithRationale / treasuryVotesCast) * 100).toFixed(1)) : 0,
      },
      stakeWeightedRationale: {
        high75PlusAda,
        high75PlusPct: pctOfNamed(high75PlusAda),
        mid1To74Ada,
        mid1To74Pct: pctOfNamed(mid1To74Ada),
        zeroAda,
        zeroPct: pctOfNamed(zeroAda),
        noVotesAda,
        noVotesPct: pctOfNamed(noVotesAda),
      },
    },
    methodology: {
      participation: "Participation counts unique proposals voted divided by governance actions whose voting window overlapped the DRep's registration span (first registered epoch through retirement or current epoch). Newer DReps are not penalized for votes closed before they registered.",
      deduplication: "When a DRep changes a vote on the same action, only the latest on-chain vote (by block_time) is counted.",
      rationale: "CIP-100 rationale coverage checks whether the on-chain vote transaction attached a valid HTTPS or IPFS metadata anchor URL.",
      treasuryFootprint: "Enacted treasury totals sum CIP-1694 withdrawals where the DRep's final vote was Yes. A Yes vote authorizes funding; it does not establish responsibility for vendor delivery.",
      denominators: "Named DRep rankings exclude Always Abstain and Always No Confidence. Treasury withdrawal ratification counts Always No Confidence against passage, expanding the effective denominator.",
    },
    sources: [
      { label: "Koios /drep_list", url: "https://api.koios.rest/api/v1/drep_list" },
      { label: "Koios /drep_info", url: "https://api.koios.rest/api/v1/drep_info" },
      { label: "Koios /drep_metadata", url: "https://api.koios.rest/api/v1/drep_metadata" },
      { label: "Koios /drep_updates", url: "https://api.koios.rest/api/v1/drep_updates" },
      { label: "Koios /proposal_list", url: "https://api.koios.rest/api/v1/proposal_list" },
      { label: "Koios /vote_list", url: "https://api.koios.rest/api/v1/vote_list" },
    ],
    actions,
    dreps,
  };

  cache.updatedAt = generatedAt;
  const payloadStr = JSON.stringify(payload);
  const cacheStr = JSON.stringify(cache);
  await Promise.all([
    writeFile(DREPS_OUT, payloadStr),
    writeFile(VOTES_CACHE_PATH, cacheStr),
  ]);

  const elapsed = ((Date.now() - t0) / 1000).toFixed(1);
  console.log(
    `[build-dreps] Done in ${elapsed}s! ${dreps.length} DReps (${activeWithStakeCount} active w/ stake, ₳${(activeNamedStakeAda / 1e9).toFixed(2)}B named, ` +
    `${namedThresholds.nakamoto50Count}/${namedThresholds.supermajority67Count} quorum, ` +
    `${totalDrepVotesCast} votes, ${payload.summary.voting.overallRationalePct}% with CIP-100 rationale). ` +
    `dreps.json = ${(Buffer.byteLength(payloadStr) / 1024).toFixed(0)} KB, cache = ${(Buffer.byteLength(cacheStr) / 1024).toFixed(0)} KB.`
  );
}

main().catch((err) => {
  console.error("[build-dreps] Fatal:", err);
  process.exit(1);
});
