import { webPages } from '@orden/contracts'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { type Page, pages, siteMark } from '../src/api'

describe('the pages, to other modules', () => {
  test('are bound to the port once the api has loaded', () => {
    const page = pages.of('contract-tab')
    page.url = 'https://example.com/a'
    expect(webPages().of('contract-tab')).toBe(page)
    expect(webPages().addressOf('contract-tab')).toBe('https://example.com/a')
    expect(webPages().addressOf('no-such-tab')).toBeNull()
    expect(webPages().tabs()).toContain('contract-tab')
  })
  test("a site's mark is the page's own, else none for a site never seen", () => {
    expect(siteMark('data:image/png;base64,AA', 'https://example.com/')).toBe('data:image/png;base64,AA')
    expect(siteMark(null, 'https://never.example/', null)).toBeNull()
  })
})
describe('a web tab kept mounted behind another of its pane', () => {
  test('tells its bar and its history whether it is shown, so they give the keyboard back as a mount does', () => {
    const tab = readFileSync(join(import.meta.dirname, '../src/WebTab.svelte'), 'utf8')
    expect(tab).toMatch(/<WebBar\b[^>]*?\{shown\}/)
    expect(tab).toMatch(/<WebHistory\b[^>]*?\{shown\}/)
    const bar = readFileSync(join(import.meta.dirname, '../src/WebBar.svelte'), 'utf8')
    expect(bar).toMatch(/untrack\(on \? arrive : \(\) => field\?\.keep\(\)\)/)
  })
})
const SITE = 'https://a.example/'
type Life = Page['life']
type LifeEvent = Parameters<Page['become']>[0]
const EVENTS: LifeEvent[] = [
  { to: 'open', url: SITE },
  { to: 'opened', store: null },
  { to: 'failed' },
  { to: 'close' },
  { to: 'again' },
  { to: 'painted' },
  { to: 'over', failure: null },
  { to: 'go', url: SITE },
  { to: 'go', url: 'https://b.example/' },
  { to: 'loading', on: true },
  { to: 'loading', on: false },
  { to: 'frozen', on: true },
  { to: 'frozen', on: false },
]
test('every state of a page answers every event, and only its own step leads into or out of a built page', () => {
  const page = pages.of('every-state')
  const states = new Map<string, Life>([[JSON.stringify(page.life), page.life]])
  const ways = new Set<string>()
  for (const life of states.values()) {
    for (const event of EVENTS) {
      page.life = life
      page.become(event)
      const then = page.life
      if (then.at !== life.at) ways.add(`${life.at} ${event.to} ${then.at}`)
      states.set(JSON.stringify(then), then)
    }
  }
  expect(states.size).toBeLessThan(40)
  expect([...ways].sort()).toEqual([
    'live close none',
    'live over over',
    'none failed over',
    'none failed refused',
    'none open opening',
    'opening close none',
    'opening failed none',
    'opening failed over',
    'opening failed refused',
    'opening opened live',
    'opening over none',
    'opening over over',
    'over again none',
    'over go none',
    'over open opening',
    'refused go none',
    'refused open opening',
  ])
})
