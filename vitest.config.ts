import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// Tests run against TypeScript sources, so no build is needed before `npm test`.
const alias = {
  '@oip/core': fileURLToPath(new URL('./packages/core/src/index.ts', import.meta.url)),
};

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'policy',
          include: ['packages/core/test/policy/**/*.test.ts'],
          environment: 'node',
        },
      },
      {
        test: {
          name: 'core',
          include: ['packages/core/test/**/*.test.ts'],
          exclude: ['packages/core/test/policy/**'],
          environment: 'node',
        },
      },
      {
        resolve: { alias },
        test: { name: 'api', include: ['packages/api/test/**/*.test.ts'], environment: 'node' },
      },
      {
        resolve: { alias },
        test: {
          name: 'mcp',
          include: ['packages/mcp-server/test/**/*.test.ts'],
          environment: 'node',
        },
      },
      {
        resolve: { alias },
        test: {
          name: 'web',
          include: ['apps/web/test/**/*.test.tsx'],
          environment: 'jsdom',
          css: false,
          setupFiles: ['apps/web/test/setup.ts'],
          // CDS ships extensionless ESM imports, so Vite must transform it instead of Node.
          server: { deps: { inline: [/@coinbase\/cds-/, /lottie/] } },
        },
      },
    ],
    coverage: {
      provider: 'v8',
      include: ['packages/core/src/**', 'packages/api/src/**', 'packages/mcp-server/src/**'],
      exclude: ['**/seed/**', '**/index.ts', '**/main.ts'],
      thresholds: { lines: 85, functions: 85, branches: 75, statements: 85 },
      reporter: ['text', 'json-summary', 'lcov'],
    },
  },
});
