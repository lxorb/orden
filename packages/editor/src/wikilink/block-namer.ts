import { given } from '../given'

export const blockNamer = given<(path: string, line: number) => Promise<string | null>>(() => Promise.resolve(null))
