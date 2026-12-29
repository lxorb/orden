import { host } from 'lab-host'
import { board } from './board'
import { check } from './check'
import { glide, h, iconButton, keyed, place, say, set } from './dom'
import type { Act, HostEvent, Info, Key, PageId } from './host'
import { icon } from './icons'
import type { IconName } from './icons'
import { closeLayer, dialog, isOpen, menu, notice, palette, showTip, useFocus } from './layers'
import type { Item } from './layers'
import { layout, splitAt, STRIP } from './layout'
import { addressOf, SAMPLES, SITES } from './places'
import type { Place } from './places'
import { activeTab, alone, first, isShown, isSplit, next, PRIVATE, tabOf, tabsOf } from './state'
import type { Event as Change, PaneIndex, State, Tab } from './state'

const MAC = navigator.platform.startsWith('Mac')
const TAB = 'application/x-lab-tab'
const SECOND = 'second'
const SIDE_MS = 210
const MOVE_MS = 360
const NARROW = 720
const EMPTY_LASTS = 400
const byId = (id: string) => document.getElementById(id)!
const stage = byId('stage')
const chrome = byId('chrome')
const layers = byId('layers')
const drags = new BroadcastChannel('lab-drag')

let state: State = first
let sideAt = 1
let info: Info
let pageHeld: PageId | null = null
let carried: PageId | null = null
let finding: { id: PageId; text: string } | null = null
let stopSide = () => {}
let moved = 0

const newId = () => crypto.getRandomValues(new Uint32Array(2)).join('')
const other = (pane: PaneIndex): PaneIndex => (pane === 0 ? 1 : 0)
const hintOf = ({ key, mod, shift }: Key) =>
  [mod && (MAC ? '⌘' : 'Ctrl'), shift && (MAC ? '⇧' : 'Shift'), key.length === 1 ? key.toUpperCase() : key].filter(Boolean).join(MAC ? '' : '+')

const seen = () => (innerWidth < NARROW ? alone(state) : state)

function change(event: Change) {
  const before = state
  state = next(state, event)
  if (state === before) return
  if (state.side !== before.side) slide(state.side)
  if (state.overview !== before.overview) move()
  if ((state.full === 'no') !== (before.full === 'no')) host.fullWindow(state.full !== 'no')
  if (finding && !(tabOf(state, finding.id) && isShown(state, tabOf(state, finding.id)!))) endFind()
  render()
  const now = activeTab(state)
  if (now && now.id !== activeTab(before)?.id && !state.overview && now.kind === 'page' && !isOpen()) host.act(now.id, { do: 'focus' })
}

function turnSide() {
  if (innerWidth < NARROW) side.classList.toggle('peek')
  else change({ do: 'side', open: !state.side })
}

function slide(open: boolean) {
  stopSide()
  side.classList.remove('peek')
  stopSide = glide(sideAt, open ? 1 : 0, SIDE_MS, (value) => {
    sideAt = value
    render()
  })
}

function move() {
  clearTimeout(moved)
  document.body.classList.add('moving')
  moved = setTimeout(() => document.body.classList.remove('moving'), MOVE_MS)
}

function open(url: string, options: { profile?: string; pane?: PaneIndex; after?: PageId; behind?: boolean; name?: string } = {}) {
  const id = newId()
  change({
    do: 'add',
    tab: { id, kind: 'page', url, title: options.name ?? url, profile: options.profile ?? '', loading: true },
    pane: options.pane,
    after: options.after,
    behind: options.behind,
  })
  host.create(id, url, options.profile ?? '')
  host.mount(id, slotOf(id))
  if (!options.behind) host.act(id, { do: 'focus' })
  return id
}

function addNew(profile = '') {
  const id = newId()
  change({ do: 'add', tab: { id, kind: 'new', title: profile === PRIVATE ? 'New private tab' : 'New tab', profile } })
  address(id)?.focus()
}

function go(id: PageId, text: string) {
  const tab = tabOf(state, id)
  if (!tab || !text.trim()) return
  const url = addressOf(text)
  change({ do: 'go', id, url })
  if (tab.kind === 'new') {
    host.create(id, url, tab.profile)
    host.mount(id, slotOf(id))
  } else host.act(id, { do: 'go', url })
  host.act(id, { do: 'focus' })
}

function close(id: PageId) {
  const tab = tabOf(state, id)
  if (!tab) return
  if (tab.kind === 'page') host.close(id)
  change({ do: 'close', id })
}

async function toWindow(id: PageId, window: string | null) {
  if (tabOf(state, id)?.kind !== 'page') return
  if (!(await host.toWindow(id, window))) notice('window', 'This way cannot move a page to another window')
}

