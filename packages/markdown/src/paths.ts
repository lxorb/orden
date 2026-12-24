import { endedWith } from './disk-names'

const FORBIDDEN = /[\\/]|\p{Cc}/gu
export const withoutForbidden = (name: string): string => name.replace(FORBIDDEN, ' ')
export const LONGEST_PATH = 300
const A_DISK = /^[A-Za-z]:/
export function staysInside(path: string): boolean {
  return (
    !path.startsWith('/') &&
    !path.includes('\\') &&
    !A_DISK.test(path) &&
    !/\p{Cc}/u.test(path) &&
    !path.split('/').includes('..')
  )
}
export const lockable = (key: string) => staysInside(key.replace(A_DISK, '_'))
export const fitted = (key: string) =>
  key.length > LONGEST_PATH ? key.slice(0, LONGEST_PATH).replace(/\/?[^/]*$/, '') : key
function parted(path: string): { folder: string; stem: string; extension: string } {
  const at = path.lastIndexOf('/') + 1
  const dot = path.lastIndexOf('.')
  const end = dot > at ? dot : path.length
  return { folder: path.slice(0, at), stem: path.slice(at, end), extension: path.slice(end) }
}
export function numbered(path: string, counter: number): string {
  if (counter <= 1) return path
  const { folder, stem, extension } = parted(path)
  return folder + endedWith(stem, ` ${counter}${extension}`)
}
export function freePath(path: string, taken: (candidate: string) => boolean): string {
  if (!taken(path)) return path
  const { folder, stem, extension } = parted(path)
  return folder + freeOf(stem, extension, (one) => taken(folder + one))
}
export const freeName = (name: string, taken: (candidate: string) => boolean): string =>
  taken(name) ? freeOf(name, '', taken) : name
const COUNTED = /^(.*\S) ([1-9]\d{0,2})$/su
const STACKED = /^(.*?\S)(?: 2){2,}$/su
export const uncounted = (stem: string): string => COUNTED.exec(stem)?.[1] ?? stem
function freeOf(stem: string, extension: string, taken: (candidate: string) => boolean): string {
  const counted = COUNTED.exec(stem)
  const base = counted?.[1] ?? stem
  for (let counter = counted ? Number(counted[2]) + 1 : 2; ; counter += 1) {
    const candidate = endedWith(base, ` ${counter}${extension}`)
    if (!taken(candidate)) return candidate
  }
}
export function unstacked(path: string): string {
  const { folder, stem, extension } = parted(path)
  return `${folder}${STACKED.exec(stem)?.[1] ?? stem}${extension}`
}
export function conflictPath(path: string, counter = 1, on = new Date()): string {
  const [, folder = '', name = '', extension = ''] = /^(.*[\\/])?(.*?)(\.[^.\\/]{1,16})?$/su.exec(path) ?? []
  const ending = numbered(` (from another device ${on.toISOString().slice(0, 10)})${extension}`, counter)
  return folder + endedWith(name, ending)
}
export async function keptBeside<T>(path: string, keep: (at: string) => Promise<T | null>): Promise<T> {
  for (let counter = 1; ; counter += 1) {
    const kept = await keep(conflictPath(path, counter))
    if (kept !== null) return kept
  }
}
