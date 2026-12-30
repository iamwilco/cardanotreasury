#!/usr/bin/env node
// Builds data/treasury.json and data/directory.json for treasury.cardanodefi.io.
// 100% public, zero-API-key, zero-npm-dependency pipeline combining:
//   1. Koios API (Cardano L1 treasury balance, CIP-1694 enacted & active withdrawals, recipient balances)
//   2. Sundae / Intersect Treasury GraphQL (api.treasury.sundae.fi/graphql — vendor contracts & milestones)
//   3. Official Project Catalyst Milestone Module (milestones.projectcatalyst.io Supabase REST — F9–Pilot 2026)
//   4. Official Project Catalyst (projectcatalyst.io — submitters/people & close-out reports, incrementally cached)
//   5. DefiLlama Coins (historical ADA/USD price at CIP-1694 enactment)

import { readFile, writeFile } from "node:fs/promises";
import { lookup } from "node:dns/promises";
import net from "node:net";

const TREASURY_OUT = new URL("../data/treasury.json", import.meta.url);
const DIRECTORY_OUT = new URL("../data/directory.json", import.meta.url);
const LOOKUP_OUT = new URL("../data/lookup.json", import.meta.url);
const PEOPLE_CACHE_PATH = new URL("../data/catalyst-people-cache.json", import.meta.url);
const F2_F8_ARCHIVE_PATH = new URL("../data/catalyst-f2-f8-archive.json", import.meta.url);
const CDH_ARCHIVE_PATH = new URL("../data/cdh-archive.json", import.meta.url);
const ENTITIES_CFG_PATH = new URL("../config/entities.json", import.meta.url);
const GOV_CONTEXT_PATH = new URL("../config/governance-context.json", import.meta.url);

const SUPA_URL = "https://hutbpqoulajxnzwykvrf.supabase.co/rest/v1";
const SUPA_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imh1dGJwcW91bGFqeG56d3lrdnJmIiwicm9sZSI6ImFub24iLCJpYXQiOjE2ODI0NTU5NTAsImV4cCI6MTk5ODAzMTk1MH0.ecs2bfAZzT0KwdsqrkAMpPWf0K1_pRvV1_4vK1_lCzI";
const SUNDAE_GQL = "https://api.treasury.sundae.fi/graphql";