function act(id: PageId, what: Act) {
  if (tabOf(state, id)?.kind === 'page') host.act(id, what)
}

function zoom(tab: Tab, factor: number) {
  change({ do: 'zoom', id: tab.id, zoom: factor })
  act(tab.id, { do: 'zoom', factor: tabOf(state, tab.id)?.zoom ?? 1 })
}

function placeUrl(one: Place) {
  return one.url ?? new URL(one.file!, info.samples).href
}

const openPlace = (one: Place, options = {}) => open(placeUrl(one), { name: one.name, ...options })

const COMMANDS: Record<string, { icon: IconName; text: string; key?: Key; run: () => void; stays?: boolean }> = {
  palette: { icon: 'search', text: 'Find a page or a command', key: { key: 'k', mod: true }, run: showPalette },
  newTab: { icon: 'plus', text: 'New tab', key: { key: 't', mod: true }, run: () => addNew() },
  newPrivate: { icon: 'shield', text: 'New private tab', key: { key: 'n', mod: true, shift: true }, run: () => addNew(PRIVATE) },
  newWindow: { icon: 'window', text: 'New window', key: { key: 'n', mod: true }, run: () => host.newWindow() },
  close: { icon: 'cross', text: 'Close tab', key: { key: 'w', mod: true }, run: () => withTab((tab) => close(tab.id)) },
  overview: { icon: 'grid', text: 'All tabs', key: { key: 'e', mod: true, shift: true }, run: () => change({ do: 'overview', open: !state.overview }) },
  side: { icon: 'panel', text: 'Side bar', key: { key: 'b', mod: true }, run: turnSide },
  other: { icon: 'split', text: 'Move tab to the other side', key: { key: '\\', mod: true }, run: () => withTab((tab) => change({ do: 'move', id: tab.id, pane: other(tab.pane) })) },
  toWindow: { icon: 'window', text: 'Move tab to a new window', run: () => withTab((tab) => void toWindow(tab.id, null)) },
  full: { icon: 'full', text: 'Full window', key: { key: 'F11' }, run: () => change({ do: 'full', full: state.full === 'no' ? 'window' : 'no' }) },
  address: { icon: 'globe', text: 'Edit the address', key: { key: 'l', mod: true }, run: () => withTab((tab) => address(tab.id)?.select()) },
  find: { icon: 'search', text: 'Find in page', key: { key: 'f', mod: true }, run: () => withTab(find) },
  reload: { icon: 'reload', text: 'Reload', key: { key: 'r', mod: true }, run: () => withTab((tab) => act(tab.id, { do: 'reload' })) },
  zoomIn: { icon: 'zoomIn', text: 'Larger', key: { key: '+', mod: true }, stays: true, run: () => withTab((tab) => zoom(tab, tab.zoom * 1.1)) },
  zoomOut: { icon: 'zoomOut', text: 'Smaller', key: { key: '-', mod: true }, stays: true, run: () => withTab((tab) => zoom(tab, tab.zoom / 1.1)) },
  zoomOff: { icon: 'actual', text: 'Actual size', key: { key: '0', mod: true }, stays: true, run: () => withTab((tab) => zoom(tab, 1)) },
  theme: { icon: 'sun', text: 'Light or dark', run: turnTheme },
  dialog: { icon: 'ask', text: 'Show a dialog', run: () => dialog({ title: 'A dialog over the page', text: 'The page behind goes on playing.', yes: 'Close', done: () => {} }) },
  notice: { icon: 'info', text: 'Show a notice', run: () => notice('sample', 'A notice over the page') },
  nextTab: { icon: 'forward', text: 'Next tab', key: { key: 'Tab', mod: true }, run: () => turnTab(1) },
  lastTab: { icon: 'back', text: 'Previous tab', key: { key: 'Tab', mod: true, shift: true }, run: () => turnTab(-1) },
}

const item = (name: string): Item => {
  const { icon: mark, text, key, run, stays } = COMMANDS[name]!
  return { icon: mark, text, hint: key && hintOf(key), run, stays }
}

function withTab(run: (tab: Tab) => void) {
  const tab = activeTab(state)
  if (tab) run(tab)
}

function turnTab(by: number) {
  const own = tabsOf(state, state.active)
  const at = own.findIndex((tab) => tab.id === state.shown[state.active])
  const to = own.at((at + by) % own.length)
  if (to) change({ do: 'show', id: to.id })
}

