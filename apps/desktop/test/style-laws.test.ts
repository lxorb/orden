import { readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { type Selector, transform } from 'lightningcss'
import { expect, test } from 'vitest'
import { ROOT, SOURCE, svelte, walk } from './files'

const uncommented = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '')
const component = (name: string, text: string) => ({
  name,
  markup: text.replace(/<style[^>]*>[\s\S]*?<\/style>/g, ''),
  css: uncommented([...text.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((one) => one[1]).join('\n')),
})
const components = walk(SOURCE, svelte).map((path) =>
  component(relative(SOURCE, path).replaceAll('\\', '/'), readFileSync(path, 'utf8')),
)
const themes = walk(join(ROOT, 'packages/themes/src'), (path) => path.endsWith('.css')).map((path) => ({
  name: relative(ROOT, path).replaceAll('\\', '/'),
  markup: '',
  css: uncommented(readFileSync(path, 'utf8')),
}))
const sheets = [...components, ...themes]
const rulesOf = (sheet: (typeof sheets)[number]) =>
  [...sheet.css.matchAll(/([^{};]+)\{([^{}]*)\}/g)].map(([, selector = '', body = '']) => {
    const said = selector.trim().replace(/\s+/g, ' ')
    return { sheet, selector: said, body, where: `${sheet.name}: ${said}` }
  })
const rules = sheets.flatMap(rulesOf)
type Rule = (typeof rules)[number]
const breaking = (wrong: (rule: Rule) => boolean) => rules.filter(wrong).map((one) => one.where)

test('no room says where the ring of the keyboard lies on a control', () => {
  expect(
    breaking(
      ({ sheet, selector, body }) =>
        sheet.name.endsWith('.svelte') &&
        /:focus-visible\)?$/.test(selector) &&
        /outline(-offset)?:(?! none)/.test(body),
    ),
  ).toEqual([
    'lib/chats-client/src/view/PollCard.svelte: :global(:root:not([data-pointing])) .answer:has(:focus-visible)',
    'lib/faces/src/Avatar.svelte: button:focus-visible',
  ])
})

test('a row takes its corners from the box it lies in, so its highlight is round only where the box is', () => {
  const row = /\.orden-(?:setting|action|edit-row|flush > \*|card \.orden-row)(?![\w-])(?:[^\s>+~]|, )*$/
  expect(breaking(({ selector, body }) => row.test(selector) && /border(-\w+)*-radius:/.test(body))).toEqual([
    'packages/themes/src/base.css: :is(.orden-box :is(.orden-setting, .orden-action, .orden-edit-row), .orden-flush > *, .orden-card .orden-row)',
    'packages/themes/src/base.css: :where(.orden-action, button.orden-setting, .orden-setting.pressable)',
    'packages/themes/src/base.css: .orden-edit-row',
  ])
})

test('the scan reads the app and its themes', () => {
  expect(components.length).toBeGreaterThan(100)
  expect(rules.length).toBeGreaterThan(1000)
})

test('every layer and scrim stands on a rung of one ladder, each rung above the last', () => {
  const tokens = themes.find((one) => one.name.endsWith('/tokens.css'))?.css ?? ''
  const ladder = [...tokens.matchAll(/(--z-[a-z]+):\s*(-?\d+);/g)].map((one) => [one[1] ?? '', Number(one[2])] as const)
  const rungs = ladder.map(([, rung]) => rung)
  expect(ladder.length).toBeGreaterThan(10)
  expect(rungs).toEqual([...new Set(rungs)].sort((a, b) => a - b))
  const known = new Set(ladder.map(([name]) => name))
  expect(
    breaking(({ body }) =>
      [...body.matchAll(/(?:^|[\s;])(?:z-index|--scrim-z):\s*([^;]+)/g)].some(([, value = '']) => {
        const names = value.match(/--z-[a-z]+/g) ?? []
        return !names.length || names.some((name) => !known.has(name))
      }),
    ),
  ).toEqual([])
})

