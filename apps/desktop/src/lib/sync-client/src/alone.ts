export class Alone {
  private readonly failed: unknown[] = []
  async judge(work: () => Promise<unknown>, unknown = (): void => undefined): Promise<void> {
    try {
      await work()
    } catch (error) {
      this.failed.push(error)
      unknown()
    }
  }
  end(): void {
    const { length } = this.failed
    if (length) throw new Error(`${String(length)} could not be judged: ${String(this.failed[0])}`)
  }
}
