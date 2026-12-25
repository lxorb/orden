import { mergedOver } from '@orden/markdown/canvas-merge'
import { stampedArrival } from '@orden/markdown/canvas-stamp'
import { planeIsEmpty, pushPlane, readPlane, rootsOf } from '@orden/rooms/plane'
import { walked } from '@orden/rooms/walk'
import * as Y from 'yjs'
import { type Canvas, emptyCanvas } from '@orden/markdown/canvas'
import type { PlaneSurface, Pushed, SharedPlane } from '@orden/markdown/plane'
import { mergedOn } from '@orden/sync-core'
import { HERE } from './door'

const JOINED = 'joined'
const STACK = ['stack-item-added', 'stack-item-popped', 'stack-cleared'] as const
export class PlaneBinding implements SharedPlane {
  private readonly history: Y.UndoManager
  private readonly watched: Y.Map<unknown>[]
  constructor(
    private readonly doc: Y.Doc,
    private readonly surface: PlaneSurface,
    readonly hand: SharedPlane['hand'],
    was: Canvas | null,
    private readonly by = JOINED,
  ) {
    if (was) {
      surface.follow()
      const theirs = planeIsEmpty(doc) ? null : readPlane(doc)
      const both = theirs ? unchanged(met(was, surface.canvas, theirs), theirs) : surface.canvas
      doc.transact(() => pushPlane(doc, theirs ?? emptyCanvas(), both), by)
    }
    surface.arrived(readPlane(doc))
    this.watched = rootsOf(doc)
    this.history = new Y.UndoManager(this.watched, {
      trackedOrigins: new Set([HERE]),
      captureTimeout: Infinity,
    })
    for (const change of STACK) this.history.on(change, this.told)
    for (const map of this.watched) map.observeDeep(this.heard)
    surface.shared = this
  }
  push(before: Canvas, after: Canvas, how: Pushed = 'step') {
    if (how === 'step') this.history.stopCapturing()
    this.doc.transact(() => pushPlane(this.doc, before, after), how === 'aside' ? this.by : HERE)
  }
  undo(): boolean {
    return walked(this.doc, this.history, 'undo', this.by)
  }
  redo(): boolean {
    return walked(this.doc, this.history, 'redo', this.by)
  }
  part() {
    for (const map of this.watched) map.unobserveDeep(this.heard)
    for (const change of STACK) this.history.off(change, this.told)
    this.history.destroy()
    if (this.surface.shared === this) this.surface.shared = null
    this.surface.handsAre([])
  }
  private readonly told = () => {
    this.surface.historyIs({ undo: this.history.canUndo(), redo: this.history.canRedo() })
  }
  private readonly heard = (events: Y.YEvent<Y.AbstractType<unknown>>[]) => {
    if (events[0]?.transaction.origin === HERE) return
    const ids = changedIn(events)
    if (ids.size) this.surface.arrived(readPlane(this.doc, this.surface.canvas, ids))
  }
}
function met(was: Canvas, ours: Canvas, theirs: Canvas): Canvas {
  return mergedOver(was, stampedArrival(was, ours).canvas, stampedArrival(was, theirs).canvas, mergedOn)
}
function unchanged(together: Canvas, theirs: Canvas): Canvas {
  const held = new Map<string, unknown>()
  for (const thing of [...theirs.nodes, ...theirs.edges, ...theirs.ink]) held.set(thing.id, thing)
  const same = <T extends { id: string }>(thing: T): T => {
    const one = held.get(thing.id)
    return one !== undefined && JSON.stringify(one) === JSON.stringify(thing) ? (one as T) : thing
  }
  return {
    ...together,
    nodes: together.nodes.map(same),
    edges: together.edges.map(same),
    ink: together.ink.map(same),
  }
}
function changedIn(events: readonly Y.YEvent<Y.AbstractType<unknown>>[]): Set<string> {
  const ids = new Set<string>()
  for (const event of events) {
    const [first] = event.path
    if (typeof first === 'string') {
      ids.add(first)
      continue
    }
    for (const key of event.changes.keys.keys()) ids.add(key)
  }
  return ids
}
