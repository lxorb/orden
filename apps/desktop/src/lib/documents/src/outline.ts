import { headingRows, slugify } from '@orden/markdown/links'

export interface Heading {
  level: number
  text: string
  line: number
}
export const scanHeadings = (text: string): Heading[] =>
  headingRows(text).map(({ level, text: words, line }) => ({ level, text: words, line }))
export const headingNames = (headings: readonly Heading[]): string[] =>
  headings.map(({ level, text }) => `${level} ${text}`)
export function lineOf(text: string, at: number): number {
  let line = 0
  for (let i = text.indexOf('\n'); i !== -1 && i < at; i = text.indexOf('\n', i + 1)) line++
  return line
}
export function lineOfHeading(headings: readonly Heading[], name: string): number | null {
  const wanted = name.trim().toLowerCase()
  const anchor = slugify(name)
  return (
    headings.find((heading) => heading.text.toLowerCase() === wanted || slugify(heading.text) === anchor)?.line ?? null
  )
}
export function headingAfter(headings: readonly Heading[], at: number): number {
  const level = headings[at]?.level ?? 0
  const next = headings.findIndex((one, index) => index > at && one.level <= level)
  return next === -1 ? headings.length : next
}
export function movesSection(headings: readonly Heading[], from: number, to: number): boolean {
  return !!headings[from] && !!headings[to] && (to < from || to >= headingAfter(headings, from))
}
export function headingAt(headings: readonly Heading[], line: number): number {
  let found = -1
  for (const [index, heading] of headings.entries()) {
    if (heading.line <= line) found = index
  }
  return found
}
