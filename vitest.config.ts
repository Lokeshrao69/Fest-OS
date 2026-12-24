import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';
const alias = { '@festos/shared': resolve(import.meta.dirname, 'packages/shared/src/index.ts') };
export default defineConfig({
  test: { projects: [
    { resolve: { alias }, test: { name: 'unit', sequence: { groupOrder: 0 }, include: ['tests/unit/**/*.test.ts'] } },
    // One database per worker (see tests/integration/env.ts). Concurrency inside a test is real HTTP concurrency.
    { resolve: { alias }, test: { name: 'integration', sequence: { groupOrder: 1 }, include: ['tests/integration/**/*.test.ts'], setupFiles: ['tests/integration/env.ts'], globalSetup: ['tests/integration/global.ts'], maxWorkers: 4, testTimeout: 30_000, hookTimeout: 60_000 } },
  ] },
});
