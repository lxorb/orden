import type { IconNode } from 'lucide'

export const FILES_MARK =
  'M2.2 3.5h2.3c.5 0 .7.4 1 .9s.5.6 1 .6h4.3a1.2 1.2 0 0 1 1.2 1.2v4.1a1.2 1.2 0 0 1-1.2 1.2H2.2A1.2 1.2 0 0 1 1 10.3V4.7a1.2 1.2 0 0 1 1.2-1.2z'
export const OUTLINE_MARK = 'M2 2.5h9M4 6.5h7M6 10.5h5'
export const SEARCH_MARK = 'M5.5 1.5a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM8.6 8.6l3 3'
export const LINKS_MARK =
  'M5.6 7.4 7.4 5.6M6.9 4.3l1.2-1.2a2.6 2.6 0 0 1 3.7 3.7l-1.2 1.2M8.4 9.9l-1.2 1.2a2.6 2.6 0 0 1-3.7-3.7l1.2-1.2'
export const GRAPH_MARK =
  'M1.4 3.4a1.8 1.8 0 1 0 3.6 0 1.8 1.8 0 1 0-3.6 0M8 3.4a1.8 1.8 0 1 0 3.6 0 1.8 1.8 0 1 0-3.6 0M4.7 9.9a1.8 1.8 0 1 0 3.6 0 1.8 1.8 0 1 0-3.6 0M5 3.4h3M5.7 8.3 4 5M7.3 8.3 9 5'
export const ORDER_MARK = 'M2 3.5h5M2 6.5h4M2 9.5h3M10 2.6v7.8M8.5 8.9 10 10.4l1.5-1.5'
export const ASK_MARK =
  'M6.5 2c.4 2.6 1.9 4.1 4.5 4.5-2.6.4-4.1 1.9-4.5 4.5-.4-2.6-1.9-4.1-4.5-4.5 2.6-.4 4.1-1.9 4.5-4.5z'
export const CHATS_MARK = 'M11.2 8.4a1 1 0 0 1-1 1H4.1l-2.3 2V2.8a1 1 0 0 1 1-1h7.4a1 1 0 0 1 1 1z'
export const TIME_MARK = 'M6.5 1.8a4.7 4.7 0 1 0 0 9.4 4.7 4.7 0 1 0 0-9.4zM6.5 4v2.6l1.8 1.2'
export const TASKS_MARK =
  'M3 1.8h7a1.2 1.2 0 0 1 1.2 1.2v7a1.2 1.2 0 0 1-1.2 1.2H3A1.2 1.2 0 0 1 1.8 10V3A1.2 1.2 0 0 1 3 1.8zM4.2 6.6l1.7 1.7 3-3.4'
export const SCRATCHPAD_MARK =
  'M3.2 2.6h6.6a1.2 1.2 0 0 1 1.2 1.2v7a1.2 1.2 0 0 1-1.2 1.2H3.2A1.2 1.2 0 0 1 2 10.8v-7a1.2 1.2 0 0 1 1.2-1.2zM4.8 1.2v2.6M8.2 1.2v2.6M4.6 6.6h3.8M4.6 9h2.4'
export const ARCHIVE_MARK =
  'M2.3 2.2h8.4a.8.8 0 0 1 .8.8v.8a.8.8 0 0 1-.8.8H2.3a.8.8 0 0 1-.8-.8V3a.8.8 0 0 1 .8-.8zM2.4 4.6v5a1.2 1.2 0 0 0 1.2 1.2h5.8a1.2 1.2 0 0 0 1.2-1.2v-5M5.3 7h2.4'
export const UNARCHIVE_MARK =
  'M2.4 6.2v3.4a1.2 1.2 0 0 0 1.2 1.2h5.8a1.2 1.2 0 0 0 1.2-1.2V6.2M6.5 8.6V1.8M4.3 4 6.5 1.8 8.7 4'
export const LOCK_MARK: IconNode = [
  ['rect', { width: '18', height: '11', x: '3', y: '11', rx: '2', ry: '2' }],
  ['path', { d: 'M7 11V7a5 5 0 0 1 10 0v4' }],
]
export const TRASH_X: IconNode = [
  ['path', { d: 'm10 12 4 4' }],
  ['path', { d: 'm14 12-4 4' }],
  ['path', { d: 'M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6' }],
  ['path', { d: 'M3 6h18' }],
  ['path', { d: 'M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2' }],
]
export const panelIcon = (d: string): IconNode => [
  ['path', { d, transform: `scale(${24 / 13})`, 'stroke-width': (1.6 * 13) / 24 }],
]
