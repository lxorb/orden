import { describe, expect, test } from 'vitest'
import { isHousekeeping } from './housekeeping'

describe('what an app or a system keeps for itself', () => {
  test.each([
    '.obsidian/app.json',
    '.obsidian/plugins/dataview/main.js',
    'Old vault/.obsidian/graph.json',
    '.trash/Old.md',
    '.orden/Notes/.index.0.json',
    'Notes/.Plan.md.123-0.orden.tmp',
    '.Trash-1000/files/Old.md',
    '.git/HEAD',
    'Submodule/.git',
    '.stversions/A.md',
    'Projects/node_modules/x/README.md',
    '.DS_Store',
    'Notes/.DS_Store',
    'Notes/._Plan.md',
    '__MACOSX/Notes/Plan.md',
    'Thumbs.db',
    'Pictures/thumbs.db',
    'Desktop.ini',
    'Icon\r',
    '$RECYCLE.BIN/S-1-5/Plan.md',
    'System Volume Information/tracking.log',
    'Photos/@eaDir/cat.jpg/SYNOPHOTO_THUMB_M.jpg',
    'Notes/~$Plan.docx',
    '.trashed-1790000000-Plan.md',
  ])('%j is', (path) => expect(isHousekeeping(path)).toBe(true))
  test.each([
    'Notes/A.md',
    'Trash/Old.md',
    'Obsidian/app.json',
    'git/HEAD.md',
    'node_modules.md',
    'Icon.png',
    'desktop.ini.md',
    'Thumbs.db.md',
    '.attachments/cat.png',
    '.NET tips.md',
    '.Inbox.md',
    '.gitignore',
    '~ideas.md',
  ])('%j is not', (path) => expect(isHousekeeping(path)).toBe(false))
})
