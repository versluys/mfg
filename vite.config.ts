import { defineConfig } from 'vitest/config';

export default defineConfig({
  build: { target: 'es2022', outDir: 'dist' },
  test: {
    include: ['tests/**/*.test.ts', 'src/**/*.test.ts'],
    environment: 'node',
    // npm test must stay under 60 seconds in CI (CLAUDE.md, Actions budget).
    testTimeout: 20_000,
  },
});
