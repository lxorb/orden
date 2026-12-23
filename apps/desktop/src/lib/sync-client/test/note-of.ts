import type { Core } from '../src/core'
import type { Doc } from '../src/docs'

export const noteOf = ({ core }: { core: Core }, id: string): Promise<Doc | null> => core.use(() => core.doc(id))
