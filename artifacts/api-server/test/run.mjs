import { build } from "esbuild";
import { spawnSync } from "node:child_process";
import { mkdir } from "node:fs/promises";

await mkdir("tmp", { recursive: true });
await build({
  entryPoints: ["test/backend.test.ts"],
  outfile: "tmp/backend.test.cjs",
  bundle: true,
  platform: "node",
  format: "cjs",
  // Avoid transforming the logging worker and SDK internals. Bundle workspace
  // TypeScript only; regular npm packages resolve from the backend install.
  external: ["express", "cors", "pino", "pino-http", "@replit/connectors-sdk"],
});
const result = spawnSync(process.execPath, ["--test", "tmp/backend.test.cjs"], {
  stdio: "inherit",
  env: { ...process.env, NODE_ENV: "production", LOG_LEVEL: "silent" },
});
process.exit(result.status ?? 1);
