import { isLeaving } from '../../parting/src/api'
import { invoke } from './tauri'
import { isRecord } from './stored'

export function takesHanded(command: string, show: (what: unknown) => unknown): () => Promise<void> {
  const next = async (shown: unknown): Promise<void> => {
    const given = isLeaving() ? null : await invoke(command, { shown }).catch(() => null)
    if (!isRecord(given)) return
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
