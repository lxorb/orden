export class Desk<T extends { id: string }> {
  tabs = $state.raw<T[]>([])
  readonly tucked: T[] = []
  activeTabId: string | null = null
  add(tab: T): void {
    this.tabs = [...this.tabs, tab]
  }
  clear(): void {
    this.tabs = []
  }
  close(id: string): void {
    this.tabs = this.tabs.filter((one) => one.id !== id)
  }
  readonly scheduleSession = () => undefined
  readonly openPage = () => undefined
}
