import { defineConfig } from 'vitest/config';
import { resolve } from 'node:path';

export default defineConfig({
  test: {
    include: ['packages/**/*.test.ts', 'tests/**/*.test.ts'],
    environment: 'node',
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html'],
      exclude: ['**/test-fixtures/**'],
    },
  },
  resolve: {
    alias: [
      {
        find: /^@stepwise\/(.+)$/,
        replacement: `${resolve(import.meta.dirname, 'packages')}/$1/src/index.ts`,
      },
    ],
  },
});
