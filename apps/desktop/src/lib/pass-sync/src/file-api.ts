import { eachIn, jsonIn, recordIn } from '@orden/pass/shape'
import type { SignIn } from '../../accounts/src/api'
import { BYTES_WITHIN, fetchInTime } from '../../platform/src/api'

export type FileFetcher = (input: string, init: RequestInit) => Promise<Response>
export class FileRefused extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly told = false,
  ) {
    super(message)
    this.name = 'FileRefused'
  }
}
export interface FileApi {
  put(
    vault: string,
    item: string,
    file: string,
    part: number,
    parts: number,
    bytes: Uint8Array<ArrayBuffer>,
  ): Promise<void>
  get(vault: string, item: string, file: string, part: number): Promise<Uint8Array<ArrayBuffer>>
  list(vault: string, item: string): Promise<string[]>
  remove(vault: string, item: string, file: string): Promise<void>
}
async function refusal(response: Response): Promise<FileRefused> {
  const error = recordIn(jsonIn(await response.text().catch(() => '')))?.error
  const told = typeof error === 'string'
  const said = told && error !== '' ? error : `request failed (${String(response.status)})`
  return new FileRefused(response.status, said, told)
}
export function fileApi(
  base: string,
  me: Pick<SignIn, 'ask'>,
  fetcher: FileFetcher = (input, init) => fetchInTime(input, init, BYTES_WITHIN),
): FileApi {
  const asked = <T>(
    method: string,
    path: string[],
    query: string,
    read: (response: Response) => Promise<T>,
    body?: Uint8Array<ArrayBuffer>,
  ) =>
    me.ask(async (token) => {
      const headers = { authorization: `Bearer ${token}`, ...(body && { 'content-type': 'application/octet-stream' }) }
      const url = `${base}/v2/pass/files/${path.map(encodeURIComponent).join('/')}${query}`
      const response = await fetcher(url, { method, headers, ...(body && { body }) })
      if (!response.ok && !(method === 'DELETE' && response.status === 404)) throw await refusal(response)
      return await read(response)
    })
  const nothing = () => Promise.resolve()
  const bytesOf = async (response: Response) => new Uint8Array(await response.arrayBuffer())
  const idsOf = async (response: Response) =>
    eachIn(recordIn(jsonIn(await response.text()))?.files, (one) => {
      const { id, complete } = recordIn(one) ?? {}
      return typeof id === 'string' && complete === true ? id : null
    })
  return {
    put: (vault, item, file, part, parts, bytes) =>
      asked('PUT', [vault, item, file], `?part=${String(part)}&parts=${String(parts)}`, nothing, bytes),
    get: (vault, item, file, part) => asked('GET', [vault, item, file], `?part=${String(part)}`, bytesOf),
    list: (vault, item) => asked('GET', [vault, item], '', idsOf),
    remove: (vault, item, file) => asked('DELETE', [vault, item, file], '', nothing),
  }
}
