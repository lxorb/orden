import { type DialogAnswer, type Was, wasOf } from '@orden/contracts'
import { chooseSaveTarget, downloadStarted, giveOut, savedTo } from '../../downloads/src/api'
import {
  asked,
  folderOf,
  nameOf,
  invoke,
  isDesktop,
  isMobile,
  isNative,
  joinPath,
  look,
  handOut,
  handsOut,
} from '../../platform/src/api'
import { writeBytes, writeBytesIfAbsent, writeFresh } from '../../file-writes/src/api'
import { stemOf } from '@orden/markdown/shown'
import { fileNameFor } from './naming'
import { revealed } from './reveal'
import { zipOf } from './zip'

export type Payload =
  | { text: string; mime: string }
  | { bytes: Uint8Array; mime: string }
  | { pieces: Blob }
  | {
      files: readonly { path: string; body: string | Uint8Array }[]
      pack?: string
      relink?: (landed: ReadonlyMap<string, string>) => string | Uint8Array
    }
const EXPORTS = 'Exports'
export async function chooseTarget(
  name: string,
  extension: string,
  label: string,
  answer: DialogAnswer | undefined,
): Promise<string | null> {
  if (answer) {
    const chosen = await answer(true)
    if (chosen) downloadStarted(nameOf(chosen))
    return chosen
  }
  const target = await chooseSaveTarget(fileNameFor(name, extension), [{ name: label, extensions: [extension] }])
  if (target) downloadStarted(nameOf(target))
  return target
}
export function insideFolder(path: string): boolean {
  if (/^(?:[A-Za-z]:|[\\/])/.test(path)) return false
  return !path.split(/[\\/]/).includes('..')
}
const bytesOf = (body: string | Uint8Array) => (typeof body === 'string' ? new TextEncoder().encode(body) : body)
type Files = Extract<Payload, { files: unknown }>
type Single = Exclude<Payload, Files>
async function bodyOf(payload: Single): Promise<string | Uint8Array> {
  if ('pieces' in payload) return new Uint8Array(await payload.pieces.arrayBuffer())
  return 'text' in payload ? payload.text : payload.bytes
}
async function packOut(target: string, files: Files['files']): Promise<string> {
  const [first, ...rest] = files.filter((one) => insideFolder(one.path))
  if (!first) return target
  const made = await writeFresh(joinPath(target, first.path), bytesOf(first.body), target)
  const folder = made.slice(0, -first.path.length - 1)
  for (const file of rest) await writeBytesIfAbsent(joinPath(folder, file.path), bytesOf(file.body))
  return folder
}
async function writeFiles(target: string, payload: Files, was: Was | 'picked'): Promise<string> {
  if (payload.pack) return packOut(target, payload.files)
  const [first, ...rest] = payload.files
  if (!first) return target
  const from = `${stemOf(first.path)} `
  const to = `${stemOf(nameOf(target))} `
  const landed = new Map<string, string>()
  for (const file of rest) {
    if (!insideFolder(file.path)) continue
    const wanted = file.path.startsWith(from) ? to + file.path.slice(from.length) : file.path
    const made = nameOf(await writeFresh(joinPath(folderOf(target), wanted), bytesOf(file.body)))
    const path = wanted.slice(0, wanted.length - nameOf(wanted).length) + made
    if (path !== file.path) landed.set(file.path, path)
  }
  await writeBytes(target, bytesOf(landed.size ? (payload.relink?.(landed) ?? first.body) : first.body), was)
  return target
}
async function saveOnPhone(file: string, payload: Payload): Promise<string | null> {
  const folder = joinPath(await invoke<string>('spaces_root'), EXPORTS)
  const path = joinPath(folder, file)
  return asked(async () => {
    await invoke('create_folder', { path: folder })
    const body = 'files' in payload ? (payload.files[0]?.body ?? '') : await bodyOf(payload)
    const target = await writeFresh(path, bytesOf(body))
    downloadStarted(nameOf(target))
    if ('files' in payload) await writeFiles(target, payload, wasOf(await look(target)))
    return target
  })
}
const zipped = (files: Files['files'], under = '') =>
  zipOf(files.filter((one) => insideFolder(one.path)).map((one) => ({ ...one, path: under + one.path })))
async function packed(file: string, payload: Payload): Promise<{ name: string; blob: Blob }> {
  if ('pieces' in payload) return { name: file, blob: payload.pieces }
  if (!('files' in payload)) {
    const body = 'text' in payload ? payload.text : payload.bytes.slice()
    return { name: file, blob: new Blob([body], { type: payload.mime }) }
  }
  const bytes = await zipped(payload.files)
  return { name: `${stemOf(file)}.zip`, blob: new Blob([bytes.slice()], { type: 'application/zip' }) }
}
export async function deliver(
  name: string,
  extension: string,
  label: string,
  payload: Payload,
  answer: DialogAnswer | undefined,
): Promise<string | null> {
  const file = fileNameFor(name, extension)
  if (!isDesktop && 'files' in payload && payload.pack) {
    const bytes = await zipped(payload.files, `${file}/`)
    return deliver(name, payload.pack, label, { bytes, mime: 'application/octet-stream' }, answer)
  }
  if (!isNative || handsOut()) {
    const { name: whole, blob } = await packed(file, payload)
    if (!isNative) return giveOut(whole, blob)
    const handed = await handOut(whole, blob)
    if (handed !== null) return handed ? whole : null
  }
  if (isMobile) return saveOnPhone(file, payload)
  const target = await chooseTarget(name, extension, label, answer)
  if (!target) return null
  const saved = await asked(async () => {
    if ('files' in payload) return writeFiles(target, payload, 'picked')
    await writeBytes(target, bytesOf(await bodyOf(payload)), 'picked')
    return target
  })
  if (saved === null) return null
  if (answer) return saved
  await savedTo(saved)
  await revealed(saved)
  return saved
}
