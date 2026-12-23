// Stellar Asset Risk Check: one free route (/health) and one paid route (POST /paid), at $0.01 a call.
// A buyer sends an asset code and the issuer's account; the answer says what that issuer is allowed to do to
// the buyer's balance: freeze it, take it back, or neither. The flags are read from Horizon, which is public.
// The answer ends in one `decision` a caller can act on (allow, caution, avoid) next to the `checks` it rests on.
//
// The route answers 400 to a body without a valid `asset` and `issuer`. The payment middleware has verified the
// payment by then, and it does not settle it because the answer is 400 or above: that is the request
// wasit.config.json declares invalid (its `reject` case), which Wasit's check X402-11 sends to prove that a
// refused request is not charged. A failure of the source answers 502 for the same reason: the buyer is not
// charged for an answer they did not get.
// Note: @x402/express settles every answer below 400, redirects included. Refuse with 4xx or 5xx only.
import express from "express";
import { StrKey } from "@stellar/stellar-sdk";
import { paymentMiddlewareFromConfig } from "@x402/express";
import { ExactStellarScheme } from "@x402/stellar/exact/server";

export const PRICE = "$0.01"; // keep it low: on mainnet the run pays it with your own funds
export const LIFETIME_SECONDS = 60; // how long a signed payment stays valid (maxTimeoutSeconds); X402-11 needs 30 to 300
export const ROUTE = "/paid";

/** Horizon, one host per network. Public and read-only: no key, no chain write. */
export const HORIZON = {
  "stellar:testnet": "https://horizon-testnet.stellar.org",
  "stellar:pubnet": "https://horizon.stellar.org",
};

const SOURCE = { "stellar:testnet": "horizon-testnet", "stellar:pubnet": "horizon" };
const TIMEOUT_MS = 8000;
const ATTEMPTS = 2; // one retry: a flaky read is not the buyer's problem, and a 5xx answers instead of a 200
const MAX_CODE = 12;
const ASSET_CODE = /^[A-Za-z0-9]+$/;

/**
 * The request this service sells. Returns `{ code, issuer }`, or `{ error }` with the message a 400 carries.
 */
export function readRequest(body) {
  const asset = body?.asset;
  if (typeof asset !== "string" || asset.trim() === "") {
    return { error: `asset is required (the issuer's asset code, 1 to ${MAX_CODE} characters)` };
  }
  const code = asset.trim();
  if (code.length > MAX_CODE || !ASSET_CODE.test(code)) {
    return { error: `asset must be 1 to ${MAX_CODE} alphanumeric characters` };
  }
  const issuer = body?.issuer;
  if (typeof issuer !== "string" || issuer.trim() === "") {
    return { error: "issuer is required (the issuing account, G...)" };
  }
  const account = issuer.trim();
  if (!StrKey.isValidEd25519PublicKey(account)) {
    return { error: "issuer must be a Stellar account address (G...)" };
  }
  return { code, issuer: account };
}

/** A number from Horizon, or null when it is absent. Reads as a number even when Horizon sends it as a string. */
function count(value) {
  if (value === undefined || value === null || value === "") return null;
  return Number.isFinite(Number(value)) ? Number(value) : null;
}

/**
 * The four flags Horizon reports, each with the weight it carries in the score, the severity the answer labels it
 * with, and the sentence it adds to `reasons`. One table, so the score, the reasons and the `checks` list can never
 * drift apart. A set `auth_immutable` is the only entry that lowers the score: the issuer can no longer tighten
 * its hold on a buyer's balance, so it reads as `info` rather than as a risk.
 */
const CHECKED_FLAGS = [
  { flag: "auth_clawback_enabled", points: 50, severity: "high", reason: "the issuer can take your balance back without your consent" },
  { flag: "auth_revocable", points: 25, severity: "medium", reason: "the issuer can freeze your balance" },
  { flag: "auth_required", points: 10, severity: "low", reason: "the issuer must approve you before you can hold it" },
  { flag: "auth_immutable", points: -20, severity: "info", reason: "the issuer can no longer change these flags" },
];

/** One word a caller can branch on. `risk` says how bad it is; `decision` says what to do about it. */
const DECISION_FOR_RISK = { high: "avoid", medium: "caution", low: "allow" };

/**
 * The verdict, from the four flags Horizon reports on an asset. Deterministic: the same flags always give the
 * same score, risk, decision, reasons and checks, so the answer can be checked by hand and re-run in a test.
 * `reasons` is the finding in prose; `checks` is the same finding one flag at a time, with the weight it carried,
 * so a caller can branch on a single flag without reading prose, and can add the weights up to see the arithmetic
 * behind the score. The score is clamped to 0..100 after the weights are added.
 */
