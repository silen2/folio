import { readFileSync } from 'node:fs'
import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
  version: string
}
const changelogRaw = readFileSync(new URL('./CHANGELOG.md', import.meta.url), 'utf8')
const readOptionalUtf8 = (relPath: string): string => {
  try {
    return readFileSync(new URL(relPath, import.meta.url), 'utf8')
  } catch {
    return ''
  }
}
const changelogsByLocale = {
  'zh-CN': changelogRaw,
  'en-US': readOptionalUtf8('./docs-site/en/reference/changelog.md') || changelogRaw,
  'ja-JP': readOptionalUtf8('./docs-site/ja/reference/changelog.md') || changelogRaw,
  'ko-KR': readOptionalUtf8('./docs-site/ko/reference/changelog.md') || changelogRaw,
}

export default defineConfig({
  plugins: [react()],
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __APP_CHANGELOG__: JSON.stringify(changelogRaw),
    __APP_CHANGELOGS__: JSON.stringify(changelogsByLocale),
  },
  clearScreen: false,
  server: { host: '127.0.0.1', port: 1420, strictPort: true },
  test: {
    environment: 'jsdom',
    testTimeout: 15_000,
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
  },
})
