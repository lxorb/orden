import { describe, expect, test } from 'vitest'
import { TodoNav } from '../src/api'

describe('the Orden Todo shell', () => {
  test('is a door and its own navigation, so loading the api draws nothing', async () => {
    expect(Object.keys(await import('../src/api')).sort()).toEqual(['TodoNav', 'loadTodoApp'])
  })
  test('opens on the list, and Back from the board goes to the list before it leaves the app', () => {
    const nav = new TodoNav()
    expect([nav.screen, nav.deep, nav.back()]).toEqual(['list', false, false])
    nav.show('board')
    expect([nav.screen, nav.deep]).toEqual(['board', true])
    expect(nav.back()).toBe(true)
    expect([nav.screen, nav.back()]).toEqual(['list', false])
  })
})
