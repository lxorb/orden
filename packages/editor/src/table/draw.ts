import type { EditorState } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import { cellRenderer, type Defined } from '@orden/markdown'
import { loadFor, onEngines } from '@orden/markdown/engines'
import { attributeUrl } from '@orden/markdown/html'
import { linkTarget, parseWikilink, type Wikilink } from '@orden/markdown/links'
import { imageResolver } from '../images'
import { hrefOf, linkTitle } from '../links'
import { definitions } from '../live-preview/definitions'
import { trustsMarkup } from '../markup'
import type { Span } from '../nodes'
import { tagTitle } from '../tag-press'
import { type LinkSpan, noteTargetOf } from '../wikilink/at'
import { noteLinkTitle } from '../wikilink/follow'
import { archivedLink, jumpFor, noteIndex, resolves } from '../wikilink/notes'
import type { CellPictures } from './pictures'

const CONTROLS = 'audio, video, .embed-web, button, details, input, label, select, textarea'
const PLACE = /^(\d+) (\d+)$/
const SETTLES = 300
const placeIn = (node: Node | null): Span | null => {
  const found = node instanceof Comment ? PLACE.exec(node.data) : null
  return found && { from: Number(found[1]), to: Number(found[2]) }
}
export const controlAt = (target: EventTarget | null): boolean =>
  target instanceof Element && target.closest(CONTROLS) !== null
export function shownInSource(cell: HTMLElement, source: string, shown: number): number {
  if (shown >= cell.textContent.length) return source.length
  if (shown <= 0) return 0
  const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_COMMENT)
  const pieces: (Span & { text: string })[] = []
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const place = placeIn(node)
    const last = pieces.at(-1)
    if (place) pieces.push({ ...place, text: '' })
    else if (last && node instanceof Text) last.text += node.data
  }
  let passed = 0
  for (const piece of pieces) {
    const { length } = piece.text
    if (length && shown <= passed + length) return inPiece(piece, source.slice(piece.from, piece.to), shown - passed)
    passed += length
  }
  return Math.min(shown, source.length)
}
function inPiece({ from, to, text }: Span & { text: string }, raw: string, at: number): number {
  if (raw !== text && raw.startsWith('$')) return at < text.length ? from : to
  const inner = raw.lastIndexOf(text)
  if (inner !== -1) return from + inner + at
  if (raw.startsWith(text.slice(0, at))) return from + at
  return raw.endsWith(text.slice(at)) ? to - (text.length - at) : from
}
const handed = new WeakMap<object, Defined | null>()
function definedIn(state: EditorState): Defined | null {
  const found = definitions(state)
  const known = handed.get(found)
  if (known !== undefined) return known
  const links = new Map([...found.links].map(([name, href]) => [name.toLowerCase(), { href }]))
  const made = found.links.size || found.abbreviations.size ? { links, abbreviations: found.abbreviations } : null
  handed.set(found, made)
  return made
}
const saidBy = (defined: Defined | null): string =>
  defined ? JSON.stringify([...defined.links, ...defined.abbreviations]) : ''
