import { readFileSync } from 'node:fs'
import { relative, resolve } from 'node:path'
import { type AST, parse } from 'svelte/compiler'
import { expect, test } from 'vitest'
import { SOURCE, svelte, walk } from './files'

type Element = AST.RegularElement | AST.Component | AST.SvelteElement | AST.SvelteWindow | AST.SvelteDocument
const ELEMENTS = ['RegularElement', 'Component', 'SvelteElement', 'SvelteWindow', 'SvelteDocument', 'SvelteBody']
interface Placed {
  element: Element
  within: Element[]
}
function* placed(node: unknown, within: Element[] = []): Generator<Placed> {
  if (!node || typeof node !== 'object') return
  if (Array.isArray(node)) {
    for (const one of node) yield* placed(one, within)
    return
  }
  const element = ELEMENTS.includes((node as { type?: string }).type ?? '') ? (node as Element) : null
  if (element) yield { element, within }
  for (const [key, value] of Object.entries(node))
    if (key !== 'attributes') yield* placed(value, element ? [...within, element] : within)
}
const attribute = (element: Element, name: string) =>
  element.attributes.find((one): one is AST.Attribute => one.type === 'Attribute' && one.name === name)
const has = (element: Element, ...names: string[]) => names.some((name) => attribute(element, name))
const spreads = (element: Element) => element.attributes.some((one) => one.type === 'SpreadAttribute')
function said(element: Element, name: string): string | null {
  const value = attribute(element, name)?.value
  if (!Array.isArray(value)) return null
  return value.map((one) => (one.type === 'Text' ? one.data : ' ')).join('')
}
const classes = (element: Element) => [
  ...(said(element, 'class') ?? '').split(/\s+/),
  ...element.attributes.flatMap((one) => (one.type === 'ClassDirective' ? [one.name] : [])),
]
const component = (name: string, text: string) => ({
  name,
  text,
  style: text.slice(Math.max(0, text.lastIndexOf('<style'))),
  elements: [...placed(parse(text, { modern: true }).fragment)],
})
const files = walk(SOURCE, svelte).map((path) =>
  component(relative(SOURCE, path).replaceAll('\\', '/'), readFileSync(path, 'utf8')),
)
function breaking(wrong: (one: Placed, style: string) => boolean, among = files): string[] {
  return among.flatMap(({ name, style, elements }) =>
    elements
      .filter((one) => wrong(one, style))
      .map(({ element }) => `${name}: <${element.name} class="${classes(element).join(' ').trim()}">`),
  )
}

const CONTROLS = ['button', 'a', 'input', 'select', 'textarea', 'summary']
const CONTROL_ROLES = /^(?:button|checkbox|link|menuitem(?:checkbox|radio)?|option|radio|slider|switch|tab)$/
function control(element: Element): boolean {
  if (element.type === 'Component') return element.name === 'Hint'
  const role = said(element, 'role')
  return role === null ? CONTROLS.includes(element.name) : CONTROL_ROLES.test(role)
}

