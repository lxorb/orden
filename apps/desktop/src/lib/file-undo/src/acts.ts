import { pathKey } from '../../platform/src/api'
import type { FileStep } from './undo.svelte'

export interface Act {
  step?: FileStep
}
export class Acts {
  private readonly writing = new Map<string, Act>()
  async naming<T>(act: Act, path: string, work: () => Promise<T>, owed = () => false): Promise<T> {
    const key = pathKey(path)
    this.writing.set(key, act)
    try {
      return await work()
    } finally {
      if (!owed() && this.writing.get(key) === act) this.writing.delete(key)
    }
  }
  taken(path: string): Act | undefined {
    const key = pathKey(path)
    const act = this.writing.get(key)
    this.writing.delete(key)
    return act
  }
}
