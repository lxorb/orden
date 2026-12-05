import './lib/backend-ports'
import './lib/sync-base-ports'
import './lib/no-workspace-ports'
import '@orden/themes'
import { mount } from 'svelte'
import { account } from './lib/accounts/src/api'
import { startup } from './lib/launch/src/api'
import { followAccountLook } from './lib/look-sync/src/api'
import { handOutDownloads, markPainted } from './lib/platform/src/api'
import { theme } from './lib/theme/src/api'
import { loadTodoApp, TodoNav } from './lib/todo-app/src/api'
import { viewport } from './lib/ui-kit/src/api'

viewport.start()
handOutDownloads()
theme.init()
void followAccountLook()
void account.restore()
const target = document.getElementById('app')
if (!target) throw new Error('todo.html has no #app to mount into')
const nav = new TodoNav()
const { default: TodoApp } = await loadTodoApp()
if (__DRIVEABLE__) {
  Object.assign(window, {
    ordenApp: { account, nav, todos: () => import('./lib/tasks-model/src/api').then((one) => one.todos) },
  })
}
const app = mount(TodoApp, { target, props: { nav } })
markPainted('shell painted')
void startup.shown()
export default app