export function riskFromFlags(flags = {}) {
  let score = 0;
  const reasons = [];
  const checks = [];
  for (const { flag, points, severity, reason } of CHECKED_FLAGS) {
    const set = flags[flag] === true;
    checks.push({ flag, set, points: set ? points : 0, severity: set ? severity : "none" });
    if (set) {
      score += points;
      reasons.push(reason);
    }
  }
  score = Math.max(0, Math.min(100, score));
  if (reasons.length === 0) reasons.push("this asset sets no freeze, clawback or approval flag");

  const risk = score >= 50 ? "high" : score >= 25 ? "medium" : "low";
  return { risk, score, reasons, decision: DECISION_FOR_RISK[risk], checks };
}

/**
 * The answer for one lookup. `record` is the asset Horizon returned, or null when it returned none: an asset
 * that is not on this network is still a valid answer, and it keeps the same request valid on both networks.
 */
export function answerFor({ code, issuer, record, network, now }) {
  const asked = { asset: code, issuer };
  const base = { requested: asked, network, source: SOURCE[network] ?? "horizon", checkedAt: now };

  if (record === null) {
    return {
      ...base,
      found: false,
      risk: "unknown",
      score: null,
      decision: "unknown",
      checks: [],
      flags: null,
      holders: null,
      totalBalances: null,
      tokenContract: null,
      reasons: [`no asset with this code and issuer is on ${network}`],
    };
  }

  const flags = record.flags ?? {};
  const { risk, score, reasons, decision, checks } = riskFromFlags(flags);
  return {
    ...base,
    found: true,
    risk,
    score,
    decision,
    checks,
    flags: {
      authRequired: flags.auth_required === true,
      authRevocable: flags.auth_revocable === true,
      authImmutable: flags.auth_immutable === true,
      authClawbackEnabled: flags.auth_clawback_enabled === true,
    },
    // Horizon reports both of these as objects, one entry per authorisation state; `authorized` is the one
    // that answers "how many accounts hold it" and "how much of it is held".
    holders: count(record.accounts?.authorized),
    totalBalances: record.balances?.authorized ?? null,
    tokenContract: record.contract_id ?? null,
    reasons,
  };
}

/** One read of Horizon, retried once. Returns the asset record, or null when Horizon has no such asset. */
async function findAsset(horizon, code, issuer) {
  const url = `${horizon}/assets?asset_code=${encodeURIComponent(code)}&asset_issuer=${encodeURIComponent(issuer)}&limit=1`;
  let lastError;
  for (let attempt = 0; attempt < ATTEMPTS; attempt += 1) {
    try {
      const response = await fetch(url, {
        signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: { accept: "application/json" },
      });
      if (!response.ok) throw new Error(`Horizon answered ${response.status}`);
      const body = await response.json();
      const records = body?._embedded?.records ?? [];
      return records.length === 0 ? null : records[0];
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
}

export function createRoutes({ facilitatorClient, network, payTo }) {
  const router = express.Router();
  const horizon = HORIZON[network] ?? HORIZON["stellar:testnet"];

  // Free: Wasit waits for this address before a run (service.ready in wasit.config.json).
  router.get("/health", (_req, res) => res.json({ ok: true, network }));

  router.use(
    paymentMiddlewareFromConfig(
      {
        [`POST ${ROUTE}`]: {
          accepts: { scheme: "exact", price: PRICE, network, payTo, maxTimeoutSeconds: LIFETIME_SECONDS },
        },
      },
      facilitatorClient,
      [{ network, server: new ExactStellarScheme() }],
    ),
  );

  // Paid. What this service sells: one verdict on one asset. A request it must refuse gets a 400.
  router.post(ROUTE, express.json({ limit: "16kb" }), async (req, res) => {
    const asked = readRequest(req.body);
    if (asked.error !== undefined) {
      return res.status(400).json({ error: asked.error });
    }

    try {
      const record = await findAsset(horizon, asked.code, asked.issuer);
      return res.json(
        answerFor({
          code: asked.code,
          issuer: asked.issuer,
          record,
          network,
          now: new Date().toISOString(),
        }),
      );
    } catch (error) {
      const reason = String(error?.message ?? error).slice(0, 120);
      return res.status(502).json({ error: `the asset source did not answer (${reason})` });
    }
  });

  // A body that is not JSON, or too large, gets a short JSON error (no stack trace). An error answer is never settled.
  router.use((error, _req, res, _next) => {
    const status = Number.isInteger(error?.status) && error.status >= 400 && error.status < 500 ? error.status : 500;
    res.status(status).json({ error: status === 500 ? "internal error" : "bad request" });
  });

  return router;
}
