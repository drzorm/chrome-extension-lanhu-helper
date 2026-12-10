import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/rules/**/*.test.ts'],
    environment: 'node',
    maxWorkers: 1,
    passWithNoTests: false,
  },
});
