#!/usr/bin/env node
// One-time static archive generator for permanently closed Project Catalyst Funds 2–8
// from official projectcatalyst.io pages. Output: data/catalyst-f2-f8-archive.json.

import { writeFile } from "node:fs/promises";

const OUT = new URL("../data/catalyst-f2-f8-archive.json", import.meta.url);
const FUNDS = [2, 3, 4, 5, 6, 7, 8];

async function fetchNextData(url, tries = 3) {
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(url, {
        signal: AbortSignal.timeout(15000),
        headers: { "user-agent": "treasury.cardanodefi.io-archive" },
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const html = await r.text();
      const m = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
      if (!m) return null;
      return JSON.parse(m[1])?.props?.pageProps?.data || null;
    } catch (e) {
      if (i >= tries) return null;
      await new Promise((res) => setTimeout(res, 800 * i));
    }
  }
}

function parseMoney(obj) {
  if (!obj || obj.amount == null) return { amount: 0, currency: "USD" };
  const exp = Number(obj.exp ?? 2);
  const amount = Math.round(Number(obj.amount) / (10 ** exp));
  const currency = String(obj.code || "USD").toUpperCase().includes("ADA") ? "ADA" : "USD";
  return { amount, currency };
}

const fundSummaries = [];
const rawProjects = [];
const seenIds = new Set();

for (const fNum of FUNDS) {
  const fData = await fetchNextData(`https://projectcatalyst.io/funds/${fNum}`);
  const challenges = fData?.fund?.challenges || [];
  let fundCount = 0;
  const launchDate = challenges[0]?.fund?.launchDate ? String(challenges[0].fund.launchDate).slice(0, 10) : null;

  for (const ch of challenges) {
    if (!ch.slug || /challenge setting/i.test(ch.name || "")) continue;
    const chData = await fetchNextData(`https://projectcatalyst.io/funds/${fNum}/${ch.slug}`);
    const projs = chData?.challenge?.projects || [];
    for (const p of projs) {
      const pid = String(p._fundingId || p._id || "").trim();
      if (!pid || seenIds.has(pid)) continue;
      seenIds.add(pid);
      fundCount++;
      const req = parseMoney(p.funding?.requested);
      const dist = parseMoney(p.funding?.distributedToDate);
      rawProjects.push({
        projectId: Number(pid) || pid,
        fundNum: fNum,
        fund: `Fund ${fNum}`,
        fundSlug: `f${fNum}`,
        challenge: ch.name || null,
        challengeSlug: ch.slug,
        title: String(p.projectName || "").trim(),
        projectSlug: p.projectSlug,
        currency: req.currency,
        budget: req.amount,
        distributed: dist.amount,
        status: p.projectStatus || "Completed",
        completed: p.projectStatus === "Completed",
        date: launchDate,
        url: `https://projectcatalyst.io/funds/${fNum}/${ch.slug}/${p.projectSlug}`,
        country: p.country || null,
        submitters: Array.isArray(p.submitters) ? p.submitters : null,
      });
    }
  }
  fundSummaries.push({ fundNum: fNum, title: `Fund ${fNum}`, slug: `f${fNum}`, date: launchDate, challenges: challenges.length, proposals: fundCount });
  console.log(`ok   Fund ${fNum}: ${challenges.length} challenges, ${fundCount} funded proposals`);
}

// Enrich submitters & close-out report URLs from individual proposal pages where not already present
const needMeta = rawProjects.filter((p) => !Array.isArray(p.submitters));
console.log(`info enriching submitters & close-out reports for ${needMeta.length} Funds 2–8 proposals...`);
let idx = 0, done = 0;
const workers = Array.from({ length: 14 }, async () => {
  while (idx < needMeta.length) {
    const p = needMeta[idx++];
    const d = await fetchNextData(p.url, 2);
    const proj = d?.project;
    if (proj) {
      p.submitters = (proj.submitters || []).map((s) => ({
        id: String(s._id || s.username || s.name || "").trim(),
        name: String(s.name || s.username || "").trim(),
        username: String(s.username || "").trim().toLowerCase() || null,
      })).filter((s) => s.id && s.name);
      p.reportUrl = proj.completed?.reportUrl || null;
      p.videoUrl = proj.completed?.videoUrl || null;
      p.website = proj.website || null;
    } else {
      p.submitters = [];
      p.reportUrl = null;
    }
    done++;
    if (done % 200 === 0) console.log(`info F2-F8 enriched ${done}/${needMeta.length}`);
  }
});
await Promise.all(workers);

const items = rawProjects.map(({ challengeSlug, projectSlug, ...rest }) => ({
  id: `cat:${rest.projectId}`,
  ...rest,
  milestonesTotal: 0,
  milestonesUrl: rest.url,
}));

await writeFile(OUT, JSON.stringify({
  generatedAt: new Date().toISOString(),
  note: "Static archive of permanently closed Project Catalyst Funds 2–8 from official projectcatalyst.io.",
  source: "https://projectcatalyst.io/funds",
  fundSummaries,
  count: items.length,
  items,
}));

console.log(`ok   wrote data/catalyst-f2-f8-archive.json (${items.length} proposals across Funds 2–8)`);
