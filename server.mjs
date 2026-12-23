// A small x402 seller on Stellar: one paid route, POST /paid, at $0.01 a call (the route is in src/routes.mjs).
//
// The network is X402_NETWORK (stellar:testnet by default, or stellar:pubnet). The receiving address is read from
// wasit.config.json (pinned.payTo of the environment on that network), so the seller and Wasit always agree.
// The facilitator is OpenZeppelin's Built on Stellar facilitator when OZ_API_KEY is set; it pays the network fee,
// so this server holds no Stellar secret key. On testnet without a key, the public x402.org facilitator is used.
import fs from "node:fs";
import express from "express";
import { HTTPFacilitatorClient } from "@x402/core/server";
import { LIFETIME_SECONDS, PRICE, ROUTE, createRoutes } from "./src/routes.mjs";
import { SettingsError, chooseFacilitator, payToFor, readListen, readNetwork } from "./src/settings.mjs";

function stop(message) {
  console.error(`seller: ${message}`);
  process.exit(2);
}

let network, facilitator, payTo, environmentName, listen;
try {
  network = readNetwork(process.env);
  facilitator = chooseFacilitator(network, process.env.OZ_API_KEY);
  // Removed from process.env so nothing this code starts inherits it. The operating system still shows the
  // environment the process was started with to the same user (and so does the npm process that started it).
  delete process.env.OZ_API_KEY;
  const config = JSON.parse(fs.readFileSync(new URL("./wasit.config.json", import.meta.url), "utf8"));
  ({ payTo, environment: environmentName } = payToFor(config, network));
  listen = readListen(process.env, network);
} catch (error) {
  if (error instanceof SettingsError) stop(error.message);
  if (error instanceof SyntaxError) stop("wasit.config.json is not valid JSON.");
  throw error;
}

const facilitatorClient = new HTTPFacilitatorClient({
  url: facilitator.url,
  ...(facilitator.apiKey === undefined
    ? {}
    : {
        createAuthHeaders: async () => {
          const header = { Authorization: `Bearer ${facilitator.apiKey}` };
          return { verify: header, settle: header, supported: header };
        },
      }),
});

// Before listening: the facilitator must answer with this key and list this network.
let supported;
try {
  supported = await facilitatorClient.getSupported();
} catch (error) {
  const reason = String(error?.message ?? error).slice(0, 200);
  stop(
    `the facilitator ${facilitator.url} did not answer /supported (${reason}). ` +
      "Is OZ_API_KEY the key for this network? A testnet key does not work on mainnet, and the reverse.",
  );
}
const kind = (supported.kinds ?? []).find((k) => k.network === network && k.scheme === "exact");
if (!kind) stop(`the facilitator ${facilitator.url} does not list ${network} with the exact scheme.`);
console.log(
  `seller: facilitator ${facilitator.name}, ${facilitator.url}: ${network} exact, x402 v${kind.x402Version}, ` +
    `fees sponsored: ${kind.extra?.areFeesSponsored === true ? "yes" : "no"}`,
);

const app = express();
app.disable("x-powered-by");
app.use(createRoutes({ facilitatorClient, network, payTo }));
app.listen(listen.port, listen.host, () => {
  console.log(
    `seller ready on http://${listen.host}:${listen.port}${ROUTE} (POST, ${PRICE}, ${network}, ` +
      `lifetime ${LIFETIME_SECONDS} s); payTo ${payTo} (pinned in wasit.config.json: ${environmentName})`,
  );
});
