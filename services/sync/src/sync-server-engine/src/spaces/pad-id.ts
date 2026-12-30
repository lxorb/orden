const PAD = 'pad-'
export const newPadId = (): string => `${PAD}${crypto.randomUUID()}`
export const isPad = (spaceId: string): boolean => spaceId.startsWith(PAD)
export const padIn = (column: string): string => `${column} like '${PAD}%'`
