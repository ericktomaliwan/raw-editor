import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

/**
 * Tests sit next to the module they cover (`lib/crop.test.ts`). They run in
 * Node. A file that needs a DOM (e.g. the editor or .xmp parser) opts in with a
 * `// @vitest-environment jsdom` comment at its top.
 */
export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL(".", import.meta.url)) },
  },
  test: {
    include: ["{lib,components,app}/**/*.test.{ts,tsx}"],
    environment: "node",
  },
});