function press({ key, mod, shift, alt }: Key): boolean {
  if (key === 'Escape' && !isOpen()) {
    if (finding) return endFind(true), true
    if (state.overview) return change({ do: 'overview', open: false }), true
    if (state.full === 'window') return change({ do: 'full', full: 'no' }), true
    return false
  }
  const found = Object.values(COMMANDS).find(
    (one) => one.key && one.key.key.toLowerCase() === (key === '=' ? '+' : key.toLowerCase()) && !!one.key.mod === !!mod && (!!one.key.shift === !!shift || key === '+') && !alt,
  )
  if (!found) return false
  closeLayer()
  found.run()
  return true
}

function showPalette() {
  const tabs = state.tabs.map((tab) => ({ icon: markOf(tab), text: tab.title, hint: 'Tab', run: () => change({ do: 'show', id: tab.id }) }))
  const pages = [...SAMPLES, ...SITES].map((one) => ({ icon: one.icon, text: one.name, run: () => openPlace(one) }))
  palette([...tabs, ...pages, ...Object.keys(COMMANDS).filter((name) => name !== 'palette').map(item)], 'Find a page or a command')
}

function turnTheme() {
  const root = document.documentElement
  root.dataset.theme = getComputedStyle(root).colorScheme === 'dark' ? 'light' : 'dark'
  localStorage.setItem('lab-theme', root.dataset.theme)
}

async function tabMenu(tab: Tab, at: HTMLElement | { x: number; y: number }) {
  const page = tab.kind === 'page'
  const windows = page ? await host.windows() : []
  menu(
    [
      { ...item('other'), run: () => change({ do: 'move', id: tab.id, pane: other(tab.pane) }) },
      { ...item('toWindow'), off: !page, run: () => void toWindow(tab.id, null) },
      ...windows.map((one) => ({ icon: 'window' as const, text: `Move to ${one.title}`, run: () => void toWindow(tab.id, one.id) })),
      { ...item('close'), run: () => close(tab.id) },
    ],
    at,
  )
}

function placeMenu(one: Place, at: { x: number; y: number }) {
  menu(
    [
      { icon: one.icon, text: 'Open', run: () => openPlace(one) },
      { icon: 'split', text: 'Open on the other side', run: () => openPlace(one, { pane: other(state.active) }) },
      { icon: 'shield', text: 'Open in a private tab', run: () => openPlace(one, { profile: PRIVATE }) },
      { icon: 'person', text: 'Open in the second profile', run: () => openPlace(one, { profile: SECOND }) },
    ],
    at,
  )
}

function moreMenu(tab: Tab, at: HTMLElement) {
  menu(
    [
      ...['find', 'zoomIn', 'zoomOut', 'zoomOff', 'other', 'toWindow', 'full'].map((name) => ({ ...item(name), off: tab.kind !== 'page' && name !== 'other' })),
      { icon: 'code', text: 'Inspect', off: tab.kind !== 'page', run: () => act(tab.id, { do: 'inspect' }) },
    ],
    at,
  )
}

function pageMenu(id: PageId, said: Extract<HostEvent, { on: 'menu' }>['menu']) {
  const slot = slotOf(id).getBoundingClientRect()
  const tab = tabOf(state, id)
  if (!tab) return
  const { link, image, selection, editable } = said
  const copyText = (text: string) => void navigator.clipboard.writeText(text)
  const items: (Item | false | undefined | '')[] = [
    link && { icon: 'plus', text: 'Open link in a new tab', run: () => open(link, { profile: tab.profile, after: id, behind: true }) },
    link && { icon: 'split', text: 'Open link on the other side', run: () => open(link, { profile: tab.profile, pane: other(tab.pane) }) },
    link && { icon: 'link', text: 'Copy link', run: () => copyText(link) },
    image && { icon: 'download', text: 'Save picture', run: () => act(id, { do: 'save', url: image }) },
    editable && { icon: 'cut', text: 'Cut', off: !selection, run: () => act(id, { do: 'cut' }) },
    (selection || editable) && { icon: 'copy', text: 'Copy', off: !selection, run: () => act(id, { do: 'copy' }) },
    editable && { icon: 'paste', text: 'Paste', run: () => act(id, { do: 'paste' }) },
    editable && { icon: 'select', text: 'Select all', run: () => act(id, { do: 'selectAll' }) },
    { icon: 'back', text: 'Back', off: !tab.back, run: () => act(id, { do: 'back' }) },
    { icon: 'forward', text: 'Forward', off: !tab.forward, run: () => act(id, { do: 'forward' }) },
    { icon: 'reload', text: 'Reload', run: () => act(id, { do: 'reload' }) },
    { icon: 'code', text: 'Inspect', run: () => act(id, { do: 'inspect' }) },
  ]
  menu(items.filter((one): one is Item => !!one), { x: slot.x + said.x, y: slot.y + said.y })
}