export class CellDrawing {
  private readonly links = new WeakMap<Element, LinkSpan>()
  private readonly media = new WeakMap<Element, { src: string; wikilink: boolean }>()
  private readonly written = new Map<string, { src: string; wikilink: boolean }>()
  private readonly unheard: () => void
  private readonly render = new Map<boolean, ReturnType<typeof cellRenderer>>()
  private settling: ReturnType<typeof setTimeout> | undefined
  private defined = ''
  constructor(
    private readonly editor: EditorView,
    private readonly pictures: CellPictures,
    private readonly redraw: (asked: (source: string) => boolean) => void,
  ) {
    this.unheard = onEngines(() => this.redraw((source) => /[$:]/.test(source)))
  }
  draw(cell: HTMLElement, source: string) {
    const { state } = this.editor
    const defined = definedIn(state)
    this.defined = saidBy(defined)
    this.written.clear()
    const holder = document.createElement('template')
    holder.innerHTML = this.renderer(trustsMarkup(state))(source, defined ?? undefined)
    const drawn = holder.content
    for (const anchor of drawn.querySelectorAll('a')) this.readLink(anchor, source)
    const title = tagTitle(state)
    if (title) for (const tag of drawn.querySelectorAll('.tag[data-tag]')) tag.setAttribute('title', title)
    for (const control of drawn.querySelectorAll(CONTROLS)) control.setAttribute('contenteditable', 'false')
    for (const media of drawn.querySelectorAll<HTMLMediaElement>('audio[src], video[src]')) {
      this.media.set(media, this.writtenAs(media))
      media.draggable = false
      this.address(media)
    }
    for (const image of drawn.querySelectorAll('img')) this.picture(image)
    silence(cell)
    cell.replaceChildren(drawn)
    void loadFor(source).catch(() => undefined)
  }
  linkOf(element: Element): LinkSpan | null {
    return this.links.get(element) ?? null
  }
  moved(table: HTMLElement) {
    this.redraw((source) => source.includes('orden://person/'))
    for (const anchor of table.querySelectorAll('a[data-note]')) this.markLink(anchor)
    for (const media of table.querySelectorAll<HTMLMediaElement>('audio, video')) this.address(media)
  }
  settle() {
    this.settling ??= setTimeout(() => {
      this.settling = undefined
      if (saidBy(definedIn(this.editor.state)) !== this.defined) this.redraw(() => true)
    }, SETTLES)
  }
  destroy() {
    clearTimeout(this.settling)
    this.unheard()
  }
  private renderer(trusted: boolean) {
    const held = this.render.get(trusted)
    if (held) return held
    const made = cellRenderer({
      escapeHtml: !trusted,
      tagHref: (tag) => `#${tag}`,
      person: (id) => this.editor.state.facet(noteIndex).people?.ids.includes(id) ?? false,
      resolveLink: (link) => this.reached(link),
      resolvePicture: (src, wikilink) => {
        this.written.set(attributeUrl(src).replace(/&amp;/g, '&'), { src, wikilink })
        return null
      },
    })
    this.render.set(trusted, made)
    return made
  }
  private reached(link: Wikilink): { href: string } | null {
    if (!link.target) return link.heading === null && link.block === null ? null : { href: '' }
    return { href: jumpFor(this.editor.state.facet(noteIndex), link, 'wikilink').path ?? link.target }
  }
  private readLink(anchor: Element, source: string) {
    const href = anchor.getAttribute('href')
    if (!href || anchor.closest('.tag, .embed-web, .footnote-ref, .mention')) return
    const place = placeIn(anchor.previousSibling) ?? { from: 0, to: 0 }
    const raw = source.slice(place.from, place.to)
    const embed = raw.startsWith('!')
    const wikilink = anchor.classList.contains('wikilink') ? parseWikilink(raw.slice(embed ? 3 : 2, -2), embed) : null
    const target = wikilink ?? noteTargetOf(href)
    const kind = wikilink ? 'wikilink' : 'markdown'
    const address = hrefOf(raw.startsWith('www.') ? raw : href)
    const none = { target: '', heading: null, block: null }
    this.links.set(anchor, { alias: anchor.textContent, embed, ...(target ?? none), kind, ...place })
    if (target) {
      anchor.setAttribute('data-note', '')
      this.markLink(anchor)
    } else if (address) {
      anchor.setAttribute('data-href', address)
      anchor.setAttribute('title', linkTitle(address))
    }
  }
  private markLink(anchor: Element) {
    const link = this.links.get(anchor)
    if (!link) return
    const index = this.editor.state.facet(noteIndex)
    const missing = !resolves(index, link, link.kind)
    anchor.setAttribute('data-note', linkTarget(link))
    anchor.setAttribute('title', noteLinkTitle(link, missing))
    anchor.classList.toggle('is-missing', missing)
    anchor.classList.toggle('is-archived', !missing && archivedLink(index, link, link.kind))
  }
  private writtenAs(element: Element): { src: string; wikilink: boolean } {
    const src = element.getAttribute('src') ?? ''
    return this.written.get(src) ?? { src, wikilink: false }
  }
  private address(media: HTMLMediaElement) {
    const written = this.media.get(media)
    const address = written && this.editor.state.facet(imageResolver)(written.src, written.wikilink)
    if (address && media.getAttribute('src') !== address) media.src = address
  }
  private picture(image: HTMLImageElement) {
    const { src, wikilink } = this.writtenAs(image)
    const width = Number(image.getAttribute('width'))
    const zoom = Number(/zoom\s*:\s*([\d.]+)%/i.exec(image.getAttribute('style') ?? '')?.[1] ?? 100)
    image.replaceWith(
      this.pictures.draw({
        src,
        alt: image.alt,
        title: image.title,
        zoom,
        ...(width > 0 && zoom === 100 ? { width } : {}),
        ...(wikilink ? { wikilink: src } : {}),
      }),
    )
  }
}
export function silence(within: HTMLElement) {
  for (const media of within.querySelectorAll<HTMLMediaElement>('audio, video')) {
    media.pause()
    media.removeAttribute('src')
    media.load()
  }
}
