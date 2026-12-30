#!/usr/bin/env node
// One-time auditable archive builder for Intersect / Cardano Development Holdings (CDH)
// 2024 grants, 2024 CDH/Intersect contracts, and 2025 Delivery Assurance sub-contracts.
// Source: Official IntersectMBO/Intersect-knowledge-base GitHub repository (archived pages).
// Zero API keys, zero npm dependencies. Output: data/cdh-archive.json.

import { writeFile } from "node:fs/promises";
import crypto from "node:crypto";

const OUT = new URL("../data/cdh-archive.json", import.meta.url);
const REPO = "IntersectMBO/Intersect-knowledge-base";
const DOCS_BASE = "https://docs.intersectmbo.org/intersect-knowledge-base/";
const ARCHIVE_ROOT = "archive/cardano-budget-archive/intersect-operational-services/";

function stripTags(s) {
  return String(s || "")
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<select[\s\S]*?<\/select>/gi, "")
    .replace(/<[^>]+>/g, "")
    .replace(/&#x26;|&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeStatus(raw) {
  const s = String(raw || "").toLowerCase().trim();
  if (!s) return "Published";
  if (s.includes("complete") || s.includes("6/6")) return "Completed";
  if (s.includes("progress") || s.includes("ongoing") || s.includes("track")) return "In progress";
  if (s.includes("closed")) return "Closed";
  if (s.includes("delay")) return "Delayed";
  if (s.includes("launch")) return "Completed";
  return raw.trim();
}

function parseMoneyCell(rawText, { round = true, contractMonths = null } = {}) {
  const t = String(rawText || "").trim();
  if (!t || t === "-" || t === "—") return { currency: null, amount: null, note: null };
  // Handle "5,000 ADA per translation"
  if (/per translation/i.test(t)) {
    const m = t.match(/([\d,]+(?:\.\d+)?)/);
    if (m) {
      const val = Number(m[1].replace(/,/g, "")) * 6;
      return {
        currency: "ADA",
        amount: round ? Math.round(val) : val,
        note: `Archive states "${t}" across 6/6 translations (estimated 6 × ${m[1]} ADA).`,
      };
    }
  }
  const numMatch = t.match(/([\d,]+(?:\.\d+)?)/);
  if (!numMatch) return { currency: null, amount: null, note: `Unparsed published value: "${t}"` };
  let rawAmount = Number(numMatch[1].replace(/,/g, ""));
  if (!Number.isFinite(rawAmount) || rawAmount <= 0) return { currency: null, amount: null, note: null };

  let currency = null;
  let note = null;
  if (/usd|\$/i.test(t)) currency = "USD";
  else if (/eur|€/i.test(t)) currency = "EUR";
  else if (/gbp|£/i.test(t)) currency = "GBP";
  else if (/ada|₳/i.test(t)) currency = "ADA";

  // Handle recurring monthly subscription figures (e.g., "$1,350 per month" over Jan–Dec 2025)
  if (/per\s*month|\/\s*month\b/i.test(t)) {
    const months = contractMonths || 12;
    const total = Math.round(rawAmount * months);
    return {
      currency,
      amount: total,
      note: `Archive states "${t}" for Jan–Dec 2025 (annualized ${months} × $${rawAmount.toLocaleString("en-US")} = $${total.toLocaleString("en-US")}; excluded from on-chain Treasury totals).`,
    };
  }

  const amount = round ? Math.round(rawAmount) : rawAmount;
  if (/equivalent paid in ada/i.test(t)) {
    note = `Published as "${t}"; recorded in stated USD denomination.`;
  }
  return { currency, amount, note };
}

