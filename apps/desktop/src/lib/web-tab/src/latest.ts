export class Latest {
  private flying: Promise<void> | null = null
  private next: Promise<void> | null = null
  constructor(private readonly send: () => Promise<void>) {}
  put(): Promise<void> {
    if (this.next) return this.next
    if (!this.flying) return this.fly()
    const after = () => {
      this.next = null
      return this.fly()
    }
    return (this.next = this.flying.then(after, after))
  }
  private fly(): Promise<void> {
    const flying = this.send().finally(() => {
      if (this.flying === flying) this.flying = null
    })
    this.flying = flying
    return flying
  }
}
