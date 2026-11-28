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
export default {
  compilers: { svelte },
  ignore: [
    'apps/desktop/public/sw.js',
    'apps/desktop/src-tauri/crates/web/src/web_state/scripts/*.js',
    'apps/desktop/src-tauri/crates/web/src/web_tabs/*.js',
    'apps/desktop/src-tauri/crates/web/src/web_swipe.js',
    'apps/desktop/src-tauri/crates/web/src/web_pointer.js',
    'apps/desktop/src-tauri/crates/web/src/web_select.js',
    'apps/desktop/src-tauri/crates/web/src/web_painted.js',
    'apps/desktop/src-tauri/crates/web/src/web_media.js',
    'apps/desktop/src-tauri/crates/web/src/web_lock.js',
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
    'apps/desktop/src-tauri/crates/agent-web/src/snapshot.js',
    'apps/desktop/src-tauri/crates/extensions/src/extensions/firefox/*.js',
    'apps/desktop/src-tauri/crates/mcp-client/tests/fake-server.mjs',
  ],
  workspaces: {
    '.': {
      entry: ['scripts/**/*.{ts,js,mjs}'],
      ignoreDependencies: ['vite'],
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
        'src/quick-add.ts',
        'chat.html',
        'src/chat.ts',
        'handoff.html',
        'src/handoff.ts',
        'src/dir-auto.ts',
        'pass-link.html',
        'src/pass-link.ts',
        'pass.html',
        'src/pass-web.ts',
        'track.html',
        'src/track.ts',
        'todo.html',
        'src/todo.ts',
        'home.html',
        'src/home.ts',
        'vite.home.config.ts',
        'src/lib/showcase/src/site-worker.ts',
        'src/lib/showcase/src/preview-worker.ts',
        'src/lib/pass-sync/src/test-device.ts',
        'src/lib/ai-chat/src/review/index.ts',
      ],
      ignoreDependencies: ['katex', 'axe-core'],
      ignoreBinaries: ['jq'],
    },
    'apps/desktop-electron': {
      entry: ['src/main.ts', 'src/preload.ts'],
    },
    'apps/cli': {
      ignoreBinaries: ['screencapture', 'osascript'],
    },
    'services/sync': {
      entry: ['src/entry.ts'],
      ignoreDependencies: ['cloudflare'],
    },
    'services/machine': {
      entry: ['src/main.ts', 'src/hold.ts', 'vitest.image.config.ts', 'test/**/*.drive.ts'],
    },
    'packages/themes': {},
  },
} satisfies KnipConfig
