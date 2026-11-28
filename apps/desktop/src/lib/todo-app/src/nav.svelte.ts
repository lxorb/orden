export type TodoScreen = 'list' | 'board'
export class TodoNav {
  screen = $state<TodoScreen>('list')
  get deep(): boolean {
    return this.screen !== 'list'
  }
  show(screen: TodoScreen) {
    this.screen = screen
  }
  back(): boolean {
    if (!this.deep) return false
    this.screen = 'list'
    return true
  }
}
