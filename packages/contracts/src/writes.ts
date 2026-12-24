import type { Was } from './reads'

export type WriteRefusal = 'read' | 'unguarded' | 'unclear'
const SAID: Record<WriteRefusal, (path: string) => string> = {
  read: (path) => `${path} is in a space shared to read`,
  unguarded: (path) => `${path} was not written: nothing says whether it may be`,
  unclear: (path) => `${path || 'a write'} does not name its place plainly`,
}
export class WriteRefused extends Error {
  constructor(
    readonly path: string,
    readonly why: WriteRefusal,
  ) {
    super(SAID[why](path))
    this.name = 'WriteRefused'
  }
}
export class SomeUnwritten extends Error {}
export interface WriteGate {
  refuses(path: string, act: 'words' | 'place'): 'read' | 'unguarded' | null
  holdsSpaceAt(path: string): boolean
}
interface ArrivedWrites {
  now(path: string, content: string, was: Was): Promise<unknown>
}
export interface WritePorts {
  readonly 'writes.gate': WriteGate
  readonly 'writes.arrived': ArrivedWrites
}
