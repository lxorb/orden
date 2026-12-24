import {
  inTime,
  invoke,
  isDesktop,
  isNative,
  isString,
  quietly,
  recorded,
  thisApp,
  waited,
} from '../../platform/src/api'
import { GIVE_UP, settleUp, wordsKept, writeOwed, written } from '../../parting/src/api'

export const SOURCE_URL = 'https://github.com/lxorb/orden'
export const ISSUES_URL = `${SOURCE_URL}/issues`
export const RELEASES_URL = `${SOURCE_URL}/releases`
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
export const managedBy = async (): Promise<string | null> => (await thisApp().catch(quietly))?.manager ?? null
const SYSTEM = new Set(['apt', 'dnf'])
export const updatedBySystem = (manager: string | null) => manager !== null && SYSTEM.has(manager)
export async function look(channel: Channel): Promise<string | null> {
  if (!isDesktop) return null
  const version = await invoke('update_look', { channel }).catch(quietly)
  return isString(version) ? version : null
}
export async function settled(): Promise<void> {
  settleUp()
  await Promise.race([written(), waited(GIVE_UP)])
  writeOwed()
  await wordsKept()
  await inTime(recorded(), GIVE_UP).catch(quietly)
}
export async function restart() {
  await settled()
  await invoke('restart').catch(quietly)
}
export async function restartToUpdate(channel: Channel) {
  await settled()
  if (await install(channel, false)) await restart()
}
export const install = async (channel: Channel, closing: boolean): Promise<boolean> =>
  (await invoke('update_install', { channel, closing }).catch(quietly)) ?? false
export async function settledForInstaller(): Promise<void> {
  await settled()
  await invoke('update_settled')
}
