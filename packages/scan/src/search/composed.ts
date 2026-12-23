export interface Range {
  from: number
  to: number
}
export const composed = (text: string): string => text.normalize('NFC')
const CLUSTER = /[^][\p{M}\u1160-\u11ff\ud7b0-\ud7ff\u{16d67}\u{16d68}]*/gu
export function inWritten(written: string, read: string): <Place extends Range>(place: Place) => Place {
  if (written === read) return (place) => place
  const starts: number[] = []
  const ends: number[] = []
  for (const { 0: cluster, index } of written.matchAll(CLUSTER)) {
    const said = composed(cluster)
    for (let at = 0; at < said.length; at++) {
      starts.push(said === cluster ? index + at : index)
      ends.push(index + (said === cluster ? at + 1 : cluster.length))
    }
  }
  return (place) => {
    const from = starts[place.from] ?? written.length
    return { ...place, from, to: place.to > place.from ? (ends[place.to - 1] ?? written.length) : from }
  }
}
