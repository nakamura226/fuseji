// ストア用の画像を作る（npm run store:assets）。通常のテスト（npm test）には含まれない
import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'test/store',
  testMatch: '*.gen.ts',
  timeout: 60_000,
  workers: 1,
  reporter: 'list',
  use: { trace: 'off' },
})