const SHELLEY_EPOCH = 208;
const SHELLEY_START = 1596059091;
const EPOCH_LEN = 432000;
const epochStart = (e) => SHELLEY_START + (e - SHELLEY_EPOCH) * EPOCH_LEN;
const toDay = (t) => new Date(Number(t) * 1000).toISOString().slice(0, 10);
const cleanTitle = (s) => String(s || "").replace(/â‚ł/g, "₳").replace(/â€ś/g, "“").replace(/â€ť/g, "”").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- HTTP helpers ----------
async function getJSON(url, tries = 4, headers = {}) {
  for (let i = 1; ; i++) {
    try {
      const res = await fetch(url, {
        signal: AbortSignal.timeout(15000),
        headers: { accept: "application/json", "user-agent": "treasury.cardanodefi.io-pipeline", ...headers },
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

async function postJSON(url, body, tries = 4, headers = {}) {
  for (let i = 1; ; i++) {
    try {
      const res = await fetch(url, {
        method: "POST",
        signal: AbortSignal.timeout(20000),
        headers: {
          "content-type": "application/json",
          accept: "application/json",
          "user-agent": "treasury.cardanodefi.io-pipeline",
          ...headers,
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

function isPrivateIp(ip) {
  if (!ip) return true;
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127)
      || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168) || a >= 224;
  }
  if (net.isIPv6(ip)) {
    const low = ip.toLowerCase();
    if (low === "::" || low === "::1" || low.startsWith("fc") || low.startsWith("fd") || /^fe[89ab]/.test(low)) return true;
    const m = low.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (m) return isPrivateIp(m[1]);
  }
  return false;
}

async function fetchSafeAnchorJson(rawUrl, maxBytes = 256 * 1024) {
  let u;
  try { u = new URL(rawUrl); } catch { return null; }
  if (u.protocol !== "https:") return null;
  const host = u.hostname.toLowerCase();
  if (!host || host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) return null;
  if (net.isIP(host)) {
    if (isPrivateIp(host)) return null;
  } else {
    let addrs;
    try { addrs = await lookup(host, { all: true }); } catch { return null; }
    if (!addrs.length || addrs.some((a) => isPrivateIp(a.address))) return null;
  }
  const r = await fetch(u.toString(), {
    redirect: "error",
    signal: AbortSignal.timeout(8000),
    headers: { accept: "application/json", "user-agent": "treasury.cardanodefi.io-pipeline" },
  });
  if (!r.ok || !r.body) return null;
  const reader = r.body.getReader();
  const chunks = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) { await reader.cancel(); return null; }
    chunks.push(value);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

const IPFS_GWS = ["https://ipfs.io/ipfs/", "https://gateway.pinata.cloud/ipfs/", "https://ipfs.filebase.io/ipfs/"];
async function resolveAnchorMeta(url) {
  if (!url) return null;
  const candidates = url.startsWith("ipfs://")
    ? IPFS_GWS.map((gw) => gw + url.slice(7).replace(/^ipfs\//i, ""))
    : [url];
  for (const u of candidates) {
    try {
      const j = await fetchSafeAnchorJson(u);
      if (j?.body) {
        const authors = Array.isArray(j.authors)
          ? j.authors.map((a) => (typeof a?.name === "string" ? a.name.trim() : "")).filter(Boolean)
          : [];
        return {
          title: j.body.title?.trim() || null,
          abstract: j.body.abstract?.trim() || null,
          authors,
        };
      }
    } catch {}
  }
  return null;
}

// ---------- 1. Macro ADA & Koios L1 Treasury State ----------
async function fetchMacro(prevMacro) {
  const [tipArr, totalsArr, adaResp, histPriceResp] = await Promise.all([
    getJSON("https://api.koios.rest/api/v1/tip"),
    getJSON("https://api.koios.rest/api/v1/totals?select=epoch_no,treasury,reserves,circulation&order=epoch_no.asc&limit=1000"),
    getJSON("https://coins.llama.fi/prices/current/coingecko:cardano").catch(() => null),
    getJSON(`https://coins.llama.fi/chart/coingecko:cardano?start=${SHELLEY_START}&span=500&period=5d`, 3).catch(() => null),
  ]);
  const tip = tipArr[0];
  const sortedAsc = [...totalsArr]
    .filter((r) => r && r.epoch_no != null && r.treasury != null)
    .sort((a, b) => Number(a.epoch_no) - Number(b.epoch_no));
  const tot = sortedAsc[sortedAsc.length - 1];
  const spotPrice = adaResp?.coins?.["coingecko:cardano"]?.price ?? prevMacro?.adaPriceUsd ?? null;

  // Map historical 5-day ADA/USD prices to nearest epoch timestamp (within ±4 days)
  const rawPrices = (histPriceResp?.coins?.["coingecko:cardano"]?.prices || [])
    .filter((p) => Number.isFinite(p?.timestamp) && Number.isFinite(p?.price))
    .sort((a, b) => a.timestamp - b.timestamp);
  const priceForEpoch = (ep) => {
    if (ep === Number(tip.epoch_no) && spotPrice != null) return Number(spotPrice.toFixed(4));
    if (!rawPrices.length) return null;
    const target = epochStart(ep);
    let lo = 0, hi = rawPrices.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (rawPrices[mid].timestamp < target) lo = mid + 1;
      else hi = mid;
    }
    const cands = [rawPrices[lo], rawPrices[lo - 1]].filter(Boolean);
    let best = null, bestDiff = Infinity;
    for (const c of cands) {
      const diff = Math.abs(c.timestamp - target);
      if (diff < bestDiff) { bestDiff = diff; best = c; }
    }
    return best && bestDiff <= 4 * 86400 ? Number(best.price.toFixed(4)) : null;
  };

  const treasuryHistoryAll = [];
  let peakAda = null;
  let peakUsd = null;
  for (let i = 0; i < sortedAsc.length; i++) {
    const cur = sortedAsc[i];
    const prev = i > 0 ? sortedAsc[i - 1] : null;
    const epoch = Number(cur.epoch_no);
    const date = toDay(epochStart(epoch));
    const treasuryAda = Math.round(Number(cur.treasury) / 1e6);
    const reservesAda = Math.round(Number(cur.reserves || 0) / 1e6);
    const prevAda = prev ? Math.round(Number(prev.treasury) / 1e6) : null;
    const adaPriceUsd = priceForEpoch(epoch);
    const treasuryUsd = adaPriceUsd != null ? Math.round(treasuryAda * adaPriceUsd) : null;
    const pt = {
      epoch,
      date,
      treasuryAda,
      reservesAda,
      netChangeAda: prevAda != null ? treasuryAda - prevAda : null,
      adaPriceUsd,
      treasuryUsd,
    };
    treasuryHistoryAll.push(pt);
    if (!peakAda || treasuryAda > peakAda.ada) peakAda = { epoch, date, ada: treasuryAda };
    if (treasuryUsd != null && (!peakUsd || treasuryUsd > peakUsd.usd)) peakUsd = { epoch, date, usd: treasuryUsd, adaPriceUsd };
  }
  // Keep latest 73 epochs (~1 full year) so the oldest point also has netChangeAda & existing 1Y charts stay identical
  const history1y = treasuryHistoryAll.length > 73 ? treasuryHistoryAll.slice(-73) : treasuryHistoryAll;
  const treasuryChange1yAda = history1y.length >= 2
    ? history1y[history1y.length - 1].treasuryAda - history1y[0].treasuryAda
    : null;
  return {
    epoch: tip.epoch_no,
    era: tip.era,
    blockHeight: tip.block_height,
    blockTime: tip.block_time,
    treasuryBalanceAda: Math.round(Number(tot.treasury) / 1e6),
    reservesAda: Math.round(Number(tot.reserves) / 1e6),
    circulationAda: Math.round(Number(tot.circulation) / 1e6),
    adaPriceUsd: spotPrice,
    treasuryChange1yAda,
    treasuryPeakAda: peakAda,
    treasuryPeakUsd: peakUsd,
    treasuryHistory: history1y,
    treasuryHistoryAll,
    source: "Koios (/tip, /totals) + DefiLlama Coins",
  };
}

// ---------- 2. CIP-1694 On-Chain Treasury Withdrawals & Active Votes (Koios) ----------
async function fetchCip1694(prevCip, govCtx, currentEpoch) {
  const props = await getJSON(
    "https://api.koios.rest/api/v1/proposal_list?proposal_type=eq.TreasuryWithdrawals&enacted_epoch=not.is.null&select=proposal_id,enacted_epoch,proposed_epoch,withdrawal,meta_url,meta_hash,meta_json"
  );
  const epochs = [...new Set(props.map((p) => p.enacted_epoch))];
  const priceAt = {};
  for (const e of epochs) {
    try {
      const d = await getJSON(`https://coins.llama.fi/prices/historical/${epochStart(e)}/coingecko:cardano`, 2);
      priceAt[e] = d?.coins?.["coingecko:cardano"]?.price ?? null;
    } catch {
      priceAt[e] = null;
    }
    await sleep(120);
  }

  const prevById = new Map((prevCip?.enacted || []).map((p) => [p.id, p]));
  const enacted = [];
  for (const p of props) {
    const prevItem = prevById.get(p.proposal_id);
    let rawTitle = p.meta_json?.body?.title?.trim() || null;
    let authors = Array.isArray(p.meta_json?.authors)
      ? p.meta_json.authors.map((a) => (typeof a?.name === "string" ? a.name.trim() : "")).filter(Boolean)
      : [];
    if (!rawTitle && prevItem && prevItem.rawTitle && prevItem.rawTitle !== p.proposal_id) {
      rawTitle = prevItem.rawTitle;
      if (!authors.length && Array.isArray(prevItem.authors)) authors = prevItem.authors;
    }
    if (!rawTitle && p.meta_url) {
      const meta = await resolveAnchorMeta(p.meta_url);
      if (meta?.title) rawTitle = meta.title;
      if (!authors.length && meta?.authors?.length) authors = meta.authors;
    }
    rawTitle = rawTitle || p.proposal_id;
    const ada = Math.round((p.withdrawal || []).reduce((s, w) => s + Number(w.amount || 0), 0) / 1e6);
    const price = priceAt[p.enacted_epoch];
    const date = toDay(epochStart(p.enacted_epoch));
    const recipients = (p.withdrawal || []).map((w) => ({
      stakeAddress: w.stake_address,
      ada: Math.round(Number(w.amount || 0) / 1e6),
    }));
    enacted.push({
      id: p.proposal_id,
      title: rawTitle.replace(/^Withdraw [₳\d,]+(?: ada)? for /i, ""),
      rawTitle,
      proposedEpoch: p.proposed_epoch,
      enactedEpoch: p.enacted_epoch,
      date,
      ada,
      usdAtEnactment: price ? Math.round(ada * price) : null,
      authors,
      recipientStake: recipients[0]?.stakeAddress || null,
      recipients,
      metaUrl: p.meta_url || null,
      metaHash: p.meta_hash || null,
      cardanoscanUrl: `https://cardanoscan.io/govAction/${p.proposal_id}`,
    });
  }
  enacted.sort((a, b) => a.date.localeCompare(b.date) || b.ada - a.ada);

  // On-chain recipient account audit
  const byStake = new Map();
  for (const p of enacted) {
    for (const w of p.recipients) {
      if (!w.stakeAddress) continue;
      const cur = byStake.get(w.stakeAddress) || { stakeAddress: w.stakeAddress, enactedAda: 0, proposalCount: 0, proposalIds: [], latestEpoch: 0 };
      cur.enactedAda += w.ada;
      cur.proposalCount += 1;
      cur.proposalIds.push(p.id);
      cur.latestEpoch = Math.max(cur.latestEpoch, p.enactedEpoch || 0);
      byStake.set(w.stakeAddress, cur);
    }
  }
  const stakeAddrs = [...byStake.keys()];
  let acctByStake = new Map();
  try {
    const accts = await postJSON("https://api.koios.rest/api/v1/account_info", { _stake_addresses: stakeAddrs });
    acctByStake = new Map((accts || []).map((a) => [a.stake_address, a]));
  } catch {}

  // Observed on-chain stablecoin balances at the registered CIP-1694 receiving stake addresses (strictly neutral across all major stables)
  const CANONICAL_STABLES = {
    "c48cbb3d5e57ed56e276bc45f99ab39abe94e6cd7ac39fb402da47ad": { sym: "USDM", dec: 6 },
    "1f3aec8bfe7ea4fe14c5f121e2a92e301afe414147860d557cac7e34": { sym: "USDCx", dec: 6 },
    "fe7c786ab321f41c654ef6c1af7b3250a613c24e4213e0425a7ae456": { sym: "USDA", dec: 6 },
    "8db269c3ec630e06ae29f74bc39edd1f87c819f1056206e879a1cd61": { sym: "DJED", dec: 6 },
    "f66d78b4a3cb3d37afa0ec36461e51ecbde00f26c8f0a68f94b69880": { sym: "iUSD", dec: 6 },
  };
  const stablesByStake = new Map();
  try {
    const assetRows = await postJSON("https://api.koios.rest/api/v1/account_assets", { _stake_addresses: stakeAddrs });
    for (const row of (assetRows || [])) {
      const meta = CANONICAL_STABLES[row.policy_id];
      if (!meta) continue;
      const qty = Number(row.quantity || 0) / Math.pow(10, row.decimals ?? meta.dec);
      if (!Number.isFinite(qty) || qty <= 0) continue;
      const cur = stablesByStake.get(row.stake_address) || {};
      cur[meta.sym] = Number(((cur[meta.sym] || 0) + qty).toFixed(2));
      stablesByStake.set(row.stake_address, cur);
    }
  } catch {}

  const recipientLabels = govCtx?.recipientLabels || {};
  const recipients = [...byStake.values()].map((r) => {
    const a = acctByStake.get(r.stakeAddress);
    const currentBalanceAda = a?.total_balance != null ? Math.round(Number(a.total_balance) / 1e6) : null;
    const heldCappedAda = currentBalanceAda != null ? Math.min(currentBalanceAda, r.enactedAda) : null;
    const curated = recipientLabels[r.stakeAddress] || null;
    const stableBalances = stablesByStake.get(r.stakeAddress) || {};
    const totalObservedStablesUsd = Math.round(Object.values(stableBalances).reduce((s, v) => s + v, 0));
    return {
      ...r,
      label: curated?.label || null,
      labelSourceActionId: curated?.sourceActionId || null,
      labelAttribution: curated ? (govCtx?.attribution?.source || "DRepTalk") : null,
      dreptalkUrl: `https://dreptalk.com/treasury/recipients/${r.stakeAddress}/`,
      status: a?.status || "unknown",
      delegatedDrep: a?.delegated_drep || null,
      currentBalanceAda,
      heldCappedAda,
      stableBalances,
      totalObservedStablesUsd,
    };
  }).sort((a, b) => b.enactedAda - a.enactedAda);

  const totalEnactedAda = enacted.reduce((s, p) => s + p.ada, 0);
  const totalEnactedUsd = enacted.reduce((s, p) => s + (p.usdAtEnactment || 0), 0);
  const withBal = recipients.filter((r) => r.currentBalanceAda != null);
  const coveredEnactedAda = withBal.reduce((s, r) => s + r.enactedAda, 0);
  const currentlyHeldAda = withBal.reduce((s, r) => s + (r.heldCappedAda ?? 0), 0);
  const abstainAda = recipients.filter((r) => r.delegatedDrep === "drep_always_abstain").reduce((s, r) => s + r.enactedAda, 0);
  const observedStablesUsd = recipients.reduce((s, r) => s + (r.totalObservedStablesUsd || 0), 0);
  const accountsHoldingStables = recipients.filter((r) => (r.totalObservedStablesUsd || 0) > 0).length;

  // Quarterly enacted summary
  const qMap = new Map();
  for (const p of enacted) {
    const yr = p.date.slice(0, 4);
    const q = Math.floor((Number(p.date.slice(5, 7)) - 1) / 3) + 1;
    const key = `Q${q} ${yr}`;
    const cur = qMap.get(key) || { quarter: key, ada: 0, count: 0 };
    cur.ada += p.ada;
    cur.count += 1;
    qMap.set(key, cur);
  }

  // Active / Open governance proposals
  let active = prevCip?.active || [];
  let activeStale = true;
  try {
    const open = await getJSON(
      "https://api.koios.rest/api/v1/proposal_list?enacted_epoch=is.null&expired_epoch=is.null&dropped_epoch=is.null&select=proposal_id,proposal_type,proposed_epoch,expiration,ratified_epoch,withdrawal,meta_url,meta_hash,meta_json"
    );
    const list = [];
    for (const p of (open || [])) {
      let title = p.meta_json?.body?.title?.trim() || null;
      let authors = Array.isArray(p.meta_json?.authors)
        ? p.meta_json.authors.map((a) => (typeof a?.name === "string" ? a.name.trim() : "")).filter(Boolean)
        : [];
      if (!title && p.meta_url) {
        const meta = await resolveAnchorMeta(p.meta_url);
        if (meta) {
          title = meta.title;
          if (!authors.length) authors = meta.authors;
        }
      }
      let votes = null;
      try {
        const vs = await getJSON(`https://api.koios.rest/api/v1/proposal_voting_summary?_proposal_id=${p.proposal_id}`, 2);
        const v = vs?.[0];
        if (v) {
          votes = {
            drepYesPct: v.drep_yes_pct ?? null,
            drepYesCast: v.drep_yes_votes_cast ?? null,
            drepNoCast: v.drep_no_votes_cast ?? null,
            poolYesPct: v.pool_yes_pct ?? null,
            ccYesPct: v.committee_yes_pct ?? null,
            ccYesCast: v.committee_yes_votes_cast ?? null,
            ccNoCast: v.committee_no_votes_cast ?? null,
          };
        }
      } catch {}
      const ada = Math.round((p.withdrawal || []).reduce((s, w) => s + Number(w.amount || 0), 0) / 1e6);
      list.push({
        id: p.proposal_id,
        type: p.proposal_type,
        title: title || p.proposal_id,
        authors,
        proposedEpoch: p.proposed_epoch,
        expirationEpoch: p.expiration,
        ratifiedEpoch: p.ratified_epoch ?? null,
        ada: ada > 0 ? ada : null,
        recipientStake: p.withdrawal?.[0]?.stake_address || null,
        metaUrl: p.meta_url || null,
        metaHash: p.meta_hash || null,
        cardanoscanUrl: `https://cardanoscan.io/govAction/${p.proposal_id}`,
        votes,
      });
      await sleep(120);
    }
    list.sort((a, b) => (a.expirationEpoch || 9999) - (b.expirationEpoch || 9999));
    active = list;
    activeStale = false;
  } catch {}

  // Historical Rejected / Expired CIP-1694 Treasury Withdrawals (never counted as awarded)
  let rejectedOrExpired = prevCip?.rejectedOrExpired || [];
  let rejectedStale = true;
  try {
    const nonEnacted = await getJSON(
      "https://api.koios.rest/api/v1/proposal_list?proposal_type=eq.TreasuryWithdrawals&enacted_epoch=is.null&select=proposal_id,proposed_epoch,expiration,expired_epoch,dropped_epoch,ratified_epoch,withdrawal,meta_url,meta_hash,meta_json"
    );
    const prevRejById = new Map((prevCip?.rejectedOrExpired || []).map((p) => [p.id, p]));
    const historical = (nonEnacted || []).filter((p) => p.expired_epoch != null || p.dropped_epoch != null);
    const rejList = [];
    for (const p of historical) {
      const prevItem = prevRejById.get(p.proposal_id);
      let rawTitle = p.meta_json?.body?.title?.trim() || null;
      let authors = Array.isArray(p.meta_json?.authors)
        ? p.meta_json.authors.map((a) => (typeof a?.name === "string" ? a.name.trim() : "")).filter(Boolean)
        : [];
      if (!rawTitle && prevItem && prevItem.rawTitle && prevItem.rawTitle !== p.proposal_id) {
        rawTitle = prevItem.rawTitle;
        if (!authors.length && Array.isArray(prevItem.authors)) authors = prevItem.authors;
      }
      if (!rawTitle && p.meta_url) {
        const meta = await resolveAnchorMeta(p.meta_url);
        if (meta?.title) rawTitle = meta.title;
        if (!authors.length && meta?.authors?.length) authors = meta.authors;
      }
      rawTitle = rawTitle || p.proposal_id;

      let votes = prevItem?.votes || null;
      if (!votes) {
        try {
          const vs = await getJSON(`https://api.koios.rest/api/v1/proposal_voting_summary?_proposal_id=${p.proposal_id}`, 2);
          const v = vs?.[0];
          if (v) {
            votes = {
              drepYesPct: v.drep_yes_pct != null ? Number(v.drep_yes_pct) : null,
              drepYesCast: v.drep_yes_votes_cast != null ? Number(v.drep_yes_votes_cast) : null,
              drepNoCast: v.drep_no_votes_cast != null ? Number(v.drep_no_votes_cast) : null,
              drepAbstainCast: v.drep_abstain_votes_cast != null ? Number(v.drep_abstain_votes_cast) : null,
              ccYesPct: v.committee_yes_pct != null ? Number(v.committee_yes_pct) : null,
              ccYesCast: v.committee_yes_votes_cast != null ? Number(v.committee_yes_votes_cast) : null,
              ccNoCast: v.committee_no_votes_cast != null ? Number(v.committee_no_votes_cast) : null,
            };
          }
        } catch {}
        await sleep(90);
      }

      const ada = Math.round((p.withdrawal || []).reduce((s, w) => s + Number(w.amount || 0), 0) / 1e6);
      const endEpoch = p.expired_epoch ?? p.dropped_epoch ?? p.expiration ?? p.proposed_epoch;
      const drepPassedThreshold = votes?.drepYesPct != null ? votes.drepYesPct >= 67 : null;
      const ccRejected = votes?.ccNoCast != null && votes.ccNoCast > 0 && (votes.ccYesPct == null || votes.ccYesPct < 67);
      rejList.push({
        id: p.proposal_id,
        title: rawTitle.replace(/^Withdraw [₳\d,]+(?: ada)? for /i, ""),
        rawTitle,
        proposedEpoch: p.proposed_epoch,
        expiredEpoch: p.expired_epoch ?? null,
        droppedEpoch: p.dropped_epoch ?? null,
        date: endEpoch ? toDay(epochStart(endEpoch)) : null,
        outcome: p.expired_epoch != null ? "Expired" : "Dropped",
        ada,
        authors,
        recipientStake: p.withdrawal?.[0]?.stake_address || null,
        metaUrl: p.meta_url || null,
        metaHash: p.meta_hash || null,
        cardanoscanUrl: `https://cardanoscan.io/govAction/${p.proposal_id}`,
        votes,
        drepPassedThreshold,
        ccRejected,
      });
    }
    rejList.sort((a, b) => (b.date || "").localeCompare(a.date || "") || b.ada - a.ada);
    rejectedOrExpired = rejList;
    rejectedStale = false;
  } catch {}

  const totalRejectedOrExpiredAda = rejectedOrExpired.reduce((s, p) => s + p.ada, 0);

  // Net Change Limit (NCL) headroom per budget period (computed live from enacted TreasuryWithdrawals)
  const activeWithdrawals = (active || []).filter((a) => a.type === "TreasuryWithdrawals" && Number(a.ada || 0) > 0);
  const nclPeriods = (govCtx?.nclPeriods || []).map((period) => {
    const inPeriod = enacted.filter((p) => p.enactedEpoch >= period.startEpoch && p.enactedEpoch <= period.endEpoch);
    const enactedAda = inPeriod.reduce((s, p) => s + p.ada, 0);
    const isActive = currentEpoch != null ? (currentEpoch >= period.startEpoch && currentEpoch <= period.endEpoch) : false;
    const pendingInPeriod = isActive ? activeWithdrawals : [];
    const activePendingAda = pendingInPeriod.reduce((s, p) => s + (p.ada || 0), 0);
    const remainingAda = period.ceilingAda - enactedAda;
    return {
      id: period.id,
      label: period.label,
      ceilingAda: period.ceilingAda,
      previousCeilingAda: period.previousCeilingAda ?? null,
      startEpoch: period.startEpoch,
      endEpoch: period.endEpoch,
      revisedFromEpoch: period.revisedFromEpoch ?? null,
      definingActionIds: period.definingActionIds || [],
      status: currentEpoch != null && currentEpoch > period.endEpoch ? "Closed" : (isActive ? "Active" : "Upcoming"),
      enactedCount: inPeriod.length,
      enactedAda,
      remainingAda,
      usedPct: period.ceilingAda > 0 ? Number(((enactedAda / period.ceilingAda) * 100).toFixed(2)) : null,
      activePendingCount: pendingInPeriod.length,
      activePendingAda,
      sourceUrl: period.sourceUrl || "https://dreptalk.com/treasury",
      attribution: govCtx?.attribution?.source || "DRepTalk (Apache-2.0)",
    };
  });

  return {
    enactedCount: enacted.length,
    totalEnactedAda,
    totalEnactedUsd,
    enacted,
    active,
    activeStale,
    rejectedOrExpiredCount: rejectedOrExpired.length,
    totalRejectedOrExpiredAda,
    rejectedOrExpired,
    rejectedStale,
    nclPeriods,
    recipients,
    recipientSummary: {
      uniqueAccounts: recipients.length,
      accountsWithBalance: withBal.length,
      totalEnactedAda,
      currentlyHeldAda,
      netBalanceReductionAda: Math.max(0, coveredEnactedAda - currentlyHeldAda),
      abstainPctOfEnacted: totalEnactedAda ? Number(((abstainAda / totalEnactedAda) * 100).toFixed(2)) : null,
      observedStablesUsd,
      accountsHoldingStables,
      stablesCaveat: "Observed on-chain balance at the registered CIP-1694 receiving stake address only; does not capture off-wallet conversions, operational wallets, or fiat hedging.",
    },
    quarterly: [...qMap.values()],
    source: "Koios (/proposal_list, /proposal_voting_summary, /account_info, /account_assets) + DefiLlama enactment ADA price",
  };
}

// ---------- 3. Sundae / Intersect On-Chain Treasury Vendor Contracts (GraphQL) ----------
async function fetchIntersectContracts() {
  const q = `{
    instances {
      identifier label description
      projects {
        identifier label description
        contract { url }
        vendor { label }
        milestones {
          identifier label status
          withdrawnAt { unixMilli }
          value { assetId quantity }
        }
      }
    }
  }`;
  const resp = await postJSON(SUNDAE_GQL, { query: q }, 3);
  const rawInstances = resp?.data?.instances || [];
  const contracts = [];
  const instances = [];
  const monthlyMap = new Map();

  for (const inst of rawInstances) {
    let instTotalAda = 0, instDisbursedAda = 0, instCancelledAda = 0;
    for (const p of (inst.projects || [])) {
      let totalAda = 0, disbursedAda = 0, cancelledAda = 0;
      let msWithdrawn = 0, msCancelled = 0, msPending = 0;
      let lastWithdrawnMs = 0;

      for (const m of (p.milestones || [])) {
        const lovelace = Number((m.value || []).find((v) => v.assetId === "ada.lovelace" || !v.assetId || v.assetId === "lovelace")?.quantity || 0);
        const ada = lovelace / 1e6;
        totalAda += ada;
        if (m.status === "Withdrawn") {
          disbursedAda += ada;
          msWithdrawn++;
          const ts = Number(m.withdrawnAt?.unixMilli || 0);
          if (ts > lastWithdrawnMs) lastWithdrawnMs = ts;
          const monthKey = ts > 0 ? new Date(ts).toISOString().slice(0, 7) : "Undated";
          const mCur = monthlyMap.get(monthKey) || { month: monthKey, lovelace: 0, milestonesWithdrawn: 0 };
          mCur.lovelace += lovelace;
          mCur.milestonesWithdrawn += 1;
          monthlyMap.set(monthKey, mCur);
        } else if (m.status === "Cancelled") {
          cancelledAda += ada;
          msCancelled++;
        } else {
          msPending++;
        }
      }

      const roundedTotal = Math.round(totalAda);
      const roundedDisbursed = Math.round(disbursedAda);
      const roundedCancelled = Math.round(cancelledAda);
      const remainingAda = Math.max(0, roundedTotal - roundedDisbursed - roundedCancelled);
      instTotalAda += roundedTotal;
      instDisbursedAda += roundedDisbursed;
      instCancelledAda += roundedCancelled;

      const vLabel = String(p.vendor?.label || "").trim();
      const vendorAddress = vLabel.startsWith("addr1") ? vLabel : null;
      const vendorName = vendorAddress ? null : (vLabel || null);
      const msTotal = (p.milestones || []).length;
      const status = msTotal > 0 && msWithdrawn === msTotal
        ? "Completed"
        : (msTotal > 0 && msWithdrawn + msCancelled === msTotal ? "Closed (partial/cancelled)" : (msWithdrawn > 0 ? "In progress" : "Pending"));

      const lastWithdrawnDate = lastWithdrawnMs ? new Date(lastWithdrawnMs).toISOString().slice(0, 10) : null;
      const isOpenWithRemaining = remainingAda > 0 && status !== "Completed" && status !== "Closed (partial/cancelled)";
      const idleDays = isOpenWithRemaining && lastWithdrawnMs > 0
        ? Math.max(0, Math.floor((Date.now() - lastWithdrawnMs) / 86400000))
        : null;
      const stalledTier = !isOpenWithRemaining
        ? null
        : (msWithdrawn === 0
          ? "pending0"
          : (idleDays != null && idleDays >= 180
            ? "idle180"
            : (idleDays != null && idleDays >= 90 ? "idle90" : null)));

      contracts.push({
        id: `${inst.identifier.slice(0, 8)}:${p.identifier}`,
        projectCode: p.identifier,
        instanceId: inst.identifier,
        instanceLabel: inst.label,
        label: p.label || p.identifier,
        vendorName,
        vendorAddress,
        totalAda: roundedTotal,
        disbursedAda: roundedDisbursed,
        cancelledAda: roundedCancelled,
        remainingAda,
        milestonesTotal: msTotal,
        milestonesWithdrawn: msWithdrawn,
        milestonesCancelled: msCancelled,
        milestonesPending: msPending,
        status,
        lastWithdrawnDate,
        idleDays,
        stalledTier,
        contractUrl: p.contract?.url || null,
        sundaeUrl: `https://treasury.sundae.fi/instances/${inst.identifier}/projects/${encodeURIComponent(p.identifier)}`,
      });
    }
    instances.push({
      id: inst.identifier,
      label: inst.label,
      projectCount: (inst.projects || []).length,
      totalAda: instTotalAda,
      disbursedAda: instDisbursedAda,
      cancelledAda: instCancelledAda,
      remainingAda: Math.max(0, instTotalAda - instDisbursedAda - instCancelledAda),
    });
  }

  contracts.sort((a, b) => b.totalAda - a.totalAda);
  const totalContractedAda = contracts.reduce((s, c) => s + c.totalAda, 0);
  const totalDisbursedAda = contracts.reduce((s, c) => s + c.disbursedAda, 0);
  const totalCancelledAda = contracts.reduce((s, c) => s + c.cancelledAda, 0);
  const totalMilestones = contracts.reduce((s, c) => s + c.milestonesTotal, 0);
  const withdrawnMilestones = contracts.reduce((s, c) => s + c.milestonesWithdrawn, 0);

  const monthlyDisbursed = [...monthlyMap.values()]
    .map((m) => ({
      month: m.month,
      ada: Math.round(m.lovelace / 1e6),
      milestonesWithdrawn: m.milestonesWithdrawn,
    }))
    .sort((a, b) => a.month.localeCompare(b.month));

  const openWithRemaining = contracts.filter((c) => c.remainingAda > 0 && c.status !== "Completed" && c.status !== "Closed (partial/cancelled)");
  const idle90To179 = openWithRemaining.filter((c) => c.stalledTier === "idle90");
  const idle180Plus = openWithRemaining.filter((c) => c.stalledTier === "idle180");
  const pendingZero = openWithRemaining.filter((c) => c.stalledTier === "pending0");
  const withCancelled = contracts.filter((c) => c.cancelledAda > 0);
  const totalRemainingAda = Math.max(0, totalContractedAda - totalDisbursedAda - totalCancelledAda);
  const contractHealth = {
    openWithRemainingCount: openWithRemaining.length,
    idle90To179Count: idle90To179.length,
    idle90To179RemainingAda: idle90To179.reduce((s, c) => s + c.remainingAda, 0),
    idle180PlusCount: idle180Plus.length,
    idle180PlusRemainingAda: idle180Plus.reduce((s, c) => s + c.remainingAda, 0),
    idle90PlusCount: idle90To179.length + idle180Plus.length,
    idle90PlusRemainingAda: idle90To179.reduce((s, c) => s + c.remainingAda, 0) + idle180Plus.reduce((s, c) => s + c.remainingAda, 0),
    pendingZeroCount: pendingZero.length,
    pendingZeroAda: pendingZero.reduce((s, c) => s + c.remainingAda, 0),
    cancelledContractsCount: withCancelled.length,
    cancelledAda: totalCancelledAda,
    reclaimedOrUnspentAda: totalRemainingAda + totalCancelledAda,
  };

  return {
    instanceCount: instances.length,
    projectCount: contracts.length,
    totalContractedAda,
    totalDisbursedAda,
    totalCancelledAda,
    totalRemainingAda,
    totalMilestones,
    withdrawnMilestones,
    contractHealth,
    monthlyDisbursed,
    instances,
    contracts,
    note: "On-chain Sundae/Intersect Treasury Contracts are funded from enacted CIP-1694 Treasury Withdrawals and are tracked separately to avoid double-counting against CIP-1694 enacted totals.",
    source: "Sundae / Intersect Treasury GraphQL (api.treasury.sundae.fi/graphql)",
  };
}

// ---------- 3b. Live Governance Concentration (Koios DRep Voting Power) ----------
async function fetchDrepConcentration(epoch, prevGov) {
  try {
    const allIds = [];
    for (let offset = 0; offset < 5000; offset += 1000) {
      const page = await getJSON(`https://api.koios.rest/api/v1/drep_list?registered=eq.true&select=drep_id&limit=1000&offset=${offset}`, 3);
      if (!Array.isArray(page) || !page.length) break;
      for (const row of page) {
        if (row?.drep_id && !/^drep_always_/.test(row.drep_id)) allIds.push(row.drep_id);
      }
      if (page.length < 1000) break;
    }
    if (!allIds.length) throw new Error("Empty drep_list");

    const infoAll = [];
    for (let i = 0; i < allIds.length; i += 280) {
      const chunk = allIds.slice(i, i + 280);
      const subBatches = [];
      for (let j = 0; j < chunk.length; j += 70) subBatches.push(chunk.slice(j, j + 70));
      const results = await Promise.all(subBatches.map((b) =>
        postJSON("https://api.koios.rest/api/v1/drep_info", { _drep_ids: b }, 3).catch(() => [])
      ));
      for (const arr of results) if (Array.isArray(arr)) infoAll.push(...arr);
    }

    const active = infoAll
      .filter((x) => x?.active && Number(x.amount || 0) > 0)
      .sort((a, b) => Number(b.amount) - Number(a.amount));
    const activeVotingAda = Math.round(active.reduce((s, x) => s + Number(x.amount) / 1e6, 0));
    if (activeVotingAda <= 0) throw new Error("Zero active DRep voting power");

    let cum = 0, nakamoto50Count = null, supermajority67Count = null;
    for (let i = 0; i < active.length; i++) {
      cum += Number(active[i].amount) / 1e6;
      if (nakamoto50Count == null && cum / activeVotingAda >= 0.5) nakamoto50Count = i + 1;
      if (supermajority67Count == null && cum / activeVotingAda >= 0.67) supermajority67Count = i + 1;
    }
    const top10Ada = active.slice(0, 10).reduce((s, x) => s + Number(x.amount) / 1e6, 0);
    return {
      epoch,
      registeredDreps: allIds.length,
      activeDrepsWithStake: active.length,
      activeVotingAda,
      nakamoto50Count,
      supermajority67Count,
      top10SharePct: Number(((top10Ada / activeVotingAda) * 100).toFixed(1)),
      stale: false,
      source: "Koios (/drep_list, /drep_info)",
      dreptalkUrl: "https://dreptalk.com/",
    };
  } catch {
    if (prevGov) return { ...prevGov, stale: true };
    return {
      epoch,
      registeredDreps: null,
      activeDrepsWithStake: null,
      activeVotingAda: null,
      nakamoto50Count: null,
      supermajority67Count: null,
      top10SharePct: null,
      stale: true,
      source: "Koios (/drep_list, /drep_info)",
      dreptalkUrl: "https://dreptalk.com/",
    };
  }
}

// ---------- 3c. Treasury Health & Hedging Impact Summary ----------
function buildTreasuryHealth({ macro, cip1694, intersect, governance }) {
  const spot = macro.adaPriceUsd;
  const enactedAda = cip1694.totalEnactedAda;
  const enactedUsdAtAuth = cip1694.totalEnactedUsd;
  const weightedAvgAuthPriceUsd = enactedAda > 0 && enactedUsdAtAuth > 0
    ? Number((enactedUsdAtAuth / enactedAda).toFixed(4))
    : null;
  const enactedUsdAtSpot = spot != null ? Math.round(enactedAda * spot) : null;
  const enactedDeltaUsd = enactedUsdAtSpot != null ? enactedUsdAtSpot - enactedUsdAtAuth : null;
  const enactedDeltaPct = enactedDeltaUsd != null && enactedUsdAtAuth > 0
    ? Number(((enactedDeltaUsd / enactedUsdAtAuth) * 100).toFixed(1))
    : null;

  const contractsRemainingAda = intersect.totalRemainingAda;
  const contractsCancelledAda = intersect.totalCancelledAda;
  const contractsUnspentAndCancelledAda = contractsRemainingAda + contractsCancelledAda;
  const contractsUnspentAtAuthAvgUsd = weightedAvgAuthPriceUsd != null
    ? Math.round(contractsUnspentAndCancelledAda * weightedAvgAuthPriceUsd)
    : null;
  const contractsUnspentAtSpotUsd = spot != null
    ? Math.round(contractsUnspentAndCancelledAda * spot)
    : null;
  const contractsUnspentDeltaUsd = contractsUnspentAtSpotUsd != null && contractsUnspentAtAuthAvgUsd != null
    ? contractsUnspentAtSpotUsd - contractsUnspentAtAuthAvgUsd
    : null;

  return {
    purchasingPower: {
      adaPriceUsd: spot,
      enactedAda,
      enactedUsdAtAuth,
      weightedAvgAuthPriceUsd,
      enactedUsdAtSpot,
      enactedDeltaUsd,
      enactedDeltaPct,
      contractsRemainingAda,
      contractsCancelledAda,
      contractsUnspentAndCancelledAda,
      contractsUnspentAtAuthAvgUsd,
      contractsUnspentAtSpotUsd,
      contractsUnspentDeltaUsd,
      methodology: "Enacted USD values each CIP-1694 withdrawal at its DefiLlama ADA/USD price on the enactment epoch. Spot comparison values the same ADA at current spot price as an unhedged baseline; individual recipients may have converted earlier. Intersect remaining and cancelled totals reflect ADA held inside Sundae on-chain contracts.",
    },
    governance,
  };
}

// ---------- 4. Project Catalyst Milestones + People Submitters (Official Supabase + projectcatalyst.io) ----------
async function fetchSupaAll(table, select, extraFilter = "") {
  const rows = [];
  for (let offset = 0; offset < 25000; offset += 1000) {
    const qs = `select=${encodeURIComponent(select)}&order=id.asc${extraFilter ? `&${extraFilter}` : ""}`;
    const res = await fetch(`${SUPA_URL}/${table}?${qs}`, {
      signal: AbortSignal.timeout(20000),
      headers: {
        apikey: SUPA_ANON_KEY,
        authorization: `Bearer ${SUPA_ANON_KEY}`,
        Range: `${offset}-${offset + 999}`,
        "user-agent": "treasury.cardanodefi.io-pipeline",
      },
    });
    if (!res.ok && res.status !== 206) throw new Error(`Supabase ${table} HTTP ${res.status}`);
    const page = await res.json();
    if (!Array.isArray(page) || page.length === 0) break;
    rows.push(...page);
    if (page.length < 1000) break;
  }
  return rows;
}

async function fetchCatalystPageMeta(url) {
  if (!url || !url.startsWith("https://projectcatalyst.io/")) return null;
  try {
    const r = await fetch(url, {
      signal: AbortSignal.timeout(10000),
      headers: { "user-agent": "treasury.cardanodefi.io-pipeline" },
    });
    if (!r.ok) return null;
    const html = await r.text();
    const m = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
    if (!m) return null;
    const proj = JSON.parse(m[1])?.props?.pageProps?.data?.project;
    if (!proj) return null;
    const submitters = (proj.submitters || []).map((s) => ({
      id: String(s._id || s.username || s.name || "").trim(),
      name: String(s.name || s.username || "").trim(),
      username: String(s.username || "").trim().toLowerCase() || null,
    })).filter((s) => s.id && s.name);
    return {
      submitters,
      projectStatus: proj.projectStatus || null,
      website: proj.website || null,
      country: proj.country || null,
      reportUrl: proj.completed?.reportUrl || null,
      videoUrl: proj.completed?.videoUrl || null,
      completedDate: proj.completed?.date || null,
      fetchedAt: new Date().toISOString().slice(0, 10),
    };
  } catch {
    return null;
  }
}

async function fetchCatalyst() {
  const [funds, challenges, proposals, poas, poaSignoffs] = await Promise.all([
    fetchSupaAll("funds", "id,title,slug,created_at"),
    fetchSupaAll("challenges", "id,title,fund_id"),
    fetchSupaAll("proposals", "id,project_id,title,url,challenge_id,budget,milestones_qty,funds_distributed,starting_date,currency,status"),
    fetchSupaAll("poas", "id,proposal_id,som_id,created_at"),
    fetchSupaAll("signoffs", "id,poa_id,created_at", "poa_id=not.is.null"),
  ]);

  const fundById = new Map(funds.map((f) => [f.id, f]));
  const challengeById = new Map(challenges.map((c) => [c.id, c]));

  // Map live PoA submissions & official PoA sign-offs per Milestone Module proposal_id
  const poaById = new Map();
  const poaStatsByProp = new Map(); // proposal_id -> { signedSoms: Set, lastActivity: string }
  for (const poa of poas) {
    poaById.set(poa.id, poa);
    const cur = poaStatsByProp.get(poa.proposal_id) || { signedSoms: new Set(), lastActivity: "" };
    const d = String(poa.created_at || "").slice(0, 10);
    if (d && d > cur.lastActivity) cur.lastActivity = d;
    poaStatsByProp.set(poa.proposal_id, cur);
  }
  for (const so of poaSignoffs) {
    const poa = poaById.get(so.poa_id);
    if (!poa) continue;
    const cur = poaStatsByProp.get(poa.proposal_id) || { signedSoms: new Set(), lastActivity: "" };
    if (poa.som_id != null) cur.signedSoms.add(poa.som_id);
    const d = String(so.created_at || "").slice(0, 10);
    if (d && d > cur.lastActivity) cur.lastActivity = d;
    poaStatsByProp.set(poa.proposal_id, cur);
  }

  // Load incremental cache of projectcatalyst.io submitters/people metadata
  let cache = {};
  try { cache = JSON.parse(await readFile(PEOPLE_CACHE_PATH, "utf8")); } catch {}

  const toFetch = proposals.filter((p) => {
    if (!p.url || !p.url.startsWith("https://projectcatalyst.io/")) return false;
    const cached = cache[String(p.project_id)];
    if (!cached) return true;
    // Re-check non-completed entries occasionally? Keep fast: if already has submitters, skip unless missing.
    return !Array.isArray(cached.submitters);
  });

  if (toFetch.length > 0) {
    console.log(`info catalyst: enriching ${toFetch.length} proposals from projectcatalyst.io (cached: ${Object.keys(cache).length})`);
    const CONCURRENCY = 12;
    let idx = 0, enriched = 0;
    const workers = Array.from({ length: CONCURRENCY }, async () => {
      while (idx < toFetch.length) {
        const p = toFetch[idx++];
        const meta = await fetchCatalystPageMeta(p.url);
        if (meta) {
          cache[String(p.project_id)] = meta;
          enriched++;
        } else {
          cache[String(p.project_id)] = { submitters: [], fetchedAt: new Date().toISOString().slice(0, 10), missing: true };
        }
        if (enriched > 0 && enriched % 200 === 0) console.log(`info catalyst: enriched ${enriched}/${toFetch.length}`);
      }
    });
    await Promise.all(workers);
    await writeFile(PEOPLE_CACHE_PATH, JSON.stringify(cache));
    console.log(`ok   catalyst-people-cache (${Object.keys(cache).length} proposals cached, ${enriched} newly enriched)`);
  }

  // Map published status accurately (keep published Completed status distinct from fullyDistributed)
  const nowMs = Date.now();
  const liveItems = proposals.map((p) => {
    const ch = challengeById.get(p.challenge_id);
    const fund = ch ? fundById.get(ch.fund_id) : null;
    const extra = cache[String(p.project_id)] || {};
    const poaStat = poaStatsByProp.get(p.id);
    const cur = String(p.currency || "ada").toUpperCase() === "USD" ? "USD" : "ADA";
    const budget = Math.round(Number(p.budget || 0));
    const distributed = Math.round(Number(p.funds_distributed || 0));
    const isCompleted = extra.projectStatus === "Completed" || (!extra.projectStatus && (p.status === 3 || p.status === 1));
    const status = extra.projectStatus || (isCompleted ? "Completed" : (distributed > 0 ? "In progress" : "Active"));
    const isCancelled = status === "Cancelled";
    const date = p.starting_date ? String(p.starting_date).slice(0, 10) : (fund?.created_at ? String(fund.created_at).slice(0, 10) : null);
    const milestonesTotal = Number(p.milestones_qty || 0);
    const signedCount = poaStat ? poaStat.signedSoms.size : 0;
    const milestonesDone = isCompleted
      ? milestonesTotal
      : (milestonesTotal > 0 ? Math.min(signedCount, milestonesTotal) : signedCount);
    const lastActivityDate = [poaStat?.lastActivity || "", String(extra.completedDate || "").slice(0, 10), date || ""]
      .filter(Boolean)
      .sort()
      .pop() || null;
    const stalledMonths = (!isCompleted && !isCancelled && lastActivityDate)
      ? Math.max(0, Math.floor((nowMs - Date.parse(lastActivityDate)) / (30.4375 * 86400000)))
      : null;
    return {
      id: `cat:${p.project_id}`,
      projectId: p.project_id,
      milestoneProposalId: p.id,
      fund: fund?.title || "Catalyst",
      fundSlug: fund?.slug || "cat",
      challenge: ch?.title || null,
      title: cleanTitle(p.title),
      currency: cur,
      budget,
      distributed,
      milestonesDone,
      milestonesTotal,
      completed: isCompleted,
      cancelled: isCancelled,
      status,
      date,
      lastActivityDate,
      stalledMonths,
      url: p.url || `https://milestones.projectcatalyst.io/projects/${p.project_id}`,
      milestonesUrl: `https://milestones.projectcatalyst.io/projects/${p.project_id}`,
      reportUrl: extra.reportUrl || null,
      videoUrl: extra.videoUrl || null,
      website: extra.website || null,
      country: extra.country || null,
      submitters: Array.isArray(extra.submitters) ? extra.submitters : [],
    };
  });

  // Merge permanently closed Funds 2–8 static archive (if present) without duplicating any live projectId
  // Exclude Catalyst Challenge Setting proposals (next-fund category budget pools, not grants paid to proposers)
  let archiveItems = [];
  let archiveFunds = [];
  let challengeSettingsExcluded = 0;
  try {
    const arch = JSON.parse(await readFile(F2_F8_ARCHIVE_PATH, "utf8"));
    const liveIds = new Set(liveItems.map((i) => String(i.projectId)));
    const rawArch = (arch.items || []).filter((i) => !liveIds.has(String(i.projectId)));
    for (const i of rawArch) {
      if (/challenge setting/i.test(i.challenge || "")) {
        challengeSettingsExcluded++;
        continue;
      }
      archiveItems.push({
        ...i,
        title: cleanTitle(i.title),
        milestonesDone: i.completed ? (i.milestonesTotal || 0) : null,
        cancelled: i.status === "Cancelled",
        lastActivityDate: i.date || null,
        stalledMonths: null,
      });
    }
    archiveFunds = arch.fundSummaries || [];
  } catch {}

  const items = [...archiveItems, ...liveItems];

  // Fund-level breakdown (Fund 2 through Fund 14 + Pilot 2026, strictly separating ADA vs USD)
  const allFundMeta = [
    ...archiveFunds.map((f) => ({ id: f.fundNum, title: f.title, slug: f.slug, date: f.date || null })),
    ...funds.map((f) => ({ id: f.id + 100, title: f.title, slug: f.slug, date: String(f.created_at || "").slice(0, 10) })),
  ];
  const fundRows = allFundMeta.map((f) => {
    const sel = items.filter((i) => i.fundSlug === f.slug);
    const adaSel = sel.filter((i) => i.currency === "ADA");
    const usdSel = sel.filter((i) => i.currency === "USD");
    const completed = sel.filter((i) => i.completed).length;
    const cancelled = sel.filter((i) => i.cancelled).length;
    const active = sel.length - completed - cancelled;
    const stalled = sel.filter((i) => i.stalledMonths != null && i.stalledMonths >= 6).length;
    return {
      id: f.id,
      title: f.title,
      slug: f.slug,
      date: f.date,
      proposalCount: sel.length,
      completedCount: completed,
      cancelledCount: cancelled,
      activeCount: active,
      stalledCount: stalled,
      completionPct: sel.length ? Number(((completed / sel.length) * 100).toFixed(1)) : 0,
      budgetAda: adaSel.reduce((s, i) => s + i.budget, 0),
      distributedAda: adaSel.reduce((s, i) => s + i.distributed, 0),
      budgetUsd: usdSel.reduce((s, i) => s + i.budget, 0),
      distributedUsd: usdSel.reduce((s, i) => s + i.distributed, 0),
    };
  }).filter((f) => f.proposalCount > 0);

  const adaItems = items.filter((i) => i.currency === "ADA");
  const usdItems = items.filter((i) => i.currency === "USD");
  const completedCount = items.filter((i) => i.completed).length;
  const cancelledCount = items.filter((i) => i.cancelled).length;
  const activeCount = items.length - completedCount - cancelledCount;
  const stalledCount = items.filter((i) => i.stalledMonths != null && i.stalledMonths >= 6).length;
  const closeoutReportCount = items.filter((i) => Boolean(i.reportUrl)).length;

  return {
    fundCount: fundRows.length,
    proposalCount: items.length,
    completedCount,
    cancelledCount,
    activeCount,
    stalledCount,
    closeoutReportCount,
    poaSignoffsIndexed: poaSignoffs.length,
    challengeSettingsExcluded,
    totalBudgetAda: adaItems.reduce((s, i) => s + i.budget, 0),
    totalDistributedAda: adaItems.reduce((s, i) => s + i.distributed, 0),
    totalBudgetUsd: usdItems.reduce((s, i) => s + i.budget, 0),
    totalDistributedUsd: usdItems.reduce((s, i) => s + i.distributed, 0),
    funds: fundRows,
    items,
    note: archiveItems.length
      ? `Covers all Project Catalyst funds from Fund 2 through Fund 14 and Pilot 2026 (Funds 2–8 archived from projectcatalyst.io; Fund 9–Pilot 2026 live via Milestone Module with official PoA milestone sign-offs). Excludes ${challengeSettingsExcluded} Fund 4–8 Challenge Setting category pool proposals (next-fund pool budgets, not direct proposer grants). USD-denominated (F2–F9) and ADA-denominated (F10+) awards are strictly separated.`
      : "Covers all milestone-tracked Project Catalyst funds (Fund 9 through Fund 14 and Pilot 2026). Fund 9 USD-denominated awards and Fund 10+ ADA-denominated awards are strictly separated.",
    source: "Official Project Catalyst Milestone Module (milestones.projectcatalyst.io — proposals, poas, signoffs) + projectcatalyst.io",
  };
}

// ---------- 5. Build 100% Itemized Directory (Entities + People + Proposals) ----------
function buildDirectory({ cip1694, intersect, catalyst, cdhArchive, entitiesCfg }) {
  // Compile auditable matching rules from config/entities.json (explicit only, zero fuzzy matching)
  const rules = (entitiesCfg.entities || []).map((e) => ({
    ...e,
    titleRes: (e.titlePatterns || []).map((p) => new RegExp(p, "i")),
    vendorRes: (e.vendorPatterns || []).map((p) => new RegExp(p, "i")),
    userSet: new Set((e.catalystUsernames || []).map((u) => u.toLowerCase())),
    cipSet: new Set(e.cip1694Ids || []),
    excludeSet: new Set(e.excludeProposalIds || []),
  }));

  const matchEntities = ({ id = "", title = "", vendorName = "", cipId = "", submitters = [], authors = [] }) => {
    const matched = new Set();
    const keyId = id || cipId;
    for (const r of rules) {
      if (keyId && r.excludeSet.has(keyId)) continue;
      if (cipId && r.cipSet.has(cipId)) { matched.add(r.id); continue; }
      if (vendorName && r.vendorRes.some((re) => re.test(vendorName))) { matched.add(r.id); continue; }
      if (title && r.titleRes.some((re) => re.test(title))) { matched.add(r.id); continue; }
      if (submitters.some((s) => (s.username && r.userSet.has(s.username.toLowerCase())) || r.vendorRes.some((re) => re.test(s.name)))) {
        matched.add(r.id); continue;
      }
      if (authors.some((a) => r.vendorRes.some((re) => re.test(a.replace(/<[^>]+>/g, "").trim())))) { matched.add(r.id); continue; }
    }
    return [...matched];
  };

  // Unified proposals ledger (100% itemized source of truth)
  const proposals = [];
  const peopleMap = new Map(); // exact source personId -> person record

  const touchPerson = ({ id, name, username, source }) => {
    if (!peopleMap.has(id)) {
      peopleMap.set(id, {
        id,
        name,
        username: username || null,
        source,
        entityIds: new Set(),
        proposalIds: [],
        soloOrLeadIds: [],
        coProposerIds: [],
        cip1694Ada: 0,
        catalystAdaAwarded: 0,
        catalystAdaDistributed: 0,
        catalystUsdAwarded: 0,
        catalystUsdDistributed: 0,
        completedCount: 0,
        cancelledCount: 0,
        activeCount: 0,
        stalledCount: 0,
        closeoutReportCount: 0,
      });
    }
    return peopleMap.get(id);
  };

  const ORG_AUTHOR_NAMES = new Set([
    "intersect", "intersect mbo", "input output global", "input output", "iog", "ior", "ioe",
    "emurgo", "cardano foundation", "catalyst team", "midnight foundation",
    "snek foundation", "eternl",
  ]);
  // A. Enacted CIP-1694 proposals
  for (const p of cip1694.enacted) {
    const allMatched = matchEntities({ id: p.id, title: p.rawTitle, cipId: p.id, authors: p.authors });
    // If Intersect is co-listed as administrator alongside a specific vendor entity, track it as administrator rather than sole beneficiary
    const intersectAdmin = allMatched.includes("intersect-mbo") && allMatched.length > 1 && !/^intersect\b/i.test(p.title);
    const entityIds = intersectAdmin ? allMatched.filter((id) => id !== "intersect-mbo") : allMatched;
    const peopleIds = [];
    for (let idx = 0; idx < p.authors.length; idx++) {
      const aName = p.authors[idx];
      if (ORG_AUTHOR_NAMES.has(aName.toLowerCase().trim())) continue;
      const pid = "cip:" + aName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
      if (!pid || pid === "cip:") continue;
      peopleIds.push(pid);
      const person = touchPerson({ id: pid, name: aName, username: null, source: "CIP-108 Author" });
      for (const eid of entityIds) person.entityIds.add(eid);
      if (!person.proposalIds.includes(p.id)) {
        person.proposalIds.push(p.id);
        if (p.authors.length === 1 || idx === 0) person.soloOrLeadIds.push(p.id);
        else person.coProposerIds.push(p.id);
        person.cip1694Ada += p.ada;
      }
    }
    proposals.push({
      id: p.id,
      rail: "cip1694",
      period: `Epoch ${p.enactedEpoch}`,
      date: p.date,
      title: p.title,
      currency: "ADA",
      awarded: p.ada,
      disbursed: null, // Enacted CIP-1694 withdrawal = on-chain authorization, not final spend
      usdAtEnactment: p.usdAtEnactment,
      status: "Enacted",
      milestonesDone: null,
      milestonesTotal: null,
      recipientStake: p.recipientStake,
      administeredByIntersect: intersectAdmin,
      entityIds,
      peopleIds,
      shared: entityIds.length > 1 || peopleIds.length > 1,
      sourceUrl: p.cardanoscanUrl,
      reportUrl: p.metaUrl,
    });
  }

  // B. Intersect / Sundae on-chain vendor contracts
  for (const c of intersect.contracts) {
    const entityIds = matchEntities({ id: c.id, title: c.label, vendorName: c.vendorName || "" });
    proposals.push({
      id: c.id,
      rail: "intersect",
      period: c.instanceLabel,
      date: c.lastWithdrawnDate,
      title: c.label,
      currency: "ADA",
      awarded: c.totalAda,
      disbursed: c.disbursedAda,
      cancelled: c.cancelledAda,
      status: c.status,
      milestonesDone: c.milestonesWithdrawn,
      milestonesTotal: c.milestonesTotal,
      vendorAddress: c.vendorAddress,
      entityIds,
      peopleIds: [],
      shared: entityIds.length > 1,
      sourceUrl: c.sundaeUrl,
      reportUrl: c.contractUrl,
    });
  }

  // C. Catalyst milestone-tracked proposals (Fund 9 – Pilot 2026)
  for (const c of catalyst.items) {
    const entityIds = matchEntities({ id: c.id, title: c.title, submitters: c.submitters });
    const peopleIds = [];
    for (let idx = 0; idx < c.submitters.length; idx++) {
      const s = c.submitters[idx];
      const pid = `pc:${s.id}`;
      peopleIds.push(pid);
      const person = touchPerson({ id: pid, name: s.name, username: s.username, source: "Project Catalyst" });
      for (const eid of entityIds) person.entityIds.add(eid);
      if (!person.proposalIds.includes(c.id)) {
        person.proposalIds.push(c.id);
        if (idx === 0) person.soloOrLeadIds.push(c.id);
        else person.coProposerIds.push(c.id);
        if (c.currency === "ADA") {
          person.catalystAdaAwarded += c.budget;
          person.catalystAdaDistributed += c.distributed;
        } else {
          person.catalystUsdAwarded += c.budget;
          person.catalystUsdDistributed += c.distributed;
        }
        if (c.completed) person.completedCount += 1;
        else if (c.cancelled) person.cancelledCount += 1;
        else {
          person.activeCount += 1;
          if (c.stalledMonths != null && c.stalledMonths >= 6) person.stalledCount += 1;
        }
        if (c.reportUrl) person.closeoutReportCount += 1;
      }
    }
    proposals.push({
      id: c.id,
      rail: "catalyst",
      period: c.fund,
      challenge: c.challenge,
      date: c.date,
      lastActivityDate: c.lastActivityDate || null,
      stalledMonths: c.stalledMonths ?? null,
      title: c.title,
      currency: c.currency,
      awarded: c.budget,
      disbursed: c.distributed,
      status: c.status,
      completed: c.completed,
      cancelled: Boolean(c.cancelled),
      hasCloseoutReport: Boolean(c.reportUrl),
      milestonesDone: c.milestonesDone ?? (c.completed ? c.milestonesTotal : null),
      milestonesTotal: c.milestonesTotal,
      entityIds,
      peopleIds,
      shared: entityIds.length > 1 || peopleIds.length > 1,
      sourceUrl: c.milestonesUrl,
      reportUrl: c.reportUrl || c.url,
    });
  }

  // Reconcile split person identities (Catalyst Fund 14 DID migration `pc:cardano/...` <-> legacy `pc:<num>`,
  // CIP-108 author <-> Catalyst submitter, and duplicate full-name IdeaScale accounts) while NEVER merging
  // ambiguous single-word first names (e.g. "Mike", "Justin").
  const normCompact = (s) => String(s || "").normalize("NFKD").replace(/\p{Mark}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
  const normWords = (s) => String(s || "").normalize("NFKD").replace(/\p{Mark}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const byCompact = new Map();
  for (const p of peopleMap.values()) {
    const k = normCompact(p.name);
    if (!k) continue;
    if (!byCompact.has(k)) byCompact.set(k, []);
    byCompact.get(k).push(p);
  }
  const AMBIGUOUS_SINGLE_NAMES = new Set(["mike", "justin", "hendrik"]);
  const aliasToCanonical = new Map();
  for (const [k, group] of byCompact.entries()) {
    if (group.length < 2 || AMBIGUOUS_SINGLE_NAMES.has(k)) continue;
    // Allow merge when: (a) any member has a multi-word or separator-delimited full name (e.g. "Philip DiSarro" / "michiel.vanroey"),
    // OR (b) members share an explicit entity ID (e.g. Nucast, Josef/Vellum Labs), OR (c) exact single-handle Catalyst DID migration (Sapient).
    const hasMultiWord = group.some((p) => /[\s._-]/.test(p.name.trim()) && normWords(p.name).includes(" "));
    const sharedEntity = (() => {
      const counts = new Map();
      for (const p of group) for (const eid of p.entityIds) counts.set(eid, (counts.get(eid) || 0) + 1);
      return [...counts.values()].some((c) => c >= 2);
    })();
    const isDidMigration = group.some((p) => p.id.startsWith("pc:cardano/")) && group.some((p) => /^pc:\d+$/.test(p.id));
    if (!hasMultiWord && !sharedEntity && !(isDidMigration && k.length >= 6)) continue;

    // Choose canonical ID: prefer legacy numeric `pc:<num>` with most proposals (preserves existing deep links), else highest proposal count
    group.sort((a, b) => {
      const aLegacy = /^pc:\d+$/.test(a.id) ? 1 : 0;
      const bLegacy = /^pc:\d+$/.test(b.id) ? 1 : 0;
      if (aLegacy !== bLegacy) return bLegacy - aLegacy;
      return b.proposalIds.length - a.proposalIds.length;
    });
    const canon = group[0];
    // Pick cleanest human-cased display name (prefer mixed case with spaces over all-caps or slugified handle)
    const nameScore = (n) => (n.includes(" ") ? 4 : 0) + (/[a-z]/.test(n) && /[A-Z]/.test(n) ? 2 : 0) - (n.includes(".") ? 2 : 0);
    for (const dup of group.slice(1)) {
      aliasToCanonical.set(dup.id, canon.id);
      if (nameScore(dup.name) > nameScore(canon.name)) canon.name = dup.name;
      if (!canon.username && dup.username) canon.username = dup.username;
      if (dup.source === "CIP-108 Author") canon.source = "CIP-108 Author";
      for (const eid of dup.entityIds) canon.entityIds.add(eid);
      for (const pid of dup.proposalIds) {
        if (canon.proposalIds.includes(pid)) {
          // Promote to solo/lead if the duplicate account was lead on a co-authored proposal
          if (dup.soloOrLeadIds.includes(pid) && !canon.soloOrLeadIds.includes(pid)) {
            canon.soloOrLeadIds.push(pid);
            canon.coProposerIds = canon.coProposerIds.filter((x) => x !== pid);
          }
          continue;
        }
        canon.proposalIds.push(pid);
        if (dup.soloOrLeadIds.includes(pid)) canon.soloOrLeadIds.push(pid);
        else canon.coProposerIds.push(pid);
      }
      peopleMap.delete(dup.id);
    }
    // Recompute canonical totals directly from deduplicated proposalIds (prevents double-counting when two merged accounts co-authored the same proposal)
    const propLookup = new Map(proposals.map((p) => [p.id, p]));
    canon.cip1694Ada = 0;
    canon.catalystAdaAwarded = 0;
    canon.catalystAdaDistributed = 0;
    canon.catalystUsdAwarded = 0;
    canon.catalystUsdDistributed = 0;
    canon.completedCount = 0;
    canon.cancelledCount = 0;
    canon.activeCount = 0;
    canon.stalledCount = 0;
    canon.closeoutReportCount = 0;
    for (const pid of canon.proposalIds) {
      const pr = propLookup.get(pid);
      if (!pr) continue;
      if (pr.rail === "cip1694") {
        canon.cip1694Ada += pr.awarded;
      } else if (pr.rail === "catalyst") {
        if (pr.currency === "ADA") {
          canon.catalystAdaAwarded += pr.awarded;
          canon.catalystAdaDistributed += pr.disbursed || 0;
        } else {
          canon.catalystUsdAwarded += pr.awarded;
          canon.catalystUsdDistributed += pr.disbursed || 0;
        }
        if (pr.completed) canon.completedCount += 1;
        else if (pr.cancelled) canon.cancelledCount += 1;
        else {
          canon.activeCount += 1;
          if (pr.stalledMonths != null && pr.stalledMonths >= 6) canon.stalledCount += 1;
        }
        if (pr.hasCloseoutReport) canon.closeoutReportCount += 1;
      }
    }
  }
  if (aliasToCanonical.size > 0) {
    for (const prop of proposals) {
      if (!prop.peopleIds.length) continue;
      const rewritten = [];
      for (const pid of prop.peopleIds) {
        const cid = aliasToCanonical.get(pid) || pid;
        if (!rewritten.includes(cid)) rewritten.push(cid);
      }
      prop.peopleIds = rewritten;
    }
  }

  // Aggregate Entities with 100% exact itemized proposalIds (zero silent drops, zero double-counting!)
  const propById = new Map(proposals.map((p) => [p.id, p]));
  const entities = rules.map((r) => {
    const matched = proposals.filter((p) => p.entityIds.includes(r.id));
    const cip = matched.filter((p) => p.rail === "cip1694");
    const inter = matched.filter((p) => p.rail === "intersect");
    const cat = matched.filter((p) => p.rail === "catalyst");
    const catAda = cat.filter((p) => p.currency === "ADA");
    const catUsd = cat.filter((p) => p.currency === "USD");
    const sharedIds = matched.filter((p) => p.entityIds.length > 1).map((p) => p.id);
    const peopleSet = new Set();
    for (const p of matched) for (const pid of p.peopleIds) peopleSet.add(pid);

    const cipDirect = cip.filter((p) => p.entityIds.length === 1);
    const cipShared = cip.filter((p) => p.entityIds.length > 1);
    const cipDirectAda = cipDirect.reduce((s, p) => s + p.awarded, 0);
    const cipSharedAda = cipShared.reduce((s, p) => s + p.awarded, 0);
    const cipEnactedAda = cipDirectAda + cipSharedAda;
    const catAwardedAda = catAda.reduce((s, p) => s + p.awarded, 0);
    const catDistributedAda = catAda.reduce((s, p) => s + (p.disbursed || 0), 0);
    const catAwardedUsd = catUsd.reduce((s, p) => s + p.awarded, 0);
    const catDistributedUsd = catUsd.reduce((s, p) => s + (p.disbursed || 0), 0);
    const interContractedAda = inter.reduce((s, p) => s + p.awarded, 0);
    const interDisbursedAda = inter.reduce((s, p) => s + (p.disbursed || 0), 0);

    return {
      id: r.id,
      name: r.name,
      kind: r.kind,
      cardanodefiSlug: r.cardanodefiSlug || null,
      verifiedMapping: true,
      website: r.website,
      evidenceUrl: r.evidenceUrl,
      proposalCount: matched.length,
      // directAdaAwarded = sole CIP-1694 + Catalyst ADA (never double-counts shared Pentad/budget awards or Intersect vendor contracts)
      directAdaAwarded: cipDirectAda + catAwardedAda,
      cip1694: {
        count: cip.length,
        enactedAda: cipEnactedAda,
        directAda: cipDirectAda,
        sharedAda: cipSharedAda,
        usdAtEnactment: cip.reduce((s, p) => s + (p.usdAtEnactment || 0), 0),
        proposalIds: cip.map((p) => p.id),
      },
      intersect: {
        count: inter.length,
        contractedAda: interContractedAda,
        disbursedAda: interDisbursedAda,
        milestonesDone: inter.reduce((s, p) => s + (p.milestonesDone || 0), 0),
        milestonesTotal: inter.reduce((s, p) => s + (p.milestonesTotal || 0), 0),
        proposalIds: inter.map((p) => p.id),
      },
      catalyst: (() => {
        const comp = cat.filter((p) => p.completed).length;
        const canc = cat.filter((p) => p.cancelled).length;
        const act = cat.length - comp - canc;
        const stalled = cat.filter((p) => p.stalledMonths != null && p.stalledMonths >= 6).length;
        const reports = cat.filter((p) => p.hasCloseoutReport).length;
        const resolved = comp + canc;
        return {
          count: cat.length,
          awardedAda: catAwardedAda,
          distributedAda: catDistributedAda,
          awardedUsd: catAwardedUsd,
          distributedUsd: catDistributedUsd,
          completedCount: comp,
          cancelledCount: canc,
          activeCount: act,
          stalledCount: stalled,
          closeoutReportCount: reports,
          completionRatePct: resolved > 0 ? Number(((comp / resolved) * 100).toFixed(1)) : null,
          proposalIds: cat.map((p) => p.id),
        };
      })(),
      sharedProposalIds: sharedIds,
      peopleIds: [...peopleSet],
      proposalIds: matched.map((p) => p.id),
    };
  })
    .filter((e) => e.proposalCount > 0)
    .sort((a, b) => (b.directAdaAwarded + b.intersect.contractedAda) - (a.directAdaAwarded + a.intersect.contractedAda));

  // Finalize People array (sorted by total ADA attached across Catalyst + CIP-1694, keeping co-proposer roles transparent)
  const people = [...peopleMap.values()]
    .map((p) => ({
      id: p.id,
      name: p.name,
      username: p.username,
      source: p.source,
      entityIds: [...p.entityIds],
      proposalCount: p.proposalIds.length,
      soloOrLeadCount: p.soloOrLeadIds.length,
      coProposerCount: p.coProposerIds.length,
      cip1694Ada: p.cip1694Ada,
      catalystAdaAwarded: p.catalystAdaAwarded,
      catalystAdaDistributed: p.catalystAdaDistributed,
      catalystUsdAwarded: p.catalystUsdAwarded,
      catalystUsdDistributed: p.catalystUsdDistributed,
      completedCount: p.completedCount,
      cancelledCount: p.cancelledCount,
      activeCount: p.activeCount,
      stalledCount: p.stalledCount,
      closeoutReportCount: p.closeoutReportCount,
      completionRatePct: (p.completedCount + p.cancelledCount) > 0
        ? Number(((p.completedCount / (p.completedCount + p.cancelledCount)) * 100).toFixed(1))
        : null,
      proposalIds: p.proposalIds,
      soloOrLeadIds: p.soloOrLeadIds,
      coProposerIds: p.coProposerIds,
    }))
    .sort((a, b) => (b.cip1694Ada + b.catalystAdaAwarded) - (a.cip1694Ada + a.catalystAdaAwarded) || b.proposalCount - a.proposalCount);

  // Attach archived Intersect / CDH off-chain grants & sub-contracts strictly separately
  // (NEVER blended into on-chain directAdaAwarded, proposalIds, or CIP-1694/Intersect/Catalyst totals!)
  const normName = (s) => String(s || "").normalize("NFKD").replace(/\p{Mark}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const entityIdSet = new Set(entities.map((e) => e.id));
  const entityNormNames = new Set(entities.map((e) => normName(e.name)));
  const peopleByFullName = new Map();
  for (const p of people) {
    const n = normName(p.name);
    // Only auto-index multi-word personal names (never single words like "Mike" or org accounts that already match an Entity)
    if (!n.includes(" ") || peopleByFullName.has(n)) continue;
    if (entityNormNames.has(n) || rules.some((r) => entityIdSet.has(r.id) && r.vendorRes.some((re) => re.test(p.name)))) continue;
    peopleByFullName.set(n, p.id);
  }
  // Explicit verified person-to-CDH-grantee links documented in Intersect's Cohort 4 Community Hubs table
  const EXPLICIT_CDH_PEOPLE = [
    { re: /\b(?:awen|ian mccullough)\b/i, name: "ian mccullough" },
    { re: /\bdmytro stashenko\b/i, name: "dmytro stashenko" },
    { re: /\bmauro andreoli\b/i, name: "mauro andreoli" },
    { re: /\byuri kuriyama\b/i, name: "yuri kuriyama" },
    { re: /\briley kilgore\b/i, name: "riley kilgore" },
    { re: /\bpedro lucas\b/i, name: "pedro lucas" },
    { re: /\bmike hornan\b/i, name: "mike hornan" },
    { re: /\bryan wiley\b/i, name: "ryan wiley" },
    { re: /\bjenny brito\b/i, name: "jenny brito" },
    { re: /\budai solanki\b/i, name: "udai solanki" },
    { re: /\bbernard sibanda\b/i, name: "bernard sibanda" },
    { re: /\baleksei seregin\b/i, name: "aleksei seregin" },
    { re: /\bsuganya raju\b/i, name: "suganya raju" },
    { re: /\bjosh fielding\b/i, name: "josh fielding" },
    { re: /\brami hanania\b/i, name: "rami hanania" },
  ];

  const cdhByEntity = new Map();
  const cdhByPerson = new Map();
  const emptyCdh = () => ({ count: 0, ada: 0, usd: 0, eur: 0, gbp: 0, unpricedCount: 0, recordIds: [] });
  const addCdhStat = (map, key, rec) => {
    const cur = map.get(key) || emptyCdh();
    cur.count += 1;
    if (rec.currency === "ADA" && typeof rec.amount === "number") cur.ada += rec.amount;
    else if (rec.currency === "USD" && typeof rec.amount === "number") cur.usd += rec.amount;
    else if (rec.currency === "EUR" && typeof rec.amount === "number") cur.eur += rec.amount;
    else if (rec.currency === "GBP" && typeof rec.amount === "number") cur.gbp += rec.amount;
    else if (rec.amount == null) cur.unpricedCount += 1;
    cur.recordIds.push(rec.id);
    map.set(key, cur);
  };

  const cdhRecords = (cdhArchive?.records || []).map((rec) => {
    const grantee = String(rec.grantee || "").trim();
    const matchedEntities = new Set();
    for (const r of rules) {
      if (!entityIdSet.has(r.id)) continue;
      if (r.id === "intersect-mbo" && !/intersect/i.test(grantee)) continue;
      if (r.vendorRes.some((re) => re.test(grantee))) matchedEntities.add(r.id);
    }
    const matchedPeople = new Set();
    const gNorm = normName(grantee);
    if (peopleByFullName.has(gNorm)) matchedPeople.add(peopleByFullName.get(gNorm));
    for (const hint of EXPLICIT_CDH_PEOPLE) {
      if (hint.re.test(grantee)) {
        const pid = peopleByFullName.get(hint.name);
        if (pid) matchedPeople.add(pid);
      }
    }
    const eIds = [...matchedEntities];
    const pIds = [...matchedPeople];
    for (const eid of eIds) addCdhStat(cdhByEntity, eid, rec);
    for (const pid of pIds) addCdhStat(cdhByPerson, pid, rec);
    return { ...rec, entityIds: eIds, peopleIds: pIds };
  });

  for (const e of entities) e.cdh = cdhByEntity.get(e.id) || emptyCdh();
  for (const p of people) p.cdh = cdhByPerson.get(p.id) || emptyCdh();

  const cdhOut = cdhArchive ? {
    generatedAt: cdhArchive.generatedAt,
    sourceRepo: cdhArchive.sourceRepo,
    sourceCommitSha: cdhArchive.sourceCommitSha,
    sourceUrl: cdhArchive.sourceUrl,
    disclaimer: cdhArchive.disclaimer,
    summary: {
      ...cdhArchive.summary,
      matchedEntityRecords: cdhRecords.filter((r) => r.entityIds.length > 0).length,
      matchedPeopleRecords: cdhRecords.filter((r) => r.peopleIds.length > 0).length,
    },
    records: cdhRecords,
  } : null;

  const cipAll = proposals.filter((p) => p.rail === "cip1694");
  const interAll = proposals.filter((p) => p.rail === "intersect");

  return {
    cdh: cdhOut,
    counts: {
      proposals: proposals.length,
      entities: entities.length,
      people: people.length,
      cdhRecords: cdhRecords.length,
      unmappedProposals: proposals.filter((p) => p.entityIds.length === 0).length,
      cip1694Mapped: cipAll.filter((p) => p.entityIds.length > 0).length,
      cip1694Total: cipAll.length,
      intersectMapped: interAll.filter((p) => p.entityIds.length > 0).length,
      intersectTotal: interAll.length,
    },
    methodology: {
      itemizedRule: "Every entity and person total equals the exact sum of its listed proposalIds. No proposals are silently dropped.",
      noDoubleCountRule: "Intersect / Sundae vendor contracts are funded from enacted CIP-1694 Treasury Withdrawals and are shown separately rather than added on top of CIP-1694 enacted totals.",
      peopleAttributionRule: "People are indexed strictly by official source IDs (Project Catalyst submitter ID or CIP-108 author). Co-proposer/team-member roles are separated from lead/solo attributions.",
      currencyRule: "ADA-denominated and USD-denominated Catalyst grants (Fund 9 USD vs. Fund 10+ ADA) are never blended.",
    },
    entities,
    people,
    proposals,
  };
}

// ---------- 6. Build Lightweight Public Lookup Index (data/lookup.json) for DRepTalk & Ecosystem Embeds ----------
function buildLookup({ generatedAt, cip1694, directory, entitiesCfg, govCtx }) {
  const BASE = "https://treasury.cardanodefi.io";
  const normKey = (s) => String(s || "").replace(/<[^>]+>/g, "").normalize("NFKD").replace(/\p{Mark}/gu, "").toLowerCase().trim().replace(/\s+/g, " ");
  const rules = (entitiesCfg.entities || []).map((e) => ({
    ...e,
    titleRes: (e.titlePatterns || []).map((p) => new RegExp(p, "i")),
    vendorRes: (e.vendorPatterns || []).map((p) => new RegExp(p, "i")),
    cipSet: new Set(e.cip1694Ids || []),
    excludeSet: new Set(e.excludeProposalIds || []),
  }));
  const matchActionEntities = (a) => {
    const matched = new Set();
    for (const r of rules) {
      if (r.excludeSet.has(a.id)) continue;
      if (r.cipSet.has(a.id)) { matched.add(r.id); continue; }
      if (a.rawTitle && r.titleRes.some((re) => re.test(a.rawTitle))) { matched.add(r.id); continue; }
      if (a.title && r.titleRes.some((re) => re.test(a.title))) { matched.add(r.id); continue; }
      if ((a.authors || []).some((au) => r.vendorRes.some((re) => re.test(au.replace(/<[^>]+>/g, "").trim())))) { matched.add(r.id); continue; }
    }
    const all = [...matched];
    const intersectAdmin = all.includes("intersect-mbo") && all.length > 1 && !/^intersect\b/i.test(a.title || "");
    return intersectAdmin ? all.filter((id) => id !== "intersect-mbo") : all;
  };

  const entities = {};
  const entityIdSet = new Set();
  for (const e of directory.entities) {
    entityIdSet.add(e.id);
    entities[e.id] = {
      id: e.id,
      name: e.name,
      kind: e.kind,
      verifiedMapping: true,
      treasuryUrl: `${BASE}/?inspect=${encodeURIComponent(e.id)}#entities`,
      cardanodefiUrl: e.cardanodefiSlug ? `https://www.cardanodefi.io/?inspect=${encodeURIComponent(e.cardanodefiSlug)}` : null,
      directAdaAwarded: e.directAdaAwarded,
      proposalCount: e.proposalCount,
      cip1694: {
        count: e.cip1694.count,
        enactedAda: e.cip1694.enactedAda,
        directAda: e.cip1694.directAda,
        sharedAda: e.cip1694.sharedAda,
      },
      intersect: {
        count: e.intersect.count,
        contractedAda: e.intersect.contractedAda,
        disbursedAda: e.intersect.disbursedAda,
        milestonesDone: e.intersect.milestonesDone,
        milestonesTotal: e.intersect.milestonesTotal,
      },
      catalyst: {
        count: e.catalyst.count,
        awardedAda: e.catalyst.awardedAda,
        distributedAda: e.catalyst.distributedAda,
        awardedUsd: e.catalyst.awardedUsd,
        distributedUsd: e.catalyst.distributedUsd,
        completedCount: e.catalyst.completedCount,
        cancelledCount: e.catalyst.cancelledCount,
        activeCount: e.catalyst.activeCount,
        stalledCount: e.catalyst.stalledCount,
        closeoutReportCount: e.catalyst.closeoutReportCount,
        completionRatePct: e.catalyst.completionRatePct,
      },
      cdh: e.cdh?.count ? {
        count: e.cdh.count,
        ada: e.cdh.ada,
        usd: e.cdh.usd,
        eur: e.cdh.eur,
        gbp: e.cdh.gbp,
      } : null,
    };
  }

  const byActionId = {};
  const propById = new Map(directory.proposals.map((p) => [p.id, p]));
  for (const a of cip1694.enacted) {
    const p = propById.get(a.id);
    byActionId[a.id] = {
      status: "Enacted",
      ada: a.ada,
      entityIds: p?.entityIds || [],
      treasuryUrl: `${BASE}/?inspect=${encodeURIComponent(a.id)}#proposals`,
    };
  }
  for (const a of cip1694.active) {
    if (a.type !== "TreasuryWithdrawals") continue;
    byActionId[a.id] = {
      status: "Active",
      ada: a.ada || 0,
      entityIds: matchActionEntities(a).filter((id) => entityIdSet.has(id)),
      treasuryUrl: `${BASE}/?inspect=${encodeURIComponent(a.id)}#proposals`,
    };
  }
  for (const a of cip1694.rejectedOrExpired) {
    byActionId[a.id] = {
      status: a.outcome,
      ada: a.ada || 0,
      entityIds: matchActionEntities(a).filter((id) => entityIdSet.has(id)),
      treasuryUrl: `${BASE}/?rail=cip1694&stage=expired&inspect=${encodeURIComponent(a.id)}#proposals`,
    };
  }

  const byStakeAddress = {};
  for (const r of cip1694.recipients) {
    const eSet = new Set();
    for (const pid of r.proposalIds) for (const eid of (propById.get(pid)?.entityIds || [])) eSet.add(eid);
    const curatedIds = govCtx?.recipientLabels?.[r.stakeAddress]?.entityIds || [];
    for (const eid of curatedIds) if (entityIdSet.has(eid)) eSet.add(eid);
    byStakeAddress[r.stakeAddress] = {
      role: "recipient",
      label: r.label,
      entityIds: [...eSet],
      enactedAda: r.enactedAda,
      dreptalkUrl: r.dreptalkUrl,
      treasuryUrl: eSet.size === 1
        ? `${BASE}/?inspect=${encodeURIComponent([...eSet][0])}#entities`
        : `${BASE}/?q=${encodeURIComponent(r.stakeAddress)}#proposals`,
    };
  }
  const byProposerSlug = {};
  for (const eid of entityIdSet) byProposerSlug[eid] = eid;
  if (entityIdSet.has("anzens")) byProposerSlug["emurgo"] = "anzens";
  for (const dp of (govCtx?.dreptalkProposers || [])) {
    if (!entityIdSet.has(dp.entityId)) continue;
    byProposerSlug[dp.dreptalkSlug] = dp.entityId;
    for (const addr of (dp.addresses || [])) {
      const k = addr.trim().toLowerCase();
      if (!byStakeAddress[k]) {
        byStakeAddress[k] = {
          role: "proposer",
          label: entities[dp.entityId]?.name || null,
          entityIds: [dp.entityId],
          dreptalkUrl: `https://dreptalk.com/treasury/recipients/${k}/`,
          treasuryUrl: `${BASE}/?inspect=${encodeURIComponent(dp.entityId)}#entities`,
        };
      }
    }
  }

  // Index CIP-108 authors and multi-grant people (>=3 proposals) for author-name lookup
  const byAuthor = {};
  for (const p of directory.people) {
    if (p.source !== "CIP-108 Author" && p.proposalCount < 3) continue;
    const k = normKey(p.name);
    if (!k || byAuthor[k]) continue;
    byAuthor[k] = {
      id: p.id,
      name: p.name,
      username: p.username,
      source: p.source,
      entityIds: p.entityIds,
      proposalCount: p.proposalCount,
      cip1694Ada: p.cip1694Ada,
      catalystAdaAwarded: p.catalystAdaAwarded,
      catalystUsdAwarded: p.catalystUsdAwarded,
      completedCount: p.completedCount,
      cancelledCount: p.cancelledCount,
      activeCount: p.activeCount,
      stalledCount: p.stalledCount,
      completionRatePct: p.completionRatePct,
      treasuryUrl: `${BASE}/?inspect=${encodeURIComponent(p.id)}#people`,
    };
  }

  return {
    schemaVersion: "1.0",
    generatedAt,
    source: `${BASE}/`,
    license: "MIT",
    note: "Compact public embed index for governance platforms (e.g., DRepTalk). Every figure reconciles 1:1 to data/directory.json. Intersect contracts are funded from enacted CIP-1694 withdrawals and must not be added to CIP-1694 totals. Catalyst ADA and USD awards are separated.",
    counts: {
      entities: Object.keys(entities).length,
      actions: Object.keys(byActionId).length,
      stakeAddresses: Object.keys(byStakeAddress).length,
      proposerSlugs: Object.keys(byProposerSlug).length,
      authors: Object.keys(byAuthor).length,
    },
    entities,
    byActionId,
    byStakeAddress,
    byProposerSlug,
    byAuthor,
  };
}

// ---------- Run ----------
let prevTreasury = {};
try { prevTreasury = JSON.parse(await readFile(TREASURY_OUT, "utf8")); } catch {}

const entitiesCfg = JSON.parse(await readFile(ENTITIES_CFG_PATH, "utf8"));
const govCtx = JSON.parse(await readFile(GOV_CONTEXT_PATH, "utf8"));
let cdhArchive = null;
try { cdhArchive = JSON.parse(await readFile(CDH_ARCHIVE_PATH, "utf8")); } catch {}
const startedAt = new Date().toISOString();

const macro = await fetchMacro(prevTreasury.macro).then((r) => { console.log(`ok   macro (epoch ${r.epoch}, treasury ₳${(r.treasuryBalanceAda / 1e9).toFixed(2)}B, ${r.treasuryHistoryAll.length} all-time epochs)`); return r; });
const [cip1694, intersect, catalyst, governance] = await Promise.all([
  fetchCip1694(prevTreasury.cip1694, govCtx, macro.epoch).then((r) => { console.log(`ok   cip1694 (${r.enactedCount} enacted, ${r.active.length} active, ${r.rejectedOrExpiredCount} expired/dropped, ${r.nclPeriods.length} NCL periods, $${r.recipientSummary.observedStablesUsd.toLocaleString()} observed stables on receiving addrs)`); return r; }),
  fetchIntersectContracts().then((r) => { console.log(`ok   intersect (${r.projectCount} vendor contracts, ₳${(r.totalDisbursedAda / 1e6).toFixed(1)}M disbursed, ${r.contractHealth.idle90PlusCount} idle >=90d, ${r.contractHealth.cancelledContractsCount} w/ reclaimed ADA)`); return r; }),
  fetchCatalyst().then((r) => { console.log(`ok   catalyst (${r.proposalCount} proposals across ${r.fundCount} funds, ${r.poaSignoffsIndexed} PoA sign-offs, ${r.cancelledCount} cancelled, ${r.stalledCount} stalled >=6m)`); return r; }),
  fetchDrepConcentration(macro.epoch, prevTreasury.health?.governance).then((r) => { console.log(`ok   governance (${r.registeredDreps} registered DReps, ${r.activeDrepsWithStake} active, 50%=${r.nakamoto50Count}, 67%=${r.supermajority67Count})`); return r; }),
]);

const health = buildTreasuryHealth({ macro, cip1694, intersect, governance });
const { cdh, ...directory } = buildDirectory({ cip1694, intersect, catalyst, cdhArchive, entitiesCfg });
const generatedAt = new Date().toISOString();

const treasuryOut = {
  startedAt,
  generatedAt,
  macro,
  health,
  cip1694,
  intersect,
  catalyst: {
    fundCount: catalyst.fundCount,
    proposalCount: catalyst.proposalCount,
    completedCount: catalyst.completedCount,
    cancelledCount: catalyst.cancelledCount,
    activeCount: catalyst.activeCount,
    stalledCount: catalyst.stalledCount,
    closeoutReportCount: catalyst.closeoutReportCount,
    poaSignoffsIndexed: catalyst.poaSignoffsIndexed,
    challengeSettingsExcluded: catalyst.challengeSettingsExcluded,
    totalBudgetAda: catalyst.totalBudgetAda,
    totalDistributedAda: catalyst.totalDistributedAda,
    totalBudgetUsd: catalyst.totalBudgetUsd,
    totalDistributedUsd: catalyst.totalDistributedUsd,
    funds: catalyst.funds,
    note: catalyst.note,
    source: catalyst.source,
  },
  cdh,
  directoryCounts: directory.counts,
};

const directoryOut = {
  generatedAt,
  ...directory,
};

const lookupOut = buildLookup({ generatedAt, cip1694, directory, entitiesCfg, govCtx });

await Promise.all([
  writeFile(TREASURY_OUT, JSON.stringify(treasuryOut)),
  writeFile(DIRECTORY_OUT, JSON.stringify(directoryOut)),
  writeFile(LOOKUP_OUT, JSON.stringify(lookupOut)),
]);
console.log(`ok   wrote data/treasury.json, data/directory.json & data/lookup.json (${directory.counts.entities} entities, ${directory.counts.people} people, ${directory.counts.proposals} itemized proposals, ${lookupOut.counts.actions} indexed CIP-1694 actions)`);
