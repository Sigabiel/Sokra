import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Creates a migrated scratch database once; tests open it through SOKRA_TEST_DATA_DIR.
    globalSetup: ["./src/test/global-setup.ts"],
  },
});
