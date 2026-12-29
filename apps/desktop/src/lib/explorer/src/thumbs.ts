import { quietly } from '../../platform/src/api'
import { SvelteMap } from 'svelte/reactivity'
import { type Peek, peekAt } from './commands'
import { Few } from './few'
import { mediaBlob } from './preview'

export const THUMB_MOST = 8 * 1024 * 1024
const SIDE = 224
const KEPT = 400
const WHOLE_MOST = 256 * 1024
export interface Wanted {
  path: string
  name: string
  stamp?: string
}
type Read = (path: string, most: number) => Promise<Peek>
type Shrink = (name: string, read: Peek) => Promise<string | null>
async function shrunk(name: string, read: Peek): Promise<string | null> {
  const blob = await mediaBlob(name, read)
  if (!blob) return null
  try {
    const picture = await createImageBitmap(blob)
    const by = Math.min(1, SIDE / Math.max(picture.width, picture.height, 1))
    const side = (long: number) => Math.max(1, Math.round(long * by))
    const canvas = new OffscreenCanvas(side(picture.width), side(picture.height))
    canvas.getContext('2d')?.drawImage(picture, 0, 0, canvas.width, canvas.height)
    picture.close()
    return URL.createObjectURL(await canvas.convertToBlob({ type: 'image/webp', quality: 0.8 }))
  } catch (error: unknown) {
    quietly(error)
    return blob.size <= WHOLE_MOST ? URL.createObjectURL(blob) : null
  }
}
export class Thumbs {
  readonly shown = new SvelteMap<string, string>()
  #folder: string | null = null
  #asked = new Map<string, string>()
  #wanted = new Set<string>()
  readonly #few: Few<Wanted>
  constructor(read: Read = peekAt, shrink: Shrink = shrunk) {
    this.#few = new Few(async ({ path, name, stamp = '' }) => {
      const folder = this.#folder
      const still = () => folder === this.#folder && this.#asked.get(path) === stamp
      if (!still()) return
      const url = await read(path, THUMB_MOST)
        .then((found) => shrink(name, found))
        .catch(quietly)
      if (!url) return
      if (!still()) {
        URL.revokeObjectURL(url)
        return
      }
      this.#drop(path)
      this.shown.set(path, url)
      this.#trim()
    })
  }
  want(folder: string | null, wanted: Wanted[]): void {
    if (folder !== this.#folder) {
      this.clear()
      this.#folder = folder
    }
    this.#wanted = new Set(wanted.map((one) => one.path))
    this.#few.waiting = this.#few.waiting.filter((one) => {
      const kept = this.#wanted.has(one.path)
      if (!kept) this.#asked.delete(one.path)
      return kept
    })
    for (const one of wanted) {
      const stamp = one.stamp ?? ''
      if (this.#asked.get(one.path) === stamp) continue
      this.#asked.set(one.path, stamp)
      this.#few.waiting.push(one)
    }
    this.#few.next()
  }
  clear(): void {
    for (const path of [...this.shown.keys()]) this.#drop(path)
    this.#asked.clear()
    this.#few.waiting = []
    this.#folder = null
  }
  #drop(path: string): void {
    const url = this.shown.get(path)
    if (url) URL.revokeObjectURL(url)
    this.shown.delete(path)
  }
  #trim(): void {
    for (const path of [...this.shown.keys()]) {
      if (this.shown.size <= KEPT) return
      if (this.#wanted.has(path)) continue
      this.#drop(path)
      this.#asked.delete(path)
    }
  }
}
