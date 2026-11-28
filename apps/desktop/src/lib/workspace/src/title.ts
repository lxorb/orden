import { nameOf, shownName } from '../../platform/src/api'

export const titleOf = (path: string): string => shownName(nameOf(path))
