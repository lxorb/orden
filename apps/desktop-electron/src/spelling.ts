import type { Session } from 'electron'

const fetching = new WeakSet<Session>()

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
export function againIn(failures: number): number {
  return failures === 0 ? 5_000 : failures <= 20 ? 15_000 : 300_000
}
export function fetchedAgain(session: Session, later: (again: () => void, ms: number) => unknown = setTimeout): void {
  let failures = 0
  let waiting = false
  session.on('spellcheck-dictionary-download-success', () => {
    failures = 0
  })
  session.on('spellcheck-dictionary-download-failure', (_event, language) => {
    if (process.env.ORDEN_ELECTRON_TRACE) console.error('spelling: no dictionary for', language)
    if (waiting) return
    waiting = true
    later(() => {
      waiting = false
      const languages = session.getSpellCheckerLanguages()
      session.setSpellCheckerLanguages([])
      session.setSpellCheckerLanguages(languages)
    }, againIn(failures++))
  })
}
export function spell(session: Session, languages: readonly string[]): void {
  if (process.platform === 'darwin') return
  if (!fetching.has(session)) {
    fetching.add(session)
    fetchedAgain(session)
  }
  const known = dictionaries(languages, session.availableSpellCheckerLanguages)
  if (known.length) session.setSpellCheckerLanguages(known)
}
