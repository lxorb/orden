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
    'apps/desktop/src-tauri/crates/web/src/web_state/scripts/*.js',
    'apps/desktop/src-tauri/crates/web/src/web_tabs/*.js',
    'apps/desktop/src-tauri/crates/web/src/web_swipe.js',
    'apps/desktop/src-tauri/crates/web/src/web_pointer.js',
    'apps/desktop/src-tauri/crates/web/src/web_painted.js',
    'apps/desktop/src-tauri/crates/web/src/web_media.js',
    'apps/desktop/src-tauri/crates/web/src/web_bars.js',
    'apps/desktop/src-tauri/src/window_drag.js',
    'apps/desktop/src-tauri/crates/web/src/page_drag.js',
    'apps/desktop/src-tauri/crates/system/src/gpu.js',
    'apps/desktop/src-tauri/crates/web/src/page_scale.js',
    'apps/desktop/src-tauri/crates/web/src/keyboard_press.js',
    'apps/desktop/src-tauri/crates/web/src/keyboard_into.js',
    'apps/desktop/src-tauri/crates/web/src/page_scheme.js',
    'apps/desktop/src-tauri/crates/carry/src/former.js',
    'apps/desktop/src-tauri/crates/carry/src/kept.js',
    'apps/desktop/src-tauri/crates/extensions/src/extensions/firefox/*.js',
    'apps/desktop/src-tauri/crates/extensions/src/extensions/popup_target.js',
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
        'src/chat.ts',
        'handoff.html',
        'src/dir-auto.ts',
        'pass-link.html',
        'pass.html',
        'track.html',
        'src/track.ts',
        'todo.html',
        'src/todo.ts',
        'home.html',
        'src/lib/showcase/src/site-worker.ts',
        'src/lib/showcase/src/preview-worker.ts',
        'src/lib/pass-sync/src/test-device.ts',
        'src/lib/ai-chat/src/review/index.ts',
        'src-tauri/crates/web/src/web_tint.js',
      ],
      ignoreDependencies: ['katex', 'axe-core'],
      ignoreBinaries: ['jq'],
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
