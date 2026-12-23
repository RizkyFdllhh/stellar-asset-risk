// Checks on the template as it is published, for its maintainers: `npm run test:template`.
// They fail once you put your own addresses in wasit.config.json or change the route: that is expected.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { LIFETIME_SECONDS, PRICE, ROUTE } from "../../src/routes.mjs";
import { DEFAULT_PORT, PLACEHOLDER_PAY_TO } from "../../src/settings.mjs";

const root = path.resolve(import.meta.dirname, "../..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const config = JSON.parse(read("wasit.config.json"));
const workflow = read(".github/workflows/wasit.yml");

const TESTNET_USDC = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";
const MAINNET_USDC = "CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75";
const WASIT_V080 = "45e6802ae7856a691fa625a2aa4ba8c8ce7534d1";

test("a testnet and a mainnet environment, each on its own local port, operated by you", () => {
  assert.equal(config.version, 1);
  assert.equal(config.defaultEnvironment, "testnet");
  assert.deepEqual(Object.keys(config.environments), ["testnet", "mainnet"]);
  const { testnet, mainnet } = config.environments;
  assert.equal(testnet.network, "stellar:testnet");
  assert.equal(mainnet.network, "stellar:pubnet");
  assert.equal(testnet.baseUrl, `http://127.0.0.1:${DEFAULT_PORT["stellar:testnet"]}`);
  assert.equal(mainnet.baseUrl, `http://127.0.0.1:${DEFAULT_PORT["stellar:pubnet"]}`);
  assert.equal(testnet.operatedByMe, true);
  assert.equal(mainnet.operatedByMe, true);
  assert.equal(testnet.pinned.asset, TESTNET_USDC);
  assert.equal(mainnet.pinned.asset, MAINNET_USDC);
  assert.match(mainnet.rpcUrl, /^https:\/\//);
  assert.equal(mainnet.maxRunUsd, 1);
  assert.equal(config.service.start, "npm start");
  assert.equal(config.service.ready.url, `http://127.0.0.1:${DEFAULT_PORT["stellar:testnet"]}/health`);
});

test("the template is published with the placeholder payTo, never a real address", () => {
  assert.equal(config.environments.testnet.pinned.payTo, PLACEHOLDER_PAY_TO);
  assert.equal(config.environments.mainnet.pinned.payTo, PLACEHOLDER_PAY_TO);
});

test("the endpoint matches the route, with a reject case the route refuses", () => {
  assert.equal(config.endpoints.length, 1);
  const [endpoint] = config.endpoints;
  assert.deepEqual([endpoint.protocol, endpoint.method, endpoint.path], ["x402", "POST", ROUTE]);
  assert.equal(typeof endpoint.body.topic, "string");
  assert.equal(endpoint.reject.body.topic, undefined);
});

test("price $0.01 and a 60-second lifetime", () => {
  assert.equal(PRICE, "$0.01");
  assert.equal(LIFETIME_SECONDS, 60);
});

test("the workflow is the Wasit v0.8.0 Action, on testnet, on mainnet read-only, and paid on mainnet by hand", () => {
  const uses = workflow.match(/wasit-labs\/wasit\/action@[0-9a-f]{40}/g) ?? [];
  assert.equal(uses.length, 3);
  for (const use of uses) assert.equal(use, `wasit-labs/wasit/action@${WASIT_V080}`);
  assert.match(workflow, /environment: testnet/);
  assert.match(workflow, /config: wasit\.mainnet-ci\.json\n\s+environment: mainnet/);
  assert.match(workflow, /X402_NETWORK: stellar:pubnet/);
  assert.match(workflow, /127\.0\.0\.1:4414\/health/);
  assert.match(workflow, /default: mainnet-deployed/);
});
