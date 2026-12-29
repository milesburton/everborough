import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  timeout: 300_000,
  use: {
    baseURL: 'http://localhost:4620',
    viewport: { width: 1280, height: 800 },
    launchOptions: { args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] },
  },
  webServer: {
    command: 'npm run build && npx vite preview --port 4620 --strictPort --bypass-lock',
    url: 'http://localhost:4620',
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
