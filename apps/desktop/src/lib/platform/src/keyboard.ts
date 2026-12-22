import { invoke, isDesktop } from './tauri'

let told = false
export function keyboardHere(): void {
  if (told || !isDesktop) return
  told = true
  void invoke('keyboard_here').catch(() => undefined)
}
export function keyboardAway(): void {
  told = false
}
export function keyboardBack(tab?: string): Promise<boolean> {
  told = false
  return invoke<boolean>('keyboard_back', { tab }).catch(() => false)
}
