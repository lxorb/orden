import { expect, test } from 'vitest'
import { type Frame, type HeldTab, pane, panesIn, settled, settledAll, withSplit } from './pane-tree'

const PANES = 4
function everyFrame(): Frame[] {
  const all = new Map<string, Frame>()
  const next: Frame[] = [pane('0')]
  for (let frame = next.pop(); frame; frame = next.pop()) {
    const panes = panesIn(frame)
    const shape = JSON.stringify(frame, (key, value: unknown) => (key === 'id' ? undefined : value))
    if (all.has(shape)) continue
    all.set(shape, frame)
    if (panes.length === PANES) continue
    for (const { id } of panes)
      for (const along of ['row', 'column'] as const)
        for (const near of [true, false])
          next.push(withSplit(frame, id, along, pane(`${panes.length}`), `s${panes.length}`, near))
  }
  return [...all.values()]
}
const strips = [0, 1, 2].flatMap((strip) => [0, 1, 2].map((kept) => ({ strip, kept })))
function tabsOf(paneId: string, { strip, kept }: { strip: number; kept: number }): HeldTab[] {
  const some = (count: number, essential: string | null) =>
    Array.from({ length: count }, (_, at) => ({ id: `${paneId}${essential ?? 'strip'}${at}`, paneId, essential }))
  return [...some(strip, null), ...some(kept, 'kept')]
}
test('whatever leaves a pane, every tab stands in one pane, no pane beside others is empty, and each shows its own', () => {
  let seen = 0
  for (const frame of everyFrame()) {
    const ids = panesIn(frame).map((one) => one.id)
    for (const left of ids)
      for (const holds of strips)
        for (const front of [null, 'gone', ...tabsOf(left, holds).map((one) => one.id)])
          for (const focusedId of ids) {
            const now = structuredClone(frame)
            const tabs = ids.flatMap((id) => tabsOf(id, id === left ? holds : { strip: 1, kept: 0 }))
            for (const one of panesIn(now)) one.activeTabId = one.id === left ? front : `${one.id}strip0`
            const was = structuredClone(now)
            const desk = settled({ frame: now, focusedId }, left, tabs, (strip) => strip.at(-1) ?? null)
            const panes = panesIn(desk.frame)
            const stays = panes.some((one) => one.id === left)
            const empty = holds.strip === 0 && !front?.startsWith(`${left}kept`)
            expect(stays).toBe(!empty || ids.length === 1)
            expect(panes.map((one) => one.id)).toEqual(ids.filter((id) => stays || id !== left))
            expect(panes.some((one) => one.id === desk.focusedId)).toBe(true)
            if (stays || focusedId !== left) expect(desk.focusedId).toBe(focusedId)
            for (const tab of tabs) expect(panes.filter((one) => one.id === tab.paneId)).toHaveLength(1)
            for (const one of panes) {
              const before = panesIn(was).find((other) => other.id === one.id)?.activeTabId ?? null
              const held = tabs.some((tab) => tab.id === before && tab.paneId === one.id)
              if (held || before === null) expect(one.activeTabId).toBe(before)
              else expect(one.activeTabId).toBe(holds.strip ? `${one.id}strip${holds.strip - 1}` : null)
            }
            seen += 1
          }
  }
  expect(seen).toBeGreaterThan(10_000)
})
test('a whole window settles to the panes that hold something, or to one', () => {
  for (const frame of everyFrame()) {
    const ids = panesIn(frame).map((one) => one.id)
    for (let full = 0; full < 2 ** ids.length; full += 1) {
      const kept = ids.filter((_, at) => full & (1 << at))
      const tabs = kept.flatMap((id) => tabsOf(id, { strip: 1, kept: 0 }))
      const desk = settledAll({ frame: structuredClone(frame), focusedId: ids[0] ?? '' }, tabs, () => null)
      expect(panesIn(desk.frame).map((one) => one.id)).toEqual(kept.length ? kept : ids.slice(-1))
    }
  }
})
