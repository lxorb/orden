import { clockOf, dayOf } from '../../platform/src/api'

export const noteId = (at: Date = new Date()): string => `${dayOf(at)}${clockOf(at)}`.replace(/\D/g, '')
