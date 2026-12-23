import { afterEach, describe, expect, test } from 'vitest'
import type { Component } from 'svelte'
import { TAB_KINDS, type TabKind } from '@orden/contracts'

const { canvasSurface, drawnAs, registerSurfaces, sheets, tabSurfaces, tasksPanel, tabOverviewLayer } =
  await import('../src/api')
const NOTHING = (() => undefined) as unknown as Component
const gone: (() => void)[] = []
afterEach(() => {
  for (const one of gone.splice(0)) one()
})
describe('a surface a module registers', () => {
  test('is drawn from what the module handed in', async () => {
    gone.push(registerSurfaces({ tasks: () => Promise.resolve({ default: NOTHING }) }))
    expect(await tasksPanel()).toBe(NOTHING)
  })
  test('and one no module registered is refused, not waited on', async () => {
    await expect(canvasSurface()).rejects.toThrow("'canvas'")
  })
})
describe('a sheet asked for through contracts', () => {
  test('opens the latched door the app draws', async () => {
    gone.push(registerSurfaces({ overview: () => Promise.resolve({ default: NOTHING }) }))
    expect(tabOverviewLayer.asked).toBeNull()
    await sheets.ask('overview')
    expect(await tabOverviewLayer.asked).toBe(NOTHING)
  })
})
describe('the surface a tab is drawn as', () => {
  const tab = (kind: TabKind, path: string | null = `a.${kind}`, reading = false) => ({ kind, path, reading })
  test('is none for a note, its reading view while it is read, and the todos board for a view of no file', () => {
    expect(drawnAs(tab('note'))).toBeNull()
    expect(drawnAs(tab('note', 'a.md', true))).toBe('reading')
    expect(drawnAs(tab('view', null))).toBe('todos')
    expect(drawnAs(tab('view'))).toBe('view')
  })
  test('is none for an explorer while the explorer is off, as it starts, and the chat panel for a chat', () => {
    expect(drawnAs(tab('explorer'))).toBeNull()
    expect(drawnAs(tab('chat'))).toBe('chat')
  })
  test('is its own kind for every other kind, each with a loader', () => {
    expect(drawnAs(tab('waiting'))).toBeNull()
    const rest = TAB_KINDS.filter((kind) => !['note', 'view', 'explorer', 'chat', 'waiting'].includes(kind))
    expect(rest.map((kind) => drawnAs(tab(kind)))).toEqual(rest)
    for (const kind of rest) expect((tabSurfaces as Record<string, unknown>)[kind], kind).toBeTypeOf('function')
  })
})
