export type TodoScreen = 'list' | 'board'
export type TodoView = 'today' | 'upcoming' | 'all'
export type TodoPage = 'todo' | 'sorting' | 'you'
export const WIDE = 600
const REST = {
  adding: null,
  reminders: false,
  settings: false,
  sorting: false,
  open: null,
  screen: 'list',
  view: 'today',
} as const
function stepBack(shown: TodoNav): Partial<TodoNav> | null {
  const open = (Object.keys(REST) as (keyof typeof REST)[]).find((name) => shown[name] !== REST[name])
  return open === undefined ? null : { [open]: REST[open] }
}
export function pageOf(shown: TodoNav, beside: boolean): TodoPage | null {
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
    return stepBack(this) !== null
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
    const step = stepBack(this)
    Object.assign(this, step ?? {})
    return step !== null
  }
  private leave() {
    this.settings = false
    this.reminders = false
    this.sorting = false
  }
}
