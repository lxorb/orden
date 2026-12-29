import { Standing } from '../../ui-kit/src/api'
import type { Returned } from './asking.svelte'

class ReturnedFiles extends Standing<Returned> {
  add(one: Returned) {
    this.only({ ...one, files: new Map([...(this.now?.files ?? []), ...one.files]) })
  }
}
export const returned = new ReturnedFiles({ on: 'undo-toast' })
