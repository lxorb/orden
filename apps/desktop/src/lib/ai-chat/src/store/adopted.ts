import { amend, inTurn, stored, without } from '../../../platform/src/api'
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
