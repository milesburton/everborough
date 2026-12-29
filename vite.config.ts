import { execSync } from 'node:child_process';
import { defineConfig } from 'vitest/config';

const commit = (): string => {
  try {
    return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim();
  } catch {
    return 'uncommitted';
  }
};

export default defineConfig({
  base: './',
  define: {
    __BUILD_DATE__: JSON.stringify(new Date().toISOString()),
    __BUILD_COMMIT__: JSON.stringify(commit()),
  },
  build: { chunkSizeWarningLimit: 900 },
  test: {
    include: ['test/**/*.test.ts'],
    // Some tests live through years of city history, which is slow when measuring coverage.
    testTimeout: 60_000,
    hookTimeout: 60_000,
    coverage: {
      include: [
        'src/sim/**',
        'src/storage.ts',
        'src/ui/describe.ts',
        'src/view/roads.ts',
        'src/view/catalog.ts',
      ],
      thresholds: { lines: 85, functions: 85 },
    },
  },
});
