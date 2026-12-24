export const OPENS_MARKUP = /<(?=[A-Za-z/!?])/g
export const asWords = (text: string): string =>
  text.replace(OPENING, (_, before: string) => `${before.replace(/\\/g, '\\\\')}\\<`)
const OPENING = new RegExp(`(\\\\*)${OPENS_MARKUP.source}`, 'g')
const ALIKE = [
  ['\u2018\u2019\u201a\u201b\u2039\u203a', "'"],
  ['\u201c\u201d\u201e\u201f\u00ab\u00bb', '"'],
  ['\u2010\u2011\u2012\u2013\u2014\u2015\u2212', '-'],
  ['\u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u202f\u205f\u3000', ' '],
  ['\u03a3', 'σ'],
] as const
const READ = new Map<string, string>(
  ALIKE.flatMap(([written, read]) => Array.from(written, (one) => [one, read] as const)),
)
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
