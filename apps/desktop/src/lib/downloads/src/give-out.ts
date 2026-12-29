import { fileNameOf } from '@orden/chats/file-name'
import { portOf, unawaited } from '@orden/contracts'
import { diskName } from '@orden/markdown/disk-names'
import { folderOf, handOut, handsOut, joinPath, keep, nameOf, quietly, storedText } from '../../platform/src/api'
import { said } from '../../ui-kit/src/api'
import { downloadStarted, lastPress, savesHere, type Origin } from './api'

const FOLDER_KEY = 'orden:export-folder'
const MOST = 255
const ENDING = 16
type Handed = Blob | (() => Promise<Blob>)
const bytesOf = async (handed: Handed): Promise<Blob> => (typeof handed === 'function' ? handed() : handed)
const fits = (name: string): boolean => name.length <= MOST && new TextEncoder().encode(name).length <= MOST
function savedName(name: string): string {
  const last = fileNameOf(name).replace(/^[.\s]+|[.\s]+$/g, '')
  const dot = last.lastIndexOf('.')
  const ending = dot > 0 && last.length - dot <= ENDING ? last.slice(dot) : ''
  const stem = Array.from(last.slice(0, last.length - ending.length))
  for (;;) {
    const kept = stem.join('').replace(/[.\s]+$/, '')
    if (!kept) return 'File'
    const whole = diskName(kept + ending)
    if (fits(whole)) return whole
    stem.pop()
  }
}
export async function chooseSaveTarget(
  file: string,
  filters?: { name: string; extensions: string[] }[],
): Promise<string | null> {
  const { save } = await import('@tauri-apps/plugin-dialog')
  const named = savedName(file)
  const folder = storedText(FOLDER_KEY)
  return save({ defaultPath: folder ? joinPath(folder, named) : named, ...(filters ? { filters } : {}) })
}
export function savedTo(target: string): void {
  const folder = folderOf(target)
  if (folder) keep(FOLDER_KEY, folder)
}
function linked(name: string, blob: Blob, from: Origin) {
  downloadStarted(name, from)
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
async function saying(name: string, from: Origin): Promise<void> {
  const press = lastPress()
  const flight = await import('./flight').catch(quietly)
  if (flight) unawaited(flight.started(name, from, press))
}
const going = new Set<string>()
async function savedHere(name: string, handed: Handed, from: Origin): Promise<string | null> {
  const writer = portOf('files.bytes')
  if (!writer.ok) throw new Error(writer.error.message)
  const target = await chooseSaveTarget(name)
  if (!target) return null
  const bytes = new Uint8Array(await (await bytesOf(handed)).arrayBuffer())
  await saying(nameOf(target), from)
  await writer.value.write(target, bytes)
  savedTo(target)
  return nameOf(target)
}
async function handedOver(name: string, handed: Handed, from: Origin): Promise<string | null> {
  const blob = await bytesOf(handed)
  const given = handsOut() ? await handOut(name, blob) : null
  if (given === false) return null
  if (given === null) linked(name, blob, from)
  return name
}
export async function giveOut(name: string, handed: Handed, from: Origin, key: string): Promise<string | null> {
  if (going.has(key)) return null
  going.add(key)
  try {
    return await (savesHere() ? savedHere : handedOver)(name, handed, from)
  } catch (error) {
    quietly(error)
    said.say('That did not work')
    return null
  } finally {
    going.delete(key)
  }
}
