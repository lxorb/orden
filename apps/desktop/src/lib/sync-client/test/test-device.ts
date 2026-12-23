import { createHash } from 'node:crypto'
import { signedIn } from '../../../../test/signed-in'
import { Engine } from '../src/engine'
import { MemoryDisk } from '../src/memory-disk'
import { MemoryStore } from '../src/memory-store'
import { accountOver, type Reading, readingOver, remoteFiles } from '../src/transport'
import { listing, testWorld } from './test-world'

export interface TestDevice {
  root: string
  disk: MemoryDisk
  store: MemoryStore
  engine: Engine
  asked: string[]
  reading: Reading
}
export interface Making {
  fetch: (request: Request) => Promise<Response>
  token: string
  files?: Record<string, string | Uint8Array>
  name?: string
  base?: string
  lazy?: boolean
}
const hashed = (data: string | Uint8Array): string => createHash('sha256').update(data).digest('hex')
const sha256 = (data: string | Uint8Array): Promise<string> => Promise.resolve(hashed(data))
export async function testDevice(making: Making): Promise<TestDevice> {
  const root = '/device/space'
  const disk = new MemoryDisk()
  disk.hashed = hashed
  disk.folders.add(root)
  for (const [path, held] of Object.entries(making.files ?? {})) {
    if (typeof held === 'string') await disk.typed(`${root}/${path}`, held)
    else await disk.writeBytes(`${root}/${path}`, held)
  }
  const base = making.base ?? 'https://orden.so'
  const asked: string[] = []
  const fetch = (request: Request) => {
    asked.push(`${request.method} ${new URL(request.url).pathname}`)
    return making.fetch(request)
  }
  const store = new MemoryStore(`device-${making.name ?? 'one'}`)
  const reaching = {
    base,
    signIn: () => signedIn(making.token),
    device: () => making.name ?? 'one',
    fetch,
  }
  const engine = await Engine.start(
    testWorld(disk, {
      account: accountOver(reaching),
      blobs: {
        read: (path) => disk.readBytes(path),
        size: (path) => Promise.resolve(disk.bytes.get(path)?.byteLength ?? null),
        write: (path, bytes, as) => disk.writeBytes(path, bytes, as),
        hash: (bytes) => sha256(bytes),
        ...remoteFiles(reaching),
      },
      name: making.name ?? 'one',
      now: () => Date.now(),
      digest: sha256,
      ...(making.lazy ? { lazy: true } : {}),
      rootIdentity: () => Promise.resolve('disk'),
      list: listing(disk),
      async ancestor(id, hash) {
        const headers = { authorization: `Bearer ${making.token}` }
        const listing = await fetch(new Request(`${base}/v1/notes/${id}/versions`, { headers }))
        const { versions } = (await listing.json()) as { versions: { at: number }[] }
        for (const version of versions) {
          const one = await fetch(new Request(`${base}/v1/notes/${id}/versions/${String(version.at)}`, { headers }))
          const { content } = (await one.json()) as { content: string }
          if ((await sha256(content)) === hash) return content
        }
        return null
      },
    }),
    store.open(),
  )
  return { root, disk, store, engine, asked, reading: readingOver(reaching) }
}
export { memoryStorage } from '../../../../test/disk'
