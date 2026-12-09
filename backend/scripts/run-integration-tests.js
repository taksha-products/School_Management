// Runs the integration tests in src/__integration__ against a throwaway in-memory MongoDB
// (mongodb-memory-server). They never touch a real database. The first run downloads a
// MongoDB binary, so it is slower.
const { spawnSync } = require("node:child_process");
const { readdirSync } = require("node:fs");
const path = require("node:path");

const dir = path.join(__dirname, "..", "src", "__integration__");
const files = readdirSync(dir)
  .filter((name) => name.endsWith(".int.ts"))
  .sort()
  .map((name) => path.join(dir, name));

const result = spawnSync(
  process.execPath,
  ["--require", "ts-node/register/transpile-only", "--test", "--test-concurrency=1", ...files],
  {
    stdio: "inherit",
    cwd: path.join(__dirname, ".."),
    env: { ...process.env, NODE_ENV: "test", REDIS_URL: "redis://127.0.0.1:1" }
  }
);
process.exit(result.status ?? 1);
