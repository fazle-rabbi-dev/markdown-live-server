#!/usr/bin/env bun
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Usage: mdlive [dir] [port]
// Note: --hot is not supported via the global mdlive command (Bun restricts
// --hot watching to the project directory). Run `bun --hot run server.ts`
// from the project folder for server hot-reload.
const others = process.argv.slice(2);

const binDir = path.dirname(fileURLToPath(import.meta.url));
const serverPath = path.join(binDir, "server.ts");

const child = spawn("bun", ["run", serverPath, ...others], {
  stdio: "inherit",
});

child.on("exit", (code) => process.exit(code ?? 0));