function parseHtmlTables(md) {
  const tables = [];
  const sections = md.split(/\n(?=#{1,3}\s+)/);
  for (const sec of sections) {
    const hm = sec.match(/^#{1,3}\s+(.+)/);
    const heading = hm ? stripTags(hm[1].replace(/\*\*/g, "")) : "Main";
    let idx = 0;
    for (const tm of sec.matchAll(/<table[^>]*>([\s\S]*?)<\/table>/gi)) {
      const preText = sec.slice(Math.max(0, tm.index - 220), tm.index);
      const thead = tm[1].match(/<thead>([\s\S]*?)<\/thead>/i)?.[1] || "";
      const headers = [...thead.matchAll(/<th[^>]*>([\s\S]*?)<\/th>/gi)].map((m) => stripTags(m[1]));
      const tbody = tm[1].match(/<tbody>([\s\S]*?)<\/tbody>/i)?.[1] || "";
      const rows = [];
      for (const rm of tbody.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
        const cells = [...rm[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => ({
          text: stripTags(m[1]),
          href: m[1].match(/href="([^"]+)"/i)?.[1] || null,
        }));
        if (cells.some((c) => c.text)) rows.push(cells);
      }
      tables.push({ heading, index: idx++, preText, headers, rows });
    }
  }
  return tables;
}

function makeId(prefix, key) {
  const h = crypto.createHash("sha256").update(key).digest("hex").slice(0, 10);
  return `${prefix}:${h}`;
}

function toDocsUrl(repoPath) {
  return DOCS_BASE + repoPath.replace(/\/README\.md$/i, "").replace(/\.md$/i, "");
}

function isSafeHttps(u) {
  return typeof u === "string" && /^https:\/\/[^/\s]+/i.test(u);
}

// Fetch pinned commit SHA from GitHub
const commitResp = await fetch(`https://api.github.com/repos/${REPO}/commits/main`, {
  headers: { "user-agent": "treasury.cardanodefi.io-pipeline" },
});
if (!commitResp.ok) throw new Error(`GitHub commits HTTP ${commitResp.status}`);
const commitSha = (await commitResp.json()).sha;
const RAW = `https://raw.githubusercontent.com/${REPO}/${commitSha}/`;

async function fetchMd(repoPath) {
  const r = await fetch(RAW + repoPath, { headers: { "user-agent": "treasury.cardanodefi.io-pipeline" } });
  if (!r.ok) throw new Error(`Fetch failed (${r.status}): ${repoPath}`);
  return await r.text();
}

const records = [];
const hubLeadByKey = new Map();

// 1. 2024 CDH Grants (Cohorts 1–4, HTML tables + Community Hubs Markdown pipe table)
{
  const p = ARCHIVE_ROOT + "2024-intersect-cdh-and-grant-contracts/2024-cdh-grants/README.md";
  const pageUrl = toDocsUrl(p);
  const md = await fetchMd(p);
  const tables = parseHtmlTables(md);
  for (const tbl of tables) {
    const h0 = (tbl.headers[0] || "").toLowerCase();
    for (let i = 0; i < tbl.rows.length; i++) {
      const cells = tbl.rows[i];
      const texts = cells.map((c) => c.text);
      const hrefs = cells.map((c) => c.href).filter(isSafeHttps);
      let grantee = texts[0] || "";
      let title = "";
      let statusRaw = "";
      let moneyRaw = "";
      let date = "2024";
      let note = null;

      if (h0.includes("drep pioneer")) {
        // DRep Pioneer Elected | Country | Total Contract Value (ADA)
        grantee = texts[0];
        title = `DRep Pioneer Program — ${texts[0]}${texts[1] ? ` (${texts[1]})` : ""}`;
        statusRaw = "Completed";
        moneyRaw = texts[2] || "";
      } else if (h0.includes("geographical location")) {
        // Geographical location | Date of event | Blog | Total Contract Value (ADA)
        grantee = texts[0];
        title = `Local Event & Meet-Up — ${texts[0]}`;
        date = texts[1] || "2024";
        statusRaw = "Completed";
        moneyRaw = texts[3] || "";
      } else if (h0 === "cohort") {
        // Cohort | Nb of workshops | Status | Total
        grantee = texts[0];
        title = `${texts[0]} (${texts[1]} workshops)`;
        statusRaw = texts[2] || "Completed";
        moneyRaw = texts[3] || "";
      } else {
        // Builder/Grantee Name | Status | End Deliverable | Total Contract Value (ADA)
        grantee = texts[0] === "See here" ? "Interim Constitution Translators (6 languages)" : texts[0];
        statusRaw = texts[1] || "";
        title = texts[2] || `${tbl.heading} — ${grantee}`;
        moneyRaw = texts[3] || "";
      }

      if (!grantee) continue;
      const parsed = parseMoneyCell(moneyRaw);
      if (parsed.note) note = parsed.note;
      records.push({
        id: makeId("cdh", `grant2024|${tbl.heading}|${i}|${grantee}|${title}`),
        program: "2024 CDH Grants",
        fundingOrigin: "CDH off-chain (pre-CIP-1694)",
        category: tbl.heading,
        grantee,
        title: title.length > 180 ? title.slice(0, 177) + "…" : title,
        currency: parsed.currency,
        amount: parsed.amount,
        status: normalizeStatus(statusRaw),
        milestonesDone: null,
        milestonesTotal: null,
        date,
        sourceUrl: hrefs[0] || pageUrl,
        archivePageUrl: pageUrl,
        disclaimer: note || "Archived 2024 CDH grant administered by Intersect (pre-CIP-1694 off-chain funding; excluded from on-chain Treasury totals).",
      });
    }
  }

// Parse Cohort 4 Community Hubs Markdown pipe table into a lead lookup map so we enrich
  // the 6 priced 2024 Hub contracts directly instead of emitting 6 duplicate unpriced rows.
  const hubLines = md.split("\n");
  for (let i = 0; i < hubLines.length; i++) {
    if (!/^\|\s*Geographical location\s*\|/i.test(hubLines[i])) continue;
    for (let j = i + 2; j < hubLines.length; j++) {
      const line = hubLines[j].trim();
      if (!line.startsWith("|")) break;
      const parts = line.split("|").slice(1, -1).map((s) => s.trim());
      if (parts.length < 3 || !parts[0] || !parts[1]) continue;
      const [region, lead] = parts;
      const key = /latam/i.test(region) ? "latam"
        : /japan/i.test(region) ? "japan"
        : /sri lanka/i.test(region) ? "srilanka"
        : /africa/i.test(region) ? "africa"
        : /europe/i.test(region) ? "europe"
        : /north america/i.test(region) ? "northamerica"
        : null;
      if (key) {
        // Extract just the human lead portion if prefixed with org name (e.g. "AWEN - Ian McCullough" -> "Ian McCullough")
        const cleanLead = lead.includes(" - ") ? lead.split(" - ").slice(1).join(" - ").trim() : lead;
        hubLeadByKey.set(key, { region, fullLead: lead, cleanLead });
      }
    }
  }
}

// 2. 2024 CDH Contracts & 3. 2024 Intersect Contracts (spending tables only — excludes Intersect income table!)
for (const cfg of [
  {
    path: ARCHIVE_ROOT + "2024-intersect-cdh-and-grant-contracts/2024-cdh-contracts.md",
    program: "2024 CDH Contracts",
    origin: "CDH off-chain (pre-CIP-1694)",
  },
  {
    path: ARCHIVE_ROOT + "2024-intersect-cdh-and-grant-contracts/2024-intersect-contracts.md",
    program: "2024 Intersect Contracts",
    origin: "Intersect off-chain (pre-CIP-1694)",
  },
]) {
  const pageUrl = toDocsUrl(cfg.path);
  const md = await fetchMd(cfg.path);
  const tables = parseHtmlTables(md);
  for (const tbl of tables) {
    // Skip "Contracts with Intersect as receiving party - payment to Intersect (income)"
    if (/receiving party|payment to intersect|income/i.test(tbl.preText)) continue;
    for (let i = 0; i < tbl.rows.length; i++) {
      const texts = tbl.rows[i].map((c) => c.text);
      const [supplier, project, area, fiatCell, adaCell, statusRaw] = texts;
      if (!supplier && !project) continue;
      const fiat = parseMoneyCell(fiatCell);
      const ada = parseMoneyCell(adaCell);
      const chosen = ada.amount ? { ...ada, currency: "ADA" } : fiat;
      const isInternal = /^CDH-Intersect$/i.test(supplier || "");
      const isOperational = /operational|resource/i.test(area || "") || isInternal;
      // Fold Cohort 4 Community Hub lead attribution onto the matching priced 2024 Hub contract (1-to-1)
      let grantee = supplier || "Unspecified supplier";
      let hubMatch = null;
      if (/community hubs\s*-\s*empower/i.test(project || "")) {
        const sLow = (supplier || "").toLowerCase();
        const hubKey = sLow.includes("latam") ? "latam"
          : sLow.includes("japan") ? "japan"
          : sLow.includes("ceylon") ? "srilanka"
          : sLow.includes("wada") ? "africa"
          : sLow.includes("clay nation") ? "europe"
          : sLow.includes("awen") ? "northamerica"
          : null;
        hubMatch = hubKey ? hubLeadByKey.get(hubKey) : null;
        if (hubMatch) grantee = `${supplier} (${hubMatch.cleanLead})`;
      }
      const disclaimer = isInternal
        ? "Internal CDH → Intersect administration funding agreement; may overlap with spending itemized in 2024 Intersect Contracts (excluded from on-chain Treasury totals)."
        : hubMatch
          ? "Archived 2024 signed Community Hub contract from Intersect's Knowledge Base, enriched with lead attribution from Intersect's Cohort 4 Community Hubs table (off-chain, pre-CIP-1694; excluded from on-chain Treasury totals)."
          : (chosen.note
            || (isOperational
              ? "Archived 2024 operational/staffing vendor contract from Intersect's Knowledge Base (off-chain, pre-CIP-1694; excluded from on-chain Treasury totals)."
              : "Archived 2024 signed contract from Intersect's Knowledge Base (off-chain, pre-CIP-1694; excluded from on-chain Treasury totals)."));
      records.push({
        id: makeId("cdh", `${cfg.program}|${i}|${supplier}|${project}|${chosen.currency}|${chosen.amount}`),
        program: cfg.program,
        fundingOrigin: cfg.origin,
        category: area || cfg.program,
        operational: isOperational,
        internalTransfer: isInternal,
        grantee,
        title: project ? `${supplier} — ${project}` : supplier,
        currency: chosen.currency,
        amount: chosen.amount,
        status: normalizeStatus(statusRaw),
        milestonesDone: null,
        milestonesTotal: null,
        date: "2024",
        sourceUrl: pageUrl,
        archivePageUrl: pageUrl,
        disclaimer,
      });
    }
  }
}

// 4. 2025 Intersect Delivery Assurance Sub-Contracts (committee sub-contracts funded via CDH or 2025 Intersect umbrella budget)
{
  const treeRes = await fetch(`https://api.github.com/repos/${REPO}/git/trees/${commitSha}?recursive=1`, {
    headers: { "user-agent": "treasury.cardanodefi.io-pipeline" },
  });
  const tree = (await treeRes.json()).tree || [];
  const daRoot = ARCHIVE_ROOT + "2025-delivery-assurance-contract-updates/";
  const daFiles = tree
    .filter((x) => x.type === "blob" && x.path.startsWith(daRoot) && x.path.endsWith(".md")
      && !x.path.endsWith("/README.md") && !x.path.endsWith("delivery-assurance-quarterly-reports.md"))
    .map((x) => x.path);

  for (const filePath of daFiles) {
    const pageUrl = toDocsUrl(filePath);
    const md = await fetchMd(filePath);
    const rel = filePath.slice(daRoot.length);
    const committee = rel.includes("/") ? rel.split("/")[0].replace(/-/g, " ") : rel.replace(/\.md$/, "").replace(/-/g, " ");
    const tables = parseHtmlTables(md);
    if (!tables.length) continue;

    // Case A: multi-contract overview table (e.g. civics-committee.md)
    const firstHeaders = tables[0].headers.map((h) => h.toLowerCase());
    if (firstHeaders[0] === "supplier" && firstHeaders.some((h) => h.includes("contract amount"))) {
      for (let i = 0; i < tables[0].rows.length; i++) {
        const texts = tables[0].rows[i].map((c) => c.text);
        const [supplier, contractName, dateRaw, desc, statusRaw, amtRaw] = texts;
        if (!supplier) continue;
        const declined = /chose not to receive/i.test(desc || "");
        const parsed = parseMoneyCell(amtRaw);
        records.push({
          id: makeId("cdh", `da2025|${rel}|${i}|${supplier}|${contractName}`),
          program: "2025 Intersect Sub-Contracts",
          fundingOrigin: "Intersect 2025 / CDH (sub-contract)",
          category: committee,
          grantee: supplier,
          title: `${supplier} — ${contractName}`,
          currency: declined ? parsed.currency : parsed.currency,
          amount: declined ? 0 : parsed.amount,
          status: declined ? "Declined payment" : normalizeStatus(statusRaw),
          milestonesDone: null,
          milestonesTotal: null,
          date: dateRaw || "2025",
          sourceUrl: pageUrl,
          archivePageUrl: pageUrl,
          disclaimer: declined
            ? "Archive explicitly notes: grantee chose not to receive the payment ($0 disbursed)."
            : (parsed.note || "2025 Intersect committee sub-contract (funded via CDH or Intersect's 2025 umbrella budget; excluded from on-chain Treasury totals to avoid double-counting)."),
        });
      }
      continue;
    }

    // Case B: single-contract milestone detail page (Supplier: X, Contract Name: Y, Milestone Amount table)
    const supplier = md.match(/^\*\s*Supplier:\s*(.+)$/im)?.[1]?.trim()
      || md.match(/^#\s+(.+)$/m)?.[1]?.trim()
      || rel;
    const contractName = md.match(/^\*\s*Contract Name:\s*(.+)$/im)?.[1]?.trim()
      || md.match(/^#\s+(.+)$/m)?.[1]?.trim()
      || supplier;
    const contractDate = md.match(/^\*\s*Contract Date:\s*(.+)$/im)?.[1]?.trim() || "2025";

    const msTable = tables.find((t) => t.headers.some((h) => /milestone amount|amount/i.test(h)));
    if (!msTable || !msTable.rows.length) continue;

    const amtIdx = msTable.headers.findIndex((h) => /milestone amount|amount/i.test(h));
    const stIdx = msTable.headers.findIndex((h) => /status/i.test(h));
    let totalByCur = {};
    let msTotal = 0, msDone = 0, msInProgress = 0;
    let extraNote = null;
    const isFullYear2025 = /jan(?:uary)?\s*2025.*dec(?:ember)?\s*2025/i.test(contractDate);

    for (const row of msTable.rows) {
      const firstCell = (row[0]?.text || "").toLowerCase();
      if (/^total\b/.test(firstCell)) continue;
      msTotal++;
      const rowSt = stIdx >= 0 ? (row[stIdx]?.text || "") : "";
      if (/complete/i.test(rowSt)) msDone++;
      else if (/track|progress|ongoing|delay/i.test(rowSt)) msInProgress++;
      if (amtIdx >= 0) {
        // Keep exact float per milestone, then round once after summing (avoids 1,666.67 × 3 -> 5,001 rounding drift)
        const parsed = parseMoneyCell(row[amtIdx]?.text || "", {
          round: false,
          contractMonths: isFullYear2025 ? 12 : null,
        });
        if (parsed.currency && parsed.amount) {
          totalByCur[parsed.currency] = (totalByCur[parsed.currency] || 0) + parsed.amount;
        }
        if (parsed.note) extraNote = parsed.note;
      }
    }

    const currencies = Object.keys(totalByCur);
    const currency = currencies.length === 1 ? currencies[0] : (currencies[0] || null);
    const amount = currency ? Math.round(totalByCur[currency]) : null;
    if (currencies.length > 1) {
      extraNote = `Mixed milestone currencies in archive (${currencies.map((c) => `${c} ${Math.round(totalByCur[c])}`).join(", ")}); showing ${currency} portion.`;
    }
    if (/japan community hub interim contract/i.test(contractName) && currency === "ADA" && amount === 11) {
      extraNote = "Upstream Intersect archive table literally lists 6 + 2 + 2 + 1 = 11 ADA (likely an upstream unit typo compared to other ~15K–23K ADA hub interim contracts; displayed verbatim and excluded from on-chain totals).";
    }
    const status = msTotal > 0 && msDone === msTotal ? "Completed" : ((msDone > 0 || msInProgress > 0) ? "In progress" : "Published");

    records.push({
      id: makeId("cdh", `da2025|${rel}|${supplier}|${contractName}`),
      program: "2025 Intersect Sub-Contracts",
      fundingOrigin: "Intersect 2025 / CDH (sub-contract)",
      category: committee,
      grantee: supplier,
      title: contractName,
      currency,
      amount,
      status,
      milestonesDone: msDone,
      milestonesTotal: msTotal,
      date: contractDate,
      sourceUrl: pageUrl,
      archivePageUrl: pageUrl,
      disclaimer: extraNote
        || "2025 Intersect Delivery Assurance sub-contract (funded via CDH or Intersect's 2025 umbrella budget; excluded from on-chain Treasury totals to avoid double-counting).",
    });
  }
}

// Compute summary strictly separated by currency (zero currency blending!)
const totalsByCurrency = { ADA: 0, USD: 0, EUR: 0, GBP: 0 };
const byProgram = {};
let unpricedCount = 0;
for (const r of records) {
  if (r.currency && typeof r.amount === "number" && Object.hasOwn(totalsByCurrency, r.currency)) {
    totalsByCurrency[r.currency] += r.amount;
  } else if (r.amount == null) {
    unpricedCount++;
  }
  const p = byProgram[r.program] || { count: 0, ADA: 0, USD: 0, EUR: 0, GBP: 0, unpriced: 0 };
  p.count++;
  if (r.currency && typeof r.amount === "number" && Object.hasOwn(p, r.currency)) p[r.currency] += r.amount;
  else if (r.amount == null) p.unpriced++;
  byProgram[r.program] = p;
}

const out = {
  generatedAt: new Date().toISOString(),
  sourceRepo: `https://github.com/${REPO}`,
  sourceCommitSha: commitSha,
  sourceUrl: `${DOCS_BASE}archive/cardano-budget-archive/intersect-operational-services`,
  disclaimer: "Archived off-chain records published by Intersect MBO. 2024 CDH grants & contracts were financed by Cardano Development Holdings / Intersect prior to CIP-1694 on-chain treasury withdrawals. 2025 Delivery Assurance sub-contracts were paid from CDH or Intersect's enacted 2025 umbrella budgets. All CDH/Intersect off-chain figures are kept strictly separate from on-chain Cardano Treasury totals to prevent double-counting, and currencies (ADA, USD, EUR, GBP) are never blended.",
  summary: {
    totalRecords: records.length,
    unpricedCount,
    totalsByCurrency,
    byProgram,
  },
  records,
};

await writeFile(OUT, JSON.stringify(out, null, 2));
console.log(`ok   wrote data/cdh-archive.json (${records.length} records, ${unpricedCount} without published amount, commit ${commitSha.slice(0, 7)})`);
console.log("By program:", JSON.stringify(byProgram, null, 2));
console.log("Totals by currency:", totalsByCurrency);
