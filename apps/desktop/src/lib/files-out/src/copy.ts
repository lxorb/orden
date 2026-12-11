import { type DialogAnswer, workspaceNotes } from '@orden/contracts'
import { fileBytes, mimeOfPath, UNKNOWN_TYPE } from '../../platform/src/api'
import { deliver } from './save'

export function extensionOf(path: string): string {
  return /\.([^.\\/]+)$/.exec(path)?.[1]?.toLowerCase() ?? 'bin'
}
export const mimeOf = (path: string): string => mimeOfPath(path) ?? UNKNOWN_TYPE
export async function saveCopy(path: string, name: string, answer: DialogAnswer | undefined): Promise<string | null> {
  const extension = extensionOf(path)
  await workspaceNotes().settled()
  const payload = { bytes: await fileBytes(path), mime: mimeOf(path) }
  return deliver(name, extension, extension.toUpperCase(), payload, answer)
}