const FORBIDDEN: { law: string; example: string; wrong: (rule: Rule) => boolean }[] = [
  {
    law: 'a margin or padding beside the words follows the reading direction',
    example: '<style>p { margin-left: 4px; }</style>',
    wrong: ({ body, sheet }) =>
      /\b(?:margin|padding)-(?:left|right)\s*:/.test(body) &&
      sheet.name.startsWith('lib/') &&
      !/\/(Titlebar|CanvasBar|Conversation)\.svelte$/.test(sheet.name),
  },
  {
    law: 'an ellipsis is asked of the words, not of a flex box whose words it cannot reach',
    example: '<style>p { display: flex; text-overflow: ellipsis; }</style>',
    wrong: ({ body }) => /display:\s*(?:inline-)?flex/.test(body) && /text-overflow:\s*ellipsis/.test(body),
  },
  {
    law: 'a label aligned with its row says so in a way Chromium reads too',
    example: '<style>p { text-align: match-parent; }</style>',
    wrong: ({ body }) => /text-align:\s*match-parent/.test(body) && !/text-align:\s*-webkit-match-parent/.test(body),
  },
  {
    law: 'user-select and backdrop-filter stand beside their -webkit- form, the only one iOS reads',
    example: '<style>p { user-select: none; }</style>',
    wrong: ({ body }) =>
      ['user-select', 'backdrop-filter'].some(
        (one) => new RegExp(`(?:^|[^-\\w])${one}\\s*:`).test(body) && !body.includes(`-webkit-${one}:`),
      ),
  },
  {
    law: 'an endless animation does not go in steps: the engine draws every frame between two steps',
    example: '<style>p { animation: blink 1s steps(1) infinite; }</style>',
    wrong: ({ body }) => /animation[^;]*(?:steps\(|step-(?:start|end))/.test(body) && /\binfinite\b/.test(body),
  },
  {
    law: 'nothing opts out of the themed scrollbar',
    example: '<style>p { scrollbar-width: thin; }</style>',
    wrong: ({ body, sheet }) => svelte(sheet.name) && /scrollbar-width:\s*(?:thin|auto)/.test(body),
  },
  {
    law: 'a grid that scrolls keeps the height of what it holds: it is marked data-scrolls or says its rows itself',
    example: '<div class="cards"></div><style>.cards { display: grid; overflow-y: auto; }</style>',
    wrong: ({ body, sheet }) =>
      /display:\s*(?:inline-)?grid/.test(body) &&
      /overflow(?:-y)?:[^;]*(?:auto|scroll)/.test(body) &&
      !/grid-(?:auto|template)-rows:/.test(body) &&
      !/\sdata-scrolls[\s>]/.test(sheet.markup),
  },
  {
    law: 'a scroller that hides its bar hides it in WebKit before 18.2 too',
    example: '<style>.list { scrollbar-width: none; }</style>',
    wrong: ({ body, selector, sheet }) =>
      /scrollbar-width:\s*none/.test(body) &&
      selector.split(',').some((one) => !sheet.css.includes(`${one.trim()}::-webkit-scrollbar`)),
  },
  {
    law: 'no custom property is stated in terms of itself, which resolves to nothing',
    example: '<style>p { --gap: var(--gap); }</style>',
    wrong: ({ body }) => /(--[\w-]+)\s*:\s*var\(\s*\1\s*[,)]/.test(body),
  },
  {
    law: 'a rule for touch takes finger sizes from the touch scale',
    example: '<style>.phone p { height: 44px; }</style>',
    wrong: ({ body, selector, sheet }) =>
      !sheet.name.startsWith('packages/') &&
      /\[data-touch\]|\.phone\b|\.touch\b|\.sheet\b/.test(selector) &&
      [...body.matchAll(/(height|font-size):\s*([\d.]+)px/g)].some(
        ([, property, size]) => Number(size) >= (property === 'font-size' ? 14 : 40),
      ),
  },
  {
    law: 'a sheet with a field in it, pinned to the bottom of a phone, sits on the keyboard and not under it',
    example: '<textarea></textarea><style>.sheet { bottom: 0; }</style>',
    wrong: ({ body, selector, sheet }) =>
      /<textarea\b|contenteditable|\{@render\b|<input\b(?![^>]*type="(?:checkbox|radio|range|color|file|hidden)")/.test(
        sheet.markup,
      ) &&
      /\[data-touch\]|\[data-drawer\]|\[data-device='phone'\]|\.sheet\b/.test(selector) &&
      !/position:\s*(?:absolute|relative|sticky)/.test(body) &&
      /(?:^|[\s;])bottom:(?![^;]*--keyboard)/.test(body),
  },
  {
    law: 'words on an accent are written in its ink, not in a white of their own',
    example: '<style>p { color: #fff; }</style>',
    wrong: ({ body, sheet }) =>
      /(?:^|[\s;])(?:color|stroke|--badge-ink)\s*:\s*(?:#fff\b|#ffffff\b|white\b)/i.test(body) &&
      !sheet.name.endsWith('/Titlebar.svelte') &&
      (svelte(sheet.name) || /\/(?:base|document|editor|tokens)\.css$/.test(sheet.name)),
  },
  {
    law: 'the hand is said twice in base.css, over links always and over the rest while the setting is on, and nowhere else',
    example: '<style>.card { cursor: pointer; }</style>',
    wrong: ({ body, selector, sheet }) =>
      /(?:^|[\s;])cursor:\s*pointer/.test(body) &&
      !(
        sheet.name.endsWith('/base.css') &&
        (selector.startsWith(":root[data-pointer='hand'] ") || body.includes('!important'))
      ),
  },
  {
    law: 'the pointer over a link is said in base.css alone, and nothing speaks louder than it',
    example: '<style>.words :global(a) { cursor: default; }</style>',
    wrong: ({ body, selector, sheet }) =>
      !sheet.name.endsWith('/base.css') &&
      (/cursor:[^;]*!important/.test(body) ||
        (/(?:^|[\s;])cursor:/.test(body) &&
          /(?:^|[\s>+~,(])a(?![\w-])|\.(?:is|orden)-link\b|\.orden-text\b/.test(selector))),
  },
  {
    law: 'words in the accent with nothing behind them are pressed as a link of the kit, orden-text is-link',
    example: '<style>.more { background: none; border: 0; color: var(--accent); }</style>',
    wrong: ({ body, sheet }) =>
      svelte(sheet.name) &&
      /(?:^|[\s;])background:\s*(?:none|transparent)\s*;/.test(body) &&
      /(?:^|[\s;])color:\s*var\(--accent(?:-word|-strong)?\)/.test(body),
  },
]
test.each(FORBIDDEN)('$law', ({ example, wrong }) => {
  expect(rulesOf(component('lib/somewhere/src/Part.svelte', example)).some(wrong)).toBe(true)
  expect(breaking(wrong)).toEqual([])
})

test('a part is drawn in one sheet of the app, so two parts never take the same name and draw over each other', () => {
  const sheet = readFileSync(join(ROOT, 'packages/themes/src/index.css'), 'utf8')
  const drawn = new Map<string, Set<string>>()
  for (const [, file = ''] of sheet.matchAll(/@import '\.\/([\w-]+\.css)'/g))
    for (const rule of rules.filter((one) => one.sheet.name.endsWith(`/src/${file}`)))
      for (const said of rule.selector.split(',')) {
        const [, note, one] = /^\s*(#write )?(\.orden-[\w-]+)\s*$/.exec(said) ?? []
        if (one) drawn.set(one, (drawn.get(one) ?? new Set()).add(note ?? file))
      }
  expect(drawn.size).toBeGreaterThan(100)
  expect([...drawn].filter(([, files]) => files.size > 1).map(([one]) => one)).toEqual([])
})

type Part = Selector[number]
const alternatives = (part: Part): Selector[] =>
  part.type === 'pseudo-class' && part.kind !== 'host' && 'selectors' in part ? part.selectors : []
const isKind = (part: Part, kind: string) => part.type === 'pseudo-class' && part.kind === kind
function compoundsOf(selector: Selector): { parts: Part[]; before: string | null }[] {
  const found: { parts: Part[]; before: string | null }[] = [{ parts: [], before: null }]
  for (const part of selector) {
    const last = found.at(-1)
    if (part.type !== 'combinator') last?.parts.push(part)
    else {
      if (last) last.before = part.value
      found.push({ parts: [], before: null })
    }
  }
  return found
}
const names = (parts: Part[], types: string[]): boolean =>
  parts.some(
    (part) =>
      types.includes(part.type) ||
      ((isKind(part, 'is') || isKind(part, 'where')) &&
        alternatives(part).every((one) => names(compoundsOf(one).at(-1)?.parts ?? [], types))),
  )
function restyles(selector: Selector, held = false): boolean {
  return compoundsOf(selector).some(({ parts, before }, at, all) => {
    const named = names(parts, ['class', 'id', 'attribute', 'type']) || (held && at === all.length - 1)
    if (parts.some((part) => isKind(part, 'has')) && !named) return true
    const beside = before === 'next-sibling' || before === 'later-sibling'
    if (beside && !parts.every((part) => isKind(part, 'scope')) && !names(parts, ['class', 'id', 'attribute']))
      return true
    return parts.some((part) => alternatives(part).some((one) => restyles(one, named && !isKind(part, 'has'))))
  })
}
function restyling(css: string): string[] {
  const found: string[] = []
  for (const [, selector = ''] of css.matchAll(/([^{};]+)\{/g)) {
    const said = selector
      .trim()
      .replace(/:global\(/g, ':is(')
      .replace(/:global\s+/g, '')
    if (!/:has\(|[+~]/.test(said) || said.startsWith('@')) continue
    transform({
      filename: 'one.css',
      code: Buffer.from(`${said} { color: red }`),
      visitor: {
        Selector(one) {
          if (restyles(one)) found.push(said)
        },
      },
    })
  }
  return found
}
test('a :has() or sibling rule names the element it hangs on, so a change anywhere never restyles the whole app', () => {
  const loose = [':has(> .x)', '[data-touch] :has(> .x)', ':not(:has(.x))', '.badge > span + span', '#write h1 ~ h1']
  expect(loose.filter((one) => !restyling(`${one} {}`).length)).toEqual([])
  const held = ['.a:has(:is(input, textarea):focus)', ':is(.a, .b):has(> .c)', '.x + .x', '.r:not(:has(+ .e))']
  expect(held.filter((one) => restyling(`${one} {}`).length)).toEqual([])
  expect(sheets.flatMap((one) => restyling(one.css).map((said) => `${one.name}: ${said}`))).toEqual([])
  expect(breaking(({ selector }) => /(?:^|[\s,(])(?:main|html|body)[^\s,]*:has\(/.test(selector))).toEqual([
    expect.stringMatching(/PassTab\.svelte: :global\(main:has\(\.fab\)\)/),
    expect.stringMatching(/OwnUndo\.svelte: :global\(body:has\(\[data-phone-add\]\)\)/),
  ])
})

const classesOf = (parts: Part[]): string[][] =>
  parts.reduce<string[][]>(
    (asked, part) => {
      if (part.type === 'class') return asked.map((one) => [...one, part.name])
      if (!['is', 'where', 'not'].some((kind) => isKind(part, kind))) return asked
      const either = alternatives(part).flatMap((one) => classesOf(compoundsOf(one).at(-1)?.parts ?? []))
      const named = asked.flatMap((one) => either.map((other) => [...one, ...other]))
      return isKind(part, 'not') ? [...asked, ...named] : named
    },
    [[]],
  )
function askedIn(css: string): string[][] {
  const found: string[][] = []
  transform({
    filename: 'one.css',
    code: Buffer.from(css.replace(/:global\(/g, ':is(').replace(/:global\s+/g, '')),
    errorRecovery: true,
    visitor: {
      Selector(one) {
        found.push(...compoundsOf(one).flatMap(({ parts }) => classesOf(parts)))
      },
    },
  })
  return found
}
function idle(written: typeof components, kit: string[][]): string[] {
  const worn = written.flatMap(({ name, markup, css }) => {
    const asked = [...kit, ...askedIn(css)]
    return [...markup.matchAll(/(["'`])([^"'`{}]*\borden-[^"'`{}]*)\1/g)].map(([, , said = '']) => ({
      where: `${name}: ${said}`,
      asked,
      classes: said.split(/\s+/),
    }))
  })
  const always = new Set(worn.flatMap(({ classes }) => classes))
  return worn.flatMap(({ where, asked, classes }) =>
    classes
      .filter((kind) => kind.startsWith('is-'))
      .filter(
        (kind) =>
          !asked.some(
            (one) => one.includes(kind) && one.every((other) => classes.includes(other) || !always.has(other)),
          ),
      )
      .map((kind) => `${where} (${kind})`),
  )
}
test('a kind of a kit part does its work with the classes it is written with, never only beside another one', () => {
  const kit = askedIn('.orden-a.is-b, .orden-a:where(.is-b).is-c, .orden-a.is-d.on, .orden-a:not(.is-e) {}')
  const part = (markup: string) => component('lib/somewhere/src/Part.svelte', markup)
  expect(idle([part('<a class="orden-a is-b is-c">'), part('<a class="orden-a is-d is-e">')], kit)).toEqual([])
  expect(idle([part('<a class="orden-a is-b">'), part('<a class="orden-a is-c">')], kit)).toEqual([
    'lib/somewhere/src/Part.svelte: orden-a is-c (is-c)',
  ])
  const drawn = [
    ...themes.map((one) => one.css),
    ...walk(SOURCE, (path) => path.endsWith('.css')).map((path) => readFileSync(path, 'utf8')),
  ].flatMap(askedIn)
  const home = { name: 'home.html', markup: readFileSync(join(SOURCE, '../home.html'), 'utf8'), css: '' }
  expect(idle([...components, home], drawn)).toEqual([])
})

test('a class a :global() rule names is written somewhere outside a stylesheet, so a renamed one leaves no dead rule', () => {
  const written = [
    ...components.map((one) => one.markup),
    ...[SOURCE, join(ROOT, 'packages')]
      .flatMap((dir) => walk(dir, (path) => /\.(ts|js|mjs|html)$/.test(path), ['node_modules', 'dist']))
      .map((path) => readFileSync(path, 'utf8')),
  ].join('\n')
  const words = new Set(written.match(/[A-Za-z_][\w-]*/g))
  const built = [...new Set([...written.matchAll(/([A-Za-z_][\w-]*-)\$?\{/g)].map((one) => one[1] ?? ''))]
  const dead = rules.flatMap(({ selector, where }) =>
    selector.includes(':global(')
      ? [...selector.matchAll(/\.([A-Za-z_][\w-]*)/g)]
          .map((one) => one[1] ?? '')
          .filter((name) => !/^(?:cm-|katex|xterm|markedContent$)/.test(name))
          .filter((name) => !words.has(name) && !built.some((prefix) => name.startsWith(prefix)))
          .map((name) => `${where} names .${name}`)
      : [],
  )
  expect(dead).toEqual([])
})

test('nothing in a note scrolls but on a screen, since what is scrolled away on paper is lost', () => {
  const css = themes.filter(({ name }) => /\/(?:base|document|export)\.css$/.test(name)).map((one) => one.css)
  const shown = css.join('\n').replace(/@media screen[^{]*\{(?:[^{}]*\{[^{}]*\})*\s*\}/g, '')
  const written = [...shown.matchAll(/([^{};]*#write[^{}]*)\{([^{}]*)\}/g)]
  expect(written.length).toBeGreaterThan(50)
  expect(
    written.filter(([, , body]) => /overflow(?:-x)?:\s*(?:auto|scroll)/.test(body ?? '')).map(([, one]) => one),
  ).toEqual([])
})
