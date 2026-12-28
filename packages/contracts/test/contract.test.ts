import { describe, expect, it, vi } from 'vitest'
import {
  arrived,
  agentRefusal,
  agentTabKindLoaded,
  agentTabKindParts,
  agentVerbNames,
  registerAgentTabKind,
  registerAgentVerbs,
  runAgentVerb,
  commandRows,
  commandRowsLoaded,
  NO_TAB_KIND,
  NO_VISITS,
  paletteKind,
  registered,
  registerFeature,
  registerPaletteKind,
  registerSettingFields,
  registerSettingsPart,
  hearSidebarParts,
  registerSidebarPart,
  registerCommand,
  registerCommandRows,
  registerHearing,
  fetchedAhead,
  registerCommands,
  registerTabKind,
  settingFieldsIn,
  settingsPartsIn,
  sidebarPart,
  needPort,
  loadsAfter,
  onceLoaded,
  portOf,
  pressLoaded,
  portProvided,
  providePort,
  chatsEnding,
  settingsWindow,
  sayNotice,
  showTime,
  iconChoosing,
  keyHint,
  keyPressed,
  timePlaces,
  NO_TIME_PLACES,
  runCommand,
  startHearings,
  tabKindLoaded,
  tabKindParts,
  turned,
  unlike,
  whenLoaded,
  whenPortProvided,
  WriteRefused,
} from '@orden/contracts'

