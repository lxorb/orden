create table vouched_pictures (
  note_id text not null references notes(id) on delete cascade,
  hash text not null,
  primary key (note_id, hash)
);

insert or ignore into vouched_pictures (note_id, hash)
  select p.note_id, p.hash from note_pictures p join notes n on n.id = p.note_id
   where exists (select 1 from blobs b where b.hash = p.hash and b.type like 'image/%')
      or (not exists (select 1 from space_members m where m.space_id = n.space_id and m.item <> '' and m.role = 'write')
          and not exists (select 1 from guest_members g where g.space_id = n.space_id and g.item <> '' and g.role = 'write')
          and not exists (select 1 from space_links l where l.space_id = n.space_id and l.item <> '' and l.role = 'write'));
