import type { KnipConfig } from 'knip'

const SCRIPT = /<script\b([^>]*)>([\s\S]*?)<\/script>/g
const STYLE = /<style\b[^>]*>[\s\S]*?<\/style>/g
const NOTE = /<!--[\s\S]*?-->/g
const LOADED = /(?<![.\w$#])import\(\s*(['"])([^'"]+)\1\s*\)/g
const OWN = /^(\s*)export\s+(?=(?:async\s+)?function\b|const\b|let\b|class\b)/gm
function svelte(text: string): string {
  const scripts = [...text.matchAll(SCRIPT)].map(([, how = '', code = '']) =>
    /\bmodule\b/.test(how) ? code : code.replace(OWN, '$1'),
  )
  const markup = text.replace(SCRIPT, '').replace(STYLE, '').replace(NOTE, '')
  const loaded = [...markup.matchAll(LOADED)].map(([, , path = '']) => `void import('${path}').then(Object.keys)`)
  return [...scripts, ...loaded].join(';\n')
}
const loadedByPath = [
  'scripts/ratchets/*.ts',
  'apps/desktop/src/lib/pass-sync/src/test-device.ts',
  'apps/desktop/src/lib/chats-client/src/view/seed.ts',
]
const loadedByWorkers = [
  'apps/desktop/src/lib/showcase/src/site-worker.ts',
  'apps/desktop/src/lib/showcase/src/preview-worker.ts',
  'services/sync/test/power-worker.ts',
]
const loadedByBuild = ['apps/desktop/src/dir-auto.ts']
export default {
  compilers: { svelte },
  includeEntryExports: true,
  ignoreIssues: Object.fromEntries(
    [...loadedByPath, ...loadedByWorkers, ...loadedByBuild].map((file) => [file, ['exports' as const]]),
  ),
  ignore: [
    'apps/desktop/public/sw.js',
    'apps/desktop/src/start-whole.js',
    'apps/desktop/src-tauri/**/*.js',
    'apps/desktop/src-tauri/crates/mcp-client/tests/fake-server.mjs',
  ],
  workspaces: {
    '.': {
      entry: ['scripts/**/*.{ts,js,mjs}'],
      ignoreBinaries: ['llvm-symbolizer', 'plutil'],
    },
    'packages/bases': {},
    'packages/chats': {},
    'packages/contracts': {},
    'packages/editor': { ignoreDependencies: ['turndown'] },
    'packages/markdown': {},
    'packages/online': {},
    'packages/pass': {
      ignoreBinaries: ['ssh-keygen'],
    },
    'packages/rooms': {},
    'packages/scan': {},
    'packages/sync-core': {},
    'apps/desktop': {
      entry: [
        'index.html',
        'quick-add.html',
        'chat.html',
        'src/open/chat.ts',
        'handoff.html',
        'src/dir-auto.ts',
        'pass-link.html',
        'pass.html',
        'track.html',
        'src/open/track.ts',
        'todo.html',
        'src/open/todo.ts',
        'home.html',
        'privacy.html',
        'src/lib/showcase/src/site-worker.ts',
        'src/lib/showcase/src/preview-worker.ts',
        'src/lib/pass-sync/src/test-device.ts',
        'src/lib/ai-chat/src/review/index.ts',
        'src-tauri/crates/web/src/web_tint.js',
      ],
      vitest: { config: ['vitest*.config.ts', 'test/test-ends/ends.config.ts'] },
      ignoreDependencies: ['axe-core'],
    },
    'apps/cli': {
      ignoreBinaries: ['screencapture'],
    },
    'services/sync': {},
    'services/machine': {
      entry: ['src/main.ts', 'src/hold.ts', 'test/**/*.drive.ts'],
    },
    'packages/themes': {},
  },
} satisfies KnipConfig
