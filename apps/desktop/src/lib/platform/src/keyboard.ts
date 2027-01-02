import { invoke, isDesktop } from './tauri'

export const inAPage = (): boolean => document.activeElement?.localName === 'embed'
export async function windowInFront(): Promise<boolean> {
  return document.hasFocus() || (isDesktop && invoke('window_in_front').catch(() => false))
}
