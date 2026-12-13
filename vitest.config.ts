import { defineConfig } from "vitest/config";

/** Every test gets a closed loopback port as the Pushover URL; tests that need the fake server override it. */
export default defineConfig({
  test: { maxWorkers: 2, env: { PRISMBRIEF_PUSHOVER_URL: "http://127.0.0.1:9/1/messages.json" } },
});
