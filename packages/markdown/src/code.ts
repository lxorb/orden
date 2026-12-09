const TITLED = /^title\s*=\s*(?:"([^"]*)"|'([^']*)'|(\S+))\s*$/i
const FIRST_WORD = /^\S+/
export const languageIn = (info: string): string => FIRST_WORD.exec(info.trim())?.[0] ?? ''
export function captionIn(info: string): string {
  const trimmed = info.trim()
  const rest = trimmed.slice(languageIn(trimmed).length).trim()
  const titled = TITLED.exec(rest)
  return titled ? (titled[1] ?? titled[2] ?? titled[3] ?? '') : rest
}
export const COPY_CODE = {
  label: 'Copy code',
  title: 'Copy',
  copied: 'Copied',
  sheets: ['M5 5h7v7H5z', 'M2 9V2h7'],
  tick: ['M2.5 7.5l3 3 6-6'],
  box: '0 0 14 14',
  shownFor: 1400,
}
