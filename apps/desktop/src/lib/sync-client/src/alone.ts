import { folderOf } from './places'

export function withAbove(path: string): string[] {
  return path ? [path, ...withAbove(folderOf(path))] : []
}
export class Alone {
  private readonly failed: unknown[] = []
  constructor(readonly unknown = new Set<string>()) {}
  async judge(paths: readonly string[], work: () => Promise<unknown>): Promise<void> {
    try {
      await work()
    } catch (error) {
      this.failed.push(error)
      for (const path of paths) this.unknown.add(path)
    }
  }
  end(): void {
    const { length } = this.failed
    if (length) throw new Error(`${String(length)} could not be judged: ${String(this.failed[0])}`)
  }
}
