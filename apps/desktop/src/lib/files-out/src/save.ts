import type { DialogAnswer } from '@orden/contracts'
import { downloadStarted, giveOut } from '../../downloads/src/api'
import {
  keep,
  storedText,
  folderOf,
  nameOf,
  invoke,
  isMobile,
  isNative,
  joinPath,
  dialogAnswer,
  handOut,
  handsOut,
} from '../../platform/src/api'
import { writeBytes, writeFile as writeText } from '../../file-writes/src/api'
import { numbered } from '@orden/markdown/paths'
import { stemOf } from '@orden/markdown/shown'
import { fileNameFor, freeName } from './naming'
import { reveal } from './reveal'
import { zipOf } from './zip'

export type Payload =
  | { text: string; mime: string }
  | { bytes: Uint8Array; mime: string }
  | { pieces: Blob }
  | {
      files: readonly { path: string; body: string | Uint8Array }[]
      folder: boolean
      relink?: (landed: ReadonlyMap<string, string>) => string | Uint8Array
    }
const FOLDER_KEY = 'orden:export-folder'
const EXPORTS = 'Exports'
function remember(target: string) {
  const folder = folderOf(target)
  if (folder) keep(FOLDER_KEY, folder)
}
export async function chooseTarget(
  name: string,
  extension: string,
  label: string,
  answer: DialogAnswer | undefined,
): Promise<string | null> {
  const given = answer ?? (await dialogAnswer())
  if (given) {
    const chosen = await given(true)
    if (chosen) downloadStarted(nameOf(chosen))
    return chosen
  }
  const { save } = await import('@tauri-apps/plugin-dialog')
  const file = fileNameFor(name, extension)
  const folder = storedText(FOLDER_KEY)
  const target = await save({
    defaultPath: folder ? joinPath(folder, file) : file,
    filters: [{ name: label, extensions: [extension] }],
  })
  if (target) downloadStarted(nameOf(target))
  return target
}
export function download(name: string, payload: Payload) {
  if ('files' in payload) return
  const blob =
    'pieces' in payload
      ? payload.pieces
      : 'text' in payload
        ? new Blob([payload.text], { type: payload.mime })
        : new Blob([payload.bytes.slice()], { type: payload.mime })
  handOver(name, blob)
}
export function handOver(name: string, blob: Blob) {
  void giveOut(name, blob)
}
export async function writeFile(path: string, body: string | Uint8Array): Promise<void> {
  if (typeof body === 'string') return writeText(path, body)
  return writeBytes(path, body)
}
export function insideFolder(path: string): boolean {
  if (/^(?:[A-Za-z]:|[\\/])/.test(path)) return false
  return !path.split(/[\\/]/).includes('..')
}
const taken = async (path: string): Promise<boolean> => invoke<boolean>('path_taken', { path })
async function freeBeside(folder: string, path: string, claimed: Set<string>): Promise<string> {
  for (let counter = 1; ; counter += 1) {
    const candidate = numbered(path, counter)
    const full = joinPath(folder, candidate)
    if (claimed.has(full.toLowerCase()) || (await taken(full))) continue
    claimed.add(full.toLowerCase())
    return candidate
  }
}
async function writeBeside(target: string, payload: Extract<Payload, { files: unknown }>): Promise<void> {
  const [first, ...rest] = payload.files
  if (!first) return
  const folder = folderOf(target)
  const from = `${stemOf(first.path)} `
  const to = `${stemOf(nameOf(target))} `
  const claimed = new Set([target.toLowerCase()])
  const landed = new Map<string, string>()
  for (const file of rest) {
    if (!insideFolder(file.path)) continue
    const wanted = file.path.startsWith(from) ? to + file.path.slice(from.length) : file.path
    const path = await freeBeside(folder, wanted, claimed)
    if (path !== file.path) landed.set(file.path, path)
    await writeFile(joinPath(folder, path), file.body)
  }
  await writeFile(target, payload.relink && landed.size > 0 ? payload.relink(landed) : first.body)
}
async function writePayload(target: string, payload: Payload): Promise<void> {
  if ('files' in payload) {
    if (!payload.folder) return writeBeside(target, payload)
    for (const file of payload.files) {
      if (insideFolder(file.path)) await writeFile(joinPath(target, file.path), file.body)
    }
    return
  }
  if ('pieces' in payload) {
    await writeFile(target, new Uint8Array(await payload.pieces.arrayBuffer()))
    return
  }
  await writeFile(target, 'text' in payload ? payload.text : payload.bytes)
}
async function namesIn(folder: string): Promise<Set<string>> {
  interface Entry {
    name: string
    children: Entry[]
  }
  const tree = await invoke<Entry>('read_tree', { root: folder }).catch(() => null)
  return new Set((tree?.children ?? []).map((child) => child.name))
}
async function saveOnPhone(file: string, payload: Payload): Promise<string> {
  const root = await invoke<string>('spaces_root')
  const folder = joinPath(root, EXPORTS)
  const target = joinPath(folder, freeName(file, await namesIn(folder)))
  downloadStarted(nameOf(target))
  await writePayload(target, payload)
  return target
}
async function packed(file: string, payload: Payload): Promise<{ name: string; blob: Blob }> {
  if ('pieces' in payload) return { name: file, blob: payload.pieces }
  if ('text' in payload) return { name: file, blob: new Blob([payload.text], { type: payload.mime }) }
  if ('bytes' in payload) return { name: file, blob: new Blob([payload.bytes.slice()], { type: payload.mime }) }
  const name = payload.folder ? `${file}.zip` : `${stemOf(file)}.zip`
  const entries = payload.files
    .filter((one) => insideFolder(one.path))
    .map((one) => ({ path: payload.folder ? `${file}/${one.path}` : one.path, body: one.body }))
  return { name, blob: new Blob([(await zipOf(entries)).slice()], { type: 'application/zip' }) }
}
async function handedOut(file: string, payload: Payload): Promise<string | null | undefined> {
  const { name, blob } = await packed(file, payload)
  const handed = await handOut(name, blob)
  if (handed === null) return undefined
  return handed ? name : null
}
export async function deliver(
  name: string,
  extension: string,
  label: string,
  payload: Payload,
  answer: DialogAnswer | undefined,
): Promise<string | null> {
  const file = fileNameFor(name, extension)
  if (handsOut()) {
    const handed = await handedOut(file, payload)
    if (handed !== undefined) return handed
  }
  if (!isNative) {
    download(file, payload)
    return file
  }
  if (isMobile) return saveOnPhone(file, payload)
  const target = await chooseTarget(name, extension, label, answer)
  if (!target) return null
  await writePayload(target, payload)
  remember(target)
  await reveal(target)
  return target
}
