crypto.getRandomValues = (into) => {
  const { buffer, byteOffset, byteLength } = into as unknown as Uint8Array<ArrayBuffer>
  const bytes = new Uint8Array(buffer, byteOffset, byteLength)
  for (let at = 0; at < byteLength; at++) bytes[at] = Math.random() * 256
  return into
}
