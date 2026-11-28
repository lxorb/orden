import { isReserved } from './note-name'

const PLAIN = ':*?"<>|'
const WIDE = '：＊？＂＜＞｜'
const DOT = '．'
const widened = (char: string): string => String.fromCharCode(char.charCodeAt(0) + 0xfee0)
const narrowed = (char: string): string => String.fromCharCode(char.charCodeAt(0) - 0xfee0)
const WIDE_LETTER = /^[Ａ-Ｚａ-ｚ]/
export function diskName(name: string): string {
  const swapped = Array.from(name, (char) => {
    const at = PLAIN.indexOf(char)
    return at < 0 ? char : (WIDE[at] ?? char)
  }).join('')
  const ended = swapped.replace(/\.$/, DOT)
  return isReserved(ended) ? widened(ended.charAt(0)) + ended.slice(1) : ended
}
export function ordenName(name: string): string {
  const swapped = Array.from(name, (char) => {
    const at = WIDE.indexOf(char)
    return at < 0 ? char : (PLAIN[at] ?? char)
  }).join('')
  const ended = swapped.endsWith(DOT) ? `${swapped.slice(0, -1)}.` : swapped
  if (!WIDE_LETTER.test(ended)) return ended
  const plain = narrowed(ended.charAt(0)) + ended.slice(1)
  return isReserved(plain) ? plain : ended
}
export const diskPath = (path: string): string => path.split('/').map(diskName).join('/')
export const ordenPath = (path: string): string => path.split('/').map(ordenName).join('/')
