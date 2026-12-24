import type { Branded } from '@orden/contracts'
import { identifier } from './naming'
import { isString } from './stored'

export type Share = Branded<string, 'Share'>
export const newShare = (): Share => identifier() as Share
export const isShare = (value: unknown): value is Share => isString(value) && value !== ''
export const shareTaken = (share: Share | undefined, words: string): Share => `${share ?? ''}/${words}` as Share
