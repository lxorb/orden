import { readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { expect, test } from 'vitest'
import { code, ROOT, walk } from './files'

const files = [...walk(join(ROOT, 'apps/desktop/src'), code), ...walk(join(ROOT, 'packages'), code, ['node_modules'])]
  .map((path) => ({
    name: relative(ROOT, path).replaceAll('\\', '/').replace('apps/desktop/src/', ''),
    text: readFileSync(path, 'utf8'),
  }))
  .filter((one) => !/\.(d|fixture)\.ts$|\/test\//.test(one.name))
const uncommented = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1')

type AtLeastOne = [string, ...string[]]
type Law = { law: string; pattern: RegExp } & ({ only: AtLeastOne } | { wrong: AtLeastOne })
const ONLY_IN: Law[] = [
  {
    law: 'a database of the browser is reached through held-database, which lists its name and lands a change whole',
    pattern: /\bindexedDB\s*\??\.(?!cmp\b)\w/,
    only: [
      'lib/held-database/src/held-database.ts',
      'lib/storage/src/storage.ts',
      'lib/sync-client/src/browser-store.ts',
      'lib/sync-client/src/index-store.ts',
    ],
  },
  {
    law: 'a socket is dialled by Line, which says the version of the app to the account',
    pattern: /\bWebSocket\(/,
    only: ['lib/platform/src/line.ts'],
  },
  {
    law: 'a request goes through fetchInTime, which says the version of the app to the account; these ask others',
    pattern: /(?<![\w.])fetch\((?!\)|\w+\??: |\.\.\.)/,
    only: [
      'lib/ai-providers/src/fetching.ts',
      'lib/chats-client/src/view/Voice.svelte',
      'lib/demo/src/run.ts',
      'lib/glyphs/src/ink.ts',
      'lib/platform/src/hand-out.ts',
      'lib/platform/src/images.ts',
      'lib/platform/src/timing.ts',
      'lib/theme-looks/src/gallery/store.svelte.ts',
      'lib/ui-controls/src/Licences.svelte',
      'pass-link.ts',
    ],
  },
  {
    law: 'a store hears another window write its key through heardElsewhere',
    pattern: /addEventListener\(\s*'storage'/,
    only: ['lib/platform/src/stored.ts'],
  },
  {
    law: 'the browser is asked to keep what is here in one place, which knows whether that asks the person',
    pattern: /navigator\??\.storage(?!\??\.estimate)\b/,
    only: ['lib/kept-for-good/src/kept-for-good.svelte.ts'],
  },
  {
    law: 'a module loaded when asked for goes through a door, which forgets a load that failed',
    pattern: /(?:\?\?|\|\|)=\s*import\(/,
    wrong: ["loading ??= import('./part')"],
  },
  {
    law: 'a module loaded from a listener is not loaded again on every change heard',
    pattern:
      /\b(?:watch|hear|hearSaves|hearIndexed|follow|subscribe)\((?:'[^']*',\s*)?\(?[\w\s,:]*\)?\s*=>[^\n]*\bimport\(/,
    wrong: ["watch('key', () => void import('./part'))"],
  },
  {
    law: 'a dialog is a layer, but for a page that fills the screen and a popover its composer opens as one',
    pattern: /^(?![\s\S]*(?:\blayer\(|<Popup\b))[\s\S]*(?<!\[)role="(?:alert)?dialog"/,
    only: [
      'lib/ai-sidebar/src/ModelPicker.svelte',
      'lib/ai-sidebar/src/Ring.svelte',
      'lib/onboarding/src/Setup.svelte',
      'lib/onboarding/src/SetupShell.svelte',
      'lib/phone/src/TabGrid.svelte',
      'lib/sign-in/src/SignInScreen.svelte',
    ],
  },
  {
    law: 'a row of a setting that can have a default offers its reset',
    pattern:
      /(?:field\.kind === '(?!picture'|value')\w+'|\{:else)\}(?:(?!@attach offer\(field\))[^])*?\{@render named\(field\b/,
    wrong: ["{#if field.kind === 'toggle'}<b>{@render named(field)}</b>", '{:else}{@render named(field)}'],
  },
  {
    law: 'a list is keyed by a name only where the names are written beside it and differ',
    pattern: /\{#each [^}]*\(\w+\.(?:label|title)\)\}/,
    only: [
      'lib/chats-client/src/view/MessageSheet.svelte',
      'lib/chats-client/src/view/ReminderSheet.svelte',
      'lib/terminal/src/online/OnlinePane.svelte',
      'lib/time/src/BlockEditor.svelte',
      'lib/ui-kit/src/Toast.svelte',
      'lib/web-tab/src/WebClear.svelte',
    ],
  },
  {
    law: 'a box Svelte fills is never asked for :empty, which the space between two blocks defeats',
    pattern: /(?<!class):empty\b/,
    only: ['lib/pane-tree/src/NoteHead.svelte', 'packages/editor/src/carets.ts'],
  },
  {
    law: 'the icon sets that are data are reached only through a dynamic import',
    pattern:
      /(?<!import\()'(?:unicode-emoji-json\/|@iconify-json\/|virtual:(?:brand-icons|noto-outlines)|lucide-static\/tags|emojilib\/)[^']*'/,
    wrong: ["import data from 'unicode-emoji-json/data-by-emoji.json'"],
  },
  {
    law: 'trouble a feature runs into is a notice, not left in a settings window that is usually shut',
    pattern: /settingsWindow\(\)\.error\s*=/,
    wrong: ['settingsWindow().error = said'],
  },
  {
    law: 'a tab over a protected note is locked by the note behind it, not by its own path alone',
    pattern: /protection\.locked\(tab\??\.path\)/,
    wrong: ['protection.locked(tab.path)'],
  },
  {
    law: 'the words of a note are written by anything but its editor only through the edit that passes a shut note by',
    pattern: /import \{[^}]*\bwriteNoteOver\b[^}]*\} from '|\.saveNow\(/,
    only: [
      'lib/documents/src/in-turn.ts',
      'lib/file-writes/src/api.ts',
      'lib/file-writes/src/change-text.ts',
      'lib/scratchpad/src/pad.ts',
    ],
  },
  {
    law: 'no read outside sync takes a failed read for an empty note',
    pattern:
      /'read_note'\s*,\s*\{[^}]*\}\s*\)\s*(?:\.catch\(\(\) => (?:null|undefined|'')\)|\)*\s*(?:\?\?|\|\|) '')|\breadText\([^()]*(?:\([^()]*\)[^()]*)*\)\)*\s*(?:\?\?|\|\|) ''/,
    wrong: [
      "invoke('read_note', { path }).catch(() => null)",
      "(await invoke('read_note', { path })) ?? ''",
      "(await readText(join(root, name))) ?? ''",
    ],
  },
  {
    law: 'only a change made for every note alike, and a recording into the note it was made in, goes through a lock',
    pattern: /throughLocks: true/,
    only: ['lib/dictation/src/recorder/finish.ts', 'lib/workspace/src/unasked.ts'],
  },
  {
    law: 'a picture of any size is encoded off the thread of the window, never by toDataURL',
    pattern: /\.toDataURL\(/,
    only: [
      'lib/icons/src/kept-picture.ts',
      'lib/icons/src/site-mask.ts',
      'lib/overview/src/mirror.ts',
      'lib/tab-strip/src/thumb.ts',
      'lib/theme-looks/src/wallpaper/render.ts',
    ],
  },
  {
    law: 'colours are picked with ColourPicker, never the picker of the system',
    pattern: /type=["']color["']|\.type\s*=\s*["']color["']|EyeDropper/,
    wrong: ['<input type="color" />'],
  },
  {
    law: 'a list walked by keys moves its cursor when the pointer moves, not when a row slides under it',
    pattern: /on(?:mouse|pointer)enter=\{\(\) => \((?:cursor|active|lit|at) =/,
    wrong: ['<li onpointerenter={() => (cursor = at)}>'],
  },
  {
    law: 'a shortcut in a menu comes from the registry, never spelled by hand',
    pattern: /hint: '(?:Ctrl|Cmd|Alt|Shift|Mod|Meta|Option)[+-][^' ]*'/,
    wrong: ["{ label: 'Save', hint: 'Ctrl+S' }"],
  },
  {
    law: 'the time an animation takes goes through dur, so reduced motion reaches it',
    pattern: /duration:(?!\s*(?:[A-Z][a-z]|dur\(|calm\(|LAYER\.(?:fade|rise)\b))/,
    only: [
      'lib/import/src/todoist.ts',
      'packages/bases/src/expr/globals.ts',
      'packages/bases/src/expr/runtime.ts',
      'packages/editor/src/shut.ts',
      'packages/markdown/src/task-line.ts',
    ],
  },
  {
    law: 'what is folded is held in shut.ts alone, as the place of its first line',
    pattern: /\b(?:foldEffect|unfoldEffect|foldedRanges|foldState|codeFolding)\b/,
    wrong: ["import { foldEffect } from '@codemirror/language'"],
  },
  {
    law: 'whoever has only the new text hands it over whole, to became in shared.ts; exact changes come from a room, from the tracked edits of the AI and from changeText',
    pattern: /\.arrived\(\[|\b(?:live|note)\.arrived\((?!path)/,
    wrong: ['live.arrived([change])'],
    only: ['lib/collab-rooms/src/bind.ts'],
  },
  {
    law: 'a layer stands on a rung of the stylesheet ladder, not where a script puts it',
    pattern: /\.zIndex\b|style:z-index|style="[^"]*z-index/,
    wrong: ["box.style.zIndex = '9'", '<p style:z-index={9}>', '<p style="top: 0; z-index: 9">'],
  },
  {
    law: 'the hand over what is pressed is said in base.css, never by a script',
    pattern: /\bcursor['"]?\s*[:=]\s*[^=\n]*['"`]pointer['"`]/,
    wrong: ["{ cursor: 'pointer' }", "box.style.cursor = 'pointer'"],
  },
  {
    law: 'a page on screen is .orden-write, since #write is given to exported pages alone',
    pattern: /id="write"|id: 'write'|\.id = 'write'/,
    only: ['lib/export/src/epub.ts', 'lib/export/src/render.ts'],
  },
  {
    law: 'selection is held off with .orden-unselectable, since WebKit has no style.userSelect',
    pattern: /\.style\.userSelect\b/,
    wrong: ["box.style.userSelect = 'none'"],
  },
  {
    law: 'the name of a tab or entry is drawn without the ending of Orden',
    pattern: />\s*\{(?:tab|entry)\.name\}/,
    wrong: ['<span>{entry.name}</span>'],
  },
  {
    law: 'a layer closed by a press past it is on the stack of overlays.ts, not a listener of its own',
    pattern:
      /(?:window|document)\.addEventListener\(\s*'(?:pointerdown|mousedown|touchstart)'|\bhear\(\s*(?:window|document),(?:(?!\n\s*\}[,)])[^])*?\b(?:pointerdown|mousedown|touchstart)\b/,
    only: [
      'lib/back-swipe/src/swipes.ts',
      'lib/canvas/src/actions.ts',
      'lib/downloads/src/api.ts',
      'lib/platform/src/drag-over.ts',
      'lib/platform/src/keyboard.ts',
      'lib/tab-strip/src/hover-card.svelte.ts',
      'lib/ui-kit/src/drags.ts',
      'lib/ui-kit/src/reloading.svelte.ts',
      'lib/ui-kit/src/spent-click.ts',
      'lib/web-tab/src/WebTab.svelte',
      'lib/web-tab/src/press.ts',
      'lib/workspace/src/focus.ts',
    ],
  },
  {
    law: 'what a tab puts on the page itself goes through Portal, so its layers stay open while the tab is hidden',
    pattern: /\buse:portal\b/,
    only: ['lib/phone/src/TabGrid.svelte', 'lib/tab-strip/src/TabChip.svelte', 'lib/ui-controls/src/Portal.svelte'],
  },
  {
    law: 'what is mounted into a place in a tab goes through mountInTab, so it knows when that tab is hidden',
    pattern: /(?:\bmount\b[^}]*\} from|import\()\s*'svelte'[^]*\bmount\((?!\w[\w.]*, \{\s*target: document\.body\b)/,
    only: [
      'lib/back-swipe/src/swipes.ts',
      'lib/canvas/src/words-size.ts',
      'lib/pages/src/laid.ts',
      'lib/phone-app/src/start.ts',
      'lib/platform/src/tab-room.ts',
      'main.ts',
      'pass-web.ts',
      'quick-add.ts',
    ],
  },
  {
    law: 'an arrow that goes back is BackButton, which closes on the Back of a phone; the rest step through a history',
    pattern: /label=(?:\{?["'`])(?:Go )?[Bb]ack["'`]/,
    only: ['lib/tab-strip/src/Tabs.svelte', 'lib/ui-kit/src/BackButton.svelte', 'lib/web-tab/src/WebBar.svelte'],
  },
  {
    law: 'a shortcut file that is there is rewritten with all it said, and written from its parts only when new',
    pattern: /\bwriteShortcut\(/,
    only: [
      'lib/agent-host/src/new-files.ts',
      'lib/import/src/sidebar-plan.ts',
      'lib/web-tab/src/aimed.ts',
      'lib/web-tab/src/convert.ts',
      'lib/web-tab/src/new-site.ts',
      'lib/workspace/src/placing.ts',
      'packages/scan/src/shortcut.ts',
    ],
  },
  {
    law: 'a space is found by its folder through the path helper, never by the exact spelling of its root',
    pattern:
      /\.(?:find|some|findIndex|filter|every)\(\((\w+)\) => \1\.(?:row\.)?root\s*[!=]==|activeSpace\?\.root\s*[!=]==(?!\s*(?:undefined|null))|[!=]==\s*[\w$.?()]*activeSpace\?\.root/,
    wrong: [
      'spaces.find((one) => one.root === root)',
      'activeSpace?.root === root',
      'root === workspace.activeSpace?.root',
    ],
  },
  {
    law: 'what is kept as JSON goes through amend, which hands over what storage holds then',
    pattern: /(?<!\.)\bkeep\([^\n]*JSON\.stringify\(/,
    wrong: ["keep('key', JSON.stringify(said))"],
  },
  {
    law: 'the page is left only by what waits until the words typed are kept',
    pattern:
      /(?<!(?<!\b(?:window|globalThis|document))\.)\blocation(?:\.(?:reload\(|assign\(|replace\(|href\s*=(?!=))|\s*=(?!=))/,
    only: ['lib/platform/src/reload.ts', 'lib/ui-kit/src/reloading.svelte.ts', 'lib/updates/src/updater.ts', 'main.ts'],
  },
  {
    law: 'a write that may answer that it was refused is asked for only where that answer is read',
    pattern:
      /(?<!(?:tookOr|mustTake|landedAt)\((?:[^()]*, )?await )\b(?:invoke|crate|send)(?:<[^()]*>)?\(\s*'(?:write_note|write_bytes|delete_note|trash_item)'/,
    wrong: ["await crate('trash_item', { path, kind })", "invoke('delete_note', one).catch(() => undefined)"],
  },
  {
    law: 'bytes cross to the crate raw, never as base64 or an array of numbers',
    pattern:
      /\(\s*'[a-z][a-z0-9_]*'\s*,\s*\{[^{}]*(?:\bbase64\s*[:,}]|toBase64\(|\[\.\.\.\s*(?:new Uint8Array|bytes\b)|Array\.from\(\s*(?:new Uint8Array|bytes\b))/,
    wrong: [
      "invoke('write_bytes', { base64: said })",
      "invoke('write_bytes', { data: toBase64(bytes) })",
      "invoke('write_bytes', { data: [...bytes] })",
      "invoke('write_bytes', { data: Array.from(bytes) })",
    ],
  },
  {
    law: 'one handler does not serve a pointer let go and one taken away; these tell the two apart or decide nothing',
    pattern:
      /(?:pointerup|touchend)(?:=\{|', )([\w.]+)(?![\w.])[\s\S]{0,300}?(?:pointercancel|touchcancel)(?:=\{|', )\1(?![\w.])/,
    only: [
      'lib/back-swipe/src/swipes.ts',
      'lib/dictation/src/DictateButton.svelte',
      'lib/graph-view/src/Graph.svelte',
      'lib/overview/src/Overview.svelte',
      'lib/pane-tree/src/editor-states.ts',
      'lib/ui-controls/src/Cropper.svelte',
    ],
  },
  {
    law: 'a drag goes through drags.ts and a swipe through follows.ts, where it ends once whatever ends it; only these hear a pointer let go themselves',
    pattern:
      /setPointerCapture|'(?:pointer(?:up|cancel)|lostpointercapture|touch(?:end|cancel)|mouseup)'|\bon(?:pointer(?:up|cancel)|lostpointercapture|touch(?:end|cancel)|mouseup)|\b(?:pointercancel|touch(?:end|cancel)):/,
    only: [
      'lib/back-swipe/src/swipes.ts',
      'lib/canvas/src/Canvas.svelte',
      'lib/canvas/src/CanvasBar.svelte',
      'lib/canvas/src/CanvasFind.svelte',
      'lib/canvas/src/CanvasHands.svelte',
      'lib/canvas/src/CanvasPicked.svelte',
      'lib/canvas/src/middle-drag.ts',
      'lib/canvas/src/pointing.svelte.ts',
      'lib/collab/src/rooms.svelte.ts',
      'lib/context-menu/src/ContextMenu.svelte',
      'lib/dictation/src/DictateButton.svelte',
      'lib/graph-view/src/Graph.svelte',
      'lib/overview/src/Overview.svelte',
      'lib/pages/src/Pages.svelte',
      'lib/pane-tree/src/editor-states.ts',
      'lib/terminal/src/link-press.ts',
      'lib/terminal/src/sessions.svelte.ts',
      'lib/titlebar/src/Titlebar.svelte',
      'lib/ui-controls/src/Cropper.svelte',
      'lib/ui-controls/src/Hint.svelte',
      'lib/ui-controls/src/keyboard-home.ts',
      'lib/ui-controls/src/typing-pointer.ts',
      'lib/ui-kit/src/drags.ts',
      'lib/ui-kit/src/follows.ts',
      'lib/ui-kit/src/longpress.ts',
      'lib/ui-kit/src/palm.ts',
      'lib/ui-kit/src/reloading.svelte.ts',
      'lib/web-tab/src/AddressField.svelte',
      'lib/web-tab/src/press.ts',
      'packages/editor/src/block/handle.ts',
      'packages/editor/src/live-preview/cover.ts',
      'packages/editor/src/live-preview/dragging.ts',
      'packages/editor/src/live-preview/image/widget.ts',
      'packages/editor/src/press.ts',
      'packages/editor/src/table/chrome.ts',
      'packages/editor/src/table/view.ts',
    ],
  },
]
test.each(ONLY_IN)('$law', ({ pattern, ...proof }) => {
  if ('wrong' in proof) expect(proof.wrong.filter((one) => !pattern.test(one))).toEqual([])
  const found = files.filter((one) => pattern.test(uncommented(one.text))).map((one) => one.name)
  expect(found.sort()).toEqual('only' in proof ? proof.only : [])
})

interface Pair {
  law: string
  using: RegExp
  needs: RegExp
}
const ALWAYS_WITH: Pair[] = [
  {
    law: 'a file the app hands out is seen going in the downloads',
    using: /\bdownload=\{|\.download\s*=(?!=)|\{\s*save\s*\}\s*=\s*await import\('@tauri-apps\/plugin-dialog'\)/,
    needs: /\bdownloadStarted\(/,
  },
  {
    law: 'a view that draws what a note embeds draws again when a lock opens or shuts',
    using:
      /import \{[^}]*\b(?:readingHtml|fileSource)\b[^}]*\} from '[./]+(?:\w+\/)*(?:reading\/src\/api|plane\/src\/api|render)'/,
    needs: /links\.locksSeen\(\)/,
  },
  {
    law: 'a press followed through added listeners ends on pointercancel too',
    using: /addEventListener\(\s*'pointerup'/,
    needs: /addEventListener\(\s*'pointercancel'/,
  },
  {
    law: 'a picture of a person falls back when it fails to load',
    using: /faceUrl\([\s\S]*<img\b/,
    needs: /<img\b[\s\S]*?onerror/,
  },
  {
    law: 'an animation that never ends stops for a reader who asked for less movement',
    using: /animation:[^;]*\binfinite\b/,
    needs: /@media \(prefers-reduced-motion: reduce\)\s*\{[^@]*?animation:\s*none/,
  },
  {
    law: 'an idle callback, which WebKit on iOS lacks, is asked about first',
    using: /\brequestIdleCallback\s*\(/,
    needs: /typeof\srequestIdleCallback/,
  },
  {
    law: 'a list of choices lays out only the rows in sight, so it loads no font of a language out of sight',
    using: /<Popup\b[^]*role="option"/,
    needs: /\n {2}li \{[^}]*content-visibility:\s*auto;\s*contain-intrinsic-size:\s*auto \d+px/,
  },
  {
    law: 'a field is sized to its words by grow where WebKit cannot',
    using: /field-sizing:\s*content/,
    needs: /use:grow\b/,
  },
]
test.each(ALWAYS_WITH)('$law', ({ using, needs }) => {
  const found = files.filter((one) => using.test(uncommented(one.text)))
  expect(found.length).toBeGreaterThan(0)
  expect(found.filter((one) => !needs.test(uncommented(one.text))).map((one) => one.name)).toEqual([])
})

test('a key kept as words is never read as JSON by the file that keeps it', () => {
  const keys = (text: string, call: string) =>
    [...text.matchAll(new RegExp(`(?<![\\w.])${call}\\(\\s*([A-Z][A-Z_]+|'orden:[^']+')`, 'g'))].map((one) => one[1])
  const mixed = files.flatMap(({ name, text }) => {
    const words = new Set(keys(text, 'keep'))
    return [...keys(text, 'stored(?:<[^(]*>)?'), ...keys(text, 'amend')]
      .filter((key) => words.has(key))
      .map((key) => `${name}: ${String(key)}`)
  })
  expect(mixed).toEqual([])
})
test('windows ring each other on one channel; a channel of its own is only a question with an answer', () => {
  const ASKING = [
    'lib/hub/src/hub.svelte.ts',
    'lib/platform/src/locks.ts',
    'lib/platform/src/windows.ts',
    'lib/web-backend/src/web/carry-database.ts',
  ]
  const own = files.filter((one) => one.text.includes('new BroadcastChannel(')).map((one) => one.name)
  expect(own.sort()).toEqual(ASKING)
})
test('two space paths are compared only through the path helper where tabs and sessions follow files', () => {
  const PATH = String.raw`[\w$.?]*(?:[pP]ath|PATH|[rR]oot|[fF]older|\bdir)\b(?!\s*\()`
  const BARE = new RegExp(String.raw`${PATH}\s*[!=]==\s*${PATH}|${PATH}\??\.startsWith\(`)
  const held = files.filter((one) => /^lib\/(?:workspace|session)\/src\/(?!moved\.)[^/]*\.ts$/.test(one.name))
  expect(held.length).toBeGreaterThan(35)
  const bare = held.flatMap(({ name, text }) =>
    uncommented(text)
      .split('\n')
      .filter((line) => BARE.test(line))
      .map((line) => `${name}: ${line.trim()}`),
  )
  expect(bare).toEqual([])
})
test('a layer a script hangs on the window marks itself as covering a native web page, unless never seen or carried', () => {
  const UNSEEN = [
    'lib/export/src/image.ts',
    'lib/faces/src/text-zoom.ts',
    'lib/files-out/src/frame.ts',
    'lib/pages/src/laid.ts',
    'lib/tab-strip/src/TabChip.svelte',
    'lib/terminal/src/agent/tab.ts',
    'lib/ui-controls/src/choose-files.ts',
    'lib/ui-controls/src/clipboard.ts',
    'lib/ui-kit/src/portal.ts',
  ]
  const bare = files
    .filter((one) => /document\.(?:body|documentElement)\.(?:append|appendChild|prepend|insertBefore)\(/.test(one.text))
    .filter((one) => /position(?::\s*['"]?|\s*=\s*['"])fixed|var\(--z-/.test(one.text))
    .filter((one) => !/dataset\.covers\s*=|setAttribute\(\s*'data-covers'/.test(one.text))
  expect(bare.map((one) => one.name).sort()).toEqual(UNSEEN)
})
test('a card over a word says what it shows, so a lock closes it, unless it shows the note it stands in', () => {
  const cards = files.filter((one) => /\bhoverTooltip\(/.test(one.text) && !/\bshowCard\(/.test(one.text))
  expect(cards.map((one) => one.name).sort()).toEqual([
    'packages/editor/src/live-preview/footnotes.ts',
    'packages/editor/src/review/marks.ts',
  ])
})
test('a layer that leaves the lock to its parts has a part that asks it', () => {
  const ASKED_IN: Record<string, string> = {
    'lib/ai-sidebar/src/review/Rewind.svelte': 'lib/ai-sidebar/src/review/Changes.svelte',
    'lib/overview/src/Overview.svelte': 'lib/overview/src/warm.ts',
    'lib/palette/src/Palette.svelte': 'lib/palette/src/Palette.svelte',
    'lib/surfaces/src/PromptSheet.svelte': 'lib/ui-kit/src/prompt.svelte.ts',
    'lib/ui-controls/src/SheetPrompt.svelte': 'lib/ui-kit/src/prompt.svelte.ts',
  }
  const leaves = files.filter((one) => /\(\s*'asks',|source="asks"/.test(one.text)).map((one) => one.name)
  expect(leaves.sort()).toEqual(Object.keys(ASKED_IN))
  const silent = Object.values(ASKED_IN).filter(
    (name) => !/\bprotection\.locked\(|\breadable\(/.test(files.find((one) => one.name === name)?.text ?? ''),
  )
  expect(silent).toEqual([])
})
test('a file in a space is read and written through the call that knows where Orden keeps it', () => {
  const roots = files.find((one) => one.name === 'lib/web-backend/src/internal/roots.ts')?.text ?? ''
  const commands = [...(/FILE_COMMANDS = new Set\(\[([^\]]*)\]/.exec(roots)?.[1] ?? '').matchAll(/'(\w+)'/g)]
  expect(commands.map((one) => one[1])).toContain('read_note')
  const called = new RegExp(
    `(?:invoke|native\\.invoke)(?:<[^(]*>)?\\(\\s*'(?:${commands.map((one) => one[1]).join('|')})'`,
  )
  const direct = files.filter((one) =>
    /import\s*\{[^}]*\binvoke\b[^}]*\} from '[./]+native'|native\.invoke/.test(one.text),
  )
  expect(direct.length).toBeGreaterThan(0)
  expect(direct.filter((one) => called.test(one.text)).map((one) => one.name)).toEqual([])
})
const fetchedIn = (text = '') => [...text.matchAll(/\bimport\('([^']+)'\)/g)].map(([, part]) => part)
test('Pass fetches nothing inside a turn, where all that follows would wait for it too', () => {
  const fetched = files
    .filter(({ name }) => name.startsWith('lib/pass-sync/src/') && !name.includes('.test.'))
    .flatMap(({ name, text }) => fetchedIn(text).map((part) => `${name} ${part}`))
  expect(fetched.sort()).toEqual([
    'lib/pass-sync/src/channel.ts ../../windows/src/api',
    'lib/pass-sync/src/import-file.ts jszip',
    'lib/pass-sync/src/open.ts ./autofill',
    'lib/pass-sync/src/open.ts ./store.svelte',
  ])
})
test('an import has every reader before its turn', () => {
  const [read = '', sources] = ['read', 'sources'].map(
    (one) => files.find(({ name }) => name === `lib/import/src/${one}.ts`)?.text,
  )
  const [before, table = ''] = read.split('interface Importer ')
  const [first = '', after] = table.split('\nexport async ')
  expect(first).toContain('Object.values(IMPORTERS).map(({ load }) => load())')
  const ahead = fetchedIn(first)
  expect([before, after, sources].flatMap(fetchedIn).filter((part) => !ahead.includes(part))).toEqual([])
})
