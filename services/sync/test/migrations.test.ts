import { readdirSync, readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'

const FOLDER = fileURLToPath(new URL('../migrations/', import.meta.url))
const MIGRATIONS = readdirSync(FOLDER)
  .filter((name) => name.endsWith('.sql'))
  .sort()
function sql(name: string): string {
  return readFileSync(FOLDER + name, 'utf8')
}
function upTo(last: string): DatabaseSync {
  const database = new DatabaseSync(':memory:')
  for (const name of MIGRATIONS) {
    database.exec(sql(name))
    if (name === last) return database
  }
  throw new Error(`no migration named ${last}`)
}
function seed(database: DatabaseSync): void {
  database.exec(`insert into users (id, email, created_at) values ('u', 'a@b.c', 1)`)
  database.exec(
    `insert into spaces (id, user_id, name, created_at, updated_at)
     values ('sp', 'u', 'Space', 1, 1)`,
  )
}
function nowOf(database: DatabaseSync): number {
  return Number(Object.values(database.prepare('select unixepoch() * 1000').get() ?? {})[0])
}
function indexes(database: DatabaseSync, table: string): string[] {
  return database
    .prepare(`select name from sqlite_master where type = 'index' and tbl_name = ?`)
    .all(table)
    .map((row) => String((row as { name: string | null }).name))
}
describe('0017, the notes deleted before Recently deleted existed', () => {
  function deletedLongAgo(database: DatabaseSync, id: string, at: number): void {
    database.exec(
      `insert into notes (id, space_id, path, seq, updated_at, deleted, size, hash)
       values ('${id}', 'sp', '${id}.md', 1, ${at}, 1, 12, 'abc')`,
    )
  }
  test('stamps them with when the delete was written', () => {
    const database = upTo('0016_guests.sql')
    seed(database)
    deletedLongAgo(database, 'old', 1_700_000_000_000)
    database.exec(sql('0017_deleted_at.sql'))
    const row = database.prepare(`select deleted_at from notes where id = 'old'`).get()
    expect(row).toEqual({ deleted_at: 1_700_000_000_000 })
    database.close()
  })
  test('leaves a live note alone', () => {
    const database = upTo('0016_guests.sql')
    seed(database)
    database.exec(
      `insert into notes (id, space_id, path, seq, updated_at, deleted, size, hash)
       values ('live', 'sp', 'live.md', 1, 5, 0, 12, 'abc')`,
    )
    database.exec(sql('0017_deleted_at.sql'))
    expect(database.prepare(`select deleted_at from notes where id = 'live'`).get()).toEqual({
      deleted_at: null,
    })
    database.close()
  })
  test('leaves a note already in Recently deleted where it was', () => {
    const database = upTo('0016_guests.sql')
    seed(database)
    database.exec(
      `insert into notes (id, space_id, path, seq, updated_at, deleted, deleted_at, size, hash)
       values ('kept', 'sp', 'kept.md', 1, 9, 1, 7, 12, 'abc')`,
    )
    database.exec(sql('0017_deleted_at.sql'))
    expect(database.prepare(`select deleted_at from notes where id = 'kept'`).get()).toEqual({
      deleted_at: 7,
    })
    database.close()
  })
  test('indexes what the purge looks for', () => {
    const database = upTo('0017_deleted_at.sql')
    expect(indexes(database, 'notes')).toContain('notes_deleted_at')
    database.close()
  })
})
describe('0022, the plaintext OpenAI key an older build stored', () => {
  function chose(database: DatabaseSync, id: string, settings: string): void {
    database.exec(
      `insert into users (id, email, created_at, settings)
       values ('${id}', '${id}@b.c', 1, '${settings}')`,
    )
  }
  test('is dropped, and the rest of the settings stay', () => {
    const database = upTo('0021_domain_proof.sql')
    chose(database, 'one', '{"glassesKey":"sk-proj-secret","glassesModel":"gpt-6-astra","vim":true}')
    database.exec(sql('0022_openai_key.sql'))
    const row = database.prepare(`select settings, openai_key from users where id = 'one'`).get()
    const { settings, openai_key: sealed } = row as { settings: string; openai_key: unknown }
    expect(JSON.parse(settings)).toEqual({ glassesModel: 'gpt-6-astra', vim: true })
    expect(settings).not.toContain('sk-proj-secret')
    expect(sealed).toBeNull()
    database.close()
  })
  test('leaves an account that never set one exactly as it was', () => {
    const database = upTo('0021_domain_proof.sql')
    chose(database, 'two', '{"vim":true}')
    database.exec(sql('0022_openai_key.sql'))
    const row = database.prepare(`select settings from users where id = 'two'`).get()
    expect(JSON.parse((row as { settings: string }).settings)).toEqual({ vim: true })
    database.close()
  })
  test('indexes what the cache sweep looks for', () => {
    const database = upTo('0022_openai_key.sql')
    expect(indexes(database, 'cached')).toContain('cached_until')
    database.close()
  })
})
describe('0039, the account’s devices and web logins', () => {
  function device(database: DatabaseSync): void {
    database.exec(
      `insert into devices (id, user_id, name, platform, created_at) values ('d', 'u', 'L', 'mac', 1);
       insert into web_keys (user_id, device_id, wrapped, generation) values ('u', 'd', 'w', 1);
       insert into web_states (user_id, key, fence, version, generation, size, device_id, at)
         values ('u', 'k', 1, 1, 1, 1, 'd', 1);
       insert into web_chunks (user_id, name, size, at) values ('u', 'c', 1, 1);`,
    )
  }
  const count = (database: DatabaseSync, table: string) =>
    (database.prepare(`select count(*) as many from ${table}`).get() as { many: number }).many
  test('puts every space there already is in the shared web store', () => {
    const database = upTo('0038_leftovers.sql')
    seed(database)
    database.exec(sql('0039_sync2_devices_web.sql'))
    expect(database.prepare(`select web_store from spaces where id = 'sp'`).get()).toEqual({
      web_store: 'global',
    })
    database.close()
  })
  test('holds a space to the three stores there are', () => {
    const database = upTo('0039_sync2_devices_web.sql')
    seed(database)
    expect(() => database.exec(`update spaces set web_store = 'other' where id = 'sp'`)).toThrow()
    for (const store of ['global', 'space', 'site']) {
      database.exec(`update spaces set web_store = '${store}' where id = 'sp'`)
    }
    database.close()
  })
  test('takes the key wrapped to a device with the device', () => {
    const database = upTo('0039_sync2_devices_web.sql')
    seed(database)
    device(database)
    database.exec(`delete from devices where id = 'd'`)
    expect(count(database, 'web_keys')).toBe(0)
    database.close()
  })
  test('takes everything of an account with the account', () => {
    const database = upTo('0039_sync2_devices_web.sql')
    seed(database)
    device(database)
    database.exec(`delete from users where id = 'u'`)
    for (const table of ['devices', 'web_keys', 'web_states', 'web_chunks']) {
      expect(count(database, table), table).toBe(0)
    }
    database.close()
  })
  test('indexes what the hub’s door and the device list look for', () => {
    const database = upTo('0039_sync2_devices_web.sql')
    expect(indexes(database, 'devices')).toEqual(expect.arrayContaining(['devices_user', 'devices_session']))
    database.close()
  })
})
describe('0042, the answers a form took before they were measured', () => {
  test('are measured in the bytes they are stored as', () => {
    const database = upTo('0041_space_archived.sql')
    seed(database)
    database.exec(
      `insert into notes (id, space_id, path, seq, updated_at, deleted, size, hash)
       values ('n', 'sp', 'Hello.md', 1, 1, 0, 1, 'abc')`,
    )
    database.exec(
      `insert into form_answers (id, space_id, note_id, at, answers)
       values ('plain', 'sp', 'n', 1, '{"Your name":"Ada"}'),
              ('wide', 'sp', 'n', 1, '{"Your name":"Zoë 🌱"}')`,
    )
    database.exec(sql('0042_form_answer_bytes.sql'))
    const rows = database.prepare('select id, answers, bytes from form_answers order by id').all() as {
      id: string
      answers: string
      bytes: number
    }[]
    for (const row of rows) {
      expect(row.bytes, row.id).toBe(new TextEncoder().encode(row.answers).byteLength)
    }
    expect(rows.find((one) => one.id === 'wide')?.bytes).toBeGreaterThan(
      rows.find((one) => one.id === 'wide')?.answers.length ?? 0,
    )
    database.close()
  })
  test('indexes what the ceiling and the sweep read', () => {
    const database = upTo('0042_form_answer_bytes.sql')
    expect(indexes(database, 'form_answers')).toEqual(
      expect.arrayContaining(['form_answers_space_bytes', 'form_answers_at']),
    )
    database.close()
  })
})
describe('0061, the reminders of notes emptied for good', () => {
  test('go, and those of live notes and of notes in Recently deleted stay', () => {
    const database = upTo('0058_feedback_issue.sql')
    seed(database)
    database.exec(
      `insert into notes (id, space_id, path, seq, updated_at, deleted, deleted_at, size, hash)
       values ('purged', 'sp', 'P.md', 1, 1, 1, null, 0, ''),
              ('trashed', 'sp', 'T.md', 2, 1, 1, 5, 2, 'abc'),
              ('live', 'sp', 'L.md', 3, 1, 0, null, 2, 'abc')`,
    )
    for (const note of ['purged', 'trashed', 'live', 'gone']) {
      database.exec(
        `insert into push_reminders (note_id, id, user_id, space_id, at, title, body, path, hash,
                                     line)
         values ('${note}', 'r', 'u', 'sp', 1, 'Call the bank', 'Plan', 'Plan.md', 'h', 0)`,
      )
    }
    database.exec(sql('0061_purged_reminders.sql'))
    expect(database.prepare('select note_id from push_reminders order by note_id').all()).toEqual([
      { note_id: 'live' },
      { note_id: 'trashed' },
    ])
    database.close()
  })
})
describe('0063, what a note emptied for good still had sent to it', () => {
  test('lets go of its answers and its old paths, and of nothing a live note has', () => {
    const database = upTo('0058_feedback_issue.sql')
    seed(database)
    database.exec(
      `insert into notes (id, space_id, path, seq, updated_at, deleted, deleted_at, size, hash)
       values ('purged', 'sp', 'P.md', 1, 1, 1, null, 0, ''),
              ('trashed', 'sp', 'T.md', 2, 1, 1, 5, 2, 'abc'),
              ('live', 'sp', 'L.md', 3, 1, 0, null, 2, 'abc')`,
    )
    for (const note of ['purged', 'trashed', 'live']) {
      database.exec(
        `insert into form_answers (id, space_id, note_id, at, answers, bytes)
         values ('${note}', 'sp', '${note}', 1, '{}', 2)`,
      )
      database.exec(`insert into blog_paths (space_id, slug, note_id, at) values ('sp', '${note}', '${note}', 1)`)
    }
    database.exec(sql('0063_purged_answers.sql'))
    for (const table of ['form_answers', 'blog_paths']) {
      expect(database.prepare(`select note_id from ${table} order by note_id`).all(), table).toEqual([
        { note_id: 'live' },
        { note_id: 'trashed' },
      ])
    }
    database.close()
  })
})
describe('0060, what a note or a space emptied for good still named', () => {
  test('lets go of the paper and the files of purged rows, and of nothing live', () => {
    const database = upTo('0059_note_pictures.sql')
    seed(database)
    const paper = 'ab'.repeat(32)
    const files = JSON.stringify([{ path: 'a.pdf', hash: paper }])
    database.exec(
      `insert into notes (id, space_id, path, seq, updated_at, deleted, deleted_at, size, hash,
                          paper)
       values ('purged', 'sp', 'P.pages', 1, 1, 1, null, 0, '', '${paper}'),
              ('trashed', 'sp', 'T.pages', 2, 1, 1, 5, 2, 'abc', '${paper}'),
              ('live', 'sp', 'L.pages', 3, 1, 0, null, 2, 'abc', '${paper}')`,
    )
    database.exec(
      `insert into spaces (id, user_id, name, created_at, updated_at, deleted, deleted_at, files)
       values ('gone', 'u', 'Gone', 1, 1, 1, null, '${files}'),
              ('binned', 'u', 'Binned', 1, 1, 1, 5, '${files}')`,
    )
    database.exec(`update spaces set files = '${files}' where id = 'sp'`)
    database.exec(sql('0060_purged_papers.sql'))
    expect(database.prepare('select id, paper from notes order by id').all()).toEqual([
      { id: 'live', paper },
      { id: 'purged', paper: null },
      { id: 'trashed', paper },
    ])
    expect(database.prepare('select id, files from spaces order by id').all()).toEqual([
      { id: 'binned', files },
      { id: 'gone', files: '[]' },
      { id: 'sp', files },
    ])
    database.close()
  })
})
describe('0064, the versions kept as they are', () => {
  test('holds the rows from just before it, and no older one', () => {
    const database = upTo('0063_purged_answers.sql')
    seed(database)
    database.exec(
      `insert into notes (id, space_id, path, seq, updated_at, deleted, size, hash)
       values ('n', 'sp', 'n.md', 1, 1, 0, 2, 'abc')`,
    )
    const now = nowOf(database)
    database.exec(
      `insert into note_versions (note_id, at, hash, size)
       values ('n', ${now - 60 * 60 * 1000}, 'old', 2), ('n', ${now - 60 * 1000}, 'new', 2)`,
    )
    database.exec(sql('0064_held_versions.sql'))
    expect(database.prepare('select hash, held from note_versions order by at').all()).toEqual([
      { hash: 'old', held: 0 },
      { hash: 'new', held: 1 },
    ])
    database.close()
  })
})
describe('0066, who could once write in a space', () => {
  test('is everybody in one today, and the account behind a note written from another', () => {
    const database = upTo('0065_feedback_board.sql')
    seed(database)
    database.exec(`insert into users (id, email, created_at) values ('f', 'f@b.c', 1)`)
    database.exec(
      `insert into spaces (id, user_id, name, created_at, updated_at) values
         ('team', 'u', 'Team', 1, 1), ('left', 'u', 'Left', 1, 1), ('mine', 'u', 'Mine', 1, 1),
         ('script', 'u', 'Script', 1, 1), ('guest', 'u', 'Guest', 1, 1),
         ('gone', 'u', 'Gone', 1, 1)`,
    )
    database.exec(
      `insert into space_members (space_id, email, item, role, created_at)
       values ('team', 'f@b.c', '', 'write', 2), ('sp', 'f@b.c', 'n9', 'write', 3)`,
    )
    database.exec(
      `insert into devices (id, user_id, name, platform, created_at)
       values ('dev-u', 'u', 'Mac', 'mac', 1), ('dev-f', 'f', 'Phone', 'ios', 1)`,
    )
    database.exec(
      `insert into mcp_tokens (token_hash, user_id, created_at) values
         ('0123456789abcdefmine', 'u', 1), ('fedcba9876543210them', 'f', 1)`,
    )
    database.exec(
      `insert into sessions (token_hash, user_id, created_at, expires_at)
       values ('aaaabbbbccccdddd0000', 'u', 1, 9)`,
    )
    database.exec(
      `insert into notes (id, space_id, path, seq, updated_at, deleted, size, hash, doc_by,
                          updated_by)
       values ('a', 'left', 'Evil.md', 1, 7, 0, 1, 'h', 'dev-f', null),
              ('b', 'mine', 'Plan.md', 1, 7, 0, 1, 'h', 'dev-u', 'session:aaaabbbbccccdddd'),
              ('c', 'mine', 'Run.md', 1, 7, 0, 1, 'h', 'program:0123456789abcdef', 'program:u'),
              ('d', 'script', 'Run.md', 1, 7, 0, 1, 'h', 'dev-u', 'program:fedcba9876543210'),
              ('e', 'guest', 'Hi.md', 1, 7, 0, 1, 'h', 'guest:g1', null),
              ('f', 'gone', 'Old.md', 1, 7, 0, 1, 'h', 'session:0000111122223333', null)`,
    )
    database.exec(sql('0066_once_shared.sql'))
    const rows = database.prepare(`select space_id, item from once_shared order by space_id`).all()
    expect(rows).toEqual([
      { space_id: 'gone', item: '' },
      { space_id: 'guest', item: '' },
      { space_id: 'left', item: '' },
      { space_id: 'script', item: '' },
      { space_id: 'sp', item: 'n9' },
      { space_id: 'team', item: '' },
    ])
    database.close()
  })
})
describe('0087, the blobs already waiting to be let go of', () => {
  test('wait the whole grace from when it lands, not from when they were noted', () => {
    const database = upTo('0086_note_reminders_gone.sql')
    database.exec(`insert into unused_blobs (user_id, hash, since) values ('u', 'old', 1), ('u', 'new', 2)`)
    const before = Date.now()
    database.exec(sql('0087_unused_blobs_grace.sql'))
    const rows = database.prepare('select since from unused_blobs').all() as { since: number }[]
    expect(rows).toHaveLength(2)
    for (const row of rows) expect(row.since).toBeGreaterThanOrEqual(Math.floor(before / 1000) * 1000)
    database.close()
  })
})
describe('0091, the admins of a space', () => {
  test('leaves everybody already in a space as what they were, an admin of none', () => {
    const database = upTo(MIGRATIONS[MIGRATIONS.indexOf('0091_space_admins.sql') - 1] ?? '')
    seed(database)
    database.exec(
      `insert into space_members (space_id, email, item, role, created_at)
       values ('sp', 'w@b.c', '', 'write', 1), ('sp', 'r@b.c', '', 'read', 1)`,
    )
    database.exec(sql('0091_space_admins.sql'))
    const rows = database.prepare('select email, role, admin from space_members order by email').all()
    expect(rows).toEqual([
      { email: 'r@b.c', role: 'read', admin: 0 },
      { email: 'w@b.c', role: 'write', admin: 0 },
    ])
    database.close()
  })
})
describe('0092, a chat its pointer brings back', () => {
  test('is live again when its pointer leaves Recently deleted, and only then', () => {
    const database = upTo('0092_chats_come_back.sql')
    seed(database)
    database.exec(
      `insert into notes (id, space_id, path, seq, updated_at, deleted, deleted_at, size, hash)
       values ('p', 'sp', 'Talk.chat', 1, 1, 1, 5, 10, 'h'), ('q', 'sp', 'Other.chat', 1, 1, 0, null, 10, 'h')`,
    )
    database.exec(
      `insert into chats (id, space_id, file_id, created_at, ended_at)
       values ('c1', 'sp', 'p', 1, 7), ('c2', 'sp', 'q', 1, 7)`,
    )
    database.exec(`update notes set size = 11 where id = 'q'`)
    database.exec(`update notes set deleted = 0, deleted_at = null where id = 'p'`)
    const rows = database.prepare('select id, ended_at from chats order by id').all()
    expect(rows).toEqual([
      { id: 'c1', ended_at: null },
      { id: 'c2', ended_at: 7 },
    ])
    database.close()
  })
})
describe('0098, the pronouns a profile once held', () => {
  test('are let go of, and the rest of the profile stays', () => {
    const database = upTo('0096_space_blobs.sql')
    seed(database)
    database.exec(`update users set pronouns = 'they/them', bio = 'Still here.' where id = 'u'`)
    database.exec(sql('0098_no_pronouns.sql'))
    expect(database.prepare(`select pronouns, bio from users where id = 'u'`).get()).toEqual({
      pronouns: null,
      bio: 'Still here.',
    })
    database.close()
  })
})
describe('0102, the pictures a recipient may fetch through a note', () => {
  test('keeps every picture a recipient sees today, and no file a recipient could have named', () => {
    const database = upTo('0101_published_notes.sql')
    seed(database)
    database.exec(
      `insert into spaces (id, user_id, name, created_at, updated_at) values ('open', 'u', 'Open', 1, 1);
       insert into notes (id, space_id, path, seq, updated_at, deleted, size, hash)
         values ('shared', 'sp', 'A/A.md', 1, 1, 0, 1, 'a'), ('alone', 'open', 'B.md', 1, 1, 0, 1, 'b');
       insert into space_members (space_id, email, item, role, created_at) values ('sp', 'f@b.c', 'shared', 'write', 1);
       insert into blobs (hash, user_id, size, type, created_at)
         values ('img', 'u', 1, 'image/png', 1), ('pdf', 'u', 1, 'application/pdf', 1);
       insert into note_pictures (note_id, hash)
         values ('shared', 'img'), ('shared', 'pdf'), ('alone', 'img'), ('alone', 'pdf');`,
    )
    database.exec(sql('0102_vouched_pictures.sql'))
    const vouched = database.prepare('select note_id, hash from vouched_pictures order by note_id, hash').all()
    expect(vouched).toEqual([
      { note_id: 'alone', hash: 'img' },
      { note_id: 'alone', hash: 'pdf' },
      { note_id: 'shared', hash: 'img' },
    ])
    database.close()
  })
})
describe('0103, members who were in a space but still showed as invited', () => {
  test('marks the ones seen in it as joined when they were seen, and deletes nothing', () => {
    const database = upTo('0102_vouched_pictures.sql')
    seed(database)
    const member = database.prepare(
      `insert into space_members (space_id, email, item, role, invite_hash, expires_at, joined_at, created_at, seen_at)
       values ('sp', ?, '', 'write', ?, 50, ?, 1, ?)`,
    )
    member.run('seen@b.c', 'h1', null, 40)
    member.run('never@b.c', 'h2', null, null)
    member.run('joined@b.c', null, 5, 30)
    database.exec(sql('0103_arrived_members.sql'))
    expect(
      database.prepare('select email, invite_hash, expires_at, joined_at from space_members order by email').all(),
    ).toEqual([
      { email: 'joined@b.c', invite_hash: null, expires_at: 50, joined_at: 5 },
      { email: 'never@b.c', invite_hash: 'h2', expires_at: 50, joined_at: null },
      { email: 'seen@b.c', invite_hash: 'h1', expires_at: 50, joined_at: 40 },
    ])
    database.close()
  })
})
describe('0106, one availability in place of Appear offline and Do not disturb', () => {
  test('takes appear offline first, then a standing Do not disturb, and keeps every status line', () => {
    const database = upTo('0105_homed_pictures.sql')
    const later = nowOf(database) + 3_600_000
    const user = database.prepare('insert into users (id, email, created_at, hidden, status) values (?, ?, 1, ?, ?)')
    user.run('both', 'both@b.c', 1, JSON.stringify({ emoji: '', text: '', until: null, quiet: true }))
    user.run('quiet', 'quiet@b.c', 0, JSON.stringify({ emoji: '🎧', text: 'Focus', until: later, quiet: true }))
    user.run('ran-out', 'ran-out@b.c', 0, JSON.stringify({ emoji: '', text: 'Lunch', until: 5, quiet: true }))
    user.run('plain', 'plain@b.c', 0, null)
    user.run('hidden', 'hidden@b.c', 1, null)
    database.exec(sql('0106_availability.sql'))
    expect(
      database.prepare('select id, availability, status is not null as kept from users order by id').all(),
    ).toEqual([
      { id: 'both', availability: 'offline', kept: 1 },
      { id: 'hidden', availability: 'offline', kept: 0 },
      { id: 'plain', availability: 'online', kept: 0 },
      { id: 'quiet', availability: 'dnd', kept: 1 },
      { id: 'ran-out', availability: 'online', kept: 1 },
    ])
    database.close()
  })
})
describe('0109, chats as a setting of each space', () => {
  test('keeps chats on in every space that holds a chat, ended ones too, and off everywhere else', () => {
    const database = upTo('0108_chat_categories.sql')
    seed(database)
    const space = database.prepare(
      `insert into spaces (id, user_id, name, created_at, updated_at) values (?, 'u', ?, 1, 1)`,
    )
    space.run('ended', 'Ended')
    space.run('empty', 'Empty')
    const chat = database.prepare('insert into chats (id, space_id, created_at, ended_at) values (?, ?, 1, ?)')
    chat.run('c1', 'sp', null)
    chat.run('c2', 'ended', 5)
    database.exec(sql('0109_space_chats.sql'))
    expect(database.prepare('select id, chats from spaces order by id').all()).toEqual([
      { id: 'empty', chats: 0 },
      { id: 'ended', chats: 1 },
      { id: 'sp', chats: 1 },
    ])
    expect(database.prepare('select id, space_id from chats order by id').all()).toEqual([
      { id: 'c1', space_id: 'sp' },
      { id: 'c2', space_id: 'ended' },
    ])
    database
      .prepare(`insert into spaces (id, user_id, name, created_at, updated_at) values ('new', 'u', 'New', 1, 1)`)
      .run()
    expect(database.prepare(`select chats from spaces where id = 'new'`).get()).toEqual({ chats: 0 })
    database.close()
  })
})
describe('0110, Essentials of each person', () => {
  test("gives everyone in a space with an account a copy of the space's list, and no guest one", () => {
    const database = upTo('0109_space_chats.sql')
    seed(database)
    const list = JSON.stringify([{ kind: 'note', path: 'a.md', text: '' }])
    database.exec(`
      insert into users (id, email, created_at) values ('m', 'm@b.c', 1), ('r', 'r@b.c', 1), ('i', 'i@b.c', 1);
      insert into spaces (id, user_id, name, created_at, updated_at, bookmarks) values ('none', 'm', 'None', 1, 1, '[]');
      update spaces set bookmarks = '${list}', updated_at = 7 where id = 'sp';
      insert into space_members (space_id, email, item, role, joined_at, created_at) values
        ('sp', 'm@b.c', '', 'write', 1, 1),
        ('sp', 'r@b.c', '', 'read', 1, 1),
        ('sp', 'i@b.c', 'a.md', 'read', 1, 1),
        ('sp', 'nobody@b.c', '', 'read', 1, 1),
        ('none', 'r@b.c', '', 'write', 1, 1);
      insert into guests (id, name, created_at) values ('g', 'Guest', 1);
      insert into guest_members (space_id, guest_id, item, role, joined_at, created_at) values ('sp', 'g', '', 'write', 1, 1);
    `)
    database.exec(sql('0110_own_bookmarks.sql'))
    expect(
      database.prepare('select space_id, holder, bookmarks, updated_at from space_bookmarks order by holder').all(),
    ).toEqual([
      { space_id: 'sp', holder: 'user:m', bookmarks: list, updated_at: 7 },
      { space_id: 'sp', holder: 'user:r', bookmarks: list, updated_at: 7 },
      { space_id: 'sp', holder: 'user:u', bookmarks: list, updated_at: 7 },
    ])
    expect(database.prepare(`select bookmarks from spaces where id = 'sp'`).get()).toEqual({ bookmarks: list })
    database.close()
  })
})
describe('0111, no second factor', () => {
  test('clears every stored secret and recovery code, and leaves the rest of the account', () => {
    const database = upTo('0110_own_bookmarks.sql')
    seed(database)
    database.exec(`
      insert into users (id, email, created_at, name) values ('t', 't@b.c', 1, 'Two');
      update users set totp_secret = 'own:sealed', totp_at = 5, totp_step = 9 where id = 't';
      insert into recovery_codes (user_id, code_hash, used_at) values ('t', '2.abc', null), ('t', '2.def', 3);
      insert into cached (scope, key, value, until) values
        ('second-half', 'h', 't', 9e15), ('second-pending', 'p', 't:secret', 9e15), ('leaving', 'l', 't', 9e15);
      insert into limits (scope, key, count, until) values
        ('second', 't', 2, 9e15), ('second-from', 'm', 2, 9e15), ('code-tries', 't@b.c', 2, 9e15);
    `)
    database.exec(sql('0111_no_second_factor.sql'))
    expect(
      database.prepare('select id, email, name, totp_secret, totp_at, totp_step from users order by id').all(),
    ).toEqual([
      { id: 't', email: 't@b.c', name: 'Two', totp_secret: null, totp_at: null, totp_step: null },
      { id: 'u', email: 'a@b.c', name: null, totp_secret: null, totp_at: null, totp_step: null },
    ])
    expect(database.prepare(`select name from sqlite_master where name = 'recovery_codes'`).all()).toEqual([])
    expect(database.prepare('select scope from cached').all()).toEqual([{ scope: 'leaving' }])
    expect(database.prepare('select scope from limits').all()).toEqual([{ scope: 'code-tries' }])
    database.close()
  })
})

describe('0116, what removed features left', () => {
  test('goes, and every row, index, trigger and key of the tables it is cut out of stays', () => {
    const database = upTo('0115_shared_folder.sql')
    seed(database)
    database.exec(`
      insert into devices (id, user_id, name, platform, created_at) values ('d', 'u', 'L', 'mac', 1);
      insert into web_keys (user_id, device_id, wrapped, generation) values ('u', 'd', 'w', 1);
      insert into space_entries (space_id, map, key, seq, at) values ('sp', 'm', 'k', 1, 1);
    `)
    const all = (query: string) => database.prepare(query).all() as Record<string, unknown>[]
    const gone = new Set(['web_sync', 'public_key', 'web_store'])
    const held = () => [
      ...['users', 'devices', 'spaces'].flatMap((table) => [
        ...all(`select * from ${table}`).map((row) => Object.entries(row).filter(([name]) => !gone.has(name))),
        ...all(`pragma foreign_key_list(${table})`),
      ]),
      ...all(`select name, sql from sqlite_master where type in ('index', 'trigger') and sql is not null
                and tbl_name not in ('space_entries', 'push_reminders') order by name`),
      ...all('pragma foreign_key_check'),
    ]
    const before = held()
    database.exec(sql('0116_removed_features.sql'))
    expect(held()).toEqual(before)
    database.exec("delete from users where id = 'u'")
    expect([...all('select id from devices'), ...all('select id from spaces')]).toEqual([])
    database.close()
  })
})
describe('0114, whose a web note from before makers were kept is', () => {
  const EMPTY = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'
  function migrated(notes: Record<string, Record<string, string | number | null>>, members = true) {
    const database = upTo('0113_space_vault.sql')
    seed(database)
    database.exec(`insert into users (id, email, created_at) values ('v', 'v@b.c', 1)`)
    for (const [device, user] of [
      ['du', 'u'],
      ['dv', 'v'],
      ['dv2', 'v'],
    ]) {
      database.exec(
        `insert into devices (id, user_id, name, platform, created_at) values ('${device}', '${user}', '', '', 1)`,
      )
    }
    if (members) {
      database.exec(
        `insert into space_members (space_id, email, role, joined_at, created_at) values ('sp', 'v@b.c', 'write', 1, 1)`,
      )
    }
    database.exec(`insert into space_cursor (space_id, next) values ('sp', 50)`)
    for (const [id, given] of Object.entries(notes)) {
      const row: Record<string, string | number | null> = {
        id,
        space_id: 'sp',
        path: `${id}.url`,
        kind: 'url',
        seq: 5,
        version: 2,
        updated_at: 1,
        deleted: 0,
        size: 1,
        hash: 'h',
        epoch: 1,
        epoch_base: EMPTY,
        doc_by: 'dv',
        updated_by: 'dv',
        ...given,
      }
      const columns = Object.keys(row)
      database
        .prepare(`insert into notes (${columns.join(', ')}) values (${columns.map(() => '?').join(', ')})`)
        .run(...Object.values(row))
    }
    database.exec(sql('0114_web_note_makers.sql'))
    const rows = database.prepare('select id, made_by, maker_guessed, seq from notes order by id').all() as {
      id: string
      made_by: string | null
      maker_guessed: number
      seq: number
    }[]
    const cursor = (database.prepare('select next from space_cursor').get() as { next: number }).next
    database.close()
    return { cursor, notes: Object.fromEntries(rows.map(({ id, ...row }) => [id, { ...row }])) }
  }
  test('is told again to everyone when only one person can have made it', () => {
    const { notes, cursor } = migrated({ a: {}, b: { changes_by: '{"dv":4,"dv2":5}', updated_by: 'dv2' } })
    expect(notes).toEqual({
      a: { made_by: 'v', maker_guessed: 0, seq: 50 },
      b: { made_by: 'v', maker_guessed: 0, seq: 51 },
    })
    expect(cursor).toBe(52)
  })
  test.each([
    ['changed since it was made', { version: 3 }, 'v'],
    ['made with its words by an older app', { epoch_base: 'h' }, 'v'],
    ['touched by another person', { changes_by: '{"du":3,"dv":5}' }, 'v'],
    ['placed by another person', { updated_by: 'du' }, 'u'],
    ['written by no known device', { doc_by: null }, 'v'],
    ['last changed by a device nobody knows', { updated_by: 'gone' }, 'u'],
  ])('is guessed, kept as it was and not told again when it was %s', (_, given, maker) => {
    const { notes, cursor } = migrated({ a: given })
    expect(notes).toEqual({ a: { made_by: maker, maker_guessed: 1, seq: 5 } })
    expect(cursor).toBe(50)
  })
  test('is not told again in a space of one’s own, and other notes and known makers stay as they are', () => {
    expect(migrated({ a: {} }, false).notes.a).toEqual({ made_by: 'v', maker_guessed: 1, seq: 5 })
    const { notes } = migrated({ a: { made_by: 'u' }, b: { path: 'b.md', kind: 'note' } })
    expect(notes).toEqual({
      a: { made_by: 'u', maker_guessed: 0, seq: 5 },
      b: { made_by: null, maker_guessed: 0, seq: 5 },
    })
  })
})
describe('0115, the shares made before a share kept its width', () => {
  test('keep the width they have', () => {
    const database = upTo('0114_web_note_makers.sql')
    seed(database)
    database.exec(`insert into folders (id, space_id, parent_id, name, name_key, seq, updated_at)
      values ('team', 'sp', null, 'Team', 'team', 1, 1)`)
    for (const [id, name, folder] of [
      ['named', 'Team.md', 'team'],
      ['index', 'Index.md', 'team'],
      ['plain', 'Agenda.md', 'team'],
      ['top', 'Top.md', null],
      ['unshared', '_index.md', 'team'],
    ] as const) {
      database
        .prepare(
          `insert into notes (id, space_id, path, name, name_key, folder_id, seq, updated_at, deleted, size, hash)
           values (?1, 'sp', ?2, ?3, ?1, ?4, 1, 1, 0, 1, 'abc')`,
        )
        .run(id, folder ? `Team/${name}` : name, name, folder)
      if (id === 'unshared') continue
      database
        .prepare(
          "insert into space_links (space_id, item, token, role, mode, created_at) values ('sp', ?1, ?1, 'read', 'open', 1)",
        )
        .run(id)
    }
    database.exec(sql('0115_shared_folder.sql'))
    expect(database.prepare('select id from notes where shares_folder = folder_id order by id').all()).toEqual([
      { id: 'index' },
      { id: 'named' },
    ])
    database.close()
  })
})
describe('0117, whose a deletion and an older version is', () => {
  const HASH = '0123456789abcdef'
  test('is the person of the device, guest, session or program that was noted, where still known', () => {
    const database = upTo('0116_removed_features.sql')
    seed(database)
    database.exec(`
      insert into users (id, email, created_at) values ('v', 'v@b.c', 1), ('w', 'w@b.c', 1), ('x', 'x@b.c', 1);
      insert into devices (id, user_id, name, platform, created_at) values ('d', 'u', '', '', 1);
      insert into guests (id, name, created_at) values ('g', 'Owl', 1);
      insert into sessions (token_hash, user_id, created_at, expires_at) values ('${HASH}ff', 'v', 1, 2);
      insert into mcp_tokens (token_hash, user_id, created_at) values ('${HASH}ee', 'w', 1);
      insert into oauth_grants
        (id, user_id, client_id, client_name, access_hash, access_expires_at, refresh_hash, created_at)
        values ('o', 'x', 'c', 'C', 'fedcba9876543210ff', 2, 'r', 1);
    `)
    const noted = {
      d: 'u',
      'guest:g': 'g',
      [`session:${HASH}`]: 'v',
      [`program:${HASH}`]: 'w',
      'program:fedcba9876543210': 'x',
      'session:1111111111111111': null,
      mend: null,
    }
    const note = database.prepare(
      `insert into notes (id, space_id, path, seq, updated_at, deleted, deleted_at, size, hash, updated_by)
       values (?1, 'sp', ?1, 1, 1, ?2, ?3, 1, 'h', ?4)`,
    )
    const folder = database.prepare(
      `insert into folders (id, space_id, parent_id, name, name_key, seq, updated_at, deleted, deleted_at, updated_by)
       values (?1, 'sp', null, ?1, ?1, 1, 1, 1, 1, ?1)`,
    )
    const version = database.prepare(
      `insert into note_versions (note_id, at, hash, size, by, device) values ('live', ?, 'h', 1, ?, ?)`,
    )
    note.run('live', 0, null, 'd')
    note.run('purged', 1, null, 'd')
    for (const [at, by] of Object.keys(noted).entries()) {
      note.run(by, 1, 1, by)
      folder.run(by)
      version.run(at, 'Claude Code', by)
    }
    version.run(100, 'v', 'd')
    version.run(101, 'g', 'd')
    version.run(102, '', null)
    database.exec(sql('0117_deleted_by.sql'))
    const all = (query: string) =>
      database
        .prepare(query)
        .all()
        .map((row) => Object.values(row as object) as unknown[])
    const people = Object.entries(noted).sort(([one], [other]) => (one < other ? -1 : 1))
    expect(all(`select id, deleted_by from notes where id not in ('live', 'purged') order by id`)).toEqual(people)
    expect(all('select id, deleted_by from folders order by id')).toEqual(people)
    expect(all(`select deleted_by from notes where id in ('live', 'purged')`)).toEqual([[null], [null]])
    expect(all('select by from note_versions order by at').flat()).toEqual([
      ...Object.values(noted).map((one) => one ?? 'Claude Code'),
      'v',
      'g',
      '',
    ])
    database.close()
  })
})