const FOLLOWS = /"name":"(?:openExternal|openOutside|openHref|openNote|openRelative|followHref|followNote|followLink)"/
const WEARS_LINK = /^(?:is-link|orden-(?:button|chip|glyph|row|action|setting))$/
const LAWS: { law: string; example: string; wrong: (one: Placed, style: string) => boolean }[] = [
  {
    law: 'no control holds another, which a screen reader cannot reach and a press reaches twice',
    example: '<button><a href="/">Go</a></button>',
    wrong: ({ element, within }) =>
      control(element) &&
      within.some((one) => one.type === 'RegularElement' && control(one) && said(one, 'role') !== 'option'),
  },
  {
    law: 'every field a person types into has a name a screen reader can say',
    example: '<input />',
    wrong: ({ element, within }) =>
      ['input', 'textarea', 'select'].includes(element.name) &&
      !/^(?:hidden|checkbox|radio|file|range|color)$/.test(said(element, 'type') ?? '') &&
      !has(element, 'aria-label', 'aria-labelledby', 'id') &&
      !spreads(element) &&
      !within.some((one) => one.name === 'label'),
  },
  {
    law: 'a field reads each line in the direction of its words, which dir="auto" would fix by the first',
    example: '<textarea dir="auto"></textarea>',
    wrong: ({ element }) => ['input', 'textarea'].includes(element.name) && said(element, 'dir') === 'auto',
  },
  {
    law: 'a name is not in a bare bdi, whose clipped label would cut its start',
    example: '<bdi>Name</bdi>',
    wrong: ({ element }) => element.name === 'bdi' && element.attributes.length === 0,
  },
  {
    law: 'no picture drags on its own',
    example: '<img src="a.png" alt="" />',
    wrong: ({ element }) => element.name === 'img' && said(element, 'draggable') !== 'false',
  },
  {
    law: 'a place that hears dragover hears dragenter, where WebKit decides whether it takes a drop',
    example: '<div ondragover={take}></div>',
    wrong: ({ element }) => element.type !== 'Component' && has(element, 'ondragover') && !has(element, 'ondragenter'),
  },
  {
    law: 'a row that answers a click is a button or pressable, so it gets the light and the hand',
    example: '<div class="orden-setting" onclick={go}></div>',
    wrong: ({ element }) =>
      classes(element).includes('orden-setting') &&
      has(element, 'onclick') &&
      element.name !== 'button' &&
      !classes(element).includes('pressable'),
  },
  {
    law: 'what follows a link on a press is an address, is-link, or a control of the kit, so it has the hand or the light',
    example: '<button class="go" onclick={() => openExternal(HELP)}>Help</button>',
    wrong: ({ element }) =>
      element.type === 'RegularElement' &&
      FOLLOWS.test(JSON.stringify(attribute(element, 'onclick')?.value ?? '')) &&
      !(element.name === 'a' && has(element, 'href')) &&
      !classes(element).some((name) => WEARS_LINK.test(name)),
  },
  {
    law: 'a button floating over a view carries data-float, so every drive shot checks it covers no control',
    example: '<button class="up">Up</button>\n<style>\n  .up { z-index: var(--z-float) }\n</style>',
    wrong: ({ element }, style) =>
      element.name === 'button' &&
      !has(element, 'data-float') &&
      classes(element).some(
        (name) => name && new RegExp(`^\\s*\\.${name} \\{[^}]*z-index: var\\(--z-float\\)`, 'm').test(style),
      ),
  },
]
function* crowded(node: unknown): Generator<string> {
  if (!node || typeof node !== 'object') return
  if (Array.isArray(node)) {
    for (const one of node) yield* crowded(one)
    return
  }
  const { type, nodes } = node as Partial<AST.Fragment>
  if (type === 'Fragment' && nodes) {
    const drawn = nodes.filter(
      (one) =>
        !/^(?:Comment|SnippetBlock|ConstTag|DebugTag|Svelte(?:Window|Document|Body|Head|Options))$/.test(one.type) &&
        !(one.type === 'Text' && !one.data.trim()),
    )
    for (const one of [drawn[0], drawn.at(-1)])
      if (drawn.length > 1 && one?.type === 'RegularElement')
        for (const use of one.attributes)
          if (use.type === 'UseDirective' && ['hang', 'portal'].includes(use.name))
            yield `<${one.name} use:${use.name}>`
  }
  for (const value of Object.values(node)) yield* crowded(value)
}
test('what moves to the end of the window is alone in its block, or closing it takes its neighbours along', () => {
  const inside = (text: string) => [...crowded(parse(text, { modern: true }).fragment)]
  expect(inside('{#if open}<i></i><div use:hang></div>{/if}')).toEqual(['<div use:hang>'])
  expect(inside('<i></i>{#if open}<div use:hang></div>{/if}')).toEqual([])
  expect(files.flatMap(({ name, text }) => inside(text).map((one) => `${name}: ${one}`))).toEqual([])
})
test('the scan reads the app', () => {
  expect(files.length).toBeGreaterThan(100)
})
test.each(LAWS)('$law', ({ example, wrong }) => {
  expect(breaking(wrong, [component('Part.svelte', example)])).toHaveLength(1)
  expect(breaking(wrong)).toEqual([])
})

