import { identifier } from '../../platform/src/api'
import type { Progress } from '../../crate/src/api'
import { cancelJob, hearing } from './commands'

interface Running extends Pick<Progress, 'bytes' | 'total'> {
  id: string
  label: string
  shown: boolean
}
export const labelled = (how: 'copy' | 'move', count: number): string =>
  `${how === 'move' ? 'Moving' : 'Copying'} ${count} ${count === 1 ? 'item' : 'items'}`
const SHOWN_AFTER = 400
class Jobs {
  list = $state.raw<Running[]>([])
  readonly #hear = hearing('explorer://progress', ({ job, bytes, total }) => this.#change(job, { bytes, total }))
  async run<T>(label: string, work: (id: string) => Promise<T>): Promise<T> {
    const id = identifier()
    this.list = [...this.list, { id, label, bytes: 0, total: 0, shown: false }]
    const showing = setTimeout(() => this.#change(id, { shown: true }), SHOWN_AFTER)
    try {
      await this.#hear()
      return await work(id)
    } finally {
      clearTimeout(showing)
      this.list = this.list.filter((one) => one.id !== id)
    }
  }
  cancel(id: string) {
    void cancelJob(id)
  }
  #change(id: string, to: Partial<Running>) {
    this.list = this.list.map((one) => (one.id === id ? { ...one, ...to } : one))
  }
}
export const jobs = new Jobs()
