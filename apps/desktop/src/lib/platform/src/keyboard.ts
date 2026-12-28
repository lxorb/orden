import { invoke, isDesktop } from './tauri'

export const IN_A_PAGE = 'data-keyboard-in-page'
const now: { wants: string | null; layers: number } = { wants: null, layers: 0 }
let lent = false
let said = 0
let press: number | null = null
export const keyboardLent = (): boolean => lent
export function lendKeyboard(): void {
  lent = true
}
export function keyboardLayers(layers: number): void {
  if (now.layers === layers) return
  now.layers = layers
  say()
}
export function keyboardPressed(heard: number): void {
  press = heard
}
export function keyboardAgain(): void {
  say()
}
export function keyboardFor(tab: string | null): void {
  if (now.wants === null && tab === null) return
  now.wants = tab
  say()
}
export async function windowInFront(): Promise<boolean> {
  return document.hasFocus() || (isDesktop && invoke('window_in_front').catch(() => false))
}
function say(): void {
  lent = false
  if (!isDesktop) return
  said = Math.max(said + 1, Date.now())
  void invoke('keyboard_wants', { tab: now.wants, layers: now.layers, said, press }).catch(() => undefined)
}
