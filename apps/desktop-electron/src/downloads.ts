import { lstatSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, join } from 'node:path'

const LONGEST_NAME = 200
const LONGEST_EXTENSION = 16
const RESERVED = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])$/i
const COMPRESSED = ['.gz', '.bz2', '.xz', '.z', '.zst']
const FORBIDDEN = new Set(['<', '>', ':', '"', '/', '\\', '|', '?', '*'])
const BLANK = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u
export type State = 'going' | 'done' | 'failed' | 'cancelled'
export interface Download {
  id: number
  tab: string
  url: string
  name: string
  state: State
  received: number
  total: number | null
  path: string
}
export function splitExtension(name: string): [string, string] {
  const dot = name.lastIndexOf('.')
  if (dot <= 0) return [name, '']
  const [stem, ext] = [name.slice(0, dot), name.slice(dot)]
  if (COMPRESSED.includes(ext.toLowerCase())) {
    const inner = stem.lastIndexOf('.')
    if (inner > 0 && stem.slice(inner).toLowerCase() === '.tar') return [name.slice(0, inner), name.slice(inner)]
  }
  return [stem, ext]
}
export function cleanName(suggested: string): string {
  const replaced = Array.from(suggested)
    .map((one) => (BLANK.test(one) || FORBIDDEN.has(one) || (one !== ' ' && /\s/.test(one)) ? '_' : one))
    .join('')
    .replace(/ {2,}/g, ' ')
  const trimmed = replaced
    .trim()
    .replace(/^[. ]+/, '')
    .replace(/[. ]+$/, '')
  const name = trimmed || 'download'
  let [stem, ext] = splitExtension(name)
  if (RESERVED.test(stem)) stem = `_${stem}`
  if (ext.length > LONGEST_EXTENSION) [stem, ext] = [stem + ext, '']
  const room = Math.max(LONGEST_NAME - ext.length, 1)
  if (stem.length <= room) return stem + ext
  return stem.slice(0, room).replace(/[. ]+$/, '') + ext
}
export function onDisk(path: string): boolean {
  try {
    lstatSync(path)
    return true
  } catch {
    return false
  }
}
export function freePath(folder: string, name: string, taken: (path: string) => boolean = onDisk): string {
  const first = join(folder, name)
  if (!taken(first)) return first
  const [stem, ext] = splitExtension(name)
  for (let count = 1; ; count++) {
    const one = join(folder, `${stem} (${count})${ext}`)
    if (!taken(one)) return one
  }
}
export function folderOf(env: NodeJS.ProcessEnv, downloads: string): string {
  const named = env.ORDEN_DOWNLOADS_DIR
  return named && isAbsolute(named) ? named : downloads
}
export class Kept {
  readonly #file: string
  readonly #list: Download[]
  #next: number
  constructor(file: string) {
    this.#file = file
    this.#list = Kept.read(file)
    this.#next = this.#list.reduce((most, one) => Math.max(most, one.id), 0) + 1
  }
  static read(file: string): Download[] {
    try {
      const said: unknown = JSON.parse(readFileSync(file, 'utf8'))
      if (!Array.isArray(said)) return []
      return (said as Download[]).filter(
        (one) => typeof one.id === 'number' && one.state !== 'going' && (one.state !== 'done' || onDisk(one.path)),
      )
    } catch {
      return []
    }
  }
  get list(): readonly Download[] {
    return this.#list
  }
  find(id: number): Download | undefined {
    return this.#list.find((one) => one.id === id)
  }
  start(tab: string, url: string, path: string, total: number | null): Download {
    const one: Download = {
      id: this.#next++,
      tab,
      url,
      name: path.split(/[\\/]/).pop() ?? '',
      state: 'going',
      received: 0,
      total,
      path,
    }
    this.#list.push(one)
    return one
  }
  settle(one: Download, state: State): void {
    one.state = state
    if (state === 'cancelled') this.#list.splice(this.#list.indexOf(one), 1)
    this.keep()
  }
  keep(): void {
    try {
      mkdirSync(dirname(this.#file), { recursive: true })
      const writing = `${this.#file}.writing`
      writeFileSync(writing, JSON.stringify(this.#list.filter((one) => one.state !== 'going')))
      renameSync(writing, this.#file)
    } catch {
      return
    }
  }
}
export function said(one: Download): Omit<Download, 'path'> {
  return {
    id: one.id,
    tab: one.tab,
    url: one.url,
    name: one.name,
    state: one.state,
    received: one.received,
    total: one.total,
  }
}
export function partitionOf(store: unknown): string {
  return typeof store === 'string' && store
    ? `persist:web-${store.replace(/[^\w-]/g, '_').slice(0, 80)}`
    : 'persist:web'
}
