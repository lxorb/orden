import { identifier, within } from '../../platform/src/api'
import { cancelJob, type Entry, type Found, hearing, searchBelow } from './commands'
import { type Now, renamed, renamesIn, type Went } from './follow'

// eslint-disable-next-line svelte/prefer-svelte-reactivity -- the searches by job, never drawn
const running = new Map<string, Search>()
const hear = hearing('explorer://found', ({ job, found }) => running.get(job)?.heard(found))
function relativeName(root: string, one: Found): string {
  const folder = within(root, one.within) ?? ''
  return folder ? `${folder}/${one.name}` : one.name
}
export class Search {
  root: string
  readonly query: string
  readonly job = identifier()
  found = $state.raw<Entry[]>([])
  done = $state(false)
  constructor(root: string, query: string) {
    this.root = root
    this.query = query
  }
  async run(hidden: boolean) {
    running.set(this.job, this)
    try {
      await hear()
      await searchBelow(this.job, this.root, this.query, hidden)
    } finally {
      running.delete(this.job)
      this.done = true
    }
  }
  heard(batch: readonly Found[]) {
    this.found = [...this.found, ...batch.map((one) => ({ ...one, name: relativeName(this.root, one) }))]
  }
  follow(all: readonly Went[], now: Now) {
    this.found = renamed(this.found, renamesIn(this.root, all, now, true))
    this.root = now(this.root) ?? this.root
  }
  stop() {
    if (!this.done) void cancelJob(this.job)
  }
}
