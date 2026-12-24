import type { Palette, StoreTheme } from './registry'
import { scan } from './css'

export const FRAME = 'orden-mini'
const PAGE = 'orden-mini-page'
const SURFACE = `.${PAGE}`
const CARD_HEIGHT = 296
export const FULL_HEIGHT = 428
export function rescoped(css: string, surface = SURFACE): string {
  return scan(css)
    .rules.filter((rule) => rule.prelude.includes('#write'))
    .map((rule) => `${rule.prelude.replace(/#write/g, surface)} {${rule.body}}`)
    .join('\n')
}
export async function miniatureCss(): Promise<string> {
  const { proseCss, tokensCss } = await import('@orden/themes/raw')
  const base = scan(tokensCss).rules.filter((rule) => rule.prelude === ':root')
  return `${base.map((rule) => `.${FRAME} {${rule.body}}`).join('\n')}

${rescoped(proseCss)}

.${FRAME} {
  position: relative;
  overflow: hidden;
  --mini-page: ${CARD_HEIGHT}px;
  height: calc(var(--mini-page) * var(--mini-scale));
  background: var(--bg);
  color: var(--text);
  contain: strict;
}

.${PAGE} {
  width: calc(100% / var(--mini-scale));
  height: var(--mini-page);
  max-width: none;
  margin: 0;
  padding: 22px 26px 0;
  transform: scale(var(--mini-scale));
  transform-origin: top left;
  box-sizing: border-box;
  font-family: var(--font-content);
  font-size: var(--text-content);
  line-height: var(--leading-content);
  color: var(--text);
}

.${PAGE} > *:first-child {
  margin-top: 0;
}

.${FRAME},
.${PAGE},
.${PAGE} * {
  transition:
    background-color var(--dur-slow) var(--ease-in-out),
    border-color var(--dur-slow) var(--ease-in-out),
    color var(--dur-slow) var(--ease-in-out);
}`
}
export function paletteCss(themes: StoreTheme[]): string {
  const block = (id: string, scheme: string, palette: Palette) => {
    const lines = Object.entries(palette).map(([token, value]) => `  ${token}: ${value};`)
    if (!lines.length) return ''
    return `[data-palette='${id}'][data-theme='${scheme}'] {\n${lines.join('\n')}\n}`
  }
  return themes
    .flatMap((theme) => [block(theme.id, 'light', theme.palettes.light), block(theme.id, 'dark', theme.palettes.dark)])
    .filter(Boolean)
    .join('\n')
}
export function sampleHtml(full = false): string {
  const sentence = `Words with <strong>bold</strong> and a <a>link</a>.`
  const more = full
    ? `
<blockquote><p>Every note is a Markdown file you own, with bases and boards right inside.</p></blockquote>
<hr>`
    : ''
  return `<h2>A note</h2>
<p>${sentence}</p>
<ul><li>One thing</li><li>Another</li></ul>
<pre><code>const ink = 'on glass'</code></pre>${more}`
}