describe('shell extension points', () => {
  it('keeps one part per sidebar panel, the last registered, until it is taken back', () => {
    const first = { id: 'ask', unread: () => true } as const
    const second = { id: 'ask', unread: () => false } as const
    const dropFirst = registerSidebarPart(first)
    expect(sidebarPart('ask')).toBe(first)
    const dropSecond = registerSidebarPart(second)
    expect(sidebarPart('ask')).toBe(second)
    dropFirst()
    expect(sidebarPart('ask')).toBe(second)
    dropSecond()
    expect(sidebarPart('ask')).toBe(null)
    expect(sidebarPart('time')).toBe(null)
  })
  it('ends the chats of what is deleted only through a chats port that knows how, and otherwise does nothing', async () => {
    expect(typeof (await chatsEnding(['/s/Team.chat']))).toBe('function')
    const ended: string[] = []
    const asked: string[][] = []
    const unbind = providePort('chats', {
      list: () => Promise.resolve([]),
      chatAt: () => Promise.resolve(null),
      part: () => Promise.resolve(null),
      offer: () => Promise.resolve(),
      openLink: () => Promise.resolve(),
      mayDelete: () => Promise.resolve(true),
      ending: (paths) => {
        asked.push([...paths])
        return Promise.resolve(() => {
          ended.push(...paths)
          return Promise.resolve()
        })
      },
    })
    const finish = await chatsEnding(['/s/Trip'])
    expect(asked).toEqual([['/s/Trip']])
    expect(ended).toEqual([])
    await finish()
    expect(ended).toEqual(['/s/Trip'])
    unbind()
    await (
      await chatsEnding(['/s/Trip'])
    )()
    expect(asked).toEqual([['/s/Trip']])
    expect(ended).toEqual(['/s/Trip'])
  })
  it('says which space Settings is about, and none while nothing provides the window', () => {
    expect(settingsWindow().space).toBe(null)
    const window = { open: true, at: null, historyOpen: false, space: '/s', show: () => undefined }
    const unbind = providePort('settings.window', window)
    expect(settingsWindow().space).toBe('/s')
    unbind()
    expect(settingsWindow().space).toBe(null)
  })
  it('tells those who listen each time a sidebar part comes or goes, and stops when they leave', () => {
    let heard = 0
    const leave = hearSidebarParts(() => heard++)
    const drop = registerSidebarPart({ id: 'chats', unreadIn: (root) => (root === '/s' ? 3 : 0) })
    expect(heard).toBe(1)
    expect(sidebarPart('chats')?.unreadIn?.('/s')).toBe(3)
    drop()
    drop()
    expect(heard).toBe(2)
    leave()
    registerSidebarPart({ id: 'chats' })()
    expect(heard).toBe(2)
  })
})
describe('a write refused', () => {
  it('is its own kind of error, naming the path and why, so a caller can tell it from a failed disk', () => {
    const refused = new WriteRefused('/s/Shared/Plan.md', 'read')
    expect(refused).toBeInstanceOf(Error)
    expect(refused).toBeInstanceOf(WriteRefused)
    expect(refused.name).toBe('WriteRefused')
    expect([refused.path, refused.why]).toEqual(['/s/Shared/Plan.md', 'read'])
    expect(new Error('disk full')).not.toBeInstanceOf(WriteRefused)
    expect(new WriteRefused('/s/a.md', 'unguarded').message).toContain('nothing says')
    expect(new WriteRefused('', 'unclear').message).toBe('a write does not name its place plainly')
  })
})
describe('ports', () => {
  it('answers a missing port with a result, not a throw, and the bound one once provided', () => {
    expect(portProvided('time.open')).toBe(false)
    const missing = portOf('time.open')
    expect(missing.ok).toBe(false)
    if (!missing.ok) expect(missing.error.kind).toBe('missing')
    const heard: unknown[] = []
    whenPortProvided('time.open', (port) => heard.push(port))
    expect(heard).toEqual([])
    const port = { show: () => undefined }
    const unbind = providePort('time.open', port)
    expect(heard).toEqual([port])
    whenPortProvided('time.open', (again) => heard.push(again))
    expect(heard).toEqual([port, port])
    expect(portOf('time.open')).toEqual({ ok: true, value: port })
    unbind()
    expect(portProvided('time.open')).toBe(false)
  })
  it('opens the time tracker where an app says how, and sees no place in an app with no workspace', () => {
    expect(showTime('{}')).toBe(false)
    expect(iconChoosing()).toBe(null)
    expect(timePlaces()).toBe(NO_TIME_PLACES)
    expect(timePlaces()).toEqual({ space: null, tab: null, spaces: [], tabs: [] })
    const shown: string[] = []
    const unbind = providePort('time.open', { show: (spec) => void shown.push(spec) })
    expect(showTime('{"range":"day"}')).toBe(true)
    unbind()
    expect(shown).toEqual(['{"range":"day"}'])
    expect(showTime('{}')).toBe(false)
  })
  it('takes no key in an app that has no shortcuts', () => {
    expect(keyPressed('tree.delete', { key: 'Delete' })).toBe(false)
    expect(keyHint('tree.delete')).toBeUndefined()
    const unbind = providePort('keys', {
      pressed: (id, event) => id === 'tree.delete' && event.key === 'Delete',
      hint: () => 'Del',
    })
    expect(keyPressed('tree.delete', { key: 'Delete' })).toBe(true)
    expect(keyPressed('tree.delete', { key: 'a' })).toBe(false)
    expect(keyHint('tree.delete')).toBe('Del')
    unbind()
  })
  it('says a notice where the shell shows one, also one from before the shell was there', () => {
    sayNotice('Said early.')
    const said: string[] = []
    const unbind = providePort('shell.notice', { say: (words) => said.push(words) })
    sayNotice('That image does not fit in your storage.')
    unbind()
    expect(said).toEqual(['Said early.', 'That image does not fit in your storage.'])
  })
  it('throws for a needed port nothing bound, naming it, and hands over the bound one', () => {
    expect(() => needPort('time.open')).toThrow("no module has provided the port 'time.open' yet")
    const port = { show: () => undefined }
    const unbind = providePort('time.open', port)
    expect(needPort('time.open')).toBe(port)
    unbind()
  })
  it('lets a later binding replace an earlier one, and an old unbind leave the new one alone', () => {
    const later = { show: () => undefined }
    const first = providePort('time.open', { show: () => undefined })
    const second = providePort('time.open', later)
    first()
    expect(needPort('time.open')).toBe(later)
    second()
    expect(portProvided('time.open')).toBe(false)
  })
})
describe('agent verbs', () => {
  const reader = { agent: null }
  it('runs a verb a registered table names, and refuses one no table names', async () => {
    const heard: string[] = []
    const unregister = registerAgentVerbs(() =>
      Promise.resolve({
        echo: (name, args) => {
          heard.push(name)
          return Promise.resolve({ ok: true, status: 'ok', result: args.word })
        },
      }),
    )
    expect(await agentVerbNames()).toContain('echo')
    expect(await runAgentVerb('echo', { word: 'hi' }, reader)).toEqual({
      ok: true,
      status: 'ok',
      result: 'hi',
    })
    expect(heard).toEqual(['echo'])
    expect(await runAgentVerb('nothing', {}, reader)).toEqual(
      agentRefusal('bad_arguments', 'there is no verb called nothing'),
    )
    unregister()
    expect(await agentVerbNames()).not.toContain('echo')
  })
  it('answers a verb that throws with a refusal, and loads a table that failed again', async () => {
    let fails = true
    const unregister = registerAgentVerbs(() =>
      fails
        ? Promise.reject(new Error('gone'))
        : Promise.resolve({ broken: () => Promise.reject(new Error('fell over')) }),
    )
    expect(await agentVerbNames()).not.toContain('broken')
    fails = false
    expect(await runAgentVerb('broken', {}, reader)).toEqual(agentRefusal('failed', 'fell over'))
    unregister()
  })
  it('reads the agent parts of a tab kind once loaded, and none for a kind nobody registered', async () => {
    const parts = { running: (tab: string) => tab === 't1' }
    const unregister = registerAgentTabKind('terminal', () => Promise.resolve(parts))
    expect(agentTabKindParts('terminal')).toEqual({})
    expect(await agentTabKindLoaded('terminal')).toBe(parts)
    expect(agentTabKindParts('terminal').running?.('t1')).toBe(true)
    expect(await agentTabKindLoaded('online')).toEqual({})
    unregister()
    expect(agentTabKindParts('terminal')).toEqual({})
  })
})
describe('registry', () => {
  it('reads a palette kind once it is registered and loaded, and nothing before', async () => {
    expect(paletteKind('visits')).toBe(NO_VISITS)
    const seen = [{ url: 'https://a.example/', title: 'A', visits: 1, typed: 0, last: 0 }]
    const visits = { ...NO_VISITS, list: () => seen }
    const unregister = registerPaletteKind('visits', () => Promise.resolve(visits))
    expect(paletteKind('visits')).toBe(NO_VISITS)
    await registered()
    expect(paletteKind('visits').list()).toEqual(seen)
    unregister()
    expect(paletteKind('visits')).toBe(NO_VISITS)
  })
  it('reads setting fields by section and group once loaded, and skips a load that fails', async () => {
    let on = false
    const unregister = registerSettingFields({
      section: 'general',
      group: 'Browser',
      load: () =>
        Promise.resolve(() => [
          {
            kind: 'switch' as const,
            label: 'A',
            hint: 'a',
            get: () => on,
            set: (to: boolean) => (on = to),
          },
        ]),
    })
    const broken = registerSettingFields({
      section: 'general',
      group: 'Browser',
      load: () => Promise.reject(new Error('gone')),
    })
    expect(settingFieldsIn('general', 'Browser')).toEqual([])
    await registered()
    const [field] = settingFieldsIn('general', 'Browser')
    expect(settingFieldsIn('general', 'Other')).toEqual([])
    if (field?.kind === 'switch') field.set(true)
    expect(on).toBe(true)
    unregister()
    broken()
    expect(settingFieldsIn('general', 'Browser')).toEqual([])
  })
  it('lists the settings parts of a section', () => {
    const part = {
      section: 'general' as const,
      title: 'Part',
      card: true,
      shown: () => true,
      load: () => Promise.resolve({ show: () => () => undefined }),
    }
    const unregister = registerSettingsPart(part)
    expect(settingsPartsIn('general')).toEqual([part])
    expect(settingsPartsIn('sync')).toEqual([])
    unregister()
    expect(settingsPartsIn('general')).toEqual([])
  })
  it('lists the settings parts of a section by their order, and by when they came within one order', () => {
    const made = (title: string, order?: number) => ({
      section: 'ai' as const,
      title,
      card: false,
      ...(order === undefined ? {} : { order }),
      shown: () => true,
      load: () => Promise.resolve({ show: () => () => undefined }),
    })
    const stops = [made('late', 1), made('first'), made('later', 1), made('second', 0)].map((one) =>
      registerSettingsPart(one),
    )
    expect(settingsPartsIn('ai').map((one) => one.title)).toEqual(['first', 'second', 'late', 'later'])
    for (const stop of stops) stop()
  })
  it('loads the registered features before what they register, once, and again after a failed load', async () => {
    let tries = 0
    let fails = true
    const unfeature = registerFeature(() => {
      tries += 1
      if (fails) return Promise.reject(new Error('offline'))
      registerSettingsPart({
        section: 'import',
        card: true,
        shown: () => true,
        places: () => [{ label: 'Bring in', text: ['Notion'] }],
        load: () => Promise.resolve({ show: () => () => undefined }),
      })
      return Promise.resolve()
    })
    await registered()
    expect(settingsPartsIn('import')).toEqual([])
    fails = false
    await registered()
    await registered()
    expect(tries).toBe(2)
    expect(settingsPartsIn('import').flatMap((one) => one.places?.() ?? [])).toEqual([
      { label: 'Bring in', text: ['Notion'] },
    ])
    unfeature()
  })
  it('reads a tab kind once loaded, nothing for a kind no feature registered, and skips a load that fails', async () => {
    expect(tabKindParts('terminal')).toBe(NO_TAB_KIND)
    expect(await tabKindLoaded('terminal')).toBe(NO_TAB_KIND)
    let loads = 0
    const parts = { menu: () => [{ label: 'Open another', icon: [], run: () => undefined }, null] }
    const unregister = registerTabKind('terminal', () => {
      loads += 1
      return Promise.resolve(parts)
    })
    expect(tabKindParts('terminal')).toBe(NO_TAB_KIND)
    expect(await tabKindLoaded('terminal')).toBe(parts)
    expect(await tabKindLoaded('terminal')).toBe(parts)
    expect(loads).toBe(1)
    expect(tabKindParts('terminal').menu?.('t')[0]?.label).toBe('Open another')
    const broken = registerTabKind('pass', () => Promise.reject(new Error('gone')))
    expect(await tabKindLoaded('pass')).toBe(NO_TAB_KIND)
    unregister()
    broken()
    expect(tabKindParts('terminal')).toBe(NO_TAB_KIND)
  })
})
describe('loads', () => {
  it('hand what loaded to its use, unless called off before', async () => {
    const seen: string[] = []
    const use = (one: string) => void seen.push(one)
    whenLoaded(() => Promise.resolve('late'), use)()
    whenLoaded(() => Promise.resolve('in'), use)
    await vi.waitFor(() => expect(seen).toEqual(['in']))
  })
  it('wait for the first screen where nobody awaits them, and are not fetched at all once called off', async () => {
    let show: () => void = () => undefined
    loadsAfter(new Promise((go) => (show = go)))
    const [later, off, now] = [
      vi.fn(() => Promise.resolve(1)),
      vi.fn(() => Promise.resolve(2)),
      vi.fn(() => Promise.resolve(3)),
    ]
    const seen: number[] = []
    whenLoaded(later, (one) => void seen.push(one))
    whenLoaded(off, (one) => void seen.push(one))()
    expect(await arrived(now)).toBe(3)
    expect(later).not.toHaveBeenCalled()
    show()
    await vi.waitFor(() => expect(seen).toEqual([1]))
    expect(off).not.toHaveBeenCalled()
    whenLoaded(now, (one) => void seen.push(one))
    await vi.waitFor(() => expect(seen).toEqual([1, 3]))
  })
  it('go through the door of the shell, which knows whether a person asked', async () => {
    const asked: boolean[] = []
    const stop = providePort('shell.part', (load, pressed) => {
      asked.push(pressed)
      return load()
    })
    const loads = [vi.fn(() => Promise.resolve(2)), vi.fn(() => Promise.resolve(3))] as const
    const [early, late] = [onceLoaded(loads[0]), onceLoaded(loads[1], 'pressed')]
    expect([await arrived(() => Promise.resolve(1)), await pressLoaded(early), await pressLoaded(late)]).toEqual([
      1, 2, 3,
    ])
    await Promise.all([early(), late()])
    expect(loads.map((load) => load.mock.calls.length)).toEqual([1, 1])
    expect([...fetchedAhead].filter((one) => one === early || one === late)).toEqual([early])
    const unregister = registerCommand('time.start', () => Promise.resolve(() => undefined))
    await runCommand('time.start')
    expect(asked).toEqual([false, true, true, true])
    unregister()
    stop()
  })
  it('runs a registered command once it loads, and answers false for one nobody registered or whose load fails', async () => {
    const ran: string[] = []
    expect(await runCommand('time.start')).toBe(false)
    const unregister = registerCommand('time.start', () => Promise.resolve(() => void ran.push('started')))
    const broken = registerCommand('time.stop', () => Promise.reject(new Error('offline')))
    expect(await runCommand('time.start')).toBe(true)
    expect(await runCommand('time.stop')).toBe(false)
    expect(ran).toEqual(['started'])
    unregister()
    broken()
    expect(await runCommand('time.start')).toBe(false)
  })
  it('runs a command of a registered namespace from the runs it loads, an exact one first', async () => {
    const ran: string[] = []
    const space = registerCommands('pass.', () => Promise.resolve({ 'pass.open': () => void ran.push('open') }))
    const exact = registerCommand('pass.lock', () => Promise.resolve(() => void ran.push('lock')))
    expect(await runCommand('pass.open')).toBe(true)
    expect(await runCommand('pass.lock')).toBe(true)
    expect(await runCommand('pass.generate')).toBe(false)
    expect(await runCommand('passage')).toBe(false)
    expect(ran).toEqual(['open', 'lock'])
    space()
    exact()
    expect(await runCommand('pass.open')).toBe(false)
  })
  it('starts the registered hearings in the order they came, and hands back how to stop each', async () => {
    const heard: string[] = []
    const hearing = (name: string) => () =>
      Promise.resolve(() => {
        heard.push(`start ${name}`)
        return Promise.resolve(() => void heard.push(`stop ${name}`))
      })
    const pages = registerHearing(hearing('pages'))
    const pdfs = registerHearing(hearing('pdfs'))
    const stops = await startHearings()
    for (const stop of stops) stop()
    expect(heard).toEqual(['start pages', 'start pdfs', 'stop pages', 'stop pdfs'])
    pages()
    pdfs()
    expect(await startHearings()).toEqual([])
  })
  it('starts every other hearing when one fails to load or to start', async () => {
    const heard: string[] = []
    const unloaded = registerHearing(() => Promise.reject(new Error('the chunk is gone')))
    const refusing = registerHearing(() => Promise.resolve(() => Promise.reject(new Error('no listener'))))
    const pdfs = registerHearing(() =>
      Promise.resolve(() => {
        heard.push('start pdfs')
        return Promise.resolve(() => void heard.push('stop pdfs'))
      }),
    )
    const stops = await startHearings()
    for (const stop of stops) stop()
    expect(heard).toEqual(['start pdfs', 'stop pdfs'])
    unloaded()
    refusing()
    pdfs()
  })
  it('reads command rows of a place once loaded, with the view handed in, and none for a failed load', async () => {
    const view = { line: 3 }
    const rows = registerCommandRows('web', () =>
      Promise.resolve((seen) => [
        {
          id: seen === view ? 'web-seen' : 'web-blind',
          touches: 'nothing',
          agents: 'view',
          label: 'Web',
          run: () => undefined,
        },
      ]),
    )
    const broken = registerCommandRows('send', () => Promise.reject(new Error('offline')))
    expect(commandRows('web', view)).toEqual([])
    await commandRowsLoaded()
    expect(commandRows('web', view).map((one) => one.id)).toEqual(['web-seen'])
    expect(commandRows('send')).toEqual([])
    rows()
    broken()
    expect(commandRows('web', view)).toEqual([])
  })
  it('turns a step back field by field, but not what changed since or what is gone or back since', () => {
    const [from, to] = [
      { a: 2, b: [2], c: 3 },
      { a: 1, b: [1], c: 3 },
    ]
    expect(turned({ c: 3, b: [2], a: 2 }, from, to)).toBe(to)
    expect(turned({ a: 9, b: [2], c: 9 }, from, to)).toEqual({ a: 9, b: [1], c: 9 })
    expect(turned(null, from, to)).toBeNull()
    expect(turned(null, null, to)).toBe(to)
    expect(turned(from, from, null)).toBeNull()
    expect(turned(to, from, null)).toBe(to)
    expect(unlike({ a: 1, b: [1] }, { b: [1], c: 1 })).toEqual(['a', 'c'])
  })
})
