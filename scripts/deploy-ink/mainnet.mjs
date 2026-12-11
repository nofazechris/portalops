// Deploy an ink! contract to a Portaldot network. Default: the PortalOps Registry (contracts/ink/portalops_registry).
//
//   node scripts/deploy-ink/mainnet.mjs                  simulate only: nothing is signed or sent, no key is asked for
//   node scripts/deploy-ink/mainnet.mjs --send           deploy: asks for your secret phrase (hidden), shows the cost, then asks you to type DEPLOY
//
// Options: --contract <name>     portalops_registry (default) or portal_ping_ink (the demo)
//          --url <ws endpoint>   default wss://live-v3-node.portaldot.dev (V3 Live)
//          --as <address>        simulate from this account (public address only)
//          --type ed25519        if your wallet account is ed25519 (default sr25519)
//
// The secret phrase is typed into this terminal, kept in memory for this run, and never written to disk or printed.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { ApiPromise, WsProvider } from "@polkadot/api";
import { Keyring } from "@polkadot/keyring";
import { cryptoWaitReady, randomAsHex } from "@polkadot/util-crypto";

const args = process.argv.slice(2);
const option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const send = args.includes("--send");
const url = option("--url", "wss://live-v3-node.portaldot.dev");
const keyType = option("--type", "sr25519");

const name = option("--contract", "portalops_registry");
if (!/^[a-z0-9_]+$/.test(name)) throw new Error("--contract must be a contract folder name");
// The committed bundle first (no Rust needed), then a fresh local build.
const found = [`../../contracts/ink/${name}/${name}.contract`, `../../contracts/ink/${name}/target/ink/${name}.contract`].map((p) => new URL(p, import.meta.url)).find((u) => existsSync(u));
if (!found) throw new Error(`No built ${name}.contract found under contracts/ink/${name}.`);
const artifact = JSON.parse(readFileSync(found, "utf8"));
const wasm = artifact.source.wasm;
const constructorData = artifact.spec.constructors.find((c) => c.label === "new").selector;

function askHidden(question) {
  if (!process.stdin.isTTY) throw new Error("--send needs an interactive terminal, so the secret phrase is never passed as text");
  return new Promise((resolve) => {
    let typed = "";
    process.stdout.write(question);
    process.stdin.setRawMode(true);
    process.stdin.setEncoding("utf8");
    process.stdin.resume();
    const onData = (chunk) => {
      for (const ch of chunk) {
        if (ch === "\r" || ch === "\n") {
          process.stdin.off("data", onData);
          process.stdin.setRawMode(false);
          process.stdin.pause();
          process.stdout.write("\n");
          return resolve(typed.trim());
        }
        if (ch === "\u0003") process.exit(130);
        typed = ch === "\b" || ch === "\u007f" ? typed.slice(0, -1) : typed + ch;
      }
    };
    process.stdin.on("data", onData);
  });
}

await cryptoWaitReady();
const api = await ApiPromise.create({ provider: new WsProvider(url), noInitWarn: true });
const decimals = api.registry.chainDecimals[0];
const symbol = api.registry.chainTokens[0];
const amount = (v) => `${(Number(BigInt(v.toString()) / 10n ** BigInt(decimals - 4)) / 1e4).toLocaleString("en-US")} ${symbol}`;

console.log(`Network   : ${(await api.rpc.system.chain()).toString()}  (${url})`);
console.log(`Genesis   : ${api.genesisHash.toHex()}`);

let signer;
let from = option("--as");
if (send) {
  const secret = await askHidden("Secret phrase or seed of the deploying account (hidden): ");
  signer = new Keyring({ type: keyType, ss58Format: 42 }).addFromUri(secret);
  from = signer.address;
}
const simulatedOnly = !from;
if (!from) from = (await api.query.sudo.key()).unwrap().toString(); // a funded account, used only to simulate

const free = (await api.query.system.account(from)).data.free.toBigInt();
console.log(simulatedOnly ? "Account   : (none given: simulating from a funded account)" : `Account   : ${from}\nBalance   : ${amount(free)}`);

const salt = randomAsHex(32);
const dry = await api.call.contractsApi.instantiate(from, 0, null, null, { Upload: wasm }, constructorData, salt);
if (dry.result.isErr) {
  console.log(`\nThe network would refuse this deployment: ${JSON.stringify(dry.result.asErr.toHuman())}`);
  if (!simulatedOnly && free === 0n) console.log("This account has no balance on this network.");
  await api.disconnect();
  process.exit(2);
}
const deposit = dry.storageDeposit.isCharge ? dry.storageDeposit.asCharge.toBigInt() : 0n;
const limit = (deposit * 11n) / 10n;
const gas = api.registry.createType("WeightV2", {
  refTime: (dry.gasRequired.refTime.toBigInt() * 12n) / 10n,
  proofSize: (dry.gasRequired.proofSize.toBigInt() * 12n) / 10n,
});
const tx = api.tx.contracts.instantiateWithCode(0, gas, limit, wasm, constructorData, salt);
const fee = (await tx.paymentInfo(from)).partialFee.toBigInt();
const existential = api.consts.balances.existentialDeposit.toBigInt();
const needed = deposit + fee + existential;

console.log(`\nContract  : ${artifact.contract.name} ${artifact.contract.version}`);
console.log(`Code      : ${(wasm.length - 2) / 2} bytes, hash ${artifact.source.hash}`);
console.log(`Deposit   : ${amount(deposit)} (locked on-chain for the code and contract)`);
console.log(`Fee       : about ${amount(fee)}`);
console.log(`You need  : about ${amount(needed)}`);

if (!send) {
  console.log("\nSimulation only: the network accepts this contract. Nothing was signed or sent.");
  await api.disconnect();
  process.exit(0);
}
if (free < needed) {
  console.log(`\nNot enough balance: ${amount(needed - free)} short. Nothing was sent.`);
  await api.disconnect();
  process.exit(2);
}

const prompt = createInterface({ input: process.stdin, output: process.stdout });
const answer = await prompt.question("\nType DEPLOY to sign and send this transaction: ");
prompt.close();
if (answer.trim() !== "DEPLOY") {
  console.log("Cancelled. Nothing was sent.");
  await api.disconnect();
  process.exit(0);
}

console.log("Sending...");
const record = await new Promise((resolve, reject) => {
  tx.signAndSend(signer, ({ status, events, dispatchError, txHash }) => {
    if (status.isInBlock) console.log("In a block, waiting for finality...");
    if (!status.isFinalized) return;
    if (dispatchError) {
      const reason = dispatchError.isModule ? api.registry.findMetaError(dispatchError.asModule).name : dispatchError.toString();
      return reject(new Error(`the chain rejected the deployment: ${reason}`));
    }
    const made = events.find(({ event }) => event.section === "contracts" && event.method === "Instantiated");
    resolve({
      network: url,
      genesis: api.genesisHash.toHex(),
      contract: made?.event.data[1].toString(),
      deployer: from,
      contractName: artifact.contract.name,
      codeHash: artifact.source.hash,
      block: status.asFinalized.toHex(),
      transaction: txHash.toHex(),
    });
  }).catch(reject);
});

const out = new URL(`./deployment-${artifact.contract.name}.json`, import.meta.url);
writeFileSync(out, JSON.stringify(record, null, 2) + "\n");
console.log(`\nDeployed. Contract address: ${record.contract}`);
console.log(`Details saved to scripts/deploy-ink/deployment-${artifact.contract.name}.json`);
await api.disconnect();
