// The seller refuses to start, before it contacts anything, when a setting is missing. Offline.
// It runs a copy of server.mjs in a temporary folder with a config of its own, so your wasit.config.json is not used.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PLACEHOLDER_PAY_TO } from "../src/settings.mjs";

const root = path.resolve(import.meta.dirname, "..");
const folder = fs.mkdtempSync(path.join(os.tmpdir(), "wasit-starter-test-"));
fs.copyFileSync(path.join(root, "server.mjs"), path.join(folder, "server.mjs"));
fs.cpSync(path.join(root, "src"), path.join(folder, "src"), { recursive: true });
fs.copyFileSync(path.join(root, "package.json"), path.join(folder, "package.json"));
fs.symlinkSync(path.join(root, "node_modules"), path.join(folder, "node_modules"), "junction");
fs.writeFileSync(
  path.join(folder, "wasit.config.json"),
  JSON.stringify({
    version: 1,
    environments: {
      testnet: { baseUrl: "http://127.0.0.1:4413", network: "stellar:testnet", pinned: { payTo: PLACEHOLDER_PAY_TO } },
      mainnet: { baseUrl: "http://127.0.0.1:4414", network: "stellar:pubnet", pinned: { payTo: PLACEHOLDER_PAY_TO } },
    },
    endpoints: [],
  }),
);
test.after(() => fs.rmSync(folder, { recursive: true, force: true }));

function start(env) {
  const clean = { PATH: process.env.PATH, HOME: process.env.HOME, SystemRoot: process.env.SystemRoot };
  return spawnSync(process.execPath, ["server.mjs"], { cwd: folder, env: { ...clean, ...env }, encoding: "utf8", timeout: 20_000 });
}

test("the seller refuses the placeholder payTo", () => {
  const run = start({});
  assert.equal(run.status, 2);
  assert.match(run.stderr, /environments\.testnet\.pinned\.payTo is still the template's placeholder/);
});

test("on mainnet without OZ_API_KEY, the seller refuses", () => {
  const run = start({ X402_NETWORK: "stellar:pubnet" });
  assert.equal(run.status, 2);
  assert.match(run.stderr, /OZ_API_KEY/);
});

test("an unknown network is refused", () => {
  const run = start({ X402_NETWORK: "stellar:mainnet" });
  assert.equal(run.status, 2);
  assert.match(run.stderr, /X402_NETWORK/);
});

test("the API key never appears in what the seller prints", () => {
  const key = "test-key-value-that-must-not-print-1234";
  const run = start({ X402_NETWORK: "stellar:pubnet", OZ_API_KEY: key });
  assert.equal(run.status, 2);
  assert.match(run.stderr, /environments\.mainnet\.pinned\.payTo/);
  assert.ok(!run.stdout.includes(key) && !run.stderr.includes(key));
});

test("a config that is not JSON is refused", () => {
  const config = path.join(folder, "wasit.config.json");
  const saved = fs.readFileSync(config, "utf8");
  fs.writeFileSync(config, "{ not json");
  try {
    const run = start({});
    assert.equal(run.status, 2);
    assert.match(run.stderr, /not valid JSON/);
  } finally {
    fs.writeFileSync(config, saved);
  }
});
