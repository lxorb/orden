const SURFACE_CLASS = 'orden-write'
const SURFACE = `:is(#write, .${SURFACE_CLASS})`
export function everySurface(css: string): string {
  return css.replace(/:is\(#write, \.orden-write\)|#write(?![\w-])/g, (found) => (found === '#write' ? SURFACE : found))
}
export function inScheme(css: string, scheme: 'light' | 'dark'): string {
  return css
    .replace(/:root(?![\w-])/g, '[data-theme]')
    .replace(/\[data-theme\s*=\s*['"]?(light|dark)['"]?\s*\]/g, (_found, one) =>
      one === scheme ? '[data-theme]' : "[data-theme='']",
    )
}
