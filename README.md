# Wasit starter

A small x402 seller on Stellar, set up for [Wasit](https://github.com/wasit-labs/wasit)'s checks on testnet and on
mainnet. One paid route, `POST /paid`, at $0.01 a call. Start from it, then replace the route with your own service.

What is inside:

| File | What it does |
| --- | --- |
| `server.mjs` | Creates the Express app and starts the seller. Listens on `127.0.0.1:4413` on testnet and `127.0.0.1:4414` on mainnet. |
| `src/routes.mjs` | The routes, as an Express router with the `@x402` payment middleware: `/health`, and the paid `POST /paid`. |
| `src/settings.mjs` | Reads the network, the facilitator key and your receiving address. |
| `wasit.config.json` | Wasit's config: a `testnet` and a `mainnet` environment, the route, and a `reject` case for X402-11. |
| `.github/workflows/wasit.yml` | Runs Wasit in GitHub Actions: the free checks on every pull request; on a push to `main` the testnet payment checks and the read-only checks on mainnet; the paid checks on mainnet by hand only (Steps 5 to 7). |
| `test/` | Offline tests: `npm test`. (`npm run test:template` checks the template as published; it fails once you make it yours.) |

## The folder, before and after

**After you clone it and run `npm ci`** (Step 1):

```
wasit-starter/
├── .github/workflows/wasit.yml   runs Wasit in CI (Step 5)
├── src/
│   ├── routes.mjs                EDIT: the paid route, what your service sells (Step 2b)
│   └── settings.mjs              reads the network and your receiving address
├── test/                         offline tests: npm test (EDIT test/routes.test.mjs when you change the route)
├── server.mjs                    starts the seller
├── wasit.config.json             EDIT: your receiving address (Step 2), a valid and a refused request (Step 2b)
├── package.json, package-lock.json, .npmrc, .gitignore, LICENSE, README.md
└── node_modules/                 made by npm ci, not in git
```

**After the runs** (Steps 3 to 7), these appear next to them, made by Wasit and by the `tee` in the commands:

```
├── ledgers/                      wasit-ledger-<time>.json, one per paid mainnet run (Step 7)
├── testnet-run.txt               the output of Step 4
├── mainnet-read-only.txt         the output of Step 6
└── mainnet-run.txt               the output of Step 7
```

You only change three files: `src/routes.mjs`, `wasit.config.json` and `test/routes.test.mjs`. Leave `server.mjs`,
`src/settings.mjs` and `package.json` alone. The `ledgers/` folder and the `.txt` files are not in `.gitignore`, so do not
run `git add .` after a run: add the files you mean to, and paste the `.txt` into your Wasit report issue.

How it pays and gets paid:

- The facilitator is the Built on Stellar x402 facilitator (OpenZeppelin Channels). It verifies and settles each
  payment and pays the network fee, so **the seller holds no Stellar secret key**: only your receiving address and an
  API key for the facilitator.
- `X402_NETWORK` picks the network: `stellar:testnet` (the default) or `stellar:pubnet` (mainnet).
- Your receiving address is read from `wasit.config.json` (`pinned.payTo` of the environment on that network). The
  seller and Wasit read the same value, so they always agree.
- On testnet without `OZ_API_KEY`, the seller uses the public facilitator at `https://www.x402.org/facilitator`
  (testnet only, no key). That is what happens in CI, where a pull request has no secrets.

Commands are shown for macOS and Linux shells (bash or zsh); PowerShell lines follow where they differ. Run on Windows so
far: `npm ci`, `npm test` and the free checks (Step 3) on a `windows-latest` runner, in Windows PowerShell 5.1 and PowerShell 7.
The paid steps (4 and 7) have run in PowerShell 7 on macOS, not yet on Windows.

## Before you start

- Node 22 or later, and git.
- A public GitHub repository of your own, with GitHub Actions turned on.
- Two Stellar **testnet** accounts, each with test XLM and a trustline to USDC
  (`USDC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5`): one that pays (Wasit signs with it) and one that
  receives (`payTo`). [Stellar Lab](https://lab.stellar.org) can create them, fund them with Friendbot and add the
  trustline (a Change Trust operation). Then get test USDC for the payer at
  [faucet.circle.com](https://faucet.circle.com) (Stellar testnet).
- A testnet API key for the facilitator. It needs no login:

  ```sh
  curl https://channels.openzeppelin.com/testnet/gen
  ```

  It prints the key: do not run it while you record your screen. Keep the key in your shell. Never put it in a file
  in your repository.

## Step 1: make your copy

Use this repository as a template (or clone it), then:

```sh
npm ci
npm test
```

## Step 2: put your receiving address in the config

Open `wasit.config.json` and replace the placeholder `GAAAA…WHF` in `environments.testnet.pinned.payTo` with your
testnet receiving address (not the payer's).

The receiving address needs its own setup, or the paid checks end with `no-verdict`: it must exist on testnet (XLM from
Friendbot) and hold a trustline to the testnet USDC (see "Before you start"). It needs no USDC balance. You can check
it with `npx -y @wasit-dev/cli@0.8.0 wallet status --role x402` when `STELLAR_PRIVATE_KEY` holds that account's key, or
look the address up in [Stellar Lab](https://lab.stellar.org).

Until you do, the seller refuses to start and says why. That includes the first workflow run on GitHub, right after
you create your repository: it fails until this step is pushed.

## Step 2b: sell something of your own

The starter sells one word. Before you run the checks, change it to a service of your own, in five small edits.

**The weather below is only an example of the steps. Build your own service and sell your own data or work.** The example
calls [Open-Meteo](https://open-meteo.com), a free weather API that needs no key. Its free tier is for non-commercial use
only (its terms, read on 2026-12-21: no subscriptions, advertising or commercial products). So use it to learn the steps on
testnet, and do not sell its data. For a service you really offer, use what is yours: your own data, your own
computation, your own model and key, or a source whose licence allows resale. The ideas at the end of this step may help.

1. **Decide what you sell:** the request it takes, the answer it gives, and the price. Here: a body
   `{ "latitude": -8.65, "longitude": 115.22 }`, an answer with the temperature and the wind, $0.01 a call.
2. **Replace the paid handler.** Open `src/routes.mjs` and replace the block under `// Paid. Replace this with what your
   service sells` with:

   ```js
   router.post(ROUTE, express.json({ limit: "16kb" }), async (req, res) => {
     const { latitude, longitude } = req.body ?? {};
     if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
       return res.status(400).json({ error: "latitude (-90 to 90) and longitude (-180 to 180) are required numbers" });
     }
     try {
       const source = `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}&current=temperature_2m,wind_speed_10m`;
       const upstream = await fetch(source, { signal: AbortSignal.timeout(5000) });
       if (!upstream.ok) return res.status(502).json({ error: "the weather source did not answer" });
       const { current } = await upstream.json();
       return res.json({ latitude, longitude, temperatureC: current.temperature_2m, windKmh: current.wind_speed_10m, observedAt: current.time, network });
     } catch {
       return res.status(502).json({ error: "the weather source did not answer" });
     }
   });
   ```

   Two rules stay: a request your service must refuse gets a **4xx or 5xx** answer (the payment middleware settles every
   answer below 400), and so does a failure of your source, so the buyer is not charged for an answer they did not get.
3. **Tell Wasit what a valid and an invalid request look like.** In `wasit.config.json`, under `endpoints`, set `body` to a
   valid request and `reject.body` to one your route must refuse:

   ```json
   "body": { "latitude": -8.65, "longitude": 115.22 },
   "reject": { "body": { "note": "no coordinates here" }, "note": "a body without coordinates must be refused" }
   ```

4. **Update the tests.** In `test/routes.test.mjs`, put this under the imports, so the tests never call the real source:

   ```js
   const realFetch = globalThis.fetch;
   globalThis.fetch = (input, init) =>
     String(input).startsWith("https://api.open-meteo.com/")
       ? Promise.resolve(Response.json({ current: { time: "2026-01-01T00:00", temperature_2m: 25, wind_speed_10m: 10 } }))
       : realFetch(input, init);
   ```

   Then change the bodies in the tests to your request (`{ latitude: -8.65, longitude: 115.22 }` for the valid one, and
   `{ note: "no coordinates here" }`, a latitude of 91 and a body without numbers for the refused ones) and the check on
   the answer (`temperatureC` equal to 25). Run `npm test`; it must pass before you go on.
5. **Look at it.** With your receiving address in the config (Step 2), start the seller with `npm start`. In another
   terminal, a request without a payment must answer **402**:

   ```sh
   curl -i -X POST -H 'content-type: application/json' -d '{"latitude":-8.65,"longitude":115.22}' http://127.0.0.1:4413/paid
   ```

   Stop it with Ctrl+C. (On Windows, Step 3 below sends the same request and shows the 402 as `PASS X402-01`.)

**More ideas for a service of your own** (none of these has been built or run here; check the licence of any source you use):

- Something you compute: a unit or currency converter with your own fixed rates, a time-zone converter, a text tool
  (word count, slug, reading time), a price calculator for something you sell.
- Your own dataset: a lookup in a table you made (for example codes or places in your region, a glossary, a list of
  events), where the answer is a row.
- Your own model: a call to a language model with your own API key, with the price set above your cost. The seller
  holds that key, so keep it in an environment variable, never in the code or the repository.
- Public chain data you read yourself, for example from Stellar's Horizon (read its terms first), such as the latest
  ledger or an account's balances, for a buyer that does not run a node.
- A data source whose licence allows resale, or one you have written permission to resell.

Whatever you pick, keep the two rules: a request the service must refuse, and a failure of your source, get a 4xx or 5xx
answer, so the buyer is not charged for nothing.

Then go on with the checks. `npm run test:template` checks the template as published and fails once you have made it
yours.

## Step 3: the free checks (no payment)

```sh
printf 'OZ testnet key: '; read -rs OZ_API_KEY; echo; export OZ_API_KEY
npx -y @wasit-dev/cli@0.8.0 run --read-only --start
```

`--start` makes Wasit start the seller (`npm start`), wait for `http://127.0.0.1:4413/health`, run the checks and
stop the seller. Expect `PASS` for X402-01 to X402-05 and `Result: 1 graded (exit 0)`.

## Step 4: the paid checks on testnet (11 passes)

Give Wasit the payer's testnet secret key in your shell (a key made only for testing: see the warning under
[Keys](#keys)), then run without `--read-only`:

```sh
printf 'Testnet payer secret: '; read -rs STELLAR_PRIVATE_KEY; echo; export STELLAR_PRIVATE_KEY
npx -y @wasit-dev/cli@0.8.0 run --start 2>&1 | tee testnet-run.txt
unset STELLAR_PRIVATE_KEY
```

Wasit keeps `STELLAR_PRIVATE_KEY` away from the seller it starts; `OZ_API_KEY` reaches the seller. Expect `PASS` for
X402-01 to X402-11. The run takes about two minutes: X402-11 waits until the authorization it signed has expired, to
prove the refused request was not charged. X402-06 makes the one payment that settles ($0.01); its line ends with the
transaction hash.

Keep `testnet-run.txt`. The `tee` in the command writes it for you as the run prints; you do not create it by hand. It holds
public keys and transaction hashes only, never a secret key. Paste its contents into your Wasit report issue.

### On Windows (PowerShell)

The `printf`, `read -rs`, `export`, `unset` and `tee` lines above are bash. In PowerShell, the same steps are:

```powershell
# Step 3
$env:OZ_API_KEY = [System.Net.NetworkCredential]::new('', (Read-Host 'OZ testnet key' -AsSecureString)).Password
npx -y @wasit-dev/cli@0.8.0 run --read-only --start

# Step 4
$env:STELLAR_PRIVATE_KEY = [System.Net.NetworkCredential]::new('', (Read-Host 'Testnet payer secret' -AsSecureString)).Password
npx -y @wasit-dev/cli@0.8.0 run --start 2>&1 | Tee-Object testnet-run.txt
Remove-Item Env:STELLAR_PRIVATE_KEY
```

`Read-Host` hides what you type; paste the key and check that `*` characters appear before you press Enter (an empty
answer leaves the variable unset, and Wasit says `STELLAR_PRIVATE_KEY is not set`). In `cmd`, use `set NAME=value`
instead (the value stays visible). In Windows PowerShell 5.1, `2>&1` can print npm's warnings as red errors; the run
continues. The first run can take a few minutes before the seller is ready.

Two accounts are needed, and both need a trustline to the testnet USDC: the payer (which also needs test USDC from the
faucet) and the receiving address in `wasit.config.json`. Without the receiver's trustline the run ends with
`no-verdict` and `Stellar trustline is missing for account G...`; without USDC in the payer, with
`This run's payer holds less of ... USDC`.

## Step 5: the checks in CI

Commit and push. The workflow in `.github/workflows/wasit.yml` has three jobs, each with the Wasit Action pinned to
the commit of the Wasit v0.8.0 release (`45e6802`). Keep it pinned to a commit.

**Wasit (testnet).** On every pull request it runs Wasit's free checks (X402-01 to X402-05) on Stellar testnet: it
starts the seller, runs the checks, and writes a check named "Wasit conformance" and a comment on the pull request.
It needs no secret and makes no payment.

On a push to `main`, and when you start it by hand (Actions, Wasit, Run workflow, `testnet-full`), it also runs the
payment checks on testnet (X402-06 to X402-11, test USDC only) if your repository has the secret
`WASIT_TESTNET_PAYER`: the secret key of your testnet payer from Step 4, an account made only for testing (see
[Keys](#keys)). Add it in Settings, Secrets and variables, Actions, New repository secret. Without it, this job runs
the free checks. The key is never given to a pull request run.

**Wasit (mainnet, read-only)** and **Wasit (mainnet, paid, by hand)**: Steps 6 and 7.

## Step 6: the free checks on mainnet (no payment)

The same free checks (X402-01 to X402-05), on Stellar mainnet. They pay nothing and sign nothing, and need no Stellar
secret key. You need:

1. **A mainnet API key** for the facilitator. It needs a GitHub login at `https://channels.openzeppelin.com/gen`. A
   testnet key does not work on mainnet, and the reverse.
2. **Your mainnet receiving address** in `environments.mainnet.pinned.payTo` of `wasit.config.json` (not the payer's).
   It needs XLM and a trustline to Circle's USDC before it can receive a payment (Step 7).

**Terminal 1**, the seller on mainnet:

```sh
printf 'OZ mainnet key: '; read -rs OZ_API_KEY; echo; export OZ_API_KEY
X402_NETWORK=stellar:pubnet npm start
```

It prints `seller ready on http://127.0.0.1:4414/paid (POST, $0.01, stellar:pubnet, …)`. The mainnet seller listens
on 4414 and the testnet one on 4413, so a seller left running on one network is never the one a run on the other
reaches.

**Terminal 2**, in the same folder, without `--start` (Wasit reads the seller of Terminal 1):

```sh
npx -y @wasit-dev/cli@0.8.0 run --read-only --env mainnet 2>&1 | tee mainnet-read-only.txt
```

Expect `PASS` for X402-01 to X402-05. Stop the seller in Terminal 1 with Ctrl+C.

**In PowerShell**, the same two terminals. Terminal 1, in the starter folder (a variable in front of a command is bash
only, so it is set first):

```powershell
$env:OZ_API_KEY = [System.Net.NetworkCredential]::new('', (Read-Host 'OZ mainnet key' -AsSecureString)).Password
$env:X402_NETWORK = 'stellar:pubnet'
npm start
```

Terminal 2:

```powershell
npx -y @wasit-dev/cli@0.8.0 run --read-only --env mainnet 2>&1 | Tee-Object mainnet-read-only.txt
```

After Ctrl+C in Terminal 1, clear the variables: `Remove-Item Env:OZ_API_KEY; Remove-Item Env:X402_NETWORK`.

**In CI.** Add your mainnet API key as the repository secret `OZ_MAINNET_API_KEY`. The job "Wasit (mainnet,
read-only)" then runs on every push to `main`, and by hand (`mainnet-read-only`): it starts the seller on mainnet in
the job, with that key, and runs the free checks against it. It never runs on a pull request, so the key never
reaches code under review. Without the secret, the job says so and runs nothing.

## Step 7 (optional): the paid checks on mainnet

This pays real USDC from the payer account. Only for x402 on `stellar:pubnet`.

**In the Wasit workshop, this step is only for the best builders.** The Wasit Labs team sends them the funds for the
run. Before the run, post this comment on your report issue, as your written agreement to be a mainnet tester:
"I agree to be a mainnet tester: I run Wasit's paid check on my own service, with my own key, using the funds the
Wasit Labs team sends."

You need, besides Step 6:

1. **Two mainnet accounts**, each with XLM for its minimum balance and a trustline to Circle's USDC
   (`USDC:GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN`): a payer, and a different receiving address. Use
   a payer account made for this run only. It must hold at least the price plus the highest price again ($0.02 at
   $0.01 a call) and at most $10 in USDC: Wasit refuses to start otherwise.
2. **The RPC.** Mainnet has no default RPC. The config names `https://mainnet.sorobanrpc.com`; you can choose another
   from [the list of providers](https://developers.stellar.org/docs/data/apis/rpc/providers) and put it in `rpcUrl`.

The config caps the mainnet run at $1 (`maxRunUsd`); Wasit itself signs at most $1 a payment and $5 a run. With the
$0.01 price the run plans at most $0.045 and settles one payment of $0.01.

### From your terminal

**Terminal 1**: the seller on mainnet, as in Step 6.

**Terminal 2**, in the same folder. First the plan, which reads no key and signs nothing:

```sh
npx -y @wasit-dev/cli@0.8.0 run --dry-run --env mainnet
```

Then the run. `read -rs` takes the key without showing it, so it never appears on screen or in your shell history:

```sh
printf 'Mainnet payer secret: '; read -rs WASIT_MAINNET_PAYER_SECRET; echo; export WASIT_MAINNET_PAYER_SECRET
npx -y @wasit-dev/cli@0.8.0 run --mainnet --env mainnet --ledger-dir ./ledgers 2>&1 | tee mainnet-run.txt
unset WASIT_MAINNET_PAYER_SECRET
```

`wasit run --mainnet` reads the key from `WASIT_MAINNET_PAYER_SECRET` only, and does not read `.env`. It prints
`MAINNET RUN` first, writes every signature to a run ledger in `./ledgers` before the key signs, waits until every
authorization it signed has expired, then compares the payer's balances with the ledger. Keep:

- `mainnet-run.txt`, from the `MAINNET RUN` line to the `Result` line;
- the ledger file in `./ledgers` (`wasit-ledger-<time>.json`);
- the transaction hash at the end of the X402-06 line.

Stop the seller in Terminal 1 with Ctrl+C.

**In PowerShell**, Terminal 1 as in Step 6 (above). Terminal 2, first the plan, then the run:

```powershell
npx -y @wasit-dev/cli@0.8.0 run --dry-run --env mainnet
$env:WASIT_MAINNET_PAYER_SECRET = [System.Net.NetworkCredential]::new('', (Read-Host 'Mainnet payer secret' -AsSecureString)).Password
npx -y @wasit-dev/cli@0.8.0 run --mainnet --env mainnet --ledger-dir ./ledgers 2>&1 | Tee-Object mainnet-run.txt
Remove-Item Env:WASIT_MAINNET_PAYER_SECRET
```

Check the plan before you type the key: `Refused` or `ECONNREFUSED` there means the seller in Terminal 1 is not running.

### From GitHub Actions, by hand

The Action runs the paid checks on mainnet only when you start the job by hand on `main`, and only against a deployed
seller (an `https://` address): it starts no service on mainnet.

1. **Deploy the seller on mainnet** (see [Deploying](#make-it-yours) and [On Vercel](#make-it-yours)), with
   `X402_NETWORK=stellar:pubnet` and your `OZ_API_KEY` in your host's secret settings.
2. **Add its environment** to `wasit.config.json`, next to `mainnet`, with your seller's address and the same
   `payTo` as `mainnet`:

   ```json
   "mainnet-deployed": {
     "baseUrl": "https://your-seller.example.com",
     "network": "stellar:pubnet",
     "operatedByMe": true,
     "rpcUrl": "https://mainnet.sorobanrpc.com",
     "maxRunUsd": 1,
     "pinned": {
       "payTo": "the same address as environments.mainnet",
       "asset": "CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75"
     }
   }
   ```

3. **Create the GitHub environment `wasit-mainnet`** (Settings, Environments, New environment): deployment branches
   `main` only, yourself as a required reviewer, and the environment secret `WASIT_MAINNET_PAYER_SECRET` (the payer
   of item 1). Never put this key in a repository secret.
4. **Warm up the seller** with one request, so a cold start does not make the job stop at "Invalid payment required response":
   `curl -s -X POST -H 'content-type: application/json' -d '{"topic":"stellar"}' https://your-seller.example.com/paid` must answer 402.
   Then **run it**: Actions, Wasit, Run workflow, branch `main`, `mainnet-paid` (and the environment name, if not
   `mainnet-deployed`). Approve the job when GitHub asks. The run ledger is uploaded as the artifact
   `wasit-mainnet-ledger`: it holds no key, and it holds the payer's address and balances.

The mainnet opt-in and its rules: [the Wasit guide](https://www.usewasit.dev/docs/guides/mainnet-opt-in).

## Without OpenZeppelin

Wasit does not depend on the facilitator: it reads what settled on the chain itself. This starter uses OpenZeppelin on
mainnet, and refuses to start there without `OZ_API_KEY`. The public facilitator at `https://www.x402.org/facilitator`
is testnet only. To run on mainnet without OpenZeppelin's hosted facilitator, your service needs another facilitator
that settles on `stellar:pubnet`, for example:

- **Run the facilitator yourself** with the OpenZeppelin Relayer and its
  [x402 facilitator plugin](https://github.com/OpenZeppelin/relayer-plugin-x402-facilitator)
  ([guide](https://docs.openzeppelin.com/relayer/1.4.x/guides/stellar-x402-facilitator-guide)), then point the
  facilitator client in `server.mjs` at it.
- **Verify and settle inside your service** with the facilitator side of the x402 packages (`x402Facilitator` from
  `@x402/core/facilitator` with the scheme from `@x402/stellar/exact/facilitator`). Your server then holds a Stellar
  secret key that signs the transactions and pays their fee: keep it in your host's secret settings, in an account
  made for this that holds only the XLM it needs.

Either way, run the same Wasit checks: the testnet run first, then the mainnet run.

## Make it yours

- **The route.** Change `ROUTE`, the handler and its answer in `src/routes.mjs`, then the endpoint in
  `wasit.config.json` (`path`, `method`, `body`) and the tests in `test/routes.test.mjs` to match.
- **The reject case.** X402-11 sends a valid payment with the request in `reject` and expects your route to refuse
  it without charging it. Refuse with a 4xx or 5xx answer: the payment middleware settles every answer below 400,
  redirects included. Check the request in the handler, after the payment middleware, as `src/routes.mjs` does: a route
  that refuses the request before it asks for payment gives X402-11 nothing to watch, and the check is skipped.
  Without a `reject` case it is skipped too.
- **The price and the lifetime.** `PRICE` in `src/routes.mjs`: keep it low, on mainnet you pay it yourself.
  `LIFETIME_SECONDS` stays between 30 and 300, or X402-11 is skipped.
- **Deploying.** `HOST` and `PORT` set where the seller listens (default `127.0.0.1`, and 4413 or 4414 by network).
  For a deployed service, add an environment with its `https://` address as `baseUrl`, on the same network and with
  the same `pinned.payTo` as the local one.
- **On Vercel.** The seller deploys as an Express app, with `server.mjs` as the entrypoint (Vercel requires the
  entrypoint to import `express`, which is why `server.mjs` creates the app). In the project's settings, our
  deployment set `HOST=0.0.0.0`, and for mainnet `X402_NETWORK=stellar:pubnet` and `OZ_API_KEY`. Turn off Vercel
  Authentication (Deployment Protection) for the address Wasit reads, or Wasit gets Vercel's login page instead of
  your seller.

## Keys

| Variable | Who reads it | Where it lives |
| --- | --- | --- |
| `OZ_API_KEY` | the seller | your shell, or your host's secret settings |
| `STELLAR_PRIVATE_KEY` | Wasit (testnet payer) | your shell, for one run |
| `WASIT_TESTNET_PAYER` | the workflow (testnet payer, on a push to `main` or by hand) | a repository secret: a testnet key made only for testing |
| `OZ_MAINNET_API_KEY` | the workflow (the seller on mainnet, read-only job) | a repository secret |
| `WASIT_MAINNET_PAYER_SECRET` | Wasit (mainnet payer) | your shell, for one run; or the secret of the GitHub environment `wasit-mainnet`, never a repository secret |

Never commit, paste or share a key, and never show one on screen in a demo video. `.gitignore` keeps `.env` out of
git, and `wasit.config.json` refuses any value shaped like a Stellar secret key. Run Wasit only against a service you
operate.

> [!WARNING]
> **Use test-only keys for the testnet runs, and keep mainnet funds away from them.**
>
> - The testnet payer (`STELLAR_PRIVATE_KEY`) must be a key made only for testing, from an account that holds test
>   funds and nothing else. Never use an address that holds a mainnet balance.
> - A Stellar secret key is not tied to a network: the same key also controls that address on mainnet. If you put the
>   key of an account with mainnet funds into a testnet run or a GitHub secret, whoever can read it controls those funds.
> - Make a new key for the test: `npx -y @wasit-dev/cli@0.8.0 wallet create --role x402 --fund` makes one and funds it on
>   testnet. Check that the account holds nothing on mainnet before you use it.
> - The full x402 payment checks (Step 4) must only ever spend test funds, from an account used for experiments.
> - The mainnet payer is a different account, made for the mainnet run only (Step 7). Its key goes only in your shell
>   or in the secret of the GitHub environment `wasit-mainnet`, with a required reviewer.

## When something fails

| Message | What to do |
| --- | --- |
| `pinned.payTo is still the template's placeholder` | Step 2 (or Step 6, item 2, for mainnet). |
| `the facilitator … did not answer /supported` | Check `OZ_API_KEY`: it must be the key of the network in `X402_NETWORK`. If the reason is `fetch failed`, the facilitator was not reached: try again. |
| `X402_NETWORK is stellar:pubnet: set OZ_API_KEY` | Mainnet needs the OpenZeppelin mainnet key. |
| `cannot read wasit.config.json (ENOENT)` | Run Wasit from this folder, or pass `--config <path>`. |
| `a paying run there needs --mainnet` | You ran the mainnet environment without `--mainnet`. |
| `Wasit mainnet read-only not run` (a notice in the Actions run) | Add the repository secret `OZ_MAINNET_API_KEY` (Step 6). |
| `The seller did not answer on http://127.0.0.1:4414/health` (Actions) | The seller's own message is printed above it: usually `OZ_API_KEY` is not the mainnet key, or the mainnet `payTo` is still the placeholder. |
| The paid mainnet job stops before it signs | Start it by hand on `main`, with a deployed `https://` seller in the environment you named, and `WASIT_MAINNET_PAYER_SECRET` in the GitHub environment `wasit-mainnet`. The job summary says which rule stopped it. |
| `the service exited with code 2 before it answered` | The seller's own message is just above it. |
| `EADDRINUSE` (port already in use) | Another seller is still running on that port (4413 testnet, 4414 mainnet): stop it with Ctrl+C. |

## What was tested

On 2026-12-11, with Wasit 0.8.0 (npm), on macOS, on our own copy of this seller on `127.0.0.1`.

On Stellar testnet, with test funds:

- `npm test`: 29 tests pass, among them the paid route against a stand-in facilitator: a valid request is settled
  once; the reject case, an empty topic, a body that is not JSON and a body over 16 KB are verified and not settled.
  `npm run test:template`: 5 pass. `npm audit`: 0 vulnerabilities.
- `wasit run --read-only --start` without a key (public facilitator): X402-01 to X402-05 pass.
- The same with an OpenZeppelin testnet key: X402-01 to X402-05 pass.
- The paid run through the OpenZeppelin testnet facilitator, four times (the last on these files): X402-01 to
  X402-11 pass, in about two minutes each. Each run settled one payment of 0.01 USDC, with the fee paid by the
  facilitator, read back on Horizon testnet.
- The template as shipped: the seller refuses the placeholder address, and the run stops with exit 2.
- The seller deployed on Vercel from these files, through the public facilitator: `wasit run` against its `https://`
  address, X402-01 to X402-11 pass, one settlement of 0.01 USDC read back on Horizon testnet.
- The workflow in [a repository made from this template](https://github.com/dzakwannajmi/hackathon-starter-test):
  the first run stops at the placeholder address; after Step 2, the runs on a push and on
  [a pull request](https://github.com/dzakwannajmi/hackathon-starter-test/pull/1) pass X402-01 to X402-05 and Wasit
  writes its report on the pull request.

On Stellar mainnet, with real funds, following Step 6 (18:14 UTC, on commit `dc06db1`; the routes have moved since):

- `wasit run --dry-run --env mainnet`: the plan, at most $0.045 of the $1 cap, nothing signed.
- `wasit run --mainnet --env mainnet --ledger-dir ./ledgers`: X402-01 to X402-11 pass, `Ledger: consistent`, exit 0.
  X402-06 settled one payment of 0.01 USDC from the payer to `payTo`, with the fee paid by the facilitator:
  [the transaction](https://stellar.expert/explorer/public/tx/5fa0aa817f5462f10b9a9c73ddad264f612a6cdd6b03e488f219d0e1555a8084),
  read back on public Horizon. The payer's USDC went down by exactly 0.01 and its XLM did not move.

On 2026-12-15, with Wasit 0.8.0 (npm) and the Wasit v0.8.0 Action, in [a repository made from this template](https://github.com/dzakwannajmi/hackathon-starter-test):

- From the terminal, on testnet: the paid run (`wasit run --start`) passes X402-01 to X402-11, with a testnet-only payer.
- From the terminal, on mainnet, read-only: `wasit run --read-only --env mainnet` against the seller on
  `127.0.0.1:4414` passes X402-01 to X402-05; nothing was signed.
- In CI, on a pull request ([example](https://github.com/dzakwannajmi/hackathon-starter-test/pull/3)): the job "Wasit (testnet)"
  and the check "Wasit conformance" pass; the two mainnet jobs are skipped, by design.
- In CI, started by hand (`testnet-full`, [run](https://github.com/dzakwannajmi/hackathon-starter-test/actions/runs/49590858907)):
  "Wasit (testnet)" runs the payment tier and X402-01 to X402-11 pass.
- In CI, started by hand (`mainnet-read-only`, [run](https://github.com/dzakwannajmi/hackathon-starter-test/actions/runs/49593587309)):
  "Wasit (mainnet, read-only)" starts the seller on Stellar mainnet in the job and X402-01 to X402-05 pass. An earlier
  run with a wrong facilitator key stopped at the seller with the facilitator's 401, and nothing else ran.

- In CI, started by hand (`mainnet-paid`, environment `wasit-mainnet`, a seller deployed on Vercel on Stellar mainnet,
  [run](https://github.com/dzakwannajmi/starter-clean-test/actions/runs/49605163436)): X402-01 to X402-11 pass,
  `Ledger: consistent`, and the payer's USDC went down by exactly 0.01. X402-06 settled one payment:
  [the transaction](https://stellar.expert/explorer/public/tx/a274fa20949baf2bc1481c3c817d97a5d8062cc1498b19a6deafa7ee98e6f138). The first attempt (run 49604536081) was refused before
  anything was signed, with "Invalid payment required response", while the deployed seller was cold; the second, after
  a request to warm it up, passed. Warm up a seller on Vercel with one request to `/paid` before you start the job.

On 2026-12-15 and 16, in a second repository made from this template without any file changed but the two receiving
addresses ([starter-clean-test](https://github.com/dzakwannajmi/starter-clean-test)): the terminal runs on testnet and on
mainnet (read-only and paid) and the CI runs above passed again.

Not yet run with this template: the free checks on mainnet with a receiving address that has never been funded;
Windows.

## License

MIT. See `LICENSE`.
