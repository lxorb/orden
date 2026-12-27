import { isTabKind, type TabKind, type TabKindTraits, type TabPanel } from '@orden/contracts'

export { isTabKind, type TabKind, type TabKindTraits, type TabPanel }
const PLAIN = {
  words: false,
  extension: null,
  statusBar: true,
  liveMark: false,
  editor: false,
  takesDrops: false,
  takesKeys: false,
  ownBar: false,
  fileDocument: true,
  plane: false,
  exports: 'none',
  selection: null,
  outsideTitle: false,
  preview: 'drawn',
  panels: [],
  asksToMove: false,
  single: false,
  turns: null,
} as const
const PAGED = ['outline', 'links'] as const
const APART = { statusBar: false, fileDocument: false } as const
export const TAB_KINDS = {
  note: {
    ...PLAIN,
    words: true,
    extension: '.md',
    mark: 'note',
    editor: true,
    takesKeys: true,
    exports: 'note',
    selection: 'words',
    preview: 'reading',
    panels: PAGED,
    asksToMove: true,
  },
  graph: { ...PLAIN, statusBar: false, mark: 'graph' },
  pdf: { ...PLAIN, takesKeys: true, mark: 'pdf', exports: 'file', selection: 'page', panels: PAGED },
  canvas: {
    ...PLAIN,
    words: true,
    extension: '.canvas',
    statusBar: false,
    mark: 'canvas',
    takesDrops: true,
    takesKeys: true,
    ownBar: true,
    plane: true,
    exports: 'canvas',
    selection: 'drawing',
    preview: 'picture',
    panels: ['links'],
    asksToMove: true,
  },
  pages: {
    ...PLAIN,
    words: true,
    extension: '.pages',
    mark: 'pages',
    takesKeys: true,
    ownBar: true,
    plane: true,
    exports: 'pages',
    selection: 'drawing',
    preview: 'picture',
    panels: PAGED,
    asksToMove: true,
  },
  web: { ...PLAIN, takesKeys: true, extension: '.url', mark: 'web', outsideTitle: true, preview: 'photograph' },
  terminal: {
    ...PLAIN,
    mark: 'terminal',
    liveMark: true,
    takesDrops: true,
    takesKeys: true,
    selection: 'terminal',
    outsideTitle: true,
    preview: 'scrollback',
    turns: 'explorer',
  },
  view: { ...PLAIN, mark: 'base', fileDocument: false },
  chat: { ...PLAIN, mark: 'ask', takesDrops: true, asksToMove: true },
  channel: { ...PLAIN, mark: 'chat', takesDrops: true, fileDocument: false },
  explorer: { ...PLAIN, ...APART, takesKeys: true, mark: 'folder', turns: 'terminal' },
  pass: { ...PLAIN, ...APART, mark: 'key', preview: 'mark', single: true },
  time: { ...PLAIN, ...APART, mark: 'time', single: true },
  settings: { ...PLAIN, ...APART, mark: 'settings', single: true },
  import: { ...PLAIN, ...APART, mark: 'import' },
  waiting: { ...PLAIN, statusBar: false, mark: 'note', preview: 'mark' },
} as const satisfies Record<TabKind, TabKindTraits>
export const HEADED_KINDS: ReadonlySet<string> = new Set<TabKind>(['note', 'pages', 'canvas', 'view'])
const KINDS = Object.keys(TAB_KINDS) as readonly TabKind[]
export function kindsWhere(trait: (traits: TabKindTraits) => boolean): TabKind[] {
  return KINDS.filter((kind) => trait(TAB_KINDS[kind]))
}
export { builtinName, isTodos, readViewSpec, type ViewSpec } from './view-spec'
