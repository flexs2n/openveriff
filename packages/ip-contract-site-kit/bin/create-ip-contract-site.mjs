import { readFile } from "node:fs/promises";
import path from "node:path";
import { generateIpContractSite } from "../src/generator.js";

const [specPath, outPath] = process.argv.slice(2);
if (!specPath || !outPath) {
  console.error("Usage: create-ip-contract-site <spec.json> <output-dir>");
  process.exit(2);
}

const spec = JSON.parse(await readFile(specPath, "utf8"));
const result = await generateIpContractSite({
  outDir: path.resolve(outPath),
  brand: spec.brand,
  networkName: spec.networkName,
  description: spec.description,
  contracts: spec.contracts,
});
console.log(`Generated IP contract site ${result.networkName} (${result.contractCount} contracts) at ${result.outDir}`);
