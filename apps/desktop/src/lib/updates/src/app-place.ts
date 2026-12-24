import { invoke, isDesktop, thisApp } from '../../platform/src/api'

export const stuck = async (): Promise<boolean> => isDesktop && (await thisApp().catch(() => null))?.stuck === true
export async function moveToApplications() {
  await invoke('move_to_applications')
}
