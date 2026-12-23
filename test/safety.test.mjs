// Checks that keep holding after you make the template yours: no key in the files, keys out of git, every key of the
// workflow in its place (no payer key on a pull request, the mainnet payer key only in the job run by hand in its
// GitHub environment), actions and dependencies pinned.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
// Line endings are normalized: on Windows, git checks files out with CRLF.
const read = (file) => fs.readFileSync(path.join(root, file), "utf8").replace(/\r\n/g, "\n");

test("no file holds a secret-shaped value", () => {
  const files = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (["node_modules", ".git"].includes(entry.name)) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name !== "package-lock.json") files.push(full);
    }
  };
  walk(root);
  assert.ok(files.length > 5);
  // A transaction hash in a link to a public explorer is public; any other 64-hex value could be a key.
  const explorerTx = /https:\/\/stellar\.expert\/explorer\/(?:public|testnet)\/tx\/[0-9a-f]{64}\b/g;
  for (const file of files) {
    const text = fs.readFileSync(file, "utf8").replace(explorerTx, "");
    assert.doesNotMatch(text, /\bS[A-Z2-7]{55}\b/, `${path.relative(root, file)} has a Stellar secret key shape`);
    assert.doesNotMatch(text, /\b[0-9a-f]{64}\b/, `${path.relative(root, file)} has a 64-hex value`);
  }
});

test(".gitignore keeps .env out of git", () => {
  const ignore = read(".gitignore").split("\n");
  for (const entry of ["node_modules/", ".env", ".env.*"]) assert.ok(ignore.includes(entry), entry);
});

/** The workflow split into its jobs: { name: text of that job }. */
function workflowJobs(workflow) {
  const body = workflow.slice(workflow.indexOf("\njobs:\n") + "\njobs:\n".length);
  const jobs = {};
  let name;
  for (const line of body.split("\n")) {
    const header = /^ {2}([a-z][a-z0-9-]*):\s*$/.exec(line);
    if (header) {
      name = header[1];
      jobs[name] = "";
    } else if (name !== undefined) {
      jobs[name] += `${line}\n`;
    }
  }
  return jobs;
}

test("the workflow keeps every key in its place, and every action is pinned to a commit", () => {
  const workflow = read(".github/workflows/wasit.yml");
  const jobs = workflowJobs(workflow);
  assert.deepEqual(Object.keys(jobs).sort(), ["mainnet-paid", "mainnet-read-only", "testnet"]);
  assert.doesNotMatch(workflow, /pull_request_target/, "never pull_request_target");

  // The paid mainnet run: only by hand, only in the GitHub environment with the reviewer, only there the key.
  assert.equal(workflow.match(/mainnet:\s*true/g)?.length, 1, "mainnet: true in one place");
  assert.match(jobs["mainnet-paid"], /mainnet:\s*true/);
  assert.match(jobs["mainnet-paid"], /^\s{4}if:.*github\.event_name == 'workflow_dispatch'.*inputs\.run == 'mainnet-paid'/m);
  assert.match(jobs["mainnet-paid"], /^\s{4}environment: wasit-mainnet\s*$/m);
  assert.equal(workflow.match(/secrets\.WASIT_MAINNET_PAYER_SECRET/g)?.length, 1);
  assert.match(jobs["mainnet-paid"], /secrets\.WASIT_MAINNET_PAYER_SECRET/);

  // The testnet payer key: never on a pull request.
  for (const use of workflow.match(/^.*secrets\.WASIT_TESTNET_PAYER.*$/gm) ?? []) {
    assert.match(use, /github\.event_name != 'pull_request' && secrets\.WASIT_TESTNET_PAYER/, `gated: ${use.trim()}`);
  }
  assert.doesNotMatch(jobs["mainnet-read-only"] + jobs["mainnet-paid"], /WASIT_TESTNET_PAYER/);

  // The mainnet facilitator key: only in the read-only mainnet job, which never runs on a pull request.
  assert.doesNotMatch(jobs.testnet + jobs["mainnet-paid"], /OZ_MAINNET_API_KEY/);
  assert.match(jobs["mainnet-read-only"], /^\s{4}if:.*github\.event_name == 'push'/m);
  assert.doesNotMatch(jobs["mainnet-read-only"].match(/^\s{4}if:.*$/m)[0], /pull_request/);
  assert.doesNotMatch(jobs["mainnet-read-only"], /tier:/, "read-only on mainnet");

  // No other secret.
  const secrets = new Set(workflow.match(/secrets\.[A-Z0-9_]+/g));
  assert.deepEqual([...secrets].sort(), ["secrets.OZ_MAINNET_API_KEY", "secrets.WASIT_MAINNET_PAYER_SECRET", "secrets.WASIT_TESTNET_PAYER"]);

  assert.match(workflow, /npm ci --ignore-scripts/);
  for (const [name, job] of Object.entries(jobs)) assert.match(job, /timeout-minutes:/, `${name} has a timeout`);
  for (const line of workflow.split("\n").filter((l) => /^\s*-?\s*uses:/.test(l))) {
    assert.match(line, /@[0-9a-f]{40}\b/, `pinned to a commit: ${line.trim()}`);
  }
});

test("dependencies are pinned to exact versions, install scripts off", () => {
  const pkg = JSON.parse(read("package.json"));
  for (const [name, version] of Object.entries(pkg.dependencies)) {
    assert.match(version, /^\d+\.\d+\.\d+$/, `${name} ${version}`);
  }
  assert.match(read(".npmrc"), /ignore-scripts=true/);
  assert.ok(fs.existsSync(path.join(root, "package-lock.json")), "package-lock.json is committed");
});

test("the mainnet environment keeps its caps", () => {
  const config = JSON.parse(read("wasit.config.json"));
  for (const [name, environment] of Object.entries(config.environments)) {
    if (environment.network !== "stellar:pubnet") continue;
    assert.ok(environment.maxRunUsd > 0 && environment.maxRunUsd <= 1, `${name}: maxRunUsd at most 1`);
    assert.equal(environment.pinned.asset, "CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75", `${name}: Circle USDC`);
  }
});
