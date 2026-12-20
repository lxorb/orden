const WOFF2 = /format\(\s*['"]?woff2['"]?\s*\)/
export function woff2Only(src: string): string {
  const sources = src.split(/,(?![^(]*\))/).map((one) => one.trim())
  if (!sources.some((one) => WOFF2.test(one))) return src
  return sources.filter((one) => !one.startsWith('url(') || WOFF2.test(one)).join(', ')
}
export const woff2Faces = {
  postcssPlugin: 'orden-woff2-faces',
  Declaration: {
    src(declaration: { value: string; parent?: { type: string; name?: string | undefined } | undefined }) {
      if (declaration.parent?.type === 'atrule' && declaration.parent.name === 'font-face')
        declaration.value = woff2Only(declaration.value)
    },
  },
}
