declare const NAMED: unique symbol
export type FileName = string & { readonly [NAMED]: true }
const UNSEEN = /\p{Cc}|\p{Zl}|\p{Zp}|(?![\u200C\u200D])\p{Cf}/gu
export function fileNameOf(name: string): FileName {
  const last = name.slice(Math.max(name.lastIndexOf('/'), name.lastIndexOf('\\')) + 1).replace(UNSEEN, '')
  return (/^[.\s]*$/.test(last) ? 'File' : last) as FileName
}
