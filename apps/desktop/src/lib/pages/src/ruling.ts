import type { Pattern } from '@orden/markdown/canvas'

const ruled = (to: string, step: number, colour: string) =>
  `repeating-linear-gradient(${to}, transparent 0, transparent ${step - 1}px, ${colour} ${step - 1}px, ${colour} ${step}px)`
export const rulingStyle = (pattern: Pattern, step: number, colour?: string): string =>
  `background-image: ${rulingCss(pattern, step, colour)}; background-size: ${pattern === 'dots' ? `${step}px ${step}px` : 'auto'}`
export function rulingCss(pattern: Pattern, step: number, colour = 'var(--canvas-dot)'): string {
  switch (pattern) {
    case 'lines':
      return ruled('to bottom', step, colour)
    case 'grid':
      return `${ruled('to bottom', step, colour)}, ${ruled('to right', step, colour)}`
    case 'dots':
      return `radial-gradient(circle at center, ${colour} 1px, transparent 1.2px)`
    case 'blank':
      return 'none'
  }
}
