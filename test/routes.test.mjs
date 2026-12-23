// The money path of the paid route, against a stand-in facilitator that counts what it is asked to settle, and a
// stand-in Horizon that answers with the shape Horizon really uses (accounts and balances are objects, one entry
// per authorisation state). Offline: nothing leaves this machine, nothing is signed.
import test from "node:test";
import assert from "node:assert/strict";
import { Keypair } from "@stellar/stellar-sdk";
import { decodePaymentRequiredHeader, encodePaymentSignatureHeader } from "@x402/core/http";
import express from "express";
import { HORIZON, LIFETIME_SECONDS, ROUTE, createRoutes, riskFromFlags } from "../src/routes.mjs";

const USDC = {
  "stellar:testnet": "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
  "stellar:pubnet": "CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75",
};

// Circle's testnet USDC issuer: a real asset that exists on testnet, so the run of Step 4 has something to read.
const ISSUER = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
const VALID = { asset: "USDC", issuer: ISSUER };

// What Horizon really sends for an asset. The four flags are the product: they decide the verdict.
function horizonAsset(flags = {}) {
  return {
    asset_code: "USDC",
    asset_issuer: ISSUER,
    accounts: { authorized: 1234, authorized_to_maintain_liabilities: 0, unauthorized: 0 },
    balances: { authorized: "12345.6789012", authorized_to_maintain_liabilities: "0.0000000", unauthorized: "0.0000000" },
    contract_id: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
    flags: { auth_required: false, auth_revocable: false, auth_immutable: false, auth_clawback_enabled: false, ...flags },
  };
}

const FREEZE_ME = horizonAsset({ auth_revocable: true, auth_clawback_enabled: false }); // Circle's testnet USDC
const TAKE_BACK = horizonAsset({ auth_revocable: true, auth_clawback_enabled: true });
const LOCKED_IN = horizonAsset({ auth_revocable: true, auth_clawback_enabled: true, auth_immutable: true });
const SAFE = horizonAsset();

// The real fetch, kept for the seller on 127.0.0.1 and replaced for the two Horizon hosts only.
const realFetch = globalThis.fetch;
const HORIZON_HOSTS = Object.values(HORIZON);
let horizonAnswers = []; // an array of records, one Response, or one Error
globalThis.fetch = (input, init) => {
  const url = String(input);
  if (HORIZON_HOSTS.some((host) => url.startsWith(host))) {
    if (horizonAnswers instanceof Response) return Promise.resolve(horizonAnswers);
    if (horizonAnswers instanceof Error) return Promise.reject(horizonAnswers);
    return Promise.resolve(Response.json({ _embedded: { records: horizonAnswers } }));
  }
  return realFetch(input, init);
};

function standInFacilitator(network) {
  const calls = { verify: 0, settle: 0 };
  const payer = Keypair.random().publicKey();
  return {
    calls,
    async getSupported() {
      return { kinds: [{ x402Version: 2, scheme: "exact", network, extra: { areFeesSponsored: true } }], extensions: [], signers: {} };
    },
    async verify() {
      calls.verify += 1;
      return { isValid: true, payer };
    },
    async settle() {
      calls.settle += 1;
      return { success: true, transaction: "stand-in-transaction", network, payer };
    },
  };
}