const LAYER_HEADS = [
  ...['settings/src/ThemeStore', 'history/src/History', 'ui-kit/src/ProgressScreen', 'ai-sidebar/src/QuickQuestion'],
  ...['sync-client/src/Diverged', 'ui-controls/src/DetailHead'],
]
const WINDOW_HEADS = ['phone-kit/src/PhoneHeader', 'titlebar/src/Titlebar']
const SECOND_ROWS = ['agents/src/ui/AgentSession']
test('the head of a tab leaves the corners of the window free, or is named here with where it stands', () => {
  const bare = breaking(({ element }) => element.name === 'header' && !classes(element).includes('orden-tab-head'))
  const named = [...LAYER_HEADS, ...WINDOW_HEADS, ...SECOND_ROWS].sort()
  expect(bare.map((one) => one.slice('lib/'.length, one.indexOf('.svelte'))).sort()).toEqual(named)
})

const NO_PAGE_UNDER = [
  ...['phone-kit/src/PhoneBar', 'phone/src/TabGrid', 'surfaces/src/FormatBar', 'ui-kit/src/Toast'],
  ...['phone-kit/src/PhoneFrame', 'phone-app/src/OwnUndo', 'time/src/Blocks', 'pass-ui/src/web/PassWeb'],
].map((name) => `lib/${name}.svelte`)
const PAGE_LEFT_ALONE = [
  ...['overview/src/Overview', 'overview/src/Offstage', 'frame/src/StatusBar', 'pages/src/PagesPage'],
  ...['tab-strip/src/TabChip', 'tab-strip/src/TabNumbers', 'accounts-ui/src/SignIn'],
].map((name) => `lib/${name}.svelte`)
const COVERS = ['orden-layer', 'orden-bubble', 'orden-screen', 'orden-swipe', 'orden-scrim', 'orden-swipe-room']
const DRAWERS = ['fab', 'notices', 'panels', 'scrim']
test('every layer of the window is in the registry of what covers a native web page, or it is drawn under the page', () => {
  const layer =
    /position:\s*fixed|z-index:[^;]*--z-(?:popover|float|bar|drawer|screen|notice|cover|settings|store|sheet|menu|lightbox|stage|carried)\)/
  const registered = (one: Element) => has(one, 'data-covers') || classes(one).some((name) => COVERS.includes(name))
  const uncovered = files.flatMap(({ name, style, elements }) => {
    if ([...NO_PAGE_UNDER, ...PAGE_LEFT_ALONE].includes(name)) return []
    const layered = [...style.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .filter(([, , body = '']) => layer.test(body))
      .flatMap(([, selector = '']) =>
        selector.split(',').map(
          (one) =>
            one
              .trim()
              .split(/[\s>+~]+/)
              .at(-1) ?? '',
        ),
      )
      .map((last) => [...last.matchAll(/\.([\w-]+)/g)].map((one) => one[1] ?? ''))
      .filter((all) => all.length > 0)
    return elements
      .filter(({ element }) => layered.some((all) => all.every((one) => classes(element).includes(one))))
      .filter(({ element, within }) => ![element, ...within].some(registered))
      .filter(({ element }) => name !== 'App.svelte' || !classes(element).some((one) => DRAWERS.includes(one)))
      .map(({ element }) => `${name} .${classes(element).join('.')}`)
  })
  expect(uncovered).toEqual([])
})
const SIDES = ['top', 'right', 'bottom', 'left'] as const
const CLEAR_WITHIN: Record<string, string> = {
  'App.svelte .panels': 'the sidebar in it pads itself above and below',
  'lib/onboarding/src/Guide.svelte .guide': 'never on touch, where setup shows one step without a tour',
  'lib/onboarding/src/Setup.svelte .setup': 'its ground is a picture, Screen.svelte pads what stands on it',
  'lib/overview/src/Overview.svelte .top': 'centred on the row of the tabs, which is measured',
  'lib/phone/src/TabGrid.svelte .grid-sheet': 'its cards scroll under the bars, they and its bar pad themselves',
  'lib/sign-in/src/SignInScreen.svelte .first': 'its ground is a picture, Screen.svelte pads what stands on it',
}
const NESTED = '(?:[^()]|\\((?:[^()]|\\((?:[^()]|\\([^()]*\\))*\\))*\\))'
const LEGS = new RegExp(`(?:[^\\s()]|\\(${NESTED}*\\))+`, 'g')
const rulesIn = (style: string) =>
  [...style.replace(/\/\*[^]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)].flatMap(([, selector = '', body = '']) =>
    selector
      .replace(new RegExp(`:(?:has|not|is|where)\\(${NESTED}*\\)`, 'g'), '')
      .split(',')
      .map((one) => one.replace(/^.*[\s>+~](?=\S+\s*$)/s, '').trim())
      .map((last) => ({
        tag: /^[a-z][\w-]*/.exec(last)?.[0],
        named: [...last.matchAll(/\.([\w-]+)/g)].map(([, one = '']) => one),
        said: body.split(';').map((line) => line.split(/:([^]*)/).map((part) => part.trim())),
      }))
      .filter(({ tag, named }) => tag ?? named.length),
  )
