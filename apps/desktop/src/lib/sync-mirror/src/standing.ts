import type { Read } from '@orden/contracts'
import { api, fromServer } from '../../accounts/src/api'
import {
  type Absent,
  absentFrom,
  fileThere,
  invokeArriving,
  look,
  type RootId,
  rootIdentity,
  RootLeft,
} from '../../platform/src/api'
import { fileStamp, type Mirror } from './mirror'
import { keepBeside, writeDown } from './write-down'

export async function present(path: string): Promise<boolean> {
  const read = await invokeArriving<string>('read_note', { path }).then(
    () => true,
    () => false,
  )
  return read || (await fileStamp(path)) !== null
}
export function isGone(error: unknown): boolean {
  return fromServer(error) && (error.status === 403 || error.status === 404)
}
export class Root {
  constructor(
    private readonly mirror: Mirror,
    readonly id: RootId,
  ) {}
  async stands(): Promise<void> {
    const { root } = this.mirror
    if ((await rootIdentity(root)) !== this.id) throw new RootLeft(`${root} went away`)
  }
  async look(path: string): Promise<Read> {
    const read = await look(path)
    await this.stands()
    return read
  }
  async present(path: string): Promise<boolean> {
    if (await fileThere(path)) return true
    await this.stands()
    return false
  }
  async write(path: string, content: string, was: Read): Promise<void> {
    await writeDown(path, content, was)
    await this.stands()
  }
  async keepBeside(path: string, theirs: string): Promise<void> {
    await this.stands()
    await keepBeside(path, theirs)
    await this.stands()
  }
  async remove(token: string, path: string, id: string): Promise<boolean> {
    const absent = absentFrom(this.mirror.rootId, await rootIdentity(this.mirror.root))
    const { notes } = this.mirror
    const tracked = notes[path]
    const by = tracked?.removed ? 'person' : absent
    if (tracked?.id !== id || !by) return false
    return await letGoOf(this.mirror, token, path, id, by)
  }
}
export async function letGoOf(
  { notes }: Mirror,
  token: string,
  path: string,
  id: string,
  by: 'person' | Absent,
): Promise<boolean> {
  if (Object.keys(notes).some((at) => at !== path && notes[at]?.id === id)) return true
  return await api.deleteNote(token, id, by).then(
    () => true,
    (error: unknown) => {
      if (isGone(error)) return true
      throw error
    },
  )
}
