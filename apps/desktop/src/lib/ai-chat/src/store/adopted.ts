import {
  amend,
  asRecord,
  inTurn,
  invoke,
  isNative,
  isString,
  log,
  parsed,
  stored,
  without,
} from '../../../platform/src/api'
import { keepThread, readThread, threadText } from '../chat/threads'
import { ANSWER_BEAT } from './answer-writes'
import { OLD_KEY, oldSpaces, threadFromAsk } from './migrate'
import { providerForNew } from './models.svelte'

export async function adoptOldAsk(space: string): Promise<void> {
  const left = () => oldSpaces(stored(OLD_KEY))
  const adopt = async () => {
    const old = left()[space]
    const provider = providerForNew()
    if (old === undefined || !provider) return
    const thread = threadFromAsk(old, space, provider.id, provider.model)
    const id = `ask-${space}`
    if (thread && !(await threadText(space, id))) await keepThread({ ...thread, id })
    else if (thread && !(await readThread(space, id))) return
    amend(OLD_KEY, (was) => {
      const rest = without(oldSpaces(was()), space)
      return Object.keys(rest).length ? { spaces: rest } : undefined
    })
  }
  if (left()[space] === undefined) return
  await inTurn(
    () => OLD_KEY,
    (turn) => turn.write(adopt),
    ANSWER_BEAT,
  ).catch(() => undefined)
}
const FORMER = 'former'
export async function adoptFormer(space: string): Promise<void> {
  if (!isNative) return
  const adopt = async () => {
    for (const id of (await invoke('ai_threads_list', { space: FORMER })).map((head) => asRecord(head).id)) {
      if (!isString(id)) continue
      const thread = asRecord(parsed(await invoke('ai_thread_read', { space: FORMER, id })))
      if (thread.id === id && !(await threadText(space, id)))
        await invoke('ai_thread_write', { space, id, body: JSON.stringify({ ...thread, space }) })
      await invoke('ai_thread_delete', { space: FORMER, id })
    }
  }
  await inTurn(
    () => 'orden-ai-former',
    (turn) => turn.write(adopt),
  ).catch((error: unknown) => log('warn', `ai: a chat of the old app is not taken over yet: ${String(error)}`))
}
