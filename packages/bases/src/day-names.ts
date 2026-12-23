export type Named<T> = ReadonlyMap<string, T>
export const named = <T>(rows: Record<string, T>): Named<T> => new Map(Object.entries(rows))
export const numbered = (first: number, names: readonly string[]): Named<number> =>
  new Map(names.flatMap((same, at) => same.split(' ').map((name) => [name, first + at])))
export const DAYS_EN = numbered(0, [
  'sunday sun',
  'monday mon',
  'tuesday tue tues',
  'wednesday wed',
  'thursday thu thur thurs',
  'friday fri',
  'saturday sat',
])
export const DAYS_DE = numbered(0, [
  'sonntag so',
  'montag mo',
  'dienstag di',
  'mittwoch mi',
  'donnerstag do',
  'freitag fr',
  'samstag sonnabend sa',
])
export const MONTHS_EN = numbered(1, [
  'january jan',
  'february feb',
  'march mar',
  'april apr',
  'may',
  'june jun',
  'july jul',
  'august aug',
  'september sep sept',
  'october oct',
  'november nov',
  'december dec',
])
export const MONTHS_DE = numbered(1, [
  'januar jänner jan jän',
  'februar feb',
  'märz maerz mär',
  'april apr',
  'mai',
  'juni jun',
  'juli jul',
  'august aug',
  'september sep sept',
  'oktober okt',
  'november nov',
  'dezember dez',
])