const WANTS: [RegExp, string][] = [
  [/video.*audio|audio.*video/, 'your camera and microphone'],
  [/video/, 'your camera'],
  [/audio/, 'your microphone'],
  [/media/, 'your camera or microphone'],
  [/location/, 'your location'],
  [/notification/, 'to show notifications'],
  [/clipboard/, 'your clipboard'],
  [/storage/, 'to keep its data on this computer'],
  [/midi/, 'your music devices'],
  [/display|capture/, 'to see your screen'],
]
const wantsOf = (wants: string) => WANTS.find(([one]) => one.test(wants))?.[1] ?? 'more than a page may do by itself'
const asks: Extract<HostEvent, { on: 'ask' }>[] = []
function nextAsk() {
  const [one] = asks
  if (!one) return
  const { what } = one
  const from = tabOf(state, one.id)?.title ?? 'A page'
  dialog({
    title: what.kind === 'permission' ? `${what.origin.replace(/^https?:\/\/|\/$/g, '')} asks for ${wantsOf(what.wants)}` : what.kind === 'leave' ? 'Leave this page?' : from,
    text: what.kind === 'permission' ? undefined : what.text || (what.kind === 'leave' ? 'What you entered may be lost.' : undefined),
    value: what.kind === 'prompt' ? what.value : undefined,
    yes: { alert: 'OK', confirm: 'OK', prompt: 'OK', leave: 'Leave', permission: 'Allow' }[what.kind],
    no: { alert: undefined, confirm: 'Cancel', prompt: 'Cancel', leave: 'Stay', permission: 'Block' }[what.kind],
    done: (yes, value) => {
      asks.shift()
      host.answer(one.ask, yes, value)
      nextAsk()
    },
  })
}

function hear(event: HostEvent) {
  change(event)
  switch (event.on) {
    case 'depart':
      if (!info.first) setTimeout(() => state.tabs.length || window.close(), EMPTY_LASTS)
      return
    case 'arrive':
      host.mount(event.page.id, slotOf(event.page.id))
      host.act(event.page.id, { do: 'focus' })
      return
    case 'focus':
      pageHeld = event.id
      return
    case 'key':
      press(event.key)
      return
    case 'open':
      return void open(event.url, { profile: tabOf(state, event.id)?.profile, after: event.id })
    case 'menu':
      return pageMenu(event.id, event.menu)
    case 'ask':
      asks.push(event)
      if (asks.length === 1) nextAsk()
      return
    case 'found':
      if (finding?.id === event.id) say(findCount, event.of ? `${event.at} of ${event.of}` : finding.text ? 'None' : '')
      return
    case 'download': {
      const { key, name, received, total, state: going } = event.download
      const text = { going: name, done: `${name} is downloaded`, failed: `${name} could not be downloaded` }[going]
      notice(key, text, { name: 'download', stays: going === 'going', part: going === 'going' && total ? received / total : undefined })
    }
  }
}

const markOf = (tab: Tab): IconName => (tab.kind === 'note' ? 'note' : tab.profile === PRIVATE ? 'shield' : tab.profile === SECOND ? 'person' : 'globe')

function tabMark(holder: HTMLElement, tab: Tab) {
  const wanted = tab.loading ? 'loading' : tab.icon || markOf(tab)
  if (holder.dataset.mark === wanted) return
  holder.dataset.mark = wanted
  if (tab.loading) holder.replaceChildren(h('i', { class: 'spinner' }))
  else if (tab.icon) {
    const picture = h('img', { src: tab.icon, alt: '', draggable: false })
    picture.addEventListener('error', () => holder.dataset.mark === wanted && holder.replaceChildren(icon(markOf(tab))))
    holder.replaceChildren(picture)
  } else holder.replaceChildren(icon(markOf(tab)))
}

