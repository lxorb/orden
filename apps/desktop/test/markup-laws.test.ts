import { readFileSync } from 'node:fs'
import { relative } from 'node:path'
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
test('the scan reads the app', () => {
  expect(files.length).toBeGreaterThan(100)
})
test.each(LAWS)('$law', ({ example, wrong }) => {
  expect(breaking(wrong, [component('Part.svelte', example)])).toHaveLength(1)
  expect(breaking(wrong)).toEqual([])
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
const HELD_BY_ANOTHER = [
  ...['ai-sidebar/src/Conversation', 'ai-sidebar/src/ModelPicker', 'ai-sidebar/src/Ring', 'ai-sidebar/src/Suggest'],
  ...['chats-client/src/view/HoverBar', 'chats-client/src/view/MentionMenu', 'matching/src/Suggest'],
  ...['note-head/src/Activity', 'note-head/src/NoteHead', 'note-head/src/NoteMenu', 'note-head/src/SharePopover'],
  ...['spaces/src/SpaceMenu', 'tab-strip/src/TabCard', 'ui-controls/src/DateField'],
  ...['surfaces/src/FormatBar', 'ui-controls/src/ChipInput', 'sidebar/src/NameField', 'ui-controls/src/Refusal'],
].map((name) => `lib/${name}.svelte`)
const NOTHING_TO_HIDE = [
  ...['back-swipe/src/SwipeArrow', 'chats-client/src/view/Told', 'frame/src/FirstSync', 'frame/src/PullMark'],
  ...['frame/src/SizeBadge', 'keytip/src/Tip', 'onboarding/src/Setup', 'onboarding/src/SetupShell'],
  ...['pane-tree/src/Pane', 'phone/src/TabGrid', 'quitting/src/HoldToQuit'],
  ...['scratchpad/src/ScratchpadCard', 'share-sheet/src/SharedToast', 'sharing/src/JoinShell'],
  ...[
    'sign-in/src/SignInScreen',
    'spaces/src/SharedSidebar',
    'surfaces/src/FullscreenLeave',
    'terminal/src/online/OnlineStatus',
  ],
  ...['tab-fill/src/FillBar', 'ui-controls/src/Hint', 'ui-kit/src/Progress', 'views/src/DragGhost'],
].map((name) => `lib/${name}.svelte`)
test('every layer is in the register a lock closes, or named as held by one that is or as showing nothing a lock hides', () => {
  const layers = files.filter(({ elements }) =>
    elements.some(
      ({ element }) =>
        has(element, 'data-covers', 'aria-modal') ||
        said(element, 'role') === 'dialog' ||
        classes(element).some((name) => COVERS.includes(name)),
    ),
  )
  const loose = layers.filter(({ text }) => !/\b(?:layer|overlays\.(?:show|peek))\(/.test(text))
  expect(loose.map((one) => one.name).sort()).toEqual([...HELD_BY_ANOTHER, ...NOTHING_TO_HIDE].sort())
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
