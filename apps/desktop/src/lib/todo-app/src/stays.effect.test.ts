import 'fake-indexeddb/auto'
import { flushSync, mount, unmount } from 'svelte'
import { expect, test, vi } from 'vitest'
import { addDays } from '@orden/bases'
import { dayOf } from '../../platform/src/api'
import { BY_HAND, addTask, todos } from '../../tasks-model/src/api'
import { shellWorld } from '../../tasks-views/src/api'
import { patchTodo } from '../../tasks-views/src/acts'
import { TodoNav } from './nav.svelte'
import TodoList from './TodoList.svelte'
import { shownIn } from './views'

test('a todo in Today put off to tomorrow in its details stays a moment and then leaves', async () => {
  const made = await addTask('Oil the winch', { typed: false })
  if (!made) throw new Error('no todo')
  await todos.change(BY_HAND, made.id, { start: dayOf() })
  const nav = new TodoNav()
  const shown = shownIn(
    shellWorld(() => todos.todos),
    nav,
  )
  const target = document.createElement('div')
  document.body.append(target)
  const view = mount(TodoList, { target, props: { nav, shown } })
  flushSync()
  const titles = () => [...target.querySelectorAll('[data-todo] .title')].map((one) => one.textContent)
  expect(titles()).toEqual(['Oil the winch'])
  await patchTodo(shown, made.id, { start: addDays(dayOf(), 1) })
  flushSync()
  expect(titles()).toEqual(['Oil the winch'])
  await vi.waitFor(() => expect(titles()).toEqual([]), 3000)
  nav.see('upcoming')
  flushSync()
  expect(titles()).toEqual(['Oil the winch'])
  await unmount(view)
})
