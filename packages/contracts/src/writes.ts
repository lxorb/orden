export type WriteRefusal = 'read' | 'unguarded'
export class WriteRefused extends Error {
  constructor(
    readonly path: string,
    readonly why: WriteRefusal,
  ) {
    super(why === 'read' ? `${path} is in a space shared to read` : `${path} was not written: no write gate is set`)
    this.name = 'WriteRefused'
  }
}
export interface WriteGate {
  refuses(path: string): 'read' | null
}
export interface WritePorts {
  readonly 'writes.gate': WriteGate
}
