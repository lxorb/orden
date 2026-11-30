create table space_bookmarks (
  space_id   text    not null references spaces(id) on delete cascade,
  holder     text    not null,
  bookmarks  text    not null default '[]',
  updated_at integer not null,
  primary key (space_id, holder)
);

create index space_bookmarks_holder on space_bookmarks(holder);

insert or ignore into space_bookmarks (space_id, holder, bookmarks, updated_at)
  select id, 'user:' || user_id, bookmarks, updated_at from spaces where bookmarks <> '[]';

insert or ignore into space_bookmarks (space_id, holder, bookmarks, updated_at)
  select sp.id, 'user:' || u.id, sp.bookmarks, sp.updated_at
    from spaces sp
    join space_members m on m.space_id = sp.id and m.item = ''
    join users u on u.email = m.email
   where sp.bookmarks <> '[]';
