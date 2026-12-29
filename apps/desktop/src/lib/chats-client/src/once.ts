export class Once<T> {
  private readonly held = new Map<string, Promise<T | null>>()
  get(key: string, ask: () => Promise<T | null>): Promise<T | null> {
    const before = this.held.get(key)
    if (before) return before
    const asked = ask()
      .catch(() => null)
      .then((answer) => {
        if (answer === null && this.held.get(key) === asked) this.held.delete(key)
        return answer
      })
    this.held.set(key, asked)
    return asked
  }
  forget(goes: (key: string) => boolean = () => true): void {
    for (const key of this.held.keys()) if (goes(key)) this.held.delete(key)
  }
}
