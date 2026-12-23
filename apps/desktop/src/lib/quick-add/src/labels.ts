import { momentWords } from '../../ui-controls/src/api'

export const dayWords = (iso: string, today: string, time?: string): string => momentWords(iso, time, today, 'short')
