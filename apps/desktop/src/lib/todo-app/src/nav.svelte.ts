export type TodoScreen = 'list' | 'board'
export type TodoView = 'today' | 'upcoming' | 'all'
export type TodoPage = 'todo' | 'sorting' | 'you'
export const VIEWS: readonly TodoView[] = ['today', 'upcoming', 'all']
export const WIDE = 600
export interface TodoShown {
  readonly screen: TodoScreen
  readonly view: TodoView
  readonly open: string | null
  readonly adding: string | null
  readonly settings: boolean
  readonly reminders: boolean
  readonly sorting: boolean
}
export function backOf(shown: TodoShown): Partial<TodoShown> | null {
  if (shown.adding !== null) return { adding: null }
  if (shown.reminders) return { reminders: false }
  if (shown.settings) return { settings: false }
  if (shown.sorting) return { sorting: false }
  if (shown.open !== null) return { open: null }
  if (shown.screen !== 'list') return { screen: 'list' }
  if (shown.view !== 'today') return { view: 'today' }
  return null
}
export function pageOf(shown: TodoShown, beside: boolean): TodoPage | null {
  if (shown.settings) return 'you'
  if (shown.sorting) return 'sorting'
  if (shown.open !== null && !(beside && shown.screen === 'list')) return 'todo'
  return null
}
export class TodoNav {
  screen = $state<TodoScreen>('list')
  view = $state<TodoView>('today')
  open = $state<string | null>(null)
  adding = $state<string | null>(null)
  settings = $state(false)
  reminders = $state(false)
  sorting = $state(false)
  get deep(): boolean {
    return backOf(this) !== null
  }
  show(screen: TodoScreen) {
    this.leave()
    this.screen = screen
    this.open = null
  }
  see(view: TodoView) {
    this.show('list')
    this.view = view
  }
  openTodo(id: string) {
    this.leave()
    this.open = id
  }
  add(words = '') {
    this.open = null
    this.adding = words
  }
  back(): boolean {
    const step = backOf(this)
    if (!step) return false
    Object.assign(this, step)
    return true
  }
  private leave() {
    this.settings = false
    this.reminders = false
    this.sorting = false
  }
}
