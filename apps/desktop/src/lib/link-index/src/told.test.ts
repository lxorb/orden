import { expect, test } from 'vitest'
import { Told } from './told'

test('a file found deleted goes, though its folder was asked about since and says nothing of it', () => {
  const told = new Told('/w')
  told.say({ files: ['Sup/a.png', 'Sup/b.png'] })
  const whole = told.ask('')
  const folder = told.ask('Sup')
  folder({ files: ['Sup/a.png'], away: [] })
  whole({ gone: ['Sup/a.png', 'Sup/b.png'] })
  expect(told.files.list()).toEqual(['Sup/a.png'])
})
test('a move carries, and a folder holds, what a look at every path would say (lxorb/orden-issues#3244)', () => {
  let seed = 7
  const pick = <T>(all: readonly T[]) => all[(seed = (seed * 48271) % 2147483647) % all.length] as T
  const folders = ['A', 'B', 'A/In', 'B/In', 'A/a.pages', 'In', 'a.pages']
  const names = ['a.pages', 'a.pages.pdf', 'b.png', 'In']
  const every = [...new Set([...folders, ...names, ...folders.flatMap((one) => names.map((name) => `${one}/${name}`))])]
  const told = new Told('/w')
  let looked = new Set<string>()
  const carried = (path: string, was: string, now: string | null) => {
    if (path === was || path.startsWith(`${was}/`)) return now && now + path.slice(was.length)
    const paper = was.endsWith('.pages') && (now ?? was).endsWith('.pages') && path === `${was}.pdf`
    return paper ? now && `${now}.pdf` : path
  }
  for (let turn = 0; turn < 3000; turn++) {
    const [was, now] = [pick(every), turn % 5 ? pick(every) : null]
    if (turn % 2) {
      told.say({ files: [was] })
      looked.add(was)
    } else if (turn % 7 === 0) {
      told.say({ gone: [was] })
      looked.delete(was)
    } else {
      told.carry(was, now)
      looked = new Set([...looked].flatMap((path) => carried(path, was, now) ?? []))
    }
    const held = every.filter((about) => [...looked].some((path) => carried(path, about, null) === null))
    expect([turn, told.files.list()]).toEqual([turn, [...looked].sort()])
    expect([turn, every.filter((about) => told.knows(about))]).toEqual([turn, held])
  }
})
