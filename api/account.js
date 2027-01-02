/**
 * Stateless, read-only Cardano stake & DRep delegation checker for treasury.cardanodefi.io.
 * Accepts a mainnet stake address (stake1...) or Shelley payment address (addr1...),
 * resolves live delegation and reward status via public Koios API, and classifies
 * whether staking reward withdrawals are currently blocked under Conway governance rules.
 */

const STAKE_RE = /^stake1[a-z0-9]{50,62}$/;
const ADDR_RE = /^addr1[a-z0-9]{50,118}$/;
const KOIOS = "https://api.koios.rest/api/v1";
const TIMEOUT_MS = 10000;

async function koiosPost(path, body) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${KOIOS}${path}`, {
      method: "POST",
      signal: ctrl.signal,
      headers: {
        "content-type": "application/json",
        accept: "application/json",
        "user-agent": "treasury.cardanodefi.io-account-check",
      },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`Koios HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

function classifyAccount(account, drepInfo) {
  if (!account || account.status !== "registered") {
    return {
      rewardsBlocked: false,
      rewardStatus: "stake_unregistered",
      drepStatus: null,
      drepActive: null,
      drepExpiresEpoch: null,
    };
  }

  const drep = account.delegated_drep || null;
  if (!drep) {
    return {
      rewardsBlocked: true,
      rewardStatus: "no_drep_delegated",
      drepStatus: null,
      drepActive: null,
      drepExpiresEpoch: null,
    };
  }
  if (drep === "drep_always_abstain") {
    return {
      rewardsBlocked: false,
      rewardStatus: "always_abstain",
      drepStatus: "Abstain",
      drepActive: true,
      drepExpiresEpoch: null,
    };
  }
  if (drep === "drep_always_no_confidence") {
    return {
      rewardsBlocked: false,
      rewardStatus: "always_no_confidence",
      drepStatus: "No Confidence",
      drepActive: true,
      drepExpiresEpoch: null,
    };
  }

  const isRegistered = drepInfo?.drep_status === "registered";
  const isActive = Boolean(isRegistered && drepInfo?.active);
  const expiresEpoch = drepInfo?.expires_epoch_no != null ? Number(drepInfo.expires_epoch_no) : null;

  if (!isRegistered) {
    return {
      rewardsBlocked: true,
      rewardStatus: "retired_drep",
      drepStatus: "Retired",
      drepActive: false,
      drepExpiresEpoch: expiresEpoch,
    };
  }
  if (!isActive) {
    return {
      rewardsBlocked: false,
      rewardStatus: "inactive_drep",
      drepStatus: "Inactive",
      drepActive: false,
      drepExpiresEpoch: expiresEpoch,
    };
  }
  return {
    rewardsBlocked: false,
    rewardStatus: "active_drep",
    drepStatus: "Active",
    drepActive: true,
    drepExpiresEpoch: expiresEpoch,
  };
}

function validateAddress(raw) {
  const clean = String(raw || "").trim();
  if (!clean || clean.length > 120) {
    return { ok: false, error: "Enter a Cardano mainnet stake1... or addr1... address." };
  }
  if (STAKE_RE.test(clean)) return { ok: true, kind: "stake", address: clean };
  if (ADDR_RE.test(clean)) return { ok: true, kind: "payment", address: clean };
  return { ok: false, error: "Invalid Cardano mainnet address format. Expected stake1... or addr1...." };
}

async function lookupAddress(rawAddress) {
  const parsed = validateAddress(rawAddress);
  if (!parsed.ok) return { statusCode: 400, body: { ok: false, error: parsed.error } };

  let stakeAddress = parsed.kind === "stake" ? parsed.address : null;
  if (parsed.kind === "payment") {
    const addrRows = await koiosPost("/address_info", { _addresses: [parsed.address] });
    const row = Array.isArray(addrRows) ? addrRows[0] : null;
    stakeAddress = row?.stake_address || null;
    if (!stakeAddress) {
      return {
        statusCode: 200,
        body: {
          ok: true,
          inputAddress: parsed.address,
          inputKind: "payment",
          hasStakeKey: false,
          stakeAddress: null,
          stakeStatus: null,
          delegatedPool: null,
          delegatedDrep: null,
          rewardsAvailableAda: 0,
          totalBalanceAda: row?.balance != null ? Number((Number(row.balance) / 1e6).toFixed(6)) : 0,
          rewardsBlocked: false,
          rewardStatus: "enterprise_address",
          drepStatus: null,
          drepActive: null,
          drepExpiresEpoch: null,
          observedAt: new Date().toISOString(),
          source: "Koios (/address_info)",
        },
      };
    }
  }

  const accRows = await koiosPost("/account_info", { _stake_addresses: [stakeAddress] });
  const account = Array.isArray(accRows) ? accRows[0] : null;
  const delegatedDrep = account?.delegated_drep || null;

  let drepInfo = null;
  if (delegatedDrep && delegatedDrep.startsWith("drep1")) {
    const drepRows = await koiosPost("/drep_info", { _drep_ids: [delegatedDrep] });
    drepInfo = Array.isArray(drepRows) ? drepRows[0] : null;
  }

  const classification = classifyAccount(account, drepInfo);
  const toAda = (v) => (v != null && Number.isFinite(Number(v)) ? Number((Number(v) / 1e6).toFixed(6)) : 0);

  return {
    statusCode: 200,
    body: {
      ok: true,
      inputAddress: parsed.address,
      inputKind: parsed.kind,
      hasStakeKey: true,
      stakeAddress,
      stakeStatus: account?.status || "not registered",
      delegatedPool: account?.delegated_pool || null,
      delegatedDrep,
      rewardsAvailableAda: toAda(account?.rewards_available),
      totalBalanceAda: toAda(account?.total_balance),
      ...classification,
      observedAt: new Date().toISOString(),
      source: "Koios (/account_info, /drep_info)",
    },
  };
}

async function handler(req, res) {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "GET") return res.status(405).json({ ok: false, error: "Method not allowed." });

  try {
    const address = req.query?.address ?? new URL(req.url, "http://localhost").searchParams.get("address");
    const result = await lookupAddress(address);
    return res.status(result.statusCode).json(result.body);
  } catch (err) {
    return res.status(502).json({
      ok: false,
      error: "Unable to query Koios right now. Please try again shortly.",
    });
  }
}

module.exports = handler;
module.exports.validateAddress = validateAddress;
module.exports.classifyAccount = classifyAccount;
module.exports.lookupAddress = lookupAddress;
