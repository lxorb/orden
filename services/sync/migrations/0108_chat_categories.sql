create table chat_categories (
  id         text    primary key,
  space_id   text    not null references spaces(id) on delete cascade,
  name       text    not null,
  place      real    not null,
  created_at integer not null
);
create index chat_categories_space on chat_categories(space_id);

alter table chats add column category_id text;
alter table chats add column place real;
