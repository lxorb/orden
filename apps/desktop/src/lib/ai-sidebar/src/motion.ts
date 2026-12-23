import { cubicOut } from 'svelte/easing'
import { dur } from '../../platform/src/api'

export const eased = (ms = 150) => ({ duration: dur(ms), easing: cubicOut })
export const rise = (y = 8, ms = 150) => ({ y, ...eased(ms) })