function edgesIn([property = '', value = '']: string[]): [string, string][] {
  const ends = { inline: ['left', 'right'], block: ['top', 'bottom'] }
  const axis = /^inset-(inline|block)$/.exec(property)?.[1] as keyof typeof ends | undefined
  const sides = property === 'inset' ? SIDES : axis ? ends[axis] : []
  const legs = value.match(LEGS) ?? []
  if (sides.length) return sides.map((side, at) => [side, legs[at] ?? legs[at - 2] ?? legs[0] ?? ''])
  const [, along, end] = /^inset-(inline|block)-(start|end)$/.exec(property) ?? []
  const side = along ? ends[along as 'inline' | 'block'][end === 'start' ? 0 : 1] : property
  return SIDES.filter((one) => one === side).map((one) => [one, value])
}
const shared = rulesIn(readFileSync(resolve(SOURCE, '../../../packages/themes/src/base.css'), 'utf8'))
function underBars({ name, style, elements }: ReturnType<typeof component>): string[] {
  const rules = [...shared, ...rulesIn(style)]
  return elements.flatMap(({ element }) => {
    const own = classes(element).filter(Boolean)
    const said = rules
      .filter(({ tag, named }) => (!tag || tag === element.name) && named.every((one) => own.includes(one)))
      .flatMap((one) => one.said)
    const fixed = said.some(([property, value]) => property === 'position' && value === 'fixed')
    const nodes = 'fragment' in element ? element.fragment.nodes : []
    const empty = !control(element) && nodes.every((one) => one.type === 'Text' && !one.data.trim())
    if (!fixed || empty || has(element, 'aria-hidden')) return []
    const at = said.flatMap(edgesIn).filter(([, value]) => !/^auto$|%/.test(value))
    if (at.every(([side, value]) => (side === 'top' || side === 'left') && value === '0')) return []
    const bare = SIDES.filter(
      (side) =>
        at.some(([one]) => one === side) &&
        !said.some(([, value = '']) => new RegExp(`--(?:inset|edge)-${side}`).test(value)),
    )
    return bare.length ? [`${name} .${own[0]} ${bare.join(' ')}`] : []
  })
}
test('a layer fixed to an edge of the screen stands clear of the bars of the system there', () => {
  const wrong = '<div class="one"><b>Close</b></div><style>.one { position: fixed; inset: auto 0 0 }</style>'
  expect(underBars(component('one', wrong))).toEqual(['one .one right bottom left'])
  const found = files.flatMap(underBars).map((one) => one.split(' ').slice(0, 2).join(' '))
  expect([...new Set(found)].sort()).toEqual(Object.keys(CLEAR_WITHIN))
})
const UNREGISTERED: Record<string, string> = {
  'ai-sidebar/src/Conversation': 'the conversation itself, the words of a chat',
  'ai-sidebar/src/ModelPicker': 'names of models, closed by the Composer',
  'ai-sidebar/src/Ring': 'numbers of a chat, closed by the Composer',
  'ai-sidebar/src/Suggest': 'names, closed by the Composer',
  'back-swipe/src/SwipeArrow': 'an arrow',
  'chats-client/src/view/HoverBar': 'acts on a chat message',
  'chats-client/src/view/MentionMenu': 'names of people',
  'chats-client/src/view/Told': 'words of the app',
  'frame/src/FirstSync': 'progress of a sync',
  'frame/src/PullMark': 'a mark',
  'frame/src/SizeBadge': 'a size',
  'keytip/src/Tip': 'a name and its keys',
  'matching/src/Suggest': 'names, goes with its field',
  'note-head/src/Activity': 'who was here, inside the sheet of NoteHead',
  'note-head/src/NoteHead': 'acts on a note, names of people',
  'note-head/src/NoteMenu': 'acts on a note',
  'note-head/src/SharePopover': 'names of people, inside NoteHead',
  'onboarding/src/Setup': 'words of the app',
  'onboarding/src/SetupShell': 'words of the app',
  'pane-tree/src/Pane': 'the tab itself, which draws its lock instead',
  'phone/src/TabGrid': 'each card asks workspace.wordsShown',
  'quitting/src/HoldToQuit': 'words of the app',
  'scratchpad/src/ScratchpadCard': 'the scratchpad, outside every space, which no lock covers',
  'share-sheet/src/SharedToast': 'words of the app',
  'sharing/src/JoinShell': 'names of spaces',
  'sidebar/src/NameField': 'why a name is refused',
  'sign-in/src/SignInScreen': 'words of the app',
  'spaces/src/SharedSidebar': 'names',
  'spaces/src/SpaceMenu': 'names of spaces',
  'surfaces/src/FormatBar': 'acts on a selection, goes with its editor',
  'surfaces/src/FullscreenLeave': 'words of the app',
  'tab-fill/src/FillBar': 'names of tabs',
  'tab-strip/src/TabCard': 'names of tabs and the picture of a web page, told to the register by hover-card',
  'terminal/src/online/OnlineStatus': 'the state of a terminal',
  'ui-controls/src/ChipInput': 'names, goes with its field',
  'ui-controls/src/DateField': 'a calendar, inside Popup',
  'ui-controls/src/Hint': 'words of the app',
  'ui-controls/src/Refusal': 'why something is refused',
  'ui-kit/src/Progress': 'a bar',
  'ui-kit/src/ProgressScreen': 'words of the app and sizes',
  'views/src/DragGhost': 'the name of what is dragged',
}
test('every layer says what it shows, or is named here with who says it for it, or why nothing in it is locked', () => {
  const layers = files.filter(({ elements }) =>
    elements.some(
      ({ element }) =>
        has(element, 'data-covers', 'aria-modal') ||
        said(element, 'role') === 'dialog' ||
        classes(element).some((name) => COVERS.includes(name)),
    ),
  )
  const loose = layers.filter(({ text }) => !/\b(?:layer|overlays\.(?:show|peek))\(/.test(text))
  expect(loose.map((one) => one.name.slice('lib/'.length, -'.svelte'.length)).sort()).toEqual(
    Object.keys(UNREGISTERED).sort(),
  )
})
test('a bubble takes the pointer when there is something in it to press, and only then', () => {
  const bubbles = files.flatMap(({ name, elements }) =>
    elements
      .filter(({ element }) => classes(element).includes('orden-bubble'))
      .map(({ element }) => ({
        name,
        pressable: classes(element).includes('is-pressable'),
        presses: elements.some(
          (one) => one.within.includes(element) && (CONTROLS.includes(one.element.name) || has(one.element, 'onclick')),
        ),
      })),
  )
  expect(bubbles.length).toBeGreaterThan(2)
  expect(bubbles.filter((one) => one.pressable !== one.presses)).toEqual([])
})
