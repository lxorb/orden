import type { Session } from 'electron'

export function dictionaries(languages: readonly string[], available: readonly string[]): string[] {
  const found = languages.flatMap((one) => {
    const language = one.split('-')[0]?.toLowerCase()
    return (
      available.find((each) => each.toLowerCase() === one.toLowerCase()) ??
      available.find((each) => each.toLowerCase() === language) ??
      []
    )
  })
  return [...new Set(found)]
}
export function spell(session: Session, languages: readonly string[]): void {
  if (process.platform === 'darwin') return
  const known = dictionaries(languages, session.availableSpellCheckerLanguages)
  if (known.length) session.setSpellCheckerLanguages(known)
}
