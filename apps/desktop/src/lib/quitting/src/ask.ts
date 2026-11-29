import { mount } from 'svelte'
import { invoke } from '../../platform/src/api'
import HoldToQuit from './HoldToQuit.svelte'
import { holding } from './state.svelte'

let holdMounted = false
let holdTimer: ReturnType<typeof setTimeout> | undefined
const HOLD_SHOWN = 1_500
export async function quitAsked() {
  await invoke('quit_confirmed').catch(() => undefined)
}
export function holdToQuit() {
  if (!holdMounted) {
    mount(HoldToQuit, { target: document.body })
    holdMounted = true
  }
  holding.shown = true
  clearTimeout(holdTimer)
  holdTimer = setTimeout(() => (holding.shown = false), HOLD_SHOWN)
}
