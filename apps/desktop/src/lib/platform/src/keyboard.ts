import { invoke, isDesktop } from './tauri'

export const IN_A_PAGE = 'data-keyboard-in-page'
let told = false
export function keyboardHere(): void {
  if (told || !isDesktop) return
  told = true
  void invoke('keyboard_here').catch(() => undefined)
}
export function keyboardAway(): void {
  told = false
}
let layers = 0
let layersTold = 0
let telling = false
export async function keyboardLayers(now: number): Promise<void> {
  layers = now
  if (telling || !isDesktop) return
  telling = true
  while (layersTold !== layers) {
    layersTold = layers
    await invoke('keyboard_layers', { layers, here: document.hasFocus() }).catch(() => undefined)
  }
  telling = false
}
export function keyboardBack(tab?: string): Promise<boolean> {
  told = false
  return invoke<boolean>('keyboard_back', { tab }).catch(() => false)
}
