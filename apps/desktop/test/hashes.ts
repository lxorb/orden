import { hash } from 'node:crypto'

const bytesOf = (data: BufferSource) =>
  ArrayBuffer.isView(data) ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength) : new Uint8Array(data)
crypto.subtle.digest = async (way, data) => {
  const name = typeof way === 'string' ? way : way.name
  return Uint8Array.from(hash(name.replace('-', ''), bytesOf(data), 'buffer')).buffer
}
