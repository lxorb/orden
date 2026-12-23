export const counted = (count: number, one: string, many: string): string =>
  count === 1 ? `1 ${one}` : `${String(count)} ${many}`
export const leftUnread = (count: number): string =>
  count === 1
    ? '1 file could not be read, so it was left out'
    : `${count} files could not be read, so they were left out`
