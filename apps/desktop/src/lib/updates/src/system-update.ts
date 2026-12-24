import { log, isRecord, isString, invoke, quietly } from '../../platform/src/api'
import type { Channel } from './updater'

function notUpdated(value: unknown): { refused: boolean; command: string | null; reason: string } {
  if (!isRecord(value)) return { refused: false, command: null, reason: String(value) }
  const { refused, command, reason } = value
  return {
    refused: refused === true,
    command: isString(command) ? command : null,
    reason: isString(reason) ? reason : 'the crate gave no reason',
  }
}
export async function updateBySystem(version: string, channel: Channel): Promise<string | null> {
  try {
    await invoke('system_update', { channel, version })
  } catch (error) {
    const not = notUpdated(error)
    log('error', `update: ${not.reason}`)
    return not.refused ? null : not.command
  }
  await invoke('restart').catch(quietly)
  return null
}
