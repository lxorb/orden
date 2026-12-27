import { attributeText, escape, escapeAll, safeHref, safeSrc } from './html'
import { cardMarkup, iframeCard } from './web-embed'

const SCRIPTED = /<script\b[^>]*>[\s\S]*?<\/script\s*>/i
const isInteractiveHtml = (html: string): boolean => SCRIPTED.test(html)
const FIRST_HEIGHT = 180
export function htmlBlockCard(html: string): string | null {
  if (!isInteractiveHtml(html)) return null
  return cardMarkup({
    extra: 'embed-html',
    shape: FIRST_HEIGHT,
    data: ` data-srcdoc="${escapeAll(html)}"`,
    mark: 'play',
    name: 'HTML',
    href: null,
  })
}
const named = (names: string): ReadonlySet<string> => new Set(names.trim().split(/\s+/))
const ELEMENTS = named(`
  a abbr acronym address article aside audio b bdi bdo big blockquote br caption center cite code col colgroup dd del
  details dfn dir div dl dt em fieldset figcaption figure font footer h1 h2 h3 h4 h5 h6 header hgroup hr i img input ins
  kbd label legend li main mark menu meter nav nobr ol output p picture pre progress q rp rt ruby s samp section small
  source span strike strong sub summary sup table tbody td tfoot th thead time tr track tt u ul var video wbr circle
  clippath defs ellipse g line lineargradient marker mask path pattern polygon polyline radialgradient rect stop svg
  text tspan`)
const PASSED_OVER = named(`
  animate area body button canvas data datalist desc dialog filter foreignobject form head html image map marquee math
  mfenced mfrac mi mn mo mover mpadded mphantom mroot mrow ms mspace msqrt mstyle msub msubsup msup mtable mtd mtext mtr
  munder munderover optgroup option search select semantics slot symbol textarea textpath title use`)
const ATTRIBUTES = named(`
  abbr align alt autoplay bgcolor border cellpadding cellspacing checked class color cols colspan controls datetime
  decoding default dir disabled face frame headers height hidden high hspace id kind label lang loading loop low max
  media min muted nowrap noshade open optimum playsinline preload rel reversed role rows rowspan rules scope size sizes
  span srclang start style summary target title translate type valign value vspace width clippathunits cx cy d dx dy
  fill fx fy gradienttransform gradientunits markerheight markerunits markerwidth mask maskcontentunits maskunits offset
  opacity orient patterncontentunits patterntransform patternunits points preserveaspectratio r refx refy rotate rx ry
  spreadmethod stroke transform viewbox x x1 x2 xmlns y y1 y2 alignment-baseline baseline-shift display dominant-baseline
  lengthadjust letter-spacing overflow paint-order pathlength shape-rendering textlength vector-effect visibility
  word-spacing writing-mode`)
const FAMILY = /^(?:aria|clip|fill|font|marker|stop|stroke|text)(?:-[a-z]+)+$/
const MEDIA = /^\s*(?:asset:|data:(?:image|audio|video)\/|[a-z]:[\\/])/i
const mediaSrc = (target: string): boolean => safeSrc(target) || MEDIA.test(target)
const ADDRESSES: ReadonlyMap<string, (target: string) => boolean> = new Map([
  ['href', safeHref],
  ['src', mediaSrc],
  ['poster', mediaSrc],
  ['srcset', (targets: string) => targets.split(/[\s,]+/).every(mediaSrc)],
])
const ATTRIBUTE = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'<>]+)))?/g
function attributesOf(element: string, written: string): string {
  const said = new Map<string, string>()
  for (const [, spelled = '', double, single, bare] of written.matchAll(ATTRIBUTE)) {
    const name = spelled.toLowerCase()
    if (said.has(name)) continue
    const value = double ?? single ?? bare ?? ''
    const target = attributeText(value)
    const leads = ADDRESSES.get(name)?.(target)
    const shows = leads ?? (ATTRIBUTES.has(name) || FAMILY.test(name) || (name === 'name' && element === 'a'))
    said.set(name, shows ? ` ${name}="${leads ? escapeAll(target) : escape(value)}"` : '')
  }
  return [...said.values()].join('')
}
const PIECE =
  /<!--[^]*?(?:-->|$)|<[!?][^>]*(?:>|$)|<style(?=[\s>])([^<>]*)>([^<]*(?:<[\s\d=][^<]*)*)<\/style\s*>|<(\/?)([a-z][a-z\d]*)(?=[\s/>])([^<>"']*(?:(?:"[^"]*"|'[^']*')[^<>"']*)*)>|[^<]+|</gi
export const ownMarkup = (html: string): string =>
  html.replace(PIECE, (whole: string, look?: string, rules?: string, slash?: string, tag?: string, rest?: string) => {
    if (rules !== undefined) return `<style${attributesOf('style', look ?? '')}>${rules}</style>`
    if (tag === undefined) return /^<[!?]/.test(whole) ? '' : escape(whole)
    const name = tag.toLowerCase()
    if (name === 'iframe') return iframeCard(whole) ?? ''
    if (!ELEMENTS.has(name)) return PASSED_OVER.has(name) ? '' : escape(whole)
    return slash ? `</${name}>` : `<${name}${attributesOf(name, rest ?? '')}${rest?.endsWith('/') ? '/' : ''}>`
  })
