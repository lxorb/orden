import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'

const ROOT = fileURLToPath(new URL('../../../', import.meta.url))
const ENTRY = join(import.meta.dirname, '../src/main.ts')
const WORKSPACE = new Map(
  readdirSync(join(ROOT, 'packages')).flatMap((one) => {
    const folder = join(ROOT, 'packages', one)
    const file = join(folder, 'package.json')
    if (!existsSync(file)) return []
    const manifest = JSON.parse(readFileSync(file, 'utf8')) as {
      name: string
      exports?: Record<string, string>
      sideEffects?: boolean
    }
    return [[manifest.name, { folder, exports: manifest.exports ?? {}, pure: manifest.sideEffects === false }] as const]
  }),
)
const packageOf = (specifier: string) => specifier.split('/', 2).join('/')
function workspaceFile(specifier: string): string | null {
  const name = packageOf(specifier)
  const held = WORKSPACE.get(name)
  const sub = specifier.slice(name.length)
  const target = held?.exports[`.${sub}`] ?? held?.exports['./*']?.replace('*', sub.slice(1))
  if (held && target) return resolve(held.folder, target)
  if (specifier.startsWith('@orden/')) throw new Error(`no workspace package exports ${specifier}`)
  return null
}
function relativeFile(from: string, specifier: string): string | null {
  const base = resolve(dirname(from), specifier)
  const tries = [base, `${base}.ts`, `${base}.svelte`, `${base}.js`, join(base, 'index.ts')]
  return tries.find((one) => existsSync(one) && statSync(one).isFile()) ?? null
}
const STATIC =
  /(?:^|[\n;}])[^\S\n]*(?:import|export)\b[^'"]*?\bfrom\s*['"]([^'"]+)['"]|(?:^|[\n;}])[^\S\n]*import\s*['"]([^'"]+)['"]/g
const COMMENTS = /\/\*[\s\S]*?\*\/|(^|[^:'"`\\])\/\/[^\n]*/g
function statics(file: string): { clause: string; specifier: string }[] {
  const source = readFileSync(file, 'utf8').replace(COMMENTS, (_whole, head?: string) => head ?? '')
  const found: { clause: string; specifier: string }[] = []
  for (const match of source.matchAll(STATIC)) {
    const specifier = match[1] ?? match[2]
    if (specifier === undefined) continue
    if (/\b(?:import|export)\s+type\b/.test(match[0])) continue
    found.push({ clause: match[0], specifier })
  }
  return found
}
const asked = (file: string) => statics(file).map((one) => one.specifier)
function definedIn(barrel: string, clause: string): string[] {
  const list = /\{([^}]*)\}/.exec(clause)?.[1]
  if (list === undefined) return [barrel]
  const names = list.split(',').map((one) => one.trim().split(' as ')[0] ?? '')
  const parts = asked(barrel).flatMap((one) => relativeFile(barrel, one) ?? [])
  return names
    .filter((one) => one && !one.startsWith('type '))
    .map((name) => {
      const defines = new RegExp(`^export (?:async )?(?:const|function|class) ${name}\\b`, 'm')
      return parts.find((one) => defines.test(readFileSync(one, 'utf8'))) ?? barrel
    })
}
const TEXT = /\?(?:raw|inline)$/
function assetFile(from: string, specifier: string): string | null {
  const bare = specifier.replace(/\?.*$/, '')
  const tries: string[] = []
  if (bare.startsWith('.')) tries.push(resolve(dirname(from), bare))
  else {
    let folder = dirname(from)
    for (;;) {
      tries.push(join(folder, 'node_modules', bare))
      const up = dirname(folder)
      if (up === folder || !folder.startsWith(ROOT.replace(/[\\/]$/, ''))) break
      folder = up
    }
  }
  return tries.find((one) => existsSync(one) && statSync(one).isFile()) ?? null
}
function eagerGraph(entry: string): {
  files: string[]
  packages: Set<string>
  bytes: number
  assets: string[]
  assetBytes: number
} {
  const files: string[] = []
  const packages = new Set<string>()
  const assets: string[] = []
  const queue = [entry]
  while (queue.length) {
    const file = queue.shift()
    if (file === undefined || files.includes(file)) continue
    files.push(file)
    for (const { clause, specifier } of statics(file)) {
      if (TEXT.test(specifier)) {
        const text = assetFile(file, specifier)
        if (text && !assets.includes(text)) assets.push(text)
        continue
      }
      if (specifier.endsWith('.css')) continue
      const found = specifier.startsWith('.') ? relativeFile(file, specifier) : workspaceFile(specifier)
      if (found && WORKSPACE.get(packageOf(specifier))?.pure) queue.push(...definedIn(found, clause))
      else if (found) queue.push(found)
      else if (!specifier.startsWith('.')) packages.add(specifier)
    }
  }
  const bytes = files.reduce((sum, one) => sum + statSync(one).size, 0)
  const assetBytes = assets.reduce((sum, one) => sum + statSync(one).size, 0)
  return { files, packages, bytes, assets, assetBytes }
}
function everySource(folder: string): string[] {
  const out: string[] = []
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    const full = join(folder, entry.name)
    if (entry.isDirectory()) out.push(...everySource(full))
    else if (/\.(?:ts|svelte)$/.test(entry.name)) out.push(full)
  }
  return out
}
const graph = eagerGraph(ENTRY)
const names = new Set(graph.files.map((one) => one.replace(/\\/g, '/')))
function holds(tail: string): boolean {
  return [...names].some((one) => one.endsWith(tail))
}
const BUDGET = 2_419_400
const MOST_FILES = 561
const MOST_TEXT = 6_500
describe('what the app evaluates before it draws anything', () => {
  test('is under the budget, in bytes of our own source', () => {
    expect(graph.bytes).toBeLessThan(BUDGET)
  })
  test('and under it in modules, which is what the parsing costs', () => {
    expect(graph.files.length).toBeLessThan(MOST_FILES)
  })
  test('and quotes almost no file into a chunk as text', () => {
    expect(graph.assetBytes, graph.assets.join(', ')).toBeLessThan(MOST_TEXT)
  })
  test('which for the sheets it does quote are the contrast and graphite palettes', () => {
    expect(graph.assets.map((one) => one.replace(/\\/g, '/').replace(/.*\/packages\//, ''))).toEqual([
      'themes/src/contrast.css',
      'themes/src/graphite.css',
    ])
  })
  test.each([
    ['lucide', 'the icon library'],
    ['katex', 'the formula engine'],
    ['katex/contrib/mhchem', 'the chemistry pack'],
    ['node-emoji', 'the emoji table'],
    ['@replit/codemirror-vim', 'the vim keymap'],
    ['mermaid', 'the diagram drawer'],
    ['flowchart.js', "Typora's flowcharts"],
    ['pdfjs-dist', 'the PDF viewer'],
    ['docx', 'the Word writer'],
    ['jszip', 'the zip writer'],
    ['pdf-lib', 'the PDF writer'],
    ['emojilib', "the emoji table's own names"],
    ['unicode-emoji-json', 'the emoji index'],
    ['lucide-static', "Lucide's tags"],
    ['@tauri-apps/api/core', "the crate's own IPC"],
    ['@tauri-apps/plugin-os', "the platform's name, asked for the long way"],
    ['yjs', 'the shared document'],
    ['y-protocols/awareness', 'the awareness protocol'],
    ['diff-match-patch-es', "the merge's differ"],
    ['@codemirror/language-data', 'the language list'],
    ['turndown', 'the HTML converter'],
    ['turndown-plugin-gfm', "the converter's GFM rules"],
    ['@codemirror/lang-html', 'the HTML grammar'],
    ['@codemirror/lang-css', 'the CSS grammar'],
    ['@codemirror/lang-javascript', 'the JavaScript grammar'],
    ['@lezer/html', "HTML's own"],
    ['@lezer/css', "CSS's own"],
    ['@lezer/javascript', "JavaScript's own"],
    ['@lezer/lr', 'the parser runtime under all three'],
    ['@codemirror/autocomplete', 'the completion popup'],
    ['@codemirror/search', 'the search engine'],
  ])('does not reach %s (%s)', (asked) => {
    expect([...graph.packages]).not.toContain(asked)
  })
  test.each([
    ['/lib/canvas/src/Canvas.svelte', 'the canvas'],
    ['/lib/plane/src/ink.ts', "the canvas's ink"],
    ['/lib/graph-view/src/Graph.svelte', 'the graph'],
    ['/lib/graph-drawing/src/layout.ts', "the graph's layout"],
    ['/lib/pages/src/Pages.svelte', 'the pages surface'],
    ['/lib/pages/src/PagesNavigator.svelte', "the pages surface's thumbnails"],
    ['/lib/web-tab/src/WebTab.svelte', 'the web tab'],
    ['/lib/settings/src/SettingsPanel.svelte', 'the settings sheet'],
    ['/lib/theme-looks/src/wallpaper/held.ts', "the wallpaper's record"],
    ['/lib/theme-looks/src/wallpaper/sheet.ts', "the wallpaper's sheet, picture and all"],
    ['/lib/theme-looks/src/wallpaper/wallpaper.svelte.ts', 'the wallpaper store'],
    ['/lib/theme-looks/src/wallpaper/render.ts', "the wallpaper's canvas"],
    ['/lib/theme-looks/src/wallpaper/pixels.ts', "the wallpaper's blur"],
    ['/lib/theme-looks/src/wallpaper/floors.ts', "the wallpaper's scrim"],
    ['/lib/theme-looks/src/wallpaper/kept.ts', "the wallpaper's copy"],
    ['/themes/src/wallpaper.ts', "the wallpaper's sheet"],
    ['/lib/settings/src/DefaultBrowser.svelte', 'the default browser row'],
    ['/lib/web-tab/src/handed.ts', 'the pages other programs hand over'],
    ['/scan/src/idn.ts', "the decoder of a site's name"],
    ['/lib/web-tab/src/permissions.svelte.ts', 'what a site may use'],
    ['/lib/export/src/render.ts', 'the exporters'],
    ['/editor/src/vim-mode.ts', "the vim mode's own module"],
    ['/markdown/src/maths.ts', 'the formula engine, dressed'],
    ['/markdown/src/eager.ts', "the Worker's pair of engines"],
    ['/lib/history/src/History.svelte', 'the version list'],
    ['/lib/note-head/src/NoteHead.svelte', 'the note header'],
    ['/lib/import/src/ImportSheet.svelte', 'the import sheet'],
    ['/lib/icon-picker/src/IconPicker.svelte', 'the icon picker'],
    ['/lib/collab-rooms/src/room.ts', "a note's room"],
    ['/lib/collab-rooms/src/plane.ts', "a canvas's room"],
    ['/rooms/src/index.ts', 'the room protocol'],
    ['/sync-core/src/api.ts', 'the whole sync engine'],
    ['/editor/src/language-spellings.ts', "the fence languages' vocabulary"],
    ['/editor/src/language-modes.ts', 'the languages nobody ported'],
    ['/editor/src/mermaid.ts', "the diagram fence's tokenizer"],
    ['/editor/src/completing.ts', 'what the popup is built out of'],
    ['/editor/src/finding.ts', 'what a search is made of'],
    ['/markdown/src/from-html.ts', 'the HTML converter'],
    ['/lib/search/src/SearchPanel.svelte', 'the Search panel'],
    ['/lib/search/src/TagTree.svelte', "the panel's tag tree"],
    ['/lib/reading/src/FindBar.svelte', 'the find bar'],
    ['/lib/reading/src/Reading.svelte', 'the reading view'],
    ['/lib/reading/src/render.ts', 'what it draws with'],
    ['/lib/native-menu/src/app-menu.ts', "the app menu's rows"],
    ['/lib/import/src/importing.svelte.ts', "the import sheet's store"],
    ['/lib/import/src/read.ts', 'the readers behind it'],
    ['/lib/dictation/src/recorder/recording.svelte.ts', 'the recorder'],
    ['/lib/dictation/src/recorder/microphone.ts', 'the microphone'],
    ['/lib/dictation/src/recorder/transcript.ts', "the transcript's markdown"],
    ['/lib/dictation/src/recorder/RecordingPill.svelte', 'the pill'],
    ['/lib/ai-chat/src/answering.ts', 'what answers an ai fence'],
    ['/lib/ai-providers/src/store.svelte.ts', 'the providers'],
    ['/lib/ai-providers/src/providers.ts', 'what a provider is'],
    ['/lib/ai-providers/src/complete.ts', 'the request to a model'],
    ['/lib/ai-providers/src/keys.ts', 'where a key is kept'],
    ['/lib/ai-chat/src/rewriting.svelte.ts', 'the four rewrites'],
    ['/lib/ai-chat/src/RewriteSheet.svelte', 'the sheet they are read in'],
    ['/lib/ai-sidebar/src/ChatPanel.svelte', 'the AI panel'],
    ['/lib/ai-chat/src/store/chat.svelte.ts', 'its threads'],
    ['/lib/ai-chat/src/chat/engine.ts', 'the thread engine'],
    ['/lib/ai-chat/src/chat/threads.ts', 'where threads are kept'],
    ['/lib/ai-chat/src/retrieve.ts', 'what a question is sent with'],
    ['/lib/links-panel/src/Links.svelte', 'the Links panel'],
    ['/lib/links-panel/src/HitList.svelte', 'its rows'],
    ['/lib/mobile/src/handed.ts', 'what the activity hands over'],
    ['/lib/import/src/shared.ts', 'what a share becomes'],
    ['/lib/mobile/src/widgets.svelte.ts', 'the rows the home screen draws'],
    ['/lib/dictation/src/phone/dictating.ts', 'the two recognisers'],
    ['/lib/import/src/apply.ts', 'the import writer'],
    ['/lib/import/src/names.ts', 'the names it gives'],
    ['/lib/scan-canvas.ts', 'a plane, read into the index'],
    ['/markdown/src/canvas.ts', 'the format itself'],
    ['/markdown/src/canvas-merge.ts', 'the merge two devices settle on'],
    ['/lib/rows/src/rows.svelte.ts', 'the rows of every space'],
    ['/lib/rows/src/store.ts', "the rows' store"],
    ['/lib/scan-rows.ts', "the rows' half of a note"],
    ['/bases/src/index.ts', 'the rows engine'],
    ['/markdown/src/pages.ts', 'the pages engine'],
    ['/lib/web-tab/src/convert.ts', 'the old websites, converted'],
    ['/lib/commands/src/commands.ts', 'the command list'],
    ['/lib/export/src/print.ts', 'printing'],
    ['/lib/dictation/src/phone/dictation.ts', 'dictation'],
    ['/editor/src/lines.ts', 'the line commands'],
    ['/editor/src/grow.ts', 'the selection a step outwards'],
    ['/editor/src/paste-link.ts', 'an address pasted over words'],
    ['/editor/src/block/commands.ts', 'a block duplicated or moved from a key'],
    ['/lib/shortcuts/src/presets.ts', 'the keyboards'],
    ['/lib/surfaces/src/PromptSheet.svelte', 'the question sheet'],
    ['/lib/files-out/src/save.ts', 'the writer behind Save as'],
    ['/lib/pdf/src/papers.ts', "the papers' words"],
    ['/lib/editor-menu/src/editor-menu.ts', "the editor's menu"],
    ['/editor/src/menu.ts', 'what it asks of the editor'],
    ['/lib/theme-looks/src/picker/picking.svelte.ts', 'the theme picker'],
    ['/lib/theme-looks/src/picker/ThemePicker.svelte', 'its sheet'],
    ['/lib/theme-looks/src/picker/looks.ts', "its cards' colours"],
    ['/lib/theme-looks/src/picker/schemes.ts', 'the names of the three schemes, which only the pickers say'],
    ['/lib/context-menu/src/ContextMenu.svelte', 'the right-click menu'],
    ['/lib/surfaces/src/FormatBar.svelte', 'the bar over a selection'],
    ['/lib/accounts-ui/src/SignIn.svelte', 'the sign-in sheet'],
    ['/lib/sharing/src/JoinSheet.svelte', 'the join sheet'],
    ['/lib/workspace/src/drawer-follow.ts', "a drawer's drag"],
    ['/lib/workspace/src/swipe.ts', "the drag's arithmetic"],
    ['/editor/src/block/commands.ts', "what a block's menu does"],
    ['/editor/src/run/run.ts', "the Run button's sandbox"],
    ['/editor/src/run/panel.ts', 'what it prints into'],
    ['/editor/src/wikilink/complete.ts', 'the rows `[[` offers'],
    ['/lib/pane-tree/src/preview-card.ts', 'the editor in a link card'],
    ['/lib/reading/src/drawn.ts', 'a paper or a plane drawn in a note'],
    ['/lib/link-index/src/query-block.ts', "a query fence's rows"],
    ['/lib/workspace/src/note-cover.ts', "a note's cover, written"],
    ['/lib/theme-looks/src/gallery/store.svelte.ts', "the theme gallery's store"],
    ['/lib/theme-looks/src/gallery/registry.ts', 'the theme catalogue'],
    ['/lib/theme-looks/src/gallery/validate.ts', 'the theme reviewer'],
    ['/lib/accounts/src/routes.ts', "the service's calls"],
    ['/lib/icons/src/icon-sets.ts', 'the list of icon sets'],
    ['/lib/dictation/src/recorder/commands.ts', 'the row that wakes the recorder'],
    ['/lib/dictation/src/recorder/container.ts', 'whether this device can record at all'],
    ['/lib/first-screen/src/keep.svelte.ts', "what keeps a note's first screen"],
    ['/lib/search/src/warm.svelte.ts', "the search's hold on the space"],
    ['/markdown/src/index.ts', 'the renderer'],
    ['/lib/trash/src/trash.svelte.ts', 'the recently deleted list, which start sweeps once it has come'],
    ['/lib/updates/src/UpdateNotice.svelte', 'the update notice, which comes once an update is ready'],
    ['/lib/mascot/src/Mascot.svelte', 'the mascot'],
  ])('nor %s (%s)', (tail) => {
    expect(holds(tail), tail).toBe(false)
  })
  test.each([
    ['/src/App.svelte', 'the app'],
    ['/lib/pane-tree/src/Pane.svelte', 'a pane'],
    ['/lib/pane-tree/src/Editor.svelte', 'the editor'],
    ['/lib/sidebar/src/Tree.svelte', 'the file list'],
    ['/editor/src/editor.ts', "the editor's own state"],
    ['/markdown/src/engines.ts', 'the holder the two heavy libraries arrive in'],
    ['/lib/surfaces/src/api.ts', 'the doors the sheets come through'],
    ['/lib/collab/src/rooms.svelte.ts', 'the store that joins a room'],
    ['/editor/src/languages.ts', "the fence languages' door"],
    ['/editor/src/paste.ts', 'the paste that asks for the converter'],
    ['/editor/src/completion.ts', 'the door the popup comes through'],
    ['/editor/src/find.ts', 'the door a search comes through, and the bar’s own seam'],
    ['/editor/src/open-views.ts', 'the editors a late arrival has to reach'],
    ['/lib/ui-kit/src/menu-item.ts', 'what a menu row is, which the app menu walks without it'],
    ['/lib/ai-chat/src/ask.ts', 'the stub behind an ai fence’s glyph'],
    ['/lib/platform/src/mobile-bridge.ts', 'whether there is an activity at all'],
    ['/lib/shortcuts/src/preset-ids.ts', 'the names of the keyboards'],
    ['/lib/workspace/src/drawer.svelte.ts', 'the drawers as the markup reads them'],
    ['/editor/src/run/door.ts', 'the door the Run button knocks on'],
    ['/editor/src/wikilink/block-namer.ts', 'the facet every editor is built with'],
    ['/lib/platform/src/former-keys.ts', 'the carry of what an older version kept, before anything reads it'],
  ])('while %s (%s) is', (tail) => {
    expect(holds(tail), tail).toBe(true)
  })
  test('and nothing of the agents', () => {
    expect([...names].filter((one) => /\/lib\/(agents|agent-docs)\//.test(one))).toEqual([])
    expect(holds('/lib/workspace/src/agent-marks.svelte.ts')).toBe(true)
  })
  test('and CodeMirror with the markdown mode, which is what shows a note', () => {
    for (const wanted of ['@codemirror/state', '@codemirror/view', '@codemirror/lang-markdown', 'svelte']) {
      expect([...graph.packages], wanted).toContain(wanted)
    }
  })
  const OVERRIDE = '@codemirror/lang-markdown>@codemirror/lang-html'
  const DOOR = join(ROOT, 'packages/lang-html/src/index.ts')
  test('and the HTML grammar comes through Orden’s own door, as the manifest says', () => {
    const manifest = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as {
      pnpm?: { overrides?: Record<string, string> }
    }
    expect(manifest.pnpm?.overrides?.[OVERRIDE]).toBe('workspace:@orden/lang-html@*')
    expect(existsSync(DOOR)).toBe(true)
  })
  const POPUP = '@codemirror/lang-markdown>@codemirror/autocomplete'
  const POPUP_DOOR = join(ROOT, 'packages/autocomplete/src/index.ts')
  test('and the completion library the same way, said in the same manifest', () => {
    const manifest = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as {
      pnpm?: { overrides?: Record<string, string> }
    }
    expect(manifest.pnpm?.overrides?.[POPUP]).toBe('workspace:@orden/autocomplete@*')
    expect(existsSync(POPUP_DOOR)).toBe(true)
    expect(asked(POPUP_DOOR)).not.toContain('@codemirror/autocomplete')
  })
  test('and the door asks for the grammar rather than importing it', () => {
    expect(asked(DOOR)).not.toContain('@codemirror/lang-html')
    expect(readFileSync(DOOR, 'utf8')).toContain("import('@codemirror/lang-html')")
  })
  const CRATE = join(ROOT, 'apps/desktop/src/lib/crate/src/native.ts')
  test('and the crate comes through Orden’s own door', () => {
    expect(existsSync(CRATE)).toBe(true)
    expect(readFileSync(CRATE, 'utf8')).toContain("from '@tauri-apps/api/core'")
  })
  test('which nothing asks for dynamically, since nothing could move it', () => {
    const named = everySource(join(ROOT, 'apps/desktop/src')).filter((one) =>
      /import\(\s*['"]@tauri-apps\/api\/core['"]/.test(
        readFileSync(one, 'utf8').replace(COMMENTS, (_whole, head?: string) => head ?? ''),
      ),
    )
    expect(named).toEqual([])
  })
})
describe('what reading a note fetches', () => {
  const READING = join(import.meta.dirname, '../src/lib/reading/src/render.ts')
  const EXPORTER = join(import.meta.dirname, '../src/lib/export/src/render.ts')
  const RENDERER = join(import.meta.dirname, '../../../packages/markdown/src/index.ts')
  function waitedFor(surface: string): string {
    const source = readFileSync(surface, 'utf8')
    const found = /prepareNote[^}]*\}\s*=\s*await import\('([^']+)'\)/.exec(source)
    expect(found, 'the surface no longer awaits prepareNote').not.toBeNull()
    const file = relativeFile(surface, found?.[1] ?? '')
    expect(file, `nothing at ${found?.[1]}`).not.toBeNull()
    return file ?? ''
  }
  const already = new Set(graph.files)
  for (const one of eagerGraph(RENDERER).files) already.add(one)
  function newBytes(files: readonly string[]): number {
    return files.filter((one) => !already.has(one)).reduce((sum, one) => sum + statSync(one).size, 0)
  }
  const exporter = newBytes(eagerGraph(EXPORTER).files)
  for (const [what, surface] of [['the reading view', READING]] as const) {
    test(`${what} does not fetch the exporter to render a note`, () => {
      const ahead = eagerGraph(waitedFor(surface))
      const reached = ahead.files.map((one) => one.replace(/\\/g, '/'))
      expect(reached.filter((one) => one.endsWith('/themes/src/raw.ts'))).toEqual([])
      expect(
        ahead.assets.filter((one) => !graph.assets.includes(one)),
        'stylesheets quoted into the surface',
      ).toEqual([])
      for (const heavy of [
        '/export/src/render.ts',
        '/files-out/src/save.ts',
        '/export/src/pictures.ts',
        '/export/src/document.ts',
        '/export-formats/src/formats.ts',
        '/math-fonts.ts',
        '/page-setup.ts',
      ]) {
        expect(
          reached.filter((one) => one.endsWith(heavy)),
          heavy,
        ).toEqual([])
      }
      expect(newBytes(ahead.files)).toBeLessThan(exporter / 2)
    })
  }
})
describe('the quick add window', () => {
  const window = eagerGraph(join(import.meta.dirname, '../src/lib/quick-add/src/Window.svelte'))
  const reached = window.files.map((one) => one.replace(/\\/g, '/'))
  test('draws before it fetches dictation, the AI providers or the workspace', () => {
    for (const heavy of ['/dictation/src/api.ts', '/ai-providers/src/api.ts', '/workspace/src/api.ts']) {
      expect(
        reached.filter((one) => one.endsWith(heavy)),
        heavy,
      ).toEqual([])
    }
  })
})
describe('the windows that start sync without the workspace', () => {
  test.each(['quick-add.ts', 'pass-web.ts'])('%s loads no workspace at startup', (entry) => {
    const reached = eagerGraph(join(import.meta.dirname, '../src', entry)).files.map((one) => one.replace(/\\/g, '/'))
    expect(reached.filter((one) => one.includes('/lib/workspace/'))).toEqual([])
  })
})
