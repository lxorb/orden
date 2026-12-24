interface Places {
  readonly key: 'silent' | 'named' | 'words'
  readonly knows: 'no store' | 'less' | 'all'
  readonly row: 'none' | 'before' | 'since' | 'after'
  readonly owed: boolean
  readonly settled: boolean
  readonly alike: boolean
}
interface Judged {
  readonly tab: 'key' | 'texts' | 'row' | 'empty'
  readonly row: 'stays' | 'apart' | 'goes'
}
export function judged({ key, knows, row, owed, settled, alike }: Places): Judged {
  if (knows === 'no store') {
    const tab = key === 'words' ? 'key' : key === 'named' && row !== 'none' ? 'texts' : 'empty'
    const stays = tab === 'texts' || (key === 'words' && alike)
    return { tab, row: stays ? 'stays' : owed ? 'apart' : 'goes' }
  }
  const its = key !== 'silent' && row !== 'none' && (knows === 'less' ? owed : row !== 'before')
  if (its) {
    const tab = knows === 'less' || row === 'after' ? 'row' : key === 'words' ? 'key' : 'texts'
    return { tab, row: 'stays' }
  }
  const tab = key === 'words' && (knows === 'all' || owed) ? 'key' : 'empty'
  return { tab, row: key === 'silent' && owed && !settled ? 'apart' : 'goes' }
}