function makeStrip(pane: PaneIndex) {
  const row = h('div', { class: 'tabs', role: 'tablist' })
  const add = iconButton('plus', 'New tab', () => {
    change({ do: 'show', id: seen().shown[pane]! })
    addNew()
  })
  const before = pane === 0 ? iconButton('panel', 'Side bar', turnSide, { class: 'icon-button toggle' }) : null
  const all = iconButton('grid', 'All tabs', () => change({ do: 'overview', open: true }))
  const element = h('div', { class: 'strip', 'data-pane': pane }, before, row, add, h('span', { class: 'gap' }), all)
  chrome.append(element)
  const draw = keyed<Tab, HTMLElement>(
    row,
    (tab) => {
      const made = h(
        'div',
        {
          class: 'tab',
          role: 'tab',
          tabindex: 0,
          draggable: true,
          'data-id': tab.id,
          onpointerdown: (event: PointerEvent) => event.button === 0 && !(event.target as Element).closest('.cross') && change({ do: 'show', id: tab.id }),
          onauxclick: (event: MouseEvent) => event.button === 1 && close(tab.id),
          onkeydown: (event: KeyboardEvent) => ['Enter', ' '].includes(event.key) && event.target === event.currentTarget && change({ do: 'show', id: tab.id }),
          oncontextmenu: (event: MouseEvent) => {
            event.preventDefault()
            const now = tabOf(state, tab.id)
            if (now) void tabMenu(now, { x: event.clientX, y: event.clientY })
          },
          ondragstart: (event: DragEvent) => carry(event, tab.id),
          ondragend: (event: DragEvent) => carriedAway(event, tab.id),
        },
        h('span', { class: 'mark' }),
        h('span', { class: 'cut name' }),
        h('button', { type: 'button', class: 'icon-button cross', 'aria-label': 'Close tab', onclick: () => close(tab.id) }, icon('cross')),
      )
      return made
    },
    (made, tab) => {
      tabMark(made.querySelector('.mark')!, tab)
      say(made.querySelector('.name')!, tab.title)
      set(made, 'data-tip', tab.title)
      set(made, 'aria-selected', String(isShown(seen(), tab)))
      set(made, 'data-active', isShown(seen(), tab) && seen().active === pane)
    },
    true,
  )
  return { element, row, all, draw }
}

const strips = { 0: makeStrip(0), 1: makeStrip(1) }

const splitter = h('div', {
  class: 'splitter',
  role: 'separator',
  'aria-label': 'Width of the two sides',
  tabindex: 0,
  onpointerdown: (event: PointerEvent) => {
    if (event.button !== 0) return
    event.preventDefault()
    splitter.setPointerCapture(event.pointerId)
  },
  onpointermove: (event: PointerEvent) => {
    if (splitter.hasPointerCapture(event.pointerId)) change({ do: 'split', at: splitAt(state, sideAt * state.sideWidth, innerWidth, event.clientX) })
  },
  onkeydown: (event: KeyboardEvent) => {
    const by = { ArrowLeft: -0.02, ArrowRight: 0.02 }[event.key]
    if (by) change({ do: 'split', at: state.split + by })
  },
  ondblclick: () => change({ do: 'split', at: 0.5 }),
})
chrome.append(splitter)

const sheets = new Map<PageId, HTMLElement>()
const slotOf = (id: PageId) => sheets.get(id)!.querySelector<HTMLElement>('.slot')!
const address = (id: PageId) => sheets.get(id)?.querySelector<HTMLInputElement>('.address')

const NOTE = `<h1>Five things to try</h1>
<ol>
<li>Turn the sound of the video on. Does it play smoothly?</li>
<li>Open Moving pictures on the left, then the GIFs in a chat of WhatsApp Web.</li>
<li>While the video plays, open the menu with the three dots above it. It should lie over the page, and the video should go on.</li>
<li>Drag the tab of the video out of the window. The page says how long it has been open, and that should not start again.</li>
<li>Drag the line between the two sides, then the edge of the window. The page should stay in its frame.</li>
</ol>
<h2>If you have more time</h2>
<ul>
<li>Show all tabs with the button at the top right.</li>
<li>Close the side bar, then touch the left edge of the window.</li>
<li>Drag words, a picture or a file from Drag and drop into this note, and words from here into the page.</li>
<li>Press ${MAC ? '⌘K' : 'Ctrl+K'} after a click into the page.</li>
</ul>`

