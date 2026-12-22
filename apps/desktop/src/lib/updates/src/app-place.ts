import { door } from '@orden/markdown/door'
import { discard } from './updater'
import { invoke, isDesktop, platform } from '../../platform/src/api'

const asked = door(async () => isDesktop && platform() === 'macos' && (await invoke<boolean>('app_stuck')))
export const stuck = (): Promise<boolean> => asked().catch(() => false)
export async function moveToApplications() {
  await discard()
  await invoke('move_to_applications')
}
