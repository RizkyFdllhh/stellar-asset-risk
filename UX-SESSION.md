# UX session: running Wasit against this seller

Notes from my own session, from the first command to the result. **No key appears in this file.** The
commands that create or use a key were run in my own shell with a hidden prompt, and the secrets are
not written down here.

## 1. Where I started

The seller is built on the [Wasit starter](https://github.com/wasit-labs/wasit-starter). I replaced the
paid route so it sells one thing: a risk verdict for a Stellar asset — can the issuer freeze or claw
back a buyer's balance? The starter allows three files to change (`src/routes.mjs`,
`wasit.config.json`, `test/routes.test.mjs`), and that is what I changed.

## 2. Two accounts on testnet

Wasit needs two accounts: one that pays, and one that receives (`payTo`).

**The receiving account** was created in [Stellar Lab](https://lab.stellar.org): create a keypair, fund
it with Friendbot, then Change Trust for `USDC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5`.

My first attempt at the Change Trust failed, and that was useful information:

```text
Transaction failed!  Transaction submission failed. Server responded: 400 Bad Request
extras.result_codes: {"transaction":"tx_too_late"}
```

The builder had set the time bounds to five minutes from when I clicked, and signing took longer than
that. I started over and left the time bounds empty; the second attempt was accepted:

```text
operation  : change_trust   ok=true   asset=USDC:GBBD47IF...   created=2026-12-23T17:20:28Z
```

One detail I noticed afterwards: the transaction that landed carried the Change Trust operation
**twice** (the fee was 200 stroops, not 100). Two Change Trust operations for the same asset are
idempotent, so the trustline is correct: `authorized=true`, limit at the maximum, balance 0.

**The paying account** was created with the CLI:

```powershell
npx -y @wasit-dev/cli@0.8.0 wallet create --role x402 --fund
npx -y @wasit-dev/cli@0.8.0 wallet status --role x402
```

```text
x402  GAPGXFRT4MPLDH6RYBEIIMN4MOSKN7FUO4MZQII4UUTXTQ7KE4FG5JLO
    XLM        10000.0000000
```

Then `wallet fund --role x402 --asset usdc` answered:

```text
STELLAR_PRIVATE_KEY is not set. Run `wasit wallet create --role x402` first.
```

That is the one thing that slowed me down: **the CLI keeps no wallet of its own.** `fund` and `status`
read `STELLAR_PRIVATE_KEY` from the shell, so a key created by `wallet create` has to be put back into
the environment before those commands can do anything. Setting it from a hidden prompt fixed it, and
the same command then opened the trustline:

```powershell
$env:STELLAR_PRIVATE_KEY = [System.Net.NetworkCredential]::new('', (Read-Host 'payer secret' -AsSecureString)).Password
npx -y @wasit-dev/cli@0.8.0 wallet fund --role x402 --asset usdc
```

```text
√ Checking XLM balance...
√ Trustline created.
No USDC balance yet. Get some at https://faucet.circle.com ...
```

## 3. Getting USDC for the payer

`https://faucet.circle.com` did not answer: the page timed out in my browser, and the same host timed
out again when it was checked from the command line, so the payer still held 0 USDC and the paid run
could not happen.

Instead of waiting, I bought the USDC **on the network itself**: a path payment on the Stellar testnet
order book, built and signed in Stellar Lab (Path Payment Strict Send, 2 XLM, destination asset
USDC).

```text
path_payment_strict_send   ok=true   kirim 2.0000000 XLM  ->  dapat 4.1120641 USDC
```

That is a fair amount of work for four dollars of test money, but it needed no third party.

## 4. The paid run on testnet

```powershell
cd "D:\Stellar ( Nasmi )\stellar-asset-risk"
npx -y @wasit-dev/cli@0.8.0 run --start 2>&1 | Tee-Object testnet-run.txt
```

Two things to expect. First, in PowerShell the seller's own log lines arrive as **red
`NativeCommandError` records** when the output goes through `2>&1`; the run is not failing, and it
continues (the starter's README says the same). Second, the run takes about two minutes, because
`X402-11` waits for the authorization it signed to expire.

I stopped my first attempt too early — I saw the red text, assumed it was broken, and interrupted it.
The second attempt was left alone and finished:

```text
PASS  X402-01  402 Response Status
PASS  X402-02  Payment Header Present
PASS  X402-03  Header Payload Decodable
PASS  X402-04  Required Fields Present
PASS  X402-05  Network Identifier Valid
PASS  X402-06  Signature Resubmit Accepted
PASS  X402-07  Invalid Signature Rejected
PASS  X402-08  Payment Replay Rejected
PASS  X402-09  Underpayment Rejected
PASS  X402-10  Expired Authorization Rejected
PASS  X402-11  Rejected Request Not Settled
Summary: 1 graded.
Result: 1 graded (exit 0).
```

Interestingly, the interrupted attempt **had** paid: the payer fell by exactly 0.01 USDC and the
receiving address rose by exactly 0.01 USDC. Only the report was lost, not the money. The finished run
settled one more payment of 0.01 USDC:

```text
https://stellar.expert/explorer/testnet/tx/e0c9b1b16e875c47b640038acc676f0e4cebc614dff8bc81bd24e90cd9442137
```

## 5. The read-only checks on mainnet

Two terminals, in the same folder. In the first, the seller on mainnet (the facilitator key is typed
into a hidden prompt and never printed):

```powershell
$env:OZ_API_KEY = [System.Net.NetworkCredential]::new('', (Read-Host 'OZ mainnet key' -AsSecureString)).Password
$env:X402_NETWORK = 'stellar:pubnet'
npm start
```

```text
seller: facilitator OpenZeppelin (Built on Stellar), https://channels.openzeppelin.com/x402: stellar:pubnet ...
seller ready on http://127.0.0.1:4414/paid (POST, $0.01, stellar:pubnet, lifetime 60 s)
```

In the second:

```powershell
npx -y @wasit-dev/cli@0.8.0 run --read-only --env mainnet
```

```text
PASS  X402-01  402 Response Status
PASS  X402-02  Payment Header Present
PASS  X402-03  Header Payload Decodable
PASS  X402-04  Required Fields Present
PASS  X402-05  Network Identifier Valid
Summary: 1 graded.
Result: 1 graded (exit 0).
```

Then Ctrl+C in the first terminal, and both variables removed from the shell.

## 6. What got in the way, in order of how much time it cost

1. **The CLI does not remember a key.** `wallet create` prints one; `fund` and `status` then need
   `STELLAR_PRIVATE_KEY` set again. Once that is clear it is fine, but the error message
   (`Run wasit wallet create --role x402 first`) suggests the account is missing when the key is
   simply absent from the environment.
2. **`tx_too_late` in Stellar Lab.** "Set to 5 min from now" is easy to outrun while filling the form.
   Leaving the time bounds empty is a better default for a transaction you sign immediately.
3. **The Circle faucet was unreachable.** Reaching for a DEX path payment works, but it is a detour
   that a first-time user will not think of.
4. **The run output file trips the starter's own safety test.** `test/safety.test.mjs` fails with
   `testnet-run.txt has a 64-hex value` while the run's `.txt` sits in the repository: the test reads
   every file and treats a bare 64-hex value as a possible key, and a transaction hash is exactly
   that. Keeping the run outputs outside the repository, or exempting a `tx` hash the same way the
   explorer links are exempted, would remove the trap. The README asks you to keep the file in the
   folder and `npm test` then fails, which is confusing rather than dangerous.
5. **Red text that is not an error.** In PowerShell, `2>&1` turns the seller's stderr into
   `NativeCommandError` records. It cost me one interrupted paid run.
