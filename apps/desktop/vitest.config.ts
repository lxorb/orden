import { resolve } from 'node:path'
import { svelte } from '@sveltejs/vite-plugin-svelte'
import type { Plugin } from 'vite'
import { defaultExclude, defineConfig } from 'vitest/config'
import { fakeTimers } from '../../scripts/test-clock'
import { cached, pool } from '../../scripts/test-ends'
import { emojiOutlines } from './emoji-outlines'
import { dirOnWords } from './svelte-dir'
import { iconSetDefines, ORDEN_APPS } from './app-build'

const clocks = { hookTimeout: 30000, testTimeout: 30000 }
const APPS = ORDEN_APPS.filter((app) => app !== 'orden')
const TURNS = Number(process.env.ORDEN_COMMAND_TURNS ?? 0)
function commandTurns(turns: number): Plugin {
  const writes = resolve(import.meta.dirname, 'src/lib/platform/src/writes.ts').replace(/\\/g, '/')
  const real = `${writes}?unwrapped`
  const wrapped = '\0orden-command-turns'
  const code = [
    `import { invoke as send, invokeArriving as arrive } from ${JSON.stringify(real)}`,
    `export * from ${JSON.stringify(real)}`,
    'const late = () => new Promise((done) => {',
    '  const next = (left) => (left > 0 ? queueMicrotask(() => next(left - 1)) : done())',
    `  next(${turns})`,
    '})',
    'export function invoke(command, args) { return late().then(() => send(command, args)) }',
    'export function invokeArriving(command, args) { return late().then(() => arrive(command, args)) }',
  ].join('\n')
  return {
    name: 'orden-command-turns',
    enforce: 'pre',
    async resolveId(source, importer, options) {
      if (!importer || !/writes(?:\.ts)?$/.test(source)) return null
      const found = await this.resolve(source, importer, { ...options, skipSelf: true })
      return found?.id === writes ? wrapped : null
    },
    load: (id) => (id === wrapped ? code : null),
  }
}
export default defineConfig({
  plugins: [svelte(), dirOnWords(), emojiOutlines(), ...(TURNS > 0 ? [commandTurns(TURNS)] : [])],
  define: {
    __ORDEN_BUILD__: JSON.stringify('under test'),
    __DRIVEABLE__: 'true',
    __APP_VERSION__: JSON.stringify('under test'),
    __ORDEN_RELEASE__: JSON.stringify(null),
    __RELEASE_NEWS__: '[]',
    __APP_COMMIT__: JSON.stringify('c0ffee1'),
    __CLAUDE_CODE__: 'true',
    __AI__: 'true',
    __WEB_BACKEND__: 'true',
    __ORDEN_APP__: JSON.stringify('orden'),
    ...iconSetDefines('orden'),
  },
  test: {
    fakeTimers,
    pool,
    ...cached,
    projects: [
      {
        extends: true,
        test: {
          name: 'node',
          css: true,
          include: ['src/**/*.test.ts', 'test/**/*.test.ts'],
          exclude: [...defaultExclude, '**/*.effect.test.ts', ...APPS.map((app) => `**/*.${app}.test.ts`)],
          environment: 'node',
          setupFiles: [
            'test/table.ts',
            'test/loads.ts',
            'test/hashes.ts',
            'test/invariants.ts',
            'src/lib/backend-ports.ts',
            'test/writes-open.ts',
            'test/chat-places.ts',
          ],
          ...clocks,
        },
      },
      ...APPS.map((app) => ({
        extends: true as const,
        define: {
          __ORDEN_APP__: JSON.stringify(app),
          __AI__: 'false',
          __WEB_BACKEND__: 'false',
          ...iconSetDefines(app),
        },
        test: {
          name: app,
          css: true,
          include: [`src/**/*.${app}.test.ts`, `test/**/*.${app}.test.ts`],
          environment: 'node' as const,
          setupFiles: [
            'test/table.ts',
            'test/loads.ts',
            'test/hashes.ts',
            'test/invariants.ts',
            'src/lib/backend-ports.ts',
            'test/writes-open.ts',
          ],
          ...clocks,
        },
      })),
      {
        extends: true,
        resolve: { conditions: ['browser'] },
        test: {
          name: 'effects',
          include: ['src/**/*.effect.test.ts', 'test/**/*.effect.test.ts'],
          environment: 'jsdom',
          setupFiles: [
            'test/effects/jsdom-layout.ts',
            'test/table.ts',
            'test/loads.ts',
            'test/hashes.ts',
            'test/invariants.ts',
            'src/lib/backend-ports.ts',
            'test/writes-open.ts',
            'test/chat-places.ts',
          ],
          ...clocks,
        },
      },
    ],
  },
})