function makeSheet(tab: Tab) {
  const now = () => tabOf(state, tab.id) ?? tab
  const go_ = (text: string) => go(tab.id, text)
  const field = h('input', {
    class: 'address',
    'aria-label': 'Address',
    placeholder: 'Address or search',
    spellcheck: false,
    autocomplete: 'off',
    onkeydown: (event: KeyboardEvent) => {
      if (event.key === 'Enter') go_(field.value)
      if (event.key === 'Escape') {
        field.value = now().url
        act(tab.id, { do: 'focus' })
      }
    },
    onfocus: () => {
      change({ do: 'show', id: tab.id })
      field.select()
    },
    onblur: () => (field.value = now().url),
  })
  const more = iconButton('more', 'More', () => moreMenu(now(), more))
  const bar = h(
    'div',
    { class: 'bar' },
    iconButton('back', 'Back', () => act(tab.id, { do: 'back' }), { 'data-does': 'back' }),
    iconButton('forward', 'Forward', () => act(tab.id, { do: 'forward' }), { 'data-does': 'forward' }),
    iconButton('reload', 'Reload', () => act(tab.id, { do: now().loading ? 'stop' : 'reload' }), { 'data-does': 'reload' }),
    field,
    more,
  )
  const body =
    tab.kind === 'note'
      ? h('div', { class: 'note', contenteditable: true, spellcheck: false, role: 'textbox', 'aria-label': 'Note', onfocus: () => change({ do: 'show', id: tab.id }) })
      : h('div', { class: 'body' }, h('div', { class: 'slot' }), h('div', { class: 'empty' }))
  if (tab.kind === 'note') body.innerHTML = NOTE
  const sheet = h('article', { class: 'sheet', 'data-kind': tab.kind, 'data-id': tab.id }, tab.kind === 'note' ? null : bar, body)
  sheet.addEventListener('click', () => state.overview && change({ do: 'show', id: tab.id }))
  return sheet
}

const drawSheets = keyed<Tab, HTMLElement>(
  stage,
  (tab) => {
    const made = makeSheet(tab)
    sheets.set(tab.id, made)
    return made
  },
  (sheet, tab) => {
    const at = shape.sheets.get(tab.id)!
    place(sheet, at, at.scale)
    set(sheet, 'data-hidden', !at.visible)
    set(sheet, 'data-kind', tab.kind)
    set(sheet, 'data-failed', !!tab.failed)
    set(sheet, 'data-front', isShown(seen(), tab))
    sheet.inert = state.overview
    if (tab.kind === 'note') return
    slotOf(tab.id).inert = state.overview || carried !== null || document.body.classList.contains('dragging')
    const field = address(tab.id)!
    if (document.activeElement !== field && field.value !== tab.url) field.value = tab.url
    sheet.querySelector<HTMLButtonElement>('[data-does=back]')!.disabled = !tab.back
    sheet.querySelector<HTMLButtonElement>('[data-does=forward]')!.disabled = !tab.forward
    sheet.querySelector<HTMLButtonElement>('[data-does=reload]')!.disabled = tab.kind !== 'page'
    say(sheet.querySelector('.empty')!, tab.failed || (tab.kind === 'new' ? 'Type an address above, or choose a page on the left.' : ''))
  },
  false,
)

const drawLabels = keyed<Tab, HTMLElement>(
  chrome,
  (tab) =>
    h('button', { type: 'button', class: 'label', onclick: () => change({ do: 'show', id: tab.id }) }, h('span', { class: 'mark' }), h('span', { class: 'cut name' })),
  (label, tab) => {
    const at = shape.sheets.get(tab.id)!
    place(label, { x: at.x, y: at.y + at.height * at.scale + 4, width: at.width * at.scale, height: 28 })
    tabMark(label.querySelector('.mark')!, tab)
    say(label.querySelector('.name')!, tab.title)
    set(label, 'data-tip', tab.title)
  },
  false,
)

const noTabs = h('p', { class: 'no-tabs', hidden: true }, 'No tab is open. Choose a page on the left, or press the plus.')
chrome.append(noTabs)

const overviewGround = h('button', { type: 'button', class: 'overview-ground', 'aria-label': 'Close all tabs view', tabindex: -1, onclick: () => change({ do: 'overview', open: false }) })
stage.before(overviewGround)

function placeRow(one: Place) {
  return h(
    'button',
    {
      type: 'button',
      class: 'row',
      onclick: () => openPlace(one),
      oncontextmenu: (event: MouseEvent) => {
        event.preventDefault()
        placeMenu(one, { x: event.clientX, y: event.clientY })
      },
    },
    icon(one.icon),
    h('span', { class: 'cut' }, one.name),
  )
}

