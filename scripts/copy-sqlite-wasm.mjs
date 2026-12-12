import { copyFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname } from "node:path";

const candidates = [
  "node_modules/@sqlite.org/sqlite-wasm/dist/sqlite3.wasm",
  "node_modules/@sqlite.org/sqlite-wasm/sqlite-wasm/jswasm/sqlite3.wasm",
  "node_modules/@sqlite.org/sqlite-wasm/jswasm/sqlite3.wasm",
  "node_modules/@sqlite.org/sqlite-wasm/sqlite3.wasm",
];

const target = "public/sqlite3.wasm";
const source = candidates.find((candidate) => existsSync(candidate));

if (!source) {
  console.warn("[backend-studio] sqlite3.wasm not found; run npm install again.");
  process.exit(0);
}

await mkdir(dirname(target), { recursive: true });
await copyFile(source, target);
console.log(`[backend-studio] copied ${source} -> ${target}`);
