import type { Command } from '../../commands/src/api'
import type { Visit } from '@orden/scan/visits'
import type { OpenTab, Row, World } from './kinds'
import type { Bookmark, PaletteSetting, Entry } from '@orden/contracts'

export const ROOT = '/Space'
export const file = (path: string): Entry => ({
  name: path.slice(path.lastIndexOf('/') + 1),
  path: `${ROOT}/${path}`,
  is_dir: false,
  modified: 0,
  created: 0,
  children: [],
})
export const command = (id: string, label: string, more: Partial<Command> = {}): Command => ({
  id,
  touches: 'nothing',
  agents: 'view',
  label,
  run: () => undefined,
  ...more,
})
export const tab = (id: string, shown: string, more: Partial<OpenTab> = {}): OpenTab => ({
  id,
  kind: 'note',
  path: null,
  shown,
  url: null,
  space: null,
  ...more,
})
export const visit = (url: string, title: string, more: Partial<Visit> = {}): Visit => ({
  url,
  title,
  visits: 1,
  typed: 0,
  last: NOW - 60_000,
  ...more,
})
export const setting = (label: string, where: string, more: Partial<PaletteSetting> = {}): PaletteSetting => ({
  section: 'editor',
  label,
  where,
  names: [],
  words: [],
  row: true,
  icon: '',
  switched: () => null,
  value: () => null,
  press: null,
  ...more,
})
export const NOW = Date.UTC(2026, 8, 30, 12)
export function world(more: Partial<World> = {}): World {
  return {
    root: ROOT,
    files: [],
    tabs: [],
    active: null,
    focused: null,
    recent: [],
    bookmarks: [] as Bookmark[],
    commands: [],
    pages: [],
    settings: [],
    hosts: [],
    worth: () => 0,
    now: NOW,
    addressOf: () => null,
    elsewhere: [],
    ...more,
  }
}
const SAID: Record<Row['kind'], string> = {
  note: '',
  tab: 'tab ',
  command: '> ',
  bookmark: 'bookmark ',
  page: 'page ',
  setting: 'setting ',
  place: '# ',
  make: 'new ',
  address: 'go ',
  host: 'host ',
  group: 'hosts ',
  connect: 'ssh ',
}
export const named = (row: Row): string =>
  SAID[row.kind] + (row.kind === 'note' ? row.path.replace(/^.*\/|\.md$/g, '') : row.label)