const sideToggle = iconButton('panel', 'Side bar', turnSide)
const side = h(
  'aside',
  { class: 'side', 'data-layer': true, 'aria-label': 'Side bar' },
  h('header', {}, sideToggle, iconButton('sun', 'Light or dark', turnTheme)),
  h('button', { type: 'button', class: 'row search', onclick: showPalette }, icon('search'), h('span', { class: 'cut' }, 'Find'), h('span', { class: 'hint' }, hintOf({ key: 'k', mod: true }))),
  h(
    'nav',
    {},
    h('h2', {}, 'Test pages'),
    ...SAMPLES.map(placeRow),
    h('h2', {}, 'Websites'),
    ...SITES.map(placeRow),
    h('h2', {}, 'Beside them'),
    h('button', { type: 'button', class: 'row', onclick: () => change({ do: 'add', tab: { id: newId(), kind: 'note', title: 'Note' } }) }, icon('note'), h('span', { class: 'cut' }, 'Note')),
  ),
  h('div', {
    class: 'side-edge',
    onpointerdown: (event: PointerEvent) => (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId),
    onpointermove: (event: PointerEvent) =>
      (event.currentTarget as HTMLElement).hasPointerCapture(event.pointerId) && change({ do: 'sideWidth', width: event.clientX }),
  }),
)
side.addEventListener('pointerleave', () => side.classList.remove('peek'))
layers.prepend(side)
const edge = h('div', { class: 'peek-edge', onpointerenter: () => side.hasAttribute('data-out') && state.full === 'no' && side.classList.add('peek') })
chrome.append(edge)

const findField = h('input', { class: 'find-text', 'aria-label': 'Find in page', placeholder: 'Find in page', spellcheck: false })
const findCount = h('span', { class: 'hint' })
const findBar = h(
  'div',
  { class: 'find-bar', 'data-layer': true, hidden: true },
  findField,
  findCount,
  iconButton('up', 'Previous', () => findNext(true)),
  iconButton('down', 'Next', () => findNext()),
  iconButton('cross', 'Close', () => endFind(true)),
)
layers.append(findBar)
findField.addEventListener('input', () => {
  if (!finding) return
  finding.text = findField.value
  if (finding.text) findNext()
  else {
    act(finding.id, { do: 'findEnd' })
    say(findCount, '')
  }
})
findField.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') findNext(event.shiftKey)
})
function find(tab: Tab) {
  if (tab.kind !== 'page') return
  finding = { id: tab.id, text: '' }
  findBar.hidden = false
  findField.value = ''
  say(findCount, '')
  render()
  findField.focus()
}
function findNext(back = false) {
  if (finding?.text) act(finding.id, { do: 'find', text: finding.text, back })
}
function endFind(focus = false) {
  if (!finding) return
  const { id } = finding
  finding = null
  findBar.hidden = true
  act(id, { do: 'findEnd' })
  if (focus) act(id, { do: 'focus' })
}

const dropHint = h('div', { class: 'drop-hint', 'data-layer': true, hidden: true })
layers.append(dropHint)

function carry(event: DragEvent, id: PageId) {
  event.dataTransfer!.setData(TAB, JSON.stringify({ id, from: info.window }))
  event.dataTransfer!.effectAllowed = 'move'
  carried = id
  requestAnimationFrame(() => dragging(true))
  drags.postMessage(true)
}
function dragging(on: boolean) {
  document.body.classList.toggle('dragging', on)
  if (!on) dropHint.hidden = true
  render()
}
drags.addEventListener('message', (event) => dragging(event.data as boolean))
function carriedAway(event: DragEvent, id: PageId) {
  const outside = event.clientX < 0 || event.clientY < 0 || event.clientX > innerWidth || event.clientY > innerHeight
  carried = null
  drags.postMessage(false)
  dragging(false)
  if (event.dataTransfer?.dropEffect === 'none' && outside) void toWindow(id, null)
}
function dropPlace(event: DragEvent): { pane: PaneIndex; before: PageId | null; rect: DOMRect | null } {
  const at = event.target as Element
  const strip = at.closest<HTMLElement>('.strip')
  if (strip) {
    const pane = Number(strip.dataset.pane) as PaneIndex
    const after = [...strip.querySelectorAll<HTMLElement>('.tab')].find((tab) => {
      const rect = tab.getBoundingClientRect()
      return event.clientX < rect.left + rect.width / 2
    })
    return { pane, before: after?.dataset.id ?? null, rect: null }
  }
  if (innerWidth < NARROW) return { pane: state.active, before: null, rect: null }
  const split = isSplit(state)
  const left = shape.strips[0] ?? { x: 0, width: innerWidth }
  const middle = split ? left.x + left.width : left.x + left.width / 2
  const pane: PaneIndex = event.clientX < middle ? 0 : 1
  const y = shape.strips[0]?.height ?? 0
  const height = innerHeight - y - 6
  const own = split ? shape.strips[pane]! : { x: pane === 0 ? left.x : middle, width: left.width / 2 }
  return { pane, before: null, rect: new DOMRect(own.x, y, own.width, height) }
}
addEventListener('dragover', (event) => {
  if (!event.dataTransfer?.types.includes(TAB) || side.contains(event.target as Node)) return void (dropHint.hidden = true)
  event.preventDefault()
  event.dataTransfer.dropEffect = 'move'
  const { rect } = dropPlace(event)
  dropHint.hidden = !rect
  if (rect) place(dropHint, rect)
})
addEventListener('drop', (event) => {
  const said = event.dataTransfer?.getData(TAB)
  if (!said) return
  event.preventDefault()
  dropHint.hidden = true
  const { id, from } = JSON.parse(said) as { id: PageId; from: string }
  const { pane, before } = dropPlace(event)
  if (from === info.window) return change({ do: 'move', id, pane, before })
  void host.toWindow(id, info.window).then((yes) => {
    if (yes) return
    notice('window', 'This way cannot move a page to another window')
  })
})
document.addEventListener('dragleave', (event) => {
  if (!event.relatedTarget) dropHint.hidden = true
})