async function withSeller(network, run) {
  const payTo = Keypair.random().publicKey();
  const facilitator = standInFacilitator(network);
  const app = express().use(createRoutes({ facilitatorClient: facilitator, network, payTo })); // as server.mjs does
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const url = `http://127.0.0.1:${server.address().port}${ROUTE}`;
  try {
    await run({ url, payTo, facilitator, network });
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

async function challenge(url) {
  const response = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
  assert.equal(response.status, 402);
  return decodePaymentRequiredHeader(response.headers.get("payment-required"));
}

async function pay(url, required, body, contentType = "application/json") {
  const payload = { x402Version: 2, accepted: required.accepts[0], resource: required.resource, payload: { transaction: "AAAA" } };
  return fetch(url, {
    method: "POST",
    headers: { "content-type": contentType, "payment-signature": encodePaymentSignatureHeader(payload) },
    body,
  });
}

test.after(() => {
  globalThis.fetch = realFetch;
});

for (const network of ["stellar:testnet", "stellar:pubnet"]) {
  test(`${network}: the 402 asks for the configured payTo, network, USDC and lifetime`, async () => {
    await withSeller(network, async ({ url, payTo, facilitator }) => {
      const required = await challenge(url);
      assert.equal(required.accepts.length, 1);
      const [offer] = required.accepts;
      assert.equal(offer.scheme, "exact");
      assert.equal(offer.network, network);
      assert.equal(offer.payTo, payTo);
      assert.equal(offer.asset, USDC[network]);
      assert.equal(offer.amount, "100000");
      assert.equal(offer.maxTimeoutSeconds, LIFETIME_SECONDS);
      assert.deepEqual(facilitator.calls, { verify: 0, settle: 0 });
    });
  });
}

test("a valid request is answered with the verdict, and settled once", async () => {
  await withSeller("stellar:testnet", async ({ url, facilitator }) => {
    horizonAnswers = [FREEZE_ME];
    const response = await pay(url, await challenge(url), JSON.stringify(VALID));
    assert.equal(response.status, 200);
    const answer = await response.json();
    assert.deepEqual(answer.requested, VALID);
    assert.equal(answer.found, true);
    assert.equal(answer.risk, "medium");
    assert.equal(answer.score, 25);
    assert.equal(answer.decision, "caution");
    assert.deepEqual(
      answer.checks.map((check) => check.flag),
      ["auth_clawback_enabled", "auth_revocable", "auth_required", "auth_immutable"],
    );
    assert.equal(answer.checks.find((check) => check.flag === "auth_revocable").points, 25);
    assert.equal(answer.checks.find((check) => check.flag === "auth_clawback_enabled").set, false);
    assert.deepEqual(answer.flags, { authRequired: false, authRevocable: true, authImmutable: false, authClawbackEnabled: false });
    assert.equal(answer.holders, 1234);
    assert.equal(answer.totalBalances, "12345.6789012");
    assert.equal(answer.tokenContract, "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA");
    assert.equal(answer.network, "stellar:testnet");
    assert.equal(answer.source, "horizon-testnet");
    assert.ok(answer.reasons.length >= 1);
    assert.ok(answer.reasons.some((reason) => reason.includes("freeze")));
    assert.deepEqual(facilitator.calls, { verify: 1, settle: 1 });
  });
});

test("an asset whose issuer can take it back is high risk", async () => {
  await withSeller("stellar:testnet", async ({ url }) => {
    horizonAnswers = [TAKE_BACK];
    const answer = await (await pay(url, await challenge(url), JSON.stringify(VALID))).json();
    assert.equal(answer.risk, "high");
    assert.equal(answer.score, 75);
    assert.equal(answer.decision, "avoid");
    assert.ok(answer.reasons.some((reason) => reason.includes("take your balance back")));
  });
});

test("an issuer that can no longer change its flags lowers the score", async () => {
  await withSeller("stellar:testnet", async ({ url }) => {
    horizonAnswers = [LOCKED_IN];
    const answer = await (await pay(url, await challenge(url), JSON.stringify(VALID))).json();
    assert.equal(answer.score, 55); // 50 + 25 - 20
    assert.equal(answer.risk, "high");
    assert.ok(answer.reasons.some((reason) => reason.includes("no longer change")));
  });
});

test("an asset with no flag set is low risk", async () => {
  await withSeller("stellar:testnet", async ({ url }) => {
    horizonAnswers = [SAFE];
    const answer = await (await pay(url, await challenge(url), JSON.stringify(VALID))).json();
    assert.equal(answer.risk, "low");
    assert.equal(answer.score, 0);
    assert.equal(answer.decision, "allow");
    assert.deepEqual(answer.flags, { authRequired: false, authRevocable: false, authImmutable: false, authClawbackEnabled: false });
  });
});

test("an asset that is not on this network is a paid answer, not a refusal", async () => {
  await withSeller("stellar:pubnet", async ({ url, facilitator }) => {
    horizonAnswers = [];
    const response = await pay(url, await challenge(url), JSON.stringify(VALID));
    assert.equal(response.status, 200, "the same request must stay valid on mainnet, or X402-06 fails there");
    const answer = await response.json();
    assert.equal(answer.found, false);
    assert.equal(answer.risk, "unknown");
    assert.equal(answer.score, null);
    assert.equal(answer.decision, "unknown");
    assert.deepEqual(answer.checks, []);
    assert.equal(answer.network, "stellar:pubnet");
    assert.equal(answer.source, "horizon");
    assert.deepEqual(facilitator.calls, { verify: 1, settle: 1 });
  });
});

test("a source that fails answers 502 and is not charged", async () => {
  await withSeller("stellar:testnet", async ({ url, facilitator }) => {
    horizonAnswers = new Response("upstream is down", { status: 503 });
    const response = await pay(url, await challenge(url), JSON.stringify(VALID));
    assert.equal(response.status, 502);
    const answer = await response.json();
    assert.match(answer.error, /the asset source did not answer/);
    assert.equal(facilitator.calls.verify, 1);
    assert.equal(facilitator.calls.settle, 0, "the buyer is not charged for an answer they did not get");
  });
});

const refused = [
  ["the reject case (no asset and no issuer)", JSON.stringify({ note: "no issuer here" }), "application/json", 400],
  ["a body without an issuer", JSON.stringify({ asset: "USDC" }), "application/json", 400],
  ["an issuer that is not a Stellar address", JSON.stringify({ asset: "USDC", issuer: "not-an-address" }), "application/json", 400],
  ["an asset code over 12 characters", JSON.stringify({ asset: "A".repeat(13), issuer: ISSUER }), "application/json", 400],
  ["a body that is not JSON", "{not json", "application/json", 400],
  ["a body over 16 KB", JSON.stringify({ asset: "x".repeat(17 * 1024) }), "application/json", 413],
  ["a body that is not sent as JSON", "asset=USDC", "application/x-www-form-urlencoded", 400],
];
for (const [what, body, contentType, status] of refused) {
  test(`${what}: refused with ${status} after the payment is verified, and not settled`, async () => {
    await withSeller("stellar:testnet", async ({ url, facilitator }) => {
      horizonAnswers = [FREEZE_ME];
      const response = await pay(url, await challenge(url), body, contentType);
      assert.equal(response.status, status);
      assert.equal(facilitator.calls.verify, 1, "the payment was verified, so X402-11 has something to watch");
      assert.equal(facilitator.calls.settle, 0, "a refused request is not settled");
    });
  });
}

test("the verdict is a pure function of the four flags", () => {
  const cases = [
    [{}, 0, "low", "allow"],
    [{ auth_clawback_enabled: true }, 50, "high", "avoid"],
    [{ auth_revocable: true }, 25, "medium", "caution"],
    [{ auth_required: true }, 10, "low", "allow"],
    [{ auth_immutable: true }, 0, "low", "allow"], // clamped, never negative
  ];
  for (const [flags, score, risk, decision] of cases) {
    const verdict = riskFromFlags(flags);
    assert.deepEqual(
      { score: verdict.score, risk: verdict.risk, decision: verdict.decision },
      { score, risk, decision },
    );
  }
});

test("the checks list carries every flag, its weight and its severity", () => {
  const verdict = riskFromFlags({ auth_clawback_enabled: true, auth_immutable: true });
  assert.deepEqual(verdict.checks, [
    { flag: "auth_clawback_enabled", set: true, points: 50, severity: "high" },
    { flag: "auth_revocable", set: false, points: 0, severity: "none" },
    { flag: "auth_required", set: false, points: 0, severity: "none" },
    { flag: "auth_immutable", set: true, points: -20, severity: "info" },
  ]);
  assert.equal(verdict.score, 30); // 50 - 20
  assert.equal(verdict.risk, "medium");
  assert.equal(verdict.decision, "caution");
});

test("the weights add up to the score, and only the score is clamped", () => {
  const sum = (flags) => riskFromFlags(flags).checks.reduce((total, check) => total + check.points, 0);
  assert.equal(sum({}), 0);
  assert.equal(sum({ auth_clawback_enabled: true }), 50);
  assert.equal(sum({ auth_clawback_enabled: true, auth_revocable: true, auth_required: true }), 85);
  // An `auth_immutable` flag on its own cannot push the score below the floor: the score is clamped, the weight is
  // reported as it is, so a caller can still see why the band was reached.
  assert.equal(sum({ auth_immutable: true }), -20);
  assert.equal(riskFromFlags({ auth_immutable: true }).score, 0);
});

test("without a payment, the paid route answers 402 and the facilitator is not asked to settle", async () => {
  await withSeller("stellar:testnet", async ({ url, facilitator }) => {
    for (const path of ["", "/", "?x=1"]) {
      const response = await fetch(url + path, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
      assert.equal(response.status, 402, `POST ${ROUTE}${path}`);
    }
    assert.equal(facilitator.calls.settle, 0);
  });
});

test("/health is free", async () => {
  await withSeller("stellar:testnet", async ({ url }) => {
    const response = await fetch(url.replace(ROUTE, "/health"));
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ok: true, network: "stellar:testnet" });
  });
});
