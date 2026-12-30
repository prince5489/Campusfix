import crypto from "node:crypto";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    env: Object.fromEntries(["JWT_ACCESS_SECRET","JWT_REFRESH_SECRET","QR_SIGNING_SECRET"].map(key=>[key,crypto.randomUUID()])),
    globals: true,
    testTimeout: 30000,
    include: ["tests/**/*.test.ts"],
  },
});
