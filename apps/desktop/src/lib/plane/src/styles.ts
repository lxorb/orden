import type { InkTool } from '@orden/markdown/canvas'

export interface InkStyle {
  size: number
  thinning: number
  eases: number
  opacity: number
  multiply: boolean
  taper: number
  nib: number | null
  grain: boolean
}
const flow = (size: number, thinning: number, eases: number): InkStyle => ({
  size,
  thinning,
  eases,
  opacity: 1,
  multiply: false,
  taper: 0,
  nib: null,
  grain: false,
})
export const INK_STYLES: Record<InkTool, InkStyle> = {
  pen: flow(2, 0.12, 2),
  fountain: { ...flow(4, 0.75, 2), taper: 8 },
  pencil: { ...flow(3.5, 0.45, 2), taper: 3, opacity: 0.9, multiply: true, grain: true },
  marker: { ...flow(8, 0, 3), opacity: 0.95 },
  highlighter: { ...flow(18, 0, 6), opacity: 0.32, multiply: true },
  brush: { ...flow(7, 0.85, 3), taper: 18, opacity: 0.95 },
  calligraphy: { ...flow(9, 0.3, 2), nib: -40 },
}
