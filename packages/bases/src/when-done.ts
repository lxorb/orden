const SUFFIX = ' when done'
export interface CountedRule {
  readonly rule: string
  readonly whenDone: boolean
}
export function countedRule(written: string): CountedRule {
  const text = written.trim()
  const rule = text.replace(/^every!\s*/i, 'every ').replace(/ when done$/i, '')
  return { rule, whenDone: /^every!| when done$/i.test(text) }
}
export const writtenRule = ({ rule, whenDone }: CountedRule): string => (whenDone && rule !== '' ? rule + SUFFIX : rule)
