import { Standing } from '../../ui-kit/src/api'

class Unsynced extends Standing<readonly string[]> {
  show(name: string) {
    this.only([...(this.now ?? []).filter((one) => one !== name), name])
  }
}
export const unsynced = new Unsynced({ on: 'undo-toast' })
