// Copies SpendVault abi + creation bytecode from forge output into the app. Run after `forge build`.
import { readFileSync, writeFileSync } from "node:fs";
const a = JSON.parse(readFileSync("out/SpendVault.sol/SpendVault.json", "utf8"));
writeFileSync("app/src/SpendVault.artifact.json", JSON.stringify({ abi: a.abi, bytecode: a.bytecode.object }));
console.log("wrote app/src/SpendVault.artifact.json");
