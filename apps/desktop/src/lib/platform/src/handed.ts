import { isLeaving } from '../../parting/src/api'

type Handed<What> = (shown: number | null) => Promise<{ id: number; what: What } | null>
export function takesHanded<What>(handed: Handed<What>, show: (what: What) => unknown): () => Promise<void> {
  const next = async (shown: number | null): Promise<void> => {
    const given = isLeaving() ? null : await handed(shown).catch(() => null)
    if (!given) return
    const others = next(null)
    try {
      await show(given.what)
    } catch (error) {
      reportError(error)
    }
    await Promise.all([others, next(given.id)])
  }
  return () => next(null)
}
