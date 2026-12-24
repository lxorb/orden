import { invoke, isDesktop, isNative, isString, thisApp, waited } from '../../platform/src/api'
import { GIVE_UP, settleUp, wordsKept, writeOwed, written } from '../../parting/src/api'

const CHANNELS = ['stable', 'unstable'] as const
export type Channel = (typeof CHANNELS)[number]
export function asChannel(value: unknown): Channel {
  return CHANNELS.find((one) => one === value) ?? 'stable'
}
export const webChannel: Channel | null = isNative
  ? null
  : import.meta.env.VITE_ORDEN_CHANNEL === 'unstable'
    ? 'unstable'
    : 'stable'
export async function switchWebChannel(to: Channel): Promise<void> {
  await settled()
  if (to === webChannel) return
  location.href = `?channel=${to}`
}
export const managedBy = async (): Promise<string | null> => (await thisApp().catch(() => null))?.manager ?? null
const SYSTEM = new Set(['apt', 'dnf'])
export const updatedBySystem = (manager: string | null) => manager !== null && SYSTEM.has(manager)
export async function look(channel: Channel): Promise<string | null> {
  if (!isDesktop) return null
  const version = await invoke<unknown>('update_look', { channel }).catch(() => null)
  return isString(version) ? version : null
}
export async function settled(): Promise<void> {
  settleUp()
  await Promise.race([written(), waited(GIVE_UP)])
  writeOwed()
  await wordsKept()
}
export async function restart() {
  await settled()
  try {
    await invoke('restart')
  } catch {
    // Nothing sensible to do: what was asked for holds from the next launch on.
  }
}
export async function restartToUpdate(channel: Channel) {
  await settled()
  if (await install(channel, false)) await restart()
}
export const install = (channel: Channel, closing: boolean): Promise<boolean> =>
  invoke<boolean>('update_install', { channel, closing }).catch(() => false)
export async function settledForInstaller(): Promise<void> {
  await settled()
  await invoke('update_settled').catch(() => undefined)
}
