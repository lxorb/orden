import './lib/backend-ports'
import './lib/sync-base-ports'
import './lib/no-workspace-ports'
import '@orden/themes'
import { account } from './lib/accounts/src/api'
import { startPhoneApp } from './lib/phone-app/src/api'
import { loadTodoApp, TodoNav } from './lib/todo-app/src/api'

const nav = new TodoNav()
if (__DRIVEABLE__) {
  Object.assign(window, {
    ordenApp: { account, nav, todos: () => import('./lib/tasks-model/src/api').then((one) => one.todos) },
  })
}
await startPhoneApp(async () => [(await loadTodoApp()).default, { nav }])
