import test from "node:test";
import assert from "node:assert/strict";
import { Keypair } from "@stellar/stellar-sdk";
import {
  OZ_FACILITATOR,
  PLACEHOLDER_PAY_TO,
  PUBLIC_TESTNET_FACILITATOR,
  SettingsError,
  chooseFacilitator,
  payToFor,
  readListen,
  readNetwork,
} from "../src/settings.mjs";

const someone = Keypair.random().publicKey();
const other = Keypair.random().publicKey();

test("the network is testnet unless X402_NETWORK says pubnet", () => {
  assert.equal(readNetwork({}), "stellar:testnet");
  assert.equal(readNetwork({ X402_NETWORK: "" }), "stellar:testnet");
  assert.equal(readNetwork({ X402_NETWORK: " stellar:pubnet " }), "stellar:pubnet");
  for (const bad of ["mainnet", "stellar:mainnet", "eip155:8453", "STELLAR:PUBNET"]) {
    assert.throws(() => readNetwork({ X402_NETWORK: bad }), SettingsError);
  }
});

test("with a key, the OpenZeppelin facilitator of that network is used", () => {
  const t = chooseFacilitator("stellar:testnet", " k ");
  assert.equal(t.url, OZ_FACILITATOR["stellar:testnet"]);
  assert.equal(t.apiKey, "k");
  const m = chooseFacilitator("stellar:pubnet", "k");
  assert.equal(m.url, "https://channels.openzeppelin.com/x402");
});

test("without a key: the public facilitator on testnet, a refusal on mainnet", () => {
  const t = chooseFacilitator("stellar:testnet", undefined);
  assert.equal(t.url, PUBLIC_TESTNET_FACILITATOR);
  assert.equal(t.apiKey, undefined);
  assert.throws(() => chooseFacilitator("stellar:pubnet", ""), /OZ_API_KEY/);
  assert.throws(() => chooseFacilitator("stellar:pubnet", "   "), SettingsError);
});

test("payTo comes from the one environment on the network", () => {
  const config = {
    environments: {
      testnet: { network: "stellar:testnet", pinned: { payTo: someone } },
      mainnet: { network: "stellar:pubnet", pinned: { payTo: other } },
    },
  };
  assert.deepEqual(payToFor(config, "stellar:testnet"), { environment: "testnet", payTo: someone });
  assert.deepEqual(payToFor(config, "stellar:pubnet"), { environment: "mainnet", payTo: other });
});

test("an environment without network counts as testnet, as in Wasit", () => {
  const config = { environments: { local: { pinned: { payTo: someone } } } };
  assert.equal(payToFor(config, "stellar:testnet").payTo, someone);
  assert.throws(() => payToFor(config, "stellar:pubnet"), /no environment on stellar:pubnet/);
});

test("the template's placeholder address is refused", () => {
  const config = { environments: { testnet: { network: "stellar:testnet", pinned: { payTo: PLACEHOLDER_PAY_TO } } } };
  assert.throws(() => payToFor(config, "stellar:testnet"), /placeholder/);
});

test("a missing, invalid or ambiguous payTo is refused", () => {
  assert.throws(() => payToFor({ environments: { t: { network: "stellar:testnet" } } }, "stellar:testnet"), /pinned\.payTo/);
  assert.throws(
    () => payToFor({ environments: { t: { network: "stellar:testnet", pinned: { payTo: "G123" } } } }, "stellar:testnet"),
    /pinned\.payTo/,
  );
  const secretShaped = Keypair.random().secret();
  assert.throws(
    () => payToFor({ environments: { t: { network: "stellar:testnet", pinned: { payTo: secretShaped } } } }, "stellar:testnet"),
    (error) => error instanceof SettingsError && !error.message.includes(secretShaped),
  );
  const two = {
    environments: {
      a: { network: "stellar:testnet", pinned: { payTo: someone } },
      b: { network: "stellar:testnet", pinned: { payTo: other } },
    },
  };
  assert.throws(() => payToFor(two, "stellar:testnet"), /pin different payTo/);
  assert.throws(() => payToFor({}, "stellar:testnet"), SettingsError);
});

test("two environments on one network (local and deployed) are fine with the same payTo", () => {
  const config = {
    environments: {
      mainnet: { network: "stellar:pubnet", pinned: { payTo: someone } },
      deployed: { network: "stellar:pubnet", pinned: { payTo: someone } },
    },
  };
  assert.deepEqual(payToFor(config, "stellar:pubnet"), { environment: "mainnet, deployed", payTo: someone });
  config.environments.deployed.pinned.payTo = PLACEHOLDER_PAY_TO;
  assert.throws(() => payToFor(config, "stellar:pubnet"), /environments\.deployed\.pinned\.payTo is still/);
});

test("PORT defaults to 4413 on testnet and 4414 on mainnet; HOST to 127.0.0.1", () => {
  assert.deepEqual(readListen({}), { port: 4413, host: "127.0.0.1" });
  assert.deepEqual(readListen({}, "stellar:testnet"), { port: 4413, host: "127.0.0.1" });
  assert.deepEqual(readListen({}, "stellar:pubnet"), { port: 4414, host: "127.0.0.1" });
  assert.deepEqual(readListen({ PORT: "8080", HOST: "0.0.0.0" }, "stellar:pubnet"), { port: 8080, host: "0.0.0.0" });
  for (const bad of ["0", "70000", "abc", "1.5"]) assert.throws(() => readListen({ PORT: bad }), SettingsError);
});
