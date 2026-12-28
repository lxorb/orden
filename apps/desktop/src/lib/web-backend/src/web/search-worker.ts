import { normalise } from '../../../platform/src/api'
import { searchRows } from './search'
import type { Answer, Ask, Warm } from './search-protocol'
import { space } from './space-cache'
import { rowsAt } from './store'

function post(answer: Answer) {
  self.postMessage(answer)
}
function warmth() {
  post({ kind: 'warmth', warmth: space.warmth() })
}
self.onmessage = (event: MessageEvent<Ask | Warm>) => {
  const told = event.data
  const base = normalise(told.root)
  if (told.kind === 'warm') {
    void space
      .fill(rowsAt(base), base)
      .catch(() => undefined)
      .then(warmth)
    return
  }
  searchRows(
    rowsAt(base),
    base,
    told.query,
    told.terms,
    told.limit,
    (found) => {
      post({ kind: 'found', id: told.id, ...found })
    },
    told.excluded,
    (relative) => {
      post({ kind: 'at', id: told.id, relative })
      return true
    },
  )
    .then((ended) => {
      post({ kind: 'done', id: told.id, ended })
      warmth()
    })
    .catch(() => post({ kind: 'done', id: told.id, ended: 'unread' }))
}
