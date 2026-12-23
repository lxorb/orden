import type { DialogAnswer } from '@orden/contracts'
import { chooseSaveTarget, downloadStarted, giveOut, savedTo } from '../../downloads/src/api'
import {
  asked,
  folderOf,
  nameOf,
  invoke,
  isMobile,
  isNative,
  joinPath,
  handOut,
  handsOut,
} from '../../platform/src/api'
import { writeBytes, writeFile as writeText, writeFresh } from '../../file-writes/src/api'
import { stemOf } from '@orden/markdown/shown'
import { fileNameFor } from './naming'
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
export function download(name: string, payload: Payload) {
  if ('files' in payload) return
  const blob =
    'pieces' in payload
      ? payload.pieces
      : 'text' in payload
        ? new Blob([payload.text], { type: payload.mime })
        : new Blob([payload.bytes.slice()], { type: payload.mime })
  void giveOut(name, blob)
}
export async function writeFile(path: string, body: string | Uint8Array): Promise<void> {
  if (typeof body === 'string') return writeText(path, body, 'any')
  return writeBytes(path, body)
}
export function insideFolder(path: string): boolean {
  if (/^(?:[A-Za-z]:|[\\/])/.test(path)) return false
  return !path.split(/[\\/]/).includes('..')
}
const bytesOf = (body: string | Uint8Array) => (typeof body === 'string' ? new TextEncoder().encode(body) : body)
async function writeBeside(target: string, payload: Extract<Payload, { files: unknown }>): Promise<void> {
  const [first, ...rest] = payload.files
  if (!first) return
  const folder = folderOf(target)
  const from = `${stemOf(first.path)} `
  const to = `${stemOf(nameOf(target))} `
  const landed = new Map<string, string>()
  for (const file of rest) {
    if (!insideFolder(file.path)) continue
    const wanted = file.path.startsWith(from) ? to + file.path.slice(from.length) : file.path
    const made = nameOf(await writeFresh(joinPath(folder, wanted), bytesOf(file.body)))
    const path = wanted.slice(0, wanted.length - nameOf(wanted).length) + made
    if (path !== file.path) landed.set(file.path, path)
  }
  if (payload.relink && landed.size > 0) await writeFile(target, payload.relink(landed))
}
async function mainOf(payload: Payload): Promise<string | Uint8Array | null> {
  if ('files' in payload) return payload.folder ? null : (payload.files[0]?.body ?? '')
  if ('pieces' in payload) return new Uint8Array(await payload.pieces.arrayBuffer())
  return 'text' in payload ? payload.text : payload.bytes
}
async function writeRest(target: string, payload: Payload): Promise<void> {
  if (!('files' in payload)) return
  if (!payload.folder) return writeBeside(target, payload)
  for (const file of payload.files) {
    if (insideFolder(file.path)) await writeFile(joinPath(target, file.path), file.body)
  }
}
async function saveOnPhone(file: string, payload: Payload): Promise<string | null> {
  const folder = joinPath(await invoke<string>('spaces_root'), EXPORTS)
  const path = joinPath(folder, file)
  const main = await mainOf(payload)
  return asked(async () => {
    await invoke('create_folder', { path: folder })
    const target = await (main === null ? invoke<string>('fresh_folder', { path }) : writeFresh(path, bytesOf(main)))
    downloadStarted(nameOf(target))
    await writeRest(target, payload)
    return target
  })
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
  const main = await mainOf(payload)
  const saved = await asked(async () => {
    if (main !== null) await writeFile(target, main)
    await writeRest(target, payload)
    return target
  })
  if (saved === null) return null
  if (answer) return target
  await savedTo(target)
  await reveal(target)
  return target
}
