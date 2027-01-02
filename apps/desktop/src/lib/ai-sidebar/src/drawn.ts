import { type Into, pathOf } from '@orden/contracts'
import type { RenderOptions } from '@orden/markdown'
import { copyFace } from '@orden/markdown/code'
import { attributeText, escapeAll } from '@orden/markdown/html'
import { viewHtml } from '../../chat-kit/src/api'
import { links, placeOfPicture } from '../../link-index/src/api'
import { folderOf, pictureUrl, shownIn, within } from '../../platform/src/api'

type LinkResolver = NonNullable<RenderOptions['resolveLink']>
const MEDIA = /<(?:iframe|video|audio|source|picture|object|embed|image)\b[^>]*>/gi
const REACHES_OUT =
  /\/\/|\\|\b(?:https?|wss?|ftp)\s*:|\bimg\b|\bimage\b|\bsrc\b|\bhref\b|url\s*\(|@import|[#&]#?\w+;|<(?!br\b)[a-z]/i
function drawsHere(code: string): boolean {
  return !REACHES_OUT.test(code)
}
const PICTURE = /<img\b([^>]*)>/gi
const BLOCK = /<pre><code(?: class="language-([^"]*)")?>([\s\S]*?)<\/code><\/pre>/g
function linesIn(code: string): number {
  let lines = 0
  for (let at = code.indexOf('\n'); at !== -1; at = code.indexOf('\n', at + 1)) lines++
  return code.endsWith('\n') ? Math.max(lines, 1) : lines + 1
}
export function withCodeBars(html: string, copy: string, sized = false): string {
  return html.replace(BLOCK, (_, language: string | undefined, code: string) => {
    const named = language ? ` class="language-${language}"` : ''
    const size = sized ? ` style="--lines: ${String(linesIn(code))}"` : ''
    return (
      `<div class="code"${size}><div class="code-bar"><span>${language ?? ''}</span>` +
      `<button type="button" class="orden-press orden-copy code-copy" title="${escapeAll(copy)}">${copyFace(copy)}</button></div>` +
      `<pre><code${named}>${code}</code></pre></div>`
    )
  })
}
function pictures(html: string, from: Into, shown: ReadonlySet<string>): string {
  const near = (path: string) => links.holdsFile(path) || within(folderOf(pathOf(from) ?? ''), path) !== null
  return html.replace(PICTURE, (_, attributes: string) => {
    const written = /\bsrc="([^"]*)"/.exec(attributes)?.[1] ?? ''
    if (!written) return ''
    const found = placeOfPicture(attributeText(written), from, '')
    const place = found.at === 'afar' && shown.has(found.address) ? ({ at: 'own', url: found.address } as const) : found
    if (place.at !== 'afar') {
      const url = escapeAll(shownIn(near, pictureUrl(place)))
      return `<img${attributes.replace(`src="${written}"`, () => `src="${url}"`)}>`
    }
    const address = escapeAll(place.address)
    const alt = /\balt="([^"]*)"/.exec(attributes)?.[1] ?? ''
    return (
      `<button type="button" class="orden-press picture-held" data-picture="${address}" title="${address}">` +
      `<svg class="orden-stroked" viewBox="0 0 13 13"><path d="${PICTURE_PATH}"/></svg><span class="orden-one-line">${alt || escapeAll(place.host ?? place.address)}</span></button>`
    )
  })
}
const PICTURE_PATH =
  'M2.5 2.5h8a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-8a1 1 0 0 1-1-1v-6a1 1 0 0 1 1-1zM2 9l2.8-2.8 2 2 1.4-1.4L11 9.5M8.8 5.2h.01'
export interface AnswerOptions {
  resolveLink?: LinkResolver
  copy?: string
  live?: boolean
  from?: Into
  shown?: ReadonlySet<string>
}
export const LINES_A_GROUP = 50
const CODE_INSIDE = /(<pre><code[^>]*>)([\s\S]*?)(<\/code><\/pre>)/g
function openSpan(html: string): string {
  const opened = html.lastIndexOf('<span')
  if (opened === -1 || opened < html.lastIndexOf('</span>')) return ''
  return html.slice(opened, html.indexOf('>', opened) + 1)
}
function lineGroups(code: string): string {
  let out = ''
  let from = 0
  let lines = 0
  let carried = ''
  const group = (to: number) => {
    const piece = carried + code.slice(from, to)
    carried = openSpan(piece)
    out += `<span class="code-lines">${piece}${carried ? '</span>' : ''}</span>`
    from = to
  }
  for (let at = code.indexOf('\n'); at !== -1; at = code.indexOf('\n', at + 1)) {
    if (++lines % LINES_A_GROUP === 0) group(at + 1)
  }
  if (lines < LINES_A_GROUP) return code
  if (from < code.length) group(code.length)
  return out
}
export function inLineGroups(html: string): string {
  return html.replace(CODE_INSIDE, (_, open: string, code: string, close: string) => open + lineGroups(code) + close)
}
export function answerHtml(markdown: string, options: AnswerOptions = {}): string {
  const render: RenderOptions = { escapeHtml: true }
  if (options.resolveLink) render.resolveLink = options.resolveLink
  const drawn = pictures(
    viewHtml(markdown, render, { live: options.live === true, draws: drawsHere }).replace(MEDIA, ''),
    options.from ?? '',
    options.shown ?? new Set(),
  )
  const html = options.live ? inLineGroups(drawn) : drawn
  return options.copy ? withCodeBars(html, options.copy, !options.live) : html
}
