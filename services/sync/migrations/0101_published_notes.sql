create table published_notes (
  note_id      text    primary key,
  space_id     text    not null references spaces(id) on delete cascade,
  slug         text    not null unique,
  options      text    not null default '{}',
  published_at integer not null,
  updated_at   integer not null
);
create index published_notes_space on published_notes(space_id);

create table note_activity (
  id       text    primary key,
  space_id text    not null references spaces(id) on delete cascade,
  note_id  text    not null,
  kind     text    not null,
  by_user  text,
  at       integer not null,
  detail   text    not null default '{}'
);
create index note_activity_note on note_activity(note_id, at);
