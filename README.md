# Stellar Asset Risk Check

A small x402 seller on Stellar. It answers one question for **$0.01** a call: **what is the issuer of an
asset allowed to do to the buyer's balance** — freeze it, take it back, or neither?

Built on the [Wasit starter](https://github.com/wasit-labs/wasit-starter) and checked with
[Wasit](https://github.com/wasit-labs/wasit): `X402-01` to `X402-11` on testnet, and `X402-01` to
`X402-05` on mainnet.

## The service

| | |
| --- | --- |
| Paid route | `POST /paid` |
| Request | `{ "asset": "USDC", "issuer": "G..." }` |
| Price | `$0.01` a call (100000 base units of USDC) |
| Payment lifetime | 60 seconds |
| Free route | `GET /health` |
| Source of truth | Horizon, public and read-only: no API key, no chain write |

The four flags come from Horizon's `/assets` record for that code and issuer. In that record `accounts`
and `balances` are objects, one entry per authorisation state; this service reads `authorized`.

## The answer

One answer for Circle's testnet USDC, trimmed. The numbers move with the chain; the shape does not.

```json
{
  "requested": { "asset": "USDC", "issuer": "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5" },
  "network": "stellar:testnet",
  "source": "horizon-testnet",
  "found": true,
  "risk": "medium",
  "score": 25,
  "decision": "caution",
  "checks": [
    { "flag": "auth_clawback_enabled", "set": false, "points": 0,  "severity": "none" },
    { "flag": "auth_revocable",        "set": true,  "points": 25, "severity": "medium" },
    { "flag": "auth_required",         "set": false, "points": 0,  "severity": "none" },
    { "flag": "auth_immutable",        "set": false, "points": 0,  "severity": "none" }
  ],
  "flags": { "authRequired": false, "authRevocable": true, "authImmutable": false, "authClawbackEnabled": false },
  "tokenContract": "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
  "reasons": ["the issuer can freeze your balance"]
}
```

### What each flag is worth

| Flag | Points | Severity | What it means for the buyer |
| --- | --- | --- | --- |
| `auth_clawback_enabled` | +50 | high | the issuer can take the balance back without consent |
| `auth_revocable` | +25 | medium | the issuer can freeze the balance |
| `auth_required` | +10 | low | the issuer must approve the account before it can hold the asset |
| `auth_immutable` | −20 | info | the issuer can no longer change these flags |

The score is the sum of the weights, clamped to 0..100. The band follows the score: `>= 50` is `high`
and the decision is **avoid**, `>= 25` is `medium` and the decision is **caution**, below that is `low`
and the decision is **allow**.

Because every weight is in the answer, the score can be added up by hand. The same flags always give
the same verdict, and `test/routes.test.mjs` checks that the verdict is a pure function of them.
`decision` is the one word a caller can branch on; `reasons` says the same thing in prose.

Two honest limits are part of the answer:

- **The asset is not on that network.** `found` is `false`, `risk` is `unknown`, `decision` is
  `unknown` and `checks` is empty. An asset that is not there cannot be judged.
- **A flag missing from the record reads as not set.** The verdict is only as good as the flags
  Horizon sends; a changed record shape would lower the score instead of raising an alarm.

## How the money rules are kept

- A request that must be refused gets **400, from inside the handler and after the payment
  middleware**. That is what `wasit.config.json` declares as its `reject` case, so `X402-11` has
  something to watch, and the payment is not settled because the answer is 400 or above.
- A failure of the source gets **502**, so the buyer is not charged for an answer they did not get.
- **No 3xx.** The middleware settles every answer below 400, redirects included.
- **No single-use route.** A service that refuses a second call would skip `X402-07`, `X402-09`,
  `X402-10` and `X402-11` as "resource consumed".
- The seller holds **no Stellar secret key**: the facilitator verifies and settles each payment and
  pays the network fee.

## Run it

```sh
npm ci
npm start          # testnet listens on 127.0.0.1:4413, mainnet on 127.0.0.1:4414
```

| Variable | Who reads it | Notes |
| --- | --- | --- |
| `X402_NETWORK` | the seller | `stellar:testnet` (the default) or `stellar:pubnet` |
| `OZ_API_KEY` | the seller | the facilitator key of that network. Without it, testnet uses the public facilitator and mainnet refuses to start |
| `HOST`, `PORT` | the seller | default `127.0.0.1`, and 4413 or 4414 by network |
| `STELLAR_PRIVATE_KEY` | Wasit, for the paid run | the payer of that run. It lives in a shell, never here |

The receiving address is `pinned.payTo` in `wasit.config.json`. The seller and Wasit read the same
value, so they cannot disagree, and the seller refuses to start while it still holds the template's
placeholder.

## Test it

```sh
npm test               # routes, safety, settings and server
npm run test:template  # the template as published
```

- `test/routes.test.mjs` drives the money path against a stand-in facilitator and a stand-in Horizon:
  **20 tests**, including the verdict as a pure function of the four flags and the per-flag weights.
- `test/safety.test.mjs` keeps secrets out of the files and the workflow, keeps every action pinned to
  a commit, and keeps the dependencies exact.
- `test/settings.test.mjs` covers the network, the facilitator and the receiving address.
- `test/server.test.mjs` starts a real server, so it has to spawn a child process: in a restricted
  environment that forbids pipes it fails with `spawn EPERM`, which is the environment, not the code.
- `test/template/template.test.mjs` checks the template as published and is expected to fail once the
  repository is yours.

## Evidence

| Run | Result |
| --- | --- |
| Wasit, read-only, testnet | `X402-01` to `X402-05` **PASS**, `Result: 1 graded (exit 0)` |
| Wasit, paid, testnet | `X402-01` to `X402-11` **PASS**, `Result: 1 graded (exit 0)` |
| Wasit, read-only, mainnet | `X402-01` to `X402-05` **PASS**, `Result: 1 graded (exit 0)` |
| GitHub Actions, `Wasit (testnet)` | **success** |

The paid testnet run settled one payment of 0.01 USDC from the payer to the receiving address, and
Wasit verified it from the transfer event on the chain:

```
https://stellar.expert/explorer/testnet/tx/e0c9b1b16e875c47b640038acc676f0e4cebc614dff8bc81bd24e90cd9442137
```

In the same run, `X402-11` found that the authorization of the refused request expired **unused**: the
buyer was not charged for the request the service refused.

## Layout

| File | What it does |
| --- | --- |
| `server.mjs` | creates the Express app and starts the seller |
| `src/routes.mjs` | the routes: the free `/health`, and the paid `POST /paid` behind the x402 middleware |
| `src/settings.mjs` | reads the network, the facilitator key and the receiving address |
| `wasit.config.json` | the two environments Wasit runs against, and the `reject` case |
| `test/` | the tests above |
| `.github/workflows/wasit.yml` | the Wasit Action, on a push and on a pull request |

The starter's step-by-step guide, which this repository follows, is upstream:
[`wasit-labs/wasit-starter`](https://github.com/wasit-labs/wasit-starter).

## Keys

No key is in this repository, and none may be added. The seller holds no Stellar secret key at all:
`OZ_API_KEY` is a facilitator key, and the payer's key lives only in the shell of whoever runs the
paid check. Public addresses (`G...`) and transaction hashes are fine to publish.
