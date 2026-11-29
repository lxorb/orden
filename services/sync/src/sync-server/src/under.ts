import { hashNamed } from './pictures'
const dirOf = (path: string): string => `rtrim(${path}, replace(${path}, '/', ''))`
export const folderOfNote = (n: string): string => {
  const dir = dirOf(`${n}.path`)
  const file = `substr(${n}.path, length(${dir}) + 1)`
  const folder = `substr(${dir}, 1, length(${dir}) - 1)`
  const name = `substr(${folder}, length(${dirOf(folder)}) + 1)`
  return `(case when ${dir} <> '' and lower(substr(${file}, -3)) = '.md'
                 and (substr(${file}, 1, length(${file}) - 3) = ${name}
                      or lower(${file}) in ('index.md', '_index.md'))
            then ${dir} end)`
}
const SHARED_ALONE = ['.md', '.markdown', '.mdown', '.mkd', '.canvas', '.pages', '.base', '.chat']
export const sharesAloneAt = (path: string): boolean => SHARED_ALONE.some((end) => path.toLowerCase().endsWith(end))
const sharesAlone = (n: string): string =>
  `${n}.kind not in ('term', 'url') and (${SHARED_ALONE.map((end) => `lower(${n}.path) like '%${end}'`).join(' or ')})`
export const under = (space: string, item: string, note: string): string =>
  `(${item} = ${note} or exists (
     select 1 from notes under_root join notes under_note on under_note.space_id = under_root.space_id
      where under_root.id = ${item} and under_root.space_id = ${space} and under_root.deleted = 0
        and under_note.id = ${note} and under_note.deleted = 0 and ${sharesAlone('under_note')}
        and substr(under_note.path, 1, length(${folderOfNote('under_root')})) = ${folderOfNote('under_root')}))`
export const inFolderOf = (root: string, note: string): string =>
  `${note}.path >= ${folderOfNote(root)}
   and ${note}.path < substr(${folderOfNote(root)}, 1, length(${folderOfNote(root)}) - 1) || '0'`
export const heldUnder = (alias: string, guest: boolean, holder: string, space: string, note: string): string => {
  const table = guest ? 'guest_members' : 'space_members'
  const who = guest ? 'guest_id' : 'email'
  const joined = guest ? ' and held_share.joined_at is not null' : ''
  return `${alias}.rowid = (select held_share.rowid from ${table} held_share
     where held_share.space_id = ${space} and held_share.${who} = ${holder} and held_share.item <> ''${joined}
       and ${under('held_share.space_id', 'held_share.item', note)}
     order by held_share.role = 'write' desc limit 1)`
}
const fileUnder = (space: string, item: string, file: string): string =>
  `exists (
     select 1 from notes under_root join notes under_file on under_file.space_id = under_root.space_id
      where under_root.id = ${item} and under_root.space_id = ${space} and under_root.deleted = 0
        and under_file.id = ${file} and under_file.deleted = 0 and under_file.kind = 'file'
        and ${inFolderOf('under_root', 'under_file')})`
export const shownBy = (note: string, file: string, holder: string): string =>
  `exists (
     select 1 from note_pictures shown join notes shown_note on shown_note.id = shown.note_id
       join notes shown_file on shown_file.space_id = shown_note.space_id and shown_file.hash = shown.hash
      where shown.note_id = ${note} and shown_note.deleted = 0 and shown_file.id = ${file}
        and shown_file.deleted = 0 and ${hashNamed('shown_file')}
        and (shown_file.made_by = ${holder}
             or exists (select 1 from vouched_pictures vouched
                         where vouched.note_id = shown.note_id and vouched.hash = shown.hash)))`
export const holdsFile = (guest: boolean, holder: string, space: string, file: string): string => {
  const table = guest ? 'guest_members' : 'space_members'
  const who = guest ? 'guest_id' : 'email'
  const joined = guest ? ' and held_file.joined_at is not null' : ''
  return `exists (select 1 from ${table} held_file
     where held_file.space_id = ${space} and held_file.${who} = ${holder} and held_file.item <> ''${joined}
       and ${fileUnder('held_file.space_id', 'held_file.item', file)})`
}
