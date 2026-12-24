import { quietly } from '../../platform/src/api'
import { DIAGRAM_LANGUAGES, RENDERED_LANGUAGES } from '@orden/editor/fence-kinds'
import { fenceLanguages } from '@orden/editor/languages'
import { renderMarkdown, type RenderOptions } from '@orden/markdown'
import { emojiTable, loadFor, loadMaths, mathsEngine, onEngines } from '@orden/markdown/engines'
import { dollarMaths, settled } from '@orden/markdown/streamed'
import { drawDiagram, fenceFrom } from '../../fences/src/api'
import { loadParsers, type Parser } from '../../highlight/src/api'
import { type Scheme, theme } from '../../theme/src/api'

let version = $state(0)
let bumping = false
function bump() {
  if (bumping) return
  bumping = true
  queueMicrotask(() => {
    bumping = false
    version++
  })
}
onEngines(bump)
// eslint-disable-next-line svelte/prefer-svelte-reactivity -- told through `version`
const parsers = new Map<string, Parser>()
// eslint-disable-next-line svelte/prefer-svelte-reactivity -- told through `version`
const asked = new Set<string>()
// eslint-disable-next-line svelte/prefer-svelte-reactivity -- told through `version`
const coming = new Set<string>()
const diagrams: Record<Scheme, Map<string, string>> = { light: new Map(), dark: new Map() }
// eslint-disable-next-line svelte/prefer-svelte-reactivity -- told through `version`
const drawingNow = new Set<string>()
function landing(): number {
  return version
}
export const drawing = {
  get version(): number {
    return landing()
  },
}
export function warmRenderer() {
  void loadMaths()
  void fenceLanguages().catch(quietly)
}
export function mathsWaiting(html: string): boolean {
  void landing()
  return mathsEngine() === null && html.includes('class="math-')
}
export interface ViewOptions {
  live?: boolean
  draws?: (code: string, language: string) => boolean
}
const SHORTCODE = /:[a-z0-9_+-]+:/i
function enginesWanted(source: string): boolean {
  return (!mathsEngine() && source.includes('$')) || (!emojiTable() && SHORTCODE.test(source))
}
export function viewHtml(markdown: string, options: RenderOptions = {}, how: ViewOptions = {}): string {
  const scheme = theme.current
  const spelled = dollarMaths(markdown)
  const source = how.live ? settled(spelled) : spelled
  const drawn = diagrams[scheme]
  const known = fenceFrom({ parsers, diagrams: drawn })
  const wanted: string[] = []
  const draws: { code: string; language: string; key: string }[] = []
  let waits = enginesWanted(source)
  const fence = (code: string, language: string) => {
    if (DIAGRAM_LANGUAGES.has(language)) {
      if (how.draws && !how.draws(code, language)) return null
      const key = `${language}\n${code}`
      if (!drawn.has(key)) waits = true
      if (!how.live && !drawn.has(key) && !drawingNow.has(`${scheme}\n${key}`)) draws.push({ code, language, key })
    } else if (language && !RENDERED_LANGUAGES.has(language) && !asked.has(language)) {
      wanted.push(language)
      waits = true
    } else if (coming.has(language)) {
      waits = true
    }
    return known(code, language)
  }
  const html = renderMarkdown(source, { footnotes: true, ...options, code: fence })
  void loadFor(source).catch(quietly)
  if (wanted.length) {
    for (const language of wanted) {
      asked.add(language)
      coming.add(language)
    }
    void loadParsers(wanted)
      .then((found) => {
        for (const [language, parser] of found) parsers.set(language, parser)
        if (found.size) bump()
      })
      .catch((error: unknown) => {
        quietly(error)
        for (const language of wanted) asked.delete(language)
      })
      .then(() => {
        for (const language of wanted) coming.delete(language)
      })
  }
  for (const one of draws) {
    const key = `${scheme}\n${one.key}`
    drawingNow.add(key)
    void drawDiagram(one.code, one.language, scheme, 'document', false)
      .catch(quietly)
      .then((svg) => {
        drawn.set(one.key, svg ?? '')
        drawingNow.delete(key)
        bump()
      })
  }
  if (waits) void landing()
  return html
}
