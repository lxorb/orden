import alike from './alike.json'

const READ = new Map(alike.flatMap(([written = '', read = '']) => Array.from(written, (one) => [one, read] as const)))
const WRITTEN = new RegExp(`[${Array.from(READ.keys()).join('')}]`)
const EVERY = new RegExp(WRITTEN, 'g')
export const plain = (text: string): string =>
  WRITTEN.test(text) ? text.replace(EVERY, (one) => READ.get(one) ?? one) : text
export function fold(text: string): string {
  const read = plain(text)
  const lowered = read.toLowerCase()
  if (lowered.length === read.length) return lowered
  return Array.from(read, (letter) => {
    const lower = letter.toLowerCase()
    return lower.length === letter.length ? lower : letter
  }).join('')
}
export const sought = (text: string): string => fold(text.normalize('NFC'))
