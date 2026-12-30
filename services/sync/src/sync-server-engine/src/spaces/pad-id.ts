import { PAD_SPACE } from '@orden/sync-core'

export { isPad } from '@orden/sync-core'
export const newPadId = (): string => `${PAD_SPACE}${crypto.randomUUID()}`
export const padIn = (column: string): string => `${column} like '${PAD_SPACE}%'`
