import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { EditorView } from '@orden/editor'
import type { By } from '../../accounts/src/api'
import { familyName } from './modes.svelte'
import { memoryStorage } from '../../../../test/disk'

vi.stubGlobal('localStorage', memoryStorage())
const styled = new Map<string, string>()
const root = {
  style: { setProperty: (name: string, value: string) => void styled.set(name, value) },
  dataset: {} as Record<string, string>,
  attributes: new Set<string>(),
  toggleAttribute(name: string, on?: boolean) {
    const wanted = on ?? !this.attributes.has(name)
    if (wanted) this.attributes.add(name)
    else this.attributes.delete(name)
    return wanted
  },
}
vi.stubGlobal('document', { documentElement: root })
const told = vi.hoisted(() => ({
  calls: [] as { mode: string; on: boolean }[],
  views: [] as { view: unknown; mode: string; on: boolean }[],
}))
const crate = vi.hoisted(() => ({ refuses: false, asked: [] as unknown[] }))
vi.mock('../../platform/src/tauri', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../platform/src/tauri')>()
  return {
    ...real,
    invoke: (command: string, args?: Record<string, unknown>) => {
      if (command !== 'interface_zoom_choose') return real.invoke(command, args)
      crate.asked.push(args?.factor)
      return crate.refuses ? Promise.reject(new Error('disk full')) : Promise.resolve()
    },
  }
})
vi.mock('@orden/editor', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@orden/editor')>()),
  setReadOnlyMode: (view: unknown, on: boolean) => {
    told.calls.push({ mode: 'read-only', on })
    told.views.push({ view, mode: 'read-only', on })
  },
  setSourceMode: (view: unknown, on: boolean) => {
    told.calls.push({ mode: 'source', on })
    told.views.push({ view, mode: 'source', on })
  },
  setModes: (_view: unknown, { vim }: { vim?: boolean }) => {
    if (vim !== undefined) told.calls.push({ mode: 'vim', on: vim })
  },
  modeEffects: (settings: { readOnly: boolean; source: boolean; vim: boolean }) => {
    told.calls.push({ mode: 'read-only', on: settings.readOnly })
    told.calls.push({ mode: 'source', on: settings.source })
    told.calls.push({ mode: 'vim', on: settings.vim })
    return []
  },
}))
const api = vi.hoisted(() => {
  const empty: Held = {}
  return {
    settings: async () => ({ settings: empty }),
    saveSettings: async (_token: string, _patch: Held) => ({ settings: empty }),
    signOut: async () => undefined,
  }
})
interface Held {
  conflicts?: string
  attachments?: string
  vim?: boolean
  mobileSeen?: boolean
  quietMarks?: boolean
  undatedInToday?: boolean
  canvasTurns?: boolean
  canvasTurnSnaps?: boolean
}
vi.mock('../../accounts/src/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../accounts/src/client')>()),
  api,
}))
function surface() {
  const view = {
    state: { readOnly: false },
    dispatch: () => undefined,
    focus: () => undefined,
    requestMeasure: () => undefined,
    contentDOM: { setAttribute: () => undefined },
    dom: {
      isConnected: false,
      style: { setProperty: () => undefined },
      classList: {
        toggle: () => undefined,
        remove: () => undefined,
        add: () => undefined,
      },
    },
  }
  return view as unknown as EditorView
}
let modes: typeof import('./modes.svelte').modes
await import('./modes.svelte')
const answers = { ...api }
function sending(): Held[] {
  const sent: Held[] = []
  api.saveSettings = async (_token, patch) => {
    sent.push(patch)
    return { settings: {} }
  }
  return sent
}
async function restarted() {
  vi.resetModules()
  const store = (await import('./modes.svelte')).modes
  store.restore()
  return store
}
beforeEach(async () => {
  localStorage.clear()
  Object.assign(api, answers)
  told.calls = []
  told.views = []
  modes = await restarted()
})
describe('what this version does not know', () => {
  const kept = () => JSON.parse(localStorage.getItem('orden:modes') ?? '{}') as Record<string, unknown>
  test('a setting another version wrote is no setting here, and is still there after a change', async () => {
    const other = { glassesBreak: 3, ligatures: 'all', somethingNew: { deep: [1] } }
    localStorage.setItem('orden:modes', JSON.stringify({ ...other, numbers: true }))
    const back = await restarted()
    expect(back.numbers).toBe(true)
    for (const name of Object.keys(other)) expect(name in back, name).toBe(false)
    back.set('vim', true)
    expect(kept()).toMatchObject({ ...other, numbers: true, vim: true })
  })
  test('a value another version wrote reads as the default, and only a change of that setting replaces it', async () => {
    localStorage.setItem('orden:modes', JSON.stringify({ keepVersions: 90, frame: 'system' }))
    const back = await restarted()
    expect(back.keepVersions).toBe(30)
    back.set('vim', true)
    expect(kept()).toMatchObject({ keepVersions: 90, frame: 'system' })
    back.set('keepVersions', 365)
    expect(kept()).toMatchObject({ keepVersions: 365, frame: 'system' })
  })
  test('is not taken from the account', async () => {
    Object.assign(api, { settings: async () => ({ settings: { silent: true, glassesBreak: 5, vim: true } }) })
    await modes.adopt('token' as never)
    expect(modes.vim).toBe(true)
    expect(kept()).not.toHaveProperty('silent')
    expect(kept()).not.toHaveProperty('glassesBreak')
  })
})
describe('a setting that does not change', () => {
  test('is not written, nor said to the account', async () => {
    const sent = sending()
    const wrote = vi.spyOn(localStorage, 'setItem')
    Object.assign(api, { settings: async () => ({ settings: { opencode: { model: 'one' } } }) })
    modes.set('zoom', 1)
    modes.set('conflicts', 'both')
    expect(wrote).not.toHaveBeenCalled()
    await modes.adopt('token' as never)
    expect(sent).toEqual([])
    const writes = () => wrote.mock.calls.filter(([key]) => key === 'orden:modes').length
    expect(writes()).toBe(1)
    await modes.adopt('token' as never)
    expect(writes()).toBe(1)
    wrote.mockRestore()
  })
})
describe('smart punctuation', () => {
  test('stays off for a reader who never chose', async () => {
    localStorage.setItem('orden:modes', JSON.stringify({ numbers: true }))
    expect((await restarted()).punctuation).toBe(false)
  })
  test('and stays on for one who turned it on', async () => {
    localStorage.setItem('orden:modes', JSON.stringify({ punctuation: true }))
    expect((await restarted()).punctuation).toBe(true)
  })
})
describe('modal editing', () => {
  test('reaches every editor on the page, not only the one it was toggled at', () => {
    modes.apply(surface())
    told.calls = []
    modes.toggle('vim', surface())
    expect(told.calls.filter((one) => one.mode === 'vim')).toEqual([
      { mode: 'vim', on: true },
      { mode: 'vim', on: true },
    ])
  })
  test('is put back on a view built later', () => {
    modes.toggle('vim')
    told.calls = []
    modes.apply(surface())
    expect(told.calls).toContainEqual({ mode: 'vim', on: true })
  })
  test('is said outright rather than flipped', () => {
    modes.set('vim', true)
    modes.set('vim', true)
    expect(modes.vim).toBe(true)
    told.calls = []
    modes.set('vim', true)
    expect(told.calls).toEqual([])
  })
  test('has no mode to show while it is off', () => {
    expect(modes.vimModeOf(surface())).toBeNull()
    expect(modes.vimModeOf(undefined)).toBeNull()
  })
  describe('only ever turns on by hand', () => {
    test('on a machine with nothing written down', () => {
      expect(modes.vim).toBe(false)
    })
    test('on a machine whose entry was written before there was such a setting', async () => {
      localStorage.setItem('orden:modes', JSON.stringify({ zoom: 1.1, numbers: true }))
      const store = await restarted()
      expect(store.vim).toBe(false)
    })
    test('on a machine that wrote it down as off', async () => {
      localStorage.setItem('orden:modes', JSON.stringify({ vim: false }))
      const store = await restarted()
      expect(store.vim).toBe(false)
    })
    test('with an entry that says null, which is not a choice either', async () => {
      localStorage.setItem('orden:modes', JSON.stringify({ vim: null }))
      const store = await restarted()
      expect(store.vim).toBe(false)
    })
    test('through a restart after every other mode was turned on', async () => {
      modes.toggle('punctuation')
      modes.toggle('numbers')
      modes.toggle('source')
      modes.set('conflicts', 'newest')
      const store = await restarted()
      expect(store.vim).toBe(false)
    })
    test('when a pane builds a fresh editor', () => {
      modes.apply(surface())
      expect(modes.vim).toBe(false)
      expect(told.calls).toContainEqual({ mode: 'vim', on: false })
      expect(told.calls).not.toContainEqual({ mode: 'vim', on: true })
    })
  })
  test('has a word for every mode it has', async () => {
    const { VIM_WORDS } = await import('./modes.svelte')
    expect(Object.values(VIM_WORDS)).toEqual(['NORMAL', 'INSERT', 'VISUAL', 'REPLACE'])
  })
})
describe('the pointing hand', () => {
  test('starts off and is said on the root for the stylesheet', async () => {
    expect(modes.hand).toBe(false)
    expect(root.dataset.pointer).toBeUndefined()
    modes.toggle('hand')
    expect(root.dataset.pointer).toBe('hand')
    expect((await restarted()).hand).toBe(true)
    modes = await restarted()
    modes.toggle('hand')
    expect(root.dataset.pointer).toBeUndefined()
  })
})
describe('source mode, per tab', () => {
  function tab(source = false) {
    return { source, written: 0 }
  }
  function showing(one: ReturnType<typeof tab>) {
    const view = surface()
    modes.apply(view)
    modes.shows(view, one, () => (one.written += 1))
    return view
  }
  function lastSource(view: EditorView): boolean | undefined {
    return told.views.filter((one) => one.view === view && one.mode === 'source').at(-1)?.on
  }
  test('turns in the one view it is asked of, even with the same note beside it', () => {
    const left = tab()
    const right = tab()
    const leftView = showing(left)
    const rightView = showing(right)
    modes.toggleSource(rightView)
    expect(right.source).toBe(true)
    expect(left.source).toBe(false)
    expect(modes.sourceIn(rightView)).toBe(true)
    expect(modes.sourceIn(leftView)).toBe(false)
    expect(lastSource(rightView)).toBe(true)
    expect(lastSource(leftView)).not.toBe(true)
  })
  test('writes the tab down and leaves where new tabs open alone', async () => {
    const one = tab()
    modes.toggleSource(showing(one))
    expect(one.written).toBe(1)
    expect(modes.source).toBe(false)
    expect((await restarted()).source).toBe(false)
  })
  test('does nothing where there is no editor to turn', () => {
    modes.toggleSource()
    modes.toggleSource(surface())
    expect(told.views.filter((one) => one.mode === 'source')).toEqual([])
  })
  test('dresses a view in the face of the tab it shows', () => {
    const raw = tab(true)
    const view = surface()
    modes.shows(view, raw, () => undefined)
    modes.apply(view)
    expect(modes.settingsFor(raw).source).toBe(true)
    expect(modes.settingsFor(tab()).source).toBe(false)
    expect(told.calls.at(-2)).toEqual({ mode: 'source', on: true })
  })
  test('starts a new tab where Settings says, and remembers that across a restart', async () => {
    const { Tab, opening } = await import('../../documents/src/api')
    const note = { kind: 'note' } as unknown as ConstructorParameters<typeof Tab>[0]
    expect(new Tab(note, 'p1').source).toBe(false)
    modes.toggle('source')
    expect(opening.source).toBe(true)
    expect(new Tab(note, 'p1').source).toBe(true)
    const restored = await restarted()
    const fresh = await import('../../documents/src/api')
    expect(restored.source).toBe(true)
    expect(new fresh.Tab(note, 'p1').source).toBe(true)
  })
  test('opens where the one switch for the window was left by an older build', async () => {
    localStorage.setItem('orden:modes', JSON.stringify({ source: true }))
    expect((await restarted()).source).toBe(true)
  })
})
describe('taking over what the account holds', () => {
  function heldAnswer(settings: Held) {
    let release: () => void = () => undefined
    const held = new Promise<void>((resolve) => {
      release = resolve
    })
    const settingsCall = async () => {
      await held
      return { settings }
    }
    return { release, settingsCall }
  }
  test('a change the account was not told of before a restart is sent first, not undone', async () => {
    const sent = sending()
    api.settings = async () => ({ settings: { quietMarks: false } })
    modes.toggle('quietMarks')
    expect(modes.quietMarks).toBe(true)
    modes = await restarted()
    await modes.adopt('token' as never)
    expect(sent).toEqual([expect.objectContaining({ quietMarks: true })])
  })
  test('keeps a change the account never heard across a restart, and sends it before reading', async () => {
    const sent: Held[] = []
    let server: Held = { conflicts: 'newest' }
    const accounts = await import('../../accounts/src/api')
    accounts.account.token = 'token'
    modes.set('conflicts', 'ask')
    const store = await restarted()
    ;(await import('../../accounts/src/api')).account.token = 'token'
    api.saveSettings = async (_token: string, patch: Held) => {
      sent.push(patch)
      server = { ...server, ...patch }
      return { settings: server }
    }
    api.settings = async () => ({ settings: server })
    await store.adopt('token' as never)
    expect(sent).toEqual([{ conflicts: 'ask' }])
    expect(store.conflicts).toBe('ask')
    sent.length = 0
    await (await restarted()).adopt('token' as never)
    expect(sent).toEqual([])
  })
  test('keeps what is owed to an account through a launch that does not know the account yet', async () => {
    const sent: Held[] = []
    let server: Held = { vim: false, conflicts: 'newest' }
    const signedIn = async (id: string | null) => {
      const { account } = await import('../../accounts/src/api')
      account.token = 'token'
      account.user = id === null ? null : ({ id } as typeof account.user)
    }
    await signedIn('u1')
    api.saveSettings = async () => {
      throw new Error('offline')
    }
    modes.set('vim', true)
    await new Promise((resolve) => setTimeout(resolve, 0))
    const store = await restarted()
    await signedIn(null)
    store.set('conflicts', 'ask')
    await signedIn('u1')
    api.saveSettings = async (_token: string, patch: Held) => {
      sent.push(patch)
      server = { ...server, ...patch }
      return { settings: server }
    }
    api.settings = async () => ({ settings: server })
    await store.adopt('token' as never)
    expect(sent).toEqual([{ vim: true, conflicts: 'ask' }])
    expect(store.vim).toBe(true)
    expect(store.conflicts).toBe('ask')
    const { account } = await import('../../accounts/src/api')
    account.token = null
    account.user = null
  })
  test('keeps a change made while signed out on this device, and takes the account’s at sign-in', async () => {
    const sent: Held[] = []
    const { account } = await import('../../accounts/src/api')
    await account.restore()
    modes.set('conflicts', 'ask')
    const store = await restarted()
    api.saveSettings = async (_token: string, patch: Held) => {
      sent.push(patch)
      return { settings: {} }
    }
    api.settings = async () => ({ settings: { conflicts: 'newest' } })
    await store.adopt('token' as never)
    expect(sent).toEqual([])
    expect(store.conflicts).toBe('newest')
  })
  test('lets go of a change the account turned down, and hears the account again', async () => {
    const { ApiError } = await import('../../accounts/src/client')
    let server: Held = { vim: false }
    api.saveSettings = async (_token: string, patch: Held) => {
      if (patch.conflicts === 'ask') throw new ApiError(400, 'refused', { error: 'refused' })
      server = { ...server, ...patch }
      return { settings: server }
    }
    api.settings = async () => ({ settings: server })
    const { account } = await import('../../accounts/src/api')
    account.token = 'token'
    modes.set('conflicts', 'ask')
    await modes.adopt('token' as never)
    account.token = null
    server = { ...server, vim: true }
    const store = await restarted()
    await store.adopt('token' as never)
    expect(store.vim).toBe(true)
  })
  test.each([
    [{ quietMarks: true }, 'quietMarks', true],
    [{ canvasTurns: false, canvasTurnSnaps: false, quietMarks: true }, 'quietMarks', true],
    [{ conflicts: 'newest' }, 'conflicts', 'newest'],
    [{ conflicts: 'vault' }, 'conflicts', 'both'],
    [{ undatedInToday: false, quietMarks: true }, 'quietMarks', true],
  ] as [Held, string, unknown][])('takes %j from the account as %s %j', async (settings, key, value) => {
    api.settings = async () => ({ settings })
    await modes.adopt('token' as never)
    expect((modes as unknown as Record<string, unknown>)[key]).toBe(value)
    expect('undatedInToday' in modes).toBe(false)
  })
  test('deletes the OpenAI key the glasses kept on the account before they asked the default AI account', async () => {
    const removed: string[] = []
    api.settings = async () => ({ settings: {}, key: { set: true, tail: '4f2a' } })
    Object.assign(api, { removeAskKey: async (token: string) => void removed.push(token) })
    await modes.adopt('token' as never)
    expect(removed).toEqual(['token'])
    api.settings = async () => ({ settings: {}, key: { set: false, tail: '' } })
    await modes.adopt('token' as never)
    expect(removed).toEqual(['token'])
  })
  test('says nothing about modal editing unless the account does', async () => {
    for (const settings of [{}, { quietMarks: true }, { conflicts: 'ask' }] as Held[]) {
      const store = await restarted()
      api.settings = async () => ({ settings })
      await store.adopt('token' as never)
      expect(store.vim, JSON.stringify(settings)).toBe(false)
    }
  })
  test('leaves modal editing off for an account that wrote it down as off', async () => {
    api.settings = async () => ({ settings: { vim: false } })
    await modes.adopt('token' as never)
    expect(modes.vim).toBe(false)
    expect(told.calls).not.toContainEqual({ mode: 'vim', on: true })
  })
  test('brings modal editing another machine turned on', async () => {
    api.settings = async () => ({ settings: { vim: true } })
    modes.apply(surface())
    told.calls = []
    await modes.adopt('token' as never)
    expect(modes.vim).toBe(true)
    expect(told.calls).toContainEqual({ mode: 'vim', on: true })
  })
  test('leaves a folder chosen while the answer was in the air', async () => {
    const { release, settingsCall } = heldAnswer({ conflicts: 'newest' })
    api.settings = settingsCall
    const adopted = modes.adopt('token' as never)
    modes.set('conflicts', 'ask')
    release()
    await adopted
    expect(modes.conflicts).toBe('ask')
  })
  test('carries up what was decided before the session came back', async () => {
    const patches = sending()
    api.settings = async () => ({ settings: {} })
    modes.toggle('quietMarks')
    expect(modes.quietMarks).toBe(true)
    expect(patches).toEqual([])
    await modes.adopt('token' as never)
    expect(patches).toEqual([{ quietMarks: true }])
  })
  test('and keeps owing it where the account could not be reached', async () => {
    const patches: Held[] = []
    api.saveSettings = async (_token: string, patch: Held) => {
      patches.push(patch)
      throw new Error('offline')
    }
    api.settings = async () => {
      throw new Error('offline')
    }
    modes.toggle('quietMarks')
    expect(await modes.adopt('token' as never)).toBeNull()
    expect(patches).toEqual([{ quietMarks: true }])
    api.saveSettings = async (_token: string, patch: Held) => {
      patches.push(patch)
      return { settings: {} }
    }
    api.settings = async () => ({ settings: {} })
    await modes.adopt('token' as never)
    expect(patches).toEqual([{ quietMarks: true }, { quietMarks: true }])
  })
  test('owes nothing to the next account once the session that could not be reached signs out', async () => {
    const patches: [string, Held][] = []
    api.saveSettings = async (token: string, patch: Held) => {
      patches.push([token, patch])
      throw new Error('offline')
    }
    api.settings = async () => {
      throw new Error('offline')
    }
    modes.toggle('quietMarks')
    expect(await modes.adopt('first' as never)).toBeNull()
    const { account } = await import('../../accounts/src/account.svelte')
    await account.signOut()
    api.saveSettings = async (token: string, patch: Held) => {
      patches.push([token, patch])
      return { settings: {} }
    }
    api.settings = async () => ({ settings: {} })
    await modes.adopt('second' as never)
    expect(patches).toEqual([['first', { quietMarks: true }]])
  })
  test('takes nothing from an account whose answer comes after it signed out', async () => {
    const { release, settingsCall } = heldAnswer({ vim: true, quietMarks: true })
    const { account, SignIn } = await import('../../accounts/src/api')
    account.token = 'first'
    const me = new SignIn('first', () => account.token)
    api.settings = () => me.ask(settingsCall)
    const adopted = modes.adopt(me)
    await account.signOut()
    release()
    expect(await adopted).toBeNull()
    expect(modes.vim).toBe(false)
    expect(modes.quietMarks).toBe(false)
  })
  test('a setting the account refuses stays on the device, and holds back none of the rest (#1800)', async () => {
    const { ApiError } = await import('../../accounts/src/api')
    const patches: Held[] = []
    api.saveSettings = async (_token: string, patch: Held) => {
      patches.push(patch)
      if ('highlightTone' in patch) throw new ApiError(400, 'refused', { error: 'refused' })
      return { settings: {} }
    }
    api.settings = async () => ({ settings: {} })
    modes.set('highlightTone', 2)
    modes.toggle('quietMarks')
    await modes.adopt('token' as never)
    expect(patches.at(-1)).toEqual({ quietMarks: modes.quietMarks })
    expect(modes.highlightTone).toBe(2)
    patches.length = 0
    modes.set('vim', true)
    await modes.adopt('token' as never)
    expect(patches).toEqual([{ vim: true }])
  })
  describe('a phone or a tablet on the account (#2581)', () => {
    async function adoptedOn(device: 'desktop' | 'phone', account: Held) {
      const patches = sending()
      api.settings = async () => ({ settings: account })
      const { viewport } = await import('../../ui-kit/src/viewport.svelte')
      viewport.device = device
      await modes.adopt('token' as never)
      return patches
    }
    test('is not said to the account by a phone', async () => {
      expect(await adoptedOn('phone', {})).toEqual([])
    })
    test('and the mark an older phone left there is let go of', async () => {
      expect(await adoptedOn('desktop', { mobileSeen: true })).toEqual([])
      expect('mobileSeen' in modes).toBe(false)
      expect(localStorage.getItem('orden:modes') ?? '').not.toContain('mobileSeen')
    })
  })
})
describe('the paper new notebooks start on', () => {
  test('is A4 until somebody says otherwise', () => {
    expect(modes.pagesPaper).toBe('a4')
  })
  test('is whichever of the three they chose, and is remembered', async () => {
    modes.set('pagesPaper', 'letter')
    expect(modes.pagesPaper).toBe('letter')
    expect((await restarted()).pagesPaper).toBe('letter')
    modes.set('pagesPaper', 'long')
    expect((await restarted()).pagesPaper).toBe('long')
  })
  test('and a word nobody wrote is A4 again', async () => {
    localStorage.setItem('orden:modes', JSON.stringify({ pagesPaper: 'foolscap' }))
    expect((await restarted()).pagesPaper).toBe('a4')
  })
})
describe('the window’s own frame, away from a Linux desktop', () => {
  test('is Orden’s own, said on the root', () => {
    expect(modes.frame).toBe('orden')
    expect(modes.worn).toBe('orden')
    expect(root.dataset.frame).toBe('orden')
  })
  test('cannot be changed, and a kept choice of the system’s is let be', async () => {
    expect(await modes.setFrame('system')).toBe(false)
    expect(modes.frame).toBe('orden')
    localStorage.setItem('orden:modes', JSON.stringify({ frame: 'system' }))
    const again = await restarted()
    expect(again.frame).toBe('orden')
    expect(root.dataset.frame).toBe('orden')
  })
})
describe('the faces to read in', () => {
  test('are the app’s own until one is chosen', () => {
    expect(modes.fonts).toEqual({ ui: '', content: '', mono: '' })
  })
  test('go in front of the stack each is for, and come away with nothing', () => {
    modes.setFont('content', 'Literata')
    expect(styled.get('--font-content-chosen')).toBe('"Literata",')
    modes.setFont('content', '')
    expect(styled.get('--font-content-chosen')).toBe('')
  })
  test('are remembered across a restart, each in its own place', async () => {
    modes.setFont('mono', 'JetBrains Mono')
    modes.setFont('ui', 'Inter')
    const again = await restarted()
    expect(again.fonts).toEqual({ ui: 'Inter', content: '', mono: 'JetBrains Mono' })
    expect(styled.get('--font-mono-chosen')).toBe('"JetBrains Mono",')
  })
  test('are names and nothing a stylesheet would read as its own', () => {
    expect(familyName('  Noto   Sans  ')).toBe('Noto Sans')
    expect(familyName('Source Code Pro')).toBe('Source Code Pro')
    expect(familyName('思源黑体')).toBe('思源黑体')
    for (const bad of ['', 'a"; } body { color: red', "Fira'", 'x;y', '\\66 oo', 4, null]) {
      expect(familyName(bad)).toBe('')
    }
  })
})
describe('the interface zoom', () => {
  test('is worn once the crate has kept it', async () => {
    crate.refuses = false
    await modes.setInterfaceZoom(1.25)
    expect(crate.asked.at(-1)).toBe(1.25)
    expect(modes.interfaceZoom).toBe(1.25)
  })
  test('a write the crate refused changes nothing, and is no unhandled rejection', async () => {
    crate.refuses = false
    await modes.setInterfaceZoom(1.1)
    crate.refuses = true
    await expect(modes.setInterfaceZoom(1.5)).resolves.toBeUndefined()
    expect(modes.interfaceZoom).toBe(1.1)
    crate.refuses = false
  })
})
describe('a step from wherever a slider left it', () => {
  test('goes the way it was asked, to the next step that way', () => {
    modes.set('width', 55)
    modes.step('width', 1)
    expect(modes.width).toBe(60)
    modes.set('width', 55)
    modes.step('width', -1)
    expect(modes.width).toBe(50)
    modes.set('lineHeight', 1.9)
    modes.step('lineHeight', 1)
    expect(modes.lineHeight).toBe(2)
    modes.set('lineHeight', 1.9)
    modes.step('lineHeight', -1)
    expect(modes.lineHeight).toBe(1.85)
  })
  test('and stays put past the last step rather than coming back', () => {
    modes.set('width', 30)
    modes.step('width', -1)
    expect(modes.width).toBe(30)
    modes.set('lineHeight', 2.2)
    modes.step('lineHeight', 1)
    expect(modes.lineHeight).toBe(2.2)
  })
  test('and from a step itself, is the next one as before', () => {
    modes.set('width', 42)
    modes.step('width', 1)
    expect(modes.width).toBe(48)
    modes.step('width', 1)
    modes.step('width', 1)
    modes.step('width', 1)
    expect(modes.width).toBe(80)
    modes.set('zoom', 1)
    modes.step('zoom', 1)
    expect(modes.zoom).toBe(1.1)
    modes.step('zoom', -1)
    modes.step('zoom', -1)
    expect(modes.zoom).toBe(0.9)
    modes.set('zoom', 1)
  })
})
describe('another account in the same window (#2344)', () => {
  async function accounts(server: Record<string, Record<string, unknown>>) {
    const { account } = await import('../../accounts/src/account.svelte')
    const line = { offline: false }
    Object.assign(api, {
      saveSettings: async (by: By, patch: Record<string, unknown>) => {
        if (line.offline) throw new Error('offline')
        const who = typeof by === 'string' ? by : by.lend((token) => token)
        server[who] = { ...server[who], ...patch }
        return { settings: server[who] }
      },
      settings: async (token: string) => {
        if (line.offline) throw new Error('offline')
        return { settings: server[token] ?? {} }
      },
      signOut: async () => undefined,
    })
    const signedIn = async (who: string) => {
      await account.signOut()
      account.token = who
      account.user = { id: who } as typeof account.user
      return modes.adopt(who as never)
    }
    const done = () => {
      account.token = null
      account.user = null
    }
    return { line, signedIn, done }
  }
  test('shows its own settings or the defaults and none of the last account’s, and the same account again keeps its own', async () => {
    const server: Record<string, Record<string, unknown>> = { alice: {}, bob: { quietMarks: true } }
    const { line, signedIn, done } = await accounts(server)
    const saved = () => JSON.parse(localStorage.getItem('orden:modes') ?? '{}') as Record<string, unknown>
    modes.apply(surface())
    await signedIn('alice')
    modes.set('vim', true)
    modes.set('conflicts', 'newest')
    await modes.adopt('alice' as never)
    expect(server.alice).toMatchObject({ vim: true, conflicts: 'newest' })
    told.calls = []
    await signedIn('bob')
    expect(modes.vim).toBe(false)
    expect(modes.conflicts).toBe('both')
    expect(modes.quietMarks).toBe(true)
    expect(told.calls).toContainEqual({ mode: 'vim', on: false })
    expect(saved()).toMatchObject({ vim: false, conflicts: 'both', quietMarks: true })
    modes.set('vim', true)
    await modes.adopt('bob' as never)
    line.offline = true
    await signedIn('bob')
    expect(modes.vim).toBe(true)
    expect(modes.quietMarks).toBe(true)
    line.offline = false
    await signedIn('alice')
    expect(modes.vim).toBe(true)
    expect(modes.conflicts).toBe('newest')
    expect(modes.quietMarks).toBe(false)
    done()
  })
  test('what an account still owes from this device comes back with it and reaches it as it was, not as the next account left it', async () => {
    const server: Record<string, Record<string, unknown>> = {}
    const { line, signedIn, done } = await accounts(server)
    await signedIn('alice')
    line.offline = true
    modes.set('highlightTone', 2)
    modes.toggle('quietMarks')
    await new Promise((resolve) => setTimeout(resolve, 0))
    line.offline = false
    await signedIn('bob')
    expect(modes.highlightTone).toBeNull()
    expect(modes.quietMarks).toBe(false)
    modes.set('remindBefore', 15)
    await modes.adopt('bob' as never)
    expect(server.bob).toMatchObject({ remindBefore: 15 })
    line.offline = true
    await signedIn('alice')
    expect(modes.highlightTone).toBe(2)
    expect(modes.quietMarks).toBe(true)
    line.offline = false
    await modes.adopt('alice' as never)
    expect(server.alice).toEqual({ highlightTone: 2, quietMarks: true })
    expect(modes.highlightTone).toBe(2)
    expect(modes.quietMarks).toBe(true)
    done()
  })
  test('asking before several files change is turned off for one kind on every device of the account, and on for the next account', async () => {
    const server: Record<string, Record<string, unknown>> = {}
    const { signedIn, done } = await accounts(server)
    await signedIn('alice')
    modes.set('confirmMove', false)
    await modes.adopt('alice' as never)
    expect(server.alice).toEqual({ confirmMove: false })
    await signedIn('bob')
    expect(modes.confirmMove).toBe(true)
    await signedIn('alice')
    expect(modes.confirmMove).toBe(false)
    expect(modes.confirmDelete).toBe(true)
    modes.set('confirmMove', true)
    await modes.adopt('alice' as never)
    expect(server.alice).toEqual({ confirmMove: true })
    done()
  })
})
describe('the line width', () => {
  test('is the chosen one after a restart, also where an older version had it as its default', async () => {
    modes.set('width', 42)
    expect((await restarted()).width).toBe(42)
  })
})
describe('a read-only switch for the whole device, which is gone (#2625)', () => {
  test('leaves only a page locked or archived to make a note read-only', () => {
    expect('readOnly' in modes).toBe(false)
    expect(modes.settings.readOnly).toBe(false)
  })
})
