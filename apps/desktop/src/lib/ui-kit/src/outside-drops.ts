import { every, fileBytes, mimeOfPath, UNKNOWN_TYPE, nameOf } from '../../platform/src/api'
import { hearHere } from '../../windows/src/api'
import { carriedNothing, carryFromSystem } from './drag-paths'

interface At {
  x: number
  y: number
}
interface Said extends At {
  drag: number
  paths: string[]
}
interface Held {
  drag: number
  paths: readonly string[]
  target: Element | null
  x: number
  y: number
  taken: boolean
  rest: () => void
}
const AT_REST = 350
export interface Engine {
  read: (path: string) => Promise<Uint8Array>
  ratio: () => number
}
const here: Engine = { read: fileBytes, ratio: () => window.devicePixelRatio || 1 }
function typeOf(path: string): string {
  return mimeOfPath(path) ?? UNKNOWN_TYPE
}
type Holding = 'hover' | 'paths' | readonly File[]
function holding({ drag, paths }: Held, what: Holding, effect: DataTransfer['dropEffect'] = 'none'): DataTransfer {
  const transfer = new DataTransfer()
  Object.defineProperties(transfer, {
    effectAllowed: { value: 'copy', writable: true },
    dropEffect: { value: effect, writable: true },
  })
  if (typeof what === 'string') carryFromSystem(transfer, paths, drag)
  if (what === 'hover') {
    for (const path of paths) {
      transfer.items.add(new File([], nameOf(path), { type: typeOf(path) }))
    }
  }
  if (typeof what !== 'string') for (const one of what) transfer.items.add(one)
  return transfer
}
function said(
  type: string,
  target: Element,
  transfer: DataTransfer,
  at: { x: number; y: number },
  related: Element | null = null,
): boolean {
  return target.dispatchEvent(
    new DragEvent(type, {
      bubbles: true,
      cancelable: type !== 'dragleave',
      composed: true,
      view: window,
      dataTransfer: transfer,
      relatedTarget: related,
      clientX: at.x,
      clientY: at.y,
      screenX: at.x + window.screenX,
      screenY: at.y + window.screenY,
    }),
  )
}
export class OutsideDrops {
  private held: Held | null = null
  constructor(private readonly engine: Engine = here) {}
  entered(event: Said) {
    this.left()
    const paths = event.paths.filter((one) => one.length > 0)
    if (!paths.length) return
    const rest = every(() => this.step(), AT_REST)
    this.held = { drag: event.drag, paths, target: null, x: 0, y: 0, taken: false, rest }
    this.moved(event)
  }
  moved({ x, y }: At) {
    const held = this.held
    if (!held) return
    const ratio = this.engine.ratio()
    held.x = x / ratio
    held.y = y / ratio
    this.step()
  }
  left() {
    const held = this.held
    if (!held) return
    this.held = null
    held.rest()
    if (held.target) said('dragleave', held.target, holding(held, 'hover'), held)
    carriedNothing()
  }
  async dropped(event: Said): Promise<void> {
    if (!this.held) this.entered(event)
    else this.moved(event)
    const held = this.held
    if (!held) return
    this.held = null
    held.rest()
    const { target, paths } = held
    try {
      if (!target) return
      if (!held.taken) {
        said('dragleave', target, holding(held, 'hover'), held)
        return
      }
      if (!said('drop', target, holding(held, 'paths'), held)) return
      const files = await filesAt(paths, this.engine.read)
      if (files.length && target.isConnected) said('drop', target, holding(held, files), held)
    } finally {
      carriedNothing()
    }
  }
  private step() {
    const held = this.held
    if (!held) return
    const under = document.elementFromPoint(held.x, held.y)
    const transfer = holding(held, 'hover')
    if (under !== held.target) {
      const was = held.target
      if (under) said('dragenter', under, transfer, held, was)
      if (was) said('dragleave', was, transfer, held, under)
      held.target = under
    }
    if (!under) {
      held.taken = false
      return
    }
    const over = holding(held, 'hover', 'copy')
    held.taken = !said('dragover', under, over, held) && over.dropEffect !== 'none'
  }
}
export async function filesAt(
  paths: readonly string[],
  read: (path: string) => Promise<Uint8Array> = here.read,
): Promise<File[]> {
  const files = await Promise.all(
    paths.map(async (path) => {
      const bytes = await read(path).catch(() => null)
      return bytes ? new File([bytes as Uint8Array<ArrayBuffer>], nameOf(path), { type: typeOf(path) }) : null
    }),
  )
  return files.filter((one): one is File => one !== null)
}
export async function hearOutsideDrops(): Promise<() => void> {
  const drops = new OutsideDrops()
  const deaf = await hearHere('orden://system-drag', (said) => {
    if (said.phase === 'enter') drops.entered(said)
    else if (said.phase === 'over') drops.moved(said)
    else if (said.phase === 'drop') void drops.dropped(said)
    else drops.left()
  })
  return () => {
    drops.left()
    deaf()
  }
}
