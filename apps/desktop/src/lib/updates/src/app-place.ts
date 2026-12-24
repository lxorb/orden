import { invoke, isDesktop, quietly, thisApp } from '../../platform/src/api'

export const stuck = async (): Promise<boolean> => isDesktop && (await thisApp().catch(quietly))?.stuck === true
export async function moveToApplications() {
  await invoke('move_to_applications')
}