let shape = layout(state, 0, innerWidth, innerHeight)
function render() {
  const sideRoom = state.full === 'no' && innerWidth >= NARROW ? Math.round(sideAt * state.sideWidth) : 0
  const view = seen()
  shape = layout(view, sideRoom, innerWidth, innerHeight)
  side.style.width = `${state.sideWidth}px`
  side.style.setProperty('--out', `${sideRoom - state.sideWidth}px`)
  set(side, 'data-out', sideRoom === 0)
  set(document.body, 'data-overview', state.overview)
  set(document.body, 'data-full', state.full)
  for (const pane of [0, 1] as const) {
    const { element, draw, all } = strips[pane]
    const rect = shape.strips[pane]
    element.hidden = !rect
    if (rect) place(element, rect)
    all.hidden = pane === 0 && isSplit(view)
    all.disabled = state.tabs.length === 0
    draw(tabsOf(view, pane))
  }
  set(strips[0].element, 'data-side', sideRoom > 0)
  splitter.hidden = !shape.splitter
  if (shape.splitter) place(splitter, shape.splitter)
  drawSheets(view.tabs)
  drawLabels(state.overview ? state.tabs : [])
  overviewGround.hidden = !state.overview
  noTabs.hidden = state.tabs.length > 0
  place(noTabs, { x: sideRoom, y: STRIP, width: innerWidth - sideRoom, height: innerHeight - STRIP })
  if (finding) {
    const rect = slotOf(finding.id).getBoundingClientRect()
    findBar.style.right = `${innerWidth - rect.right + 12}px`
    findBar.style.top = `${rect.top + 8}px`
  }
  document.title = activeTab(state)?.title ?? 'Web Lab'
}

useFocus(() => {
  const page = pageHeld
  const from = document.activeElement as HTMLElement | null
  return () => {
    if (page && tabOf(state, page)) host.act(page, { do: 'focus' })
    else if (from?.isConnected && from !== document.body) from.focus({ preventScroll: true })
  }
})
addEventListener('focusin', (event) => {
  if (!(event.target as Element).closest('.slot')) pageHeld = null
})
addEventListener('keydown', (event) => {
  const mod = MAC ? event.metaKey : event.ctrlKey
  if (event.isComposing || !press({ key: event.key, mod: mod || (event.key === 'Tab' && event.ctrlKey), shift: event.shiftKey, alt: event.altKey })) return
  event.preventDefault()
})
addEventListener('resize', () => {
  closeLayer()
  render()
})
document.addEventListener('fullscreenchange', () => !document.fullscreenElement && state.full === 'window' && change({ do: 'full', full: 'no' }))

const theme = localStorage.getItem('lab-theme')
if (theme) document.documentElement.dataset.theme = theme

const waiting: HostEvent[] = []
let started = false
info = await host.start((event) => (started ? hear(event) : waiting.push(event)))
started = true
host.claim(Object.values(COMMANDS).flatMap((one) => (one.key ? [one.key, ...(one.key.key === '+' ? [{ ...one.key, key: '=' }] : [])] : [])))
sideToggle.after(...board(host, info))
render()
waiting.forEach(hear)
if (info.check) {
  void check(info, {
    state: () => state,
    change,
    open,
    slotOf,
    command: (name) => COMMANDS[name]!.run(),
    closeLayer,
    tip: showTip,
    peek: (out) => side.classList.toggle('peek', out),
    host,
  })
} else if (info.first) {
  openPlace(SAMPLES[0]!)
  const page = state.tabs[0]!.id
  change({ do: 'add', tab: { id: newId(), kind: 'note', title: 'Five things to try' }, pane: 1 })
  change({ do: 'show', id: page })
}
