import { type InkTool } from '@orden/markdown/canvas'
import { drawnWidth, nibFor, pens } from './pens.svelte'
import { DEFAULT_INK, puts, type Tool } from '../../plane/src/api'

export const HOLD = 250
interface Held {
  code: string
  repeat?: boolean
  timeStamp: number
}
class Tools {
  which = $state<Tool>('select')
  colour = $state<string>(DEFAULT_INK)
  inkAt(scale: number): { tool: InkTool; size: number; color: string; opacity: number; unit?: number } {
    const nib = pens.current
    return {
      tool: nib.tool,
      size: drawnWidth(nib.size, scale),
      color: nib.colour,
      opacity: nib.opacity,
      ...(scale > 1 ? { unit: 1 / scale } : {}),
    }
  }
  choose(tool: Tool) {
    this.which = tool
  }
  private spring: { code: string; was: Tool; at: number; used: boolean } | null = null
  pressed(tool: Tool, key: Held) {
    if (key.repeat) return
    this.spring =
      tool === 'lasso' && this.which !== tool
        ? { code: key.code, was: this.which, at: key.timeStamp, used: false }
        : null
    this.choose(tool)
  }
  used() {
    if (this.spring) this.spring.used = true
  }
  released(key: Held) {
    const spring = this.spring
    if (spring?.code !== key.code) return
    this.spring = null
    if (this.which !== 'lasso') return
    if (spring.used || key.timeStamp - spring.at >= HOLD) this.which = spring.was
  }
  choosePen(tool: InkTool) {
    pens.set(nibFor(tool, pens.current.colour))
    this.drawing()
  }
  pickPen(index: number) {
    pens.keep({ at: index })
    this.drawing()
  }
  done() {
    if (puts(this.which)) this.which = 'select'
  }
  private drawing() {
    this.which = 'draw'
  }
}
export const tools = new Tools()
