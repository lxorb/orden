import { destination, htmlToMarkdown } from '@orden/markdown/from-html'
import { folderPlan } from './folder'
import { dayOf } from './meta'
import { Names, safeName } from './names'
import type { ImportPlan } from './plan'
import type { Source } from './sources'
import { pageOf, wordsIn } from './html'
import { counted } from './counted'
import { decoded } from './words'
import { attachmentsMissing } from '../../ui-kit/src/api'

const ENTRY = /(^|\/)entries\/[^/]+\.html?$/i
const RESOURCE = /(^|\/)resources\/[^/]+$/i
const INDEX = /(^|\/)index\.html?$/i
const HEIC = /\.(heic|heif)$/i
const DAY = /(\d{4}-\d{2}-\d{2})/
const MEDIA = 'img[src], video[src], audio[src], source[src]'
const DRAWN = /assetType_(stateOfMind|motionActivity|genericMap|multiPinMap)\b/i
interface Entry {
  date: string | null
  title: string
  body: string
  drawn: number
  media: string[]
}
export async function readJournal(sources: readonly Source[]): Promise<ImportPlan> {
  const names = new Names()
  const entries = new Map<string, Entry>()
  let drawn = 0
  let heic = 0
  let missing = 0
  const skipped: string[] = []
  const held = new Set(
    sources
      .filter((one) => RESOURCE.test(one.path))
      .map((one) => (one.path.split('/').pop() ?? one.path).toLowerCase()),
  )
  for (const source of sources) {
    if (!ENTRY.test(source.path)) continue
    const entry = entryOf(await source.text(), source.path)
    drawn += entry.drawn
    missing += resourcesOf(entry.media).filter((name) => !held.has(name.toLowerCase())).length
    entries.set(source.path, entry)
  }
  const plan = await folderPlan(sources, {
    format: 'journal',
    place: (source) => {
      const entry = entries.get(source.path)
      if (entry) {
        return {
          to: names.free(`${nameFor(entry, source.path)}.md`),
          read: () => ({
            text: entry.body,
            title: entry.title || null,
            meta: { date: entry.date },
          }),
        }
      }
      if (!RESOURCE.test(source.path)) {
        if (!INDEX.test(source.path)) skipped.push(source.path)
        return { to: null }
      }
      if (/\.json$/i.test(source.path)) return { to: null }
      const name = source.path.split('/').pop() ?? source.path
      if (HEIC.test(name)) heic += 1
      return { to: names.free(`assets/${safeName(name)}`) }
    },
  })
  if (heic) {
    plan.lost.push(counted(heic, 'picture', 'pictures') + ' came as HEIC, which nothing but Apple shows')
  }
  if (drawn) {
    plan.lost.push(
      counted(drawn, 'mood or activity card is a drawing', 'mood and activity cards are drawings') +
        ', so only ' +
        (drawn === 1 ? 'its' : 'their') +
        ' words come over',
    )
  }
  if (missing) plan.lost.push(attachmentsMissing(missing))
  return { ...plan, skipped }
}
function resourcesOf(media: readonly string[]): string[] {
  const named = media
    .filter((source) => /(^|\/)resources\//i.test(source))
    .map((source) => decoded(source.split(/[?#]/)[0]?.split('/').pop() ?? ''))
  return [...new Set(named)].filter(Boolean)
}
function nameFor(entry: Entry, path: string): string {
  const said = [entry.date, entry.title].filter(Boolean).join(' ')
  if (said) return safeName(said)
  const name = path.split('/').pop() ?? path
  return safeName(name.replace(/\.html?$/i, ''))
}
function entryOf(html: string, path: string): Entry {
  const page = pageOf(html)
  const header = page.querySelector('div.pageHeader')
  const title = page.querySelector('div.title')
  const media = [...page.querySelectorAll(MEDIA)].map((one) => (one.getAttribute('src') ?? '').trim()).filter(Boolean)
  const drawn = [...page.querySelectorAll('div[class]')].filter((one) => DRAWN.test(one.className)).length
  header?.remove()
  title?.remove()
  const name = path.split('/').pop() ?? path
  const markdown = htmlToMarkdown(page.innerHTML, { fileTargets: true, appTargets: true, plainTasks: true })
  return {
    date: dayOf(DAY.exec(name)?.[1]) ?? dayOf(wordsIn(header)),
    title: wordsIn(title),
    body: withMedia(markdown, media),
    drawn,
    media,
  }
}
function withMedia(markdown: string, media: readonly string[]): string {
  const left = media.filter(
    (source) => !source.startsWith('data:') && !markdown.includes(source.split('/').pop() ?? source),
  )
  return [markdown, ...[...new Set(left)].map((source) => `![](${destination(source)})`)].filter(Boolean).join('\n\n')
}
