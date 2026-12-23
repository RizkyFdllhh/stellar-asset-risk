// The seller's settings, kept apart from the server so they can be tested without a network.
// Nothing here reads a secret except OZ_API_KEY, and nothing here prints one.
import { StrKey } from "@stellar/stellar-sdk";

/** The two networks this seller can advertise. Testnet is the default. */
export const NETWORKS = ["stellar:testnet", "stellar:pubnet"];

/**
 * The Built on Stellar x402 facilitator (OpenZeppelin Channels). It needs an API key for each network, and it pays
 * the network fee, so this server holds no Stellar secret key. Source, read 2026-12-11:
 * https://developers.stellar.org/docs/build/agentic-payments/x402/built-on-stellar
 */
export const OZ_FACILITATOR = {
  "stellar:pubnet": "https://channels.openzeppelin.com/x402",
  "stellar:testnet": "https://channels.openzeppelin.com/x402/testnet",
};

/** The public facilitator, testnet only, with no key. Used on testnet when OZ_API_KEY is not set (CI has no key). */
export const PUBLIC_TESTNET_FACILITATOR = "https://www.x402.org/facilitator";

/**
 * The receiving address this template ships with. It is a valid address that nobody uses, so the config loads,
 * but the seller refuses to start with it: you must put your own address in wasit.config.json.
 */
export const PLACEHOLDER_PAY_TO = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";

export class SettingsError extends Error {}

/** X402_NETWORK: empty means stellar:testnet. Anything else must be one of NETWORKS. */
export function readNetwork(env) {
  const raw = String(env.X402_NETWORK ?? "").trim();
  if (raw === "") return "stellar:testnet";
  if (!NETWORKS.includes(raw)) {
    throw new SettingsError(`X402_NETWORK must be stellar:testnet or stellar:pubnet (got "${raw.slice(0, 40)}").`);
  }
  return raw;
}

/**
 * Which facilitator to use. With OZ_API_KEY: OpenZeppelin, on the URL of that network. Without it: the public
 * facilitator on testnet, and a refusal on mainnet.
 */
export function chooseFacilitator(network, apiKey) {
  const key = String(apiKey ?? "").trim();
  if (key !== "") {
    return { url: OZ_FACILITATOR[network], name: "OpenZeppelin (Built on Stellar)", apiKey: key };
  }
  if (network === "stellar:testnet") {
    return { url: PUBLIC_TESTNET_FACILITATOR, name: "x402.org (public, testnet only, no key)", apiKey: undefined };
  }
  throw new SettingsError(
    "X402_NETWORK is stellar:pubnet: set OZ_API_KEY to your OpenZeppelin mainnet key " +
      "(https://channels.openzeppelin.com/gen, GitHub login). A testnet key does not work on mainnet.",
  );
}

/**
 * The receiving address, read from wasit.config.json: `pinned.payTo` of the environments on this network. Several
 * environments may share a network (on this machine and deployed, say), as long as they pin the same address.
 * The seller and Wasit read the same value, so they cannot disagree.
 */
export function payToFor(config, network) {
  const environments = Object.entries(config?.environments ?? {});
  const matches = environments.filter(([, environment]) => (environment?.network ?? "stellar:testnet") === network);
  if (matches.length === 0) {
    throw new SettingsError(`wasit.config.json has no environment on ${network}.`);
  }
  for (const [name, environment] of matches) {
    const payTo = environment?.pinned?.payTo;
    if (typeof payTo !== "string" || !StrKey.isValidEd25519PublicKey(payTo)) {
      throw new SettingsError(`wasit.config.json: environments.${name}.pinned.payTo must be a Stellar address (G...).`);
    }
    if (payTo === PLACEHOLDER_PAY_TO) {
      throw new SettingsError(
        `wasit.config.json: environments.${name}.pinned.payTo is still the template's placeholder. ` +
          "Put your own receiving address there (an account with the USDC trustline on this network). See README, step 2.",
      );
    }
  }
  const addresses = new Set(matches.map(([, environment]) => environment.pinned.payTo));
  if (addresses.size > 1) {
    const names = matches.map(([name]) => name).join(", ");
    throw new SettingsError(
      `wasit.config.json: the environments on ${network} (${names}) pin different payTo addresses; pin the same one.`,
    );
  }
  return { environment: matches.map(([name]) => name).join(", "), payTo: matches[0][1].pinned.payTo };
}

/**
 * The default port of each network, as in wasit.config.json's baseUrl. Two ports, so a mainnet seller left running
 * is never the one a testnet run reaches, and the reverse.
 */
export const DEFAULT_PORT = { "stellar:testnet": 4413, "stellar:pubnet": 4414 };

/** PORT (default: the network's port) and HOST (default 127.0.0.1: nothing outside your computer can reach it). */
export function readListen(env, network = "stellar:testnet") {
  const port = env.PORT === undefined || String(env.PORT).trim() === "" ? DEFAULT_PORT[network] : Number(env.PORT);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new SettingsError("PORT must be a whole number from 1 to 65535.");
  }
  const host = String(env.HOST ?? "").trim() || "127.0.0.1";
  return { port, host };
}
