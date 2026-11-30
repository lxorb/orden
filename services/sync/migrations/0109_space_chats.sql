alter table spaces add column chats integer not null default 0;
update spaces set chats = 1 where exists (select 1 from chats ch where ch.space_id = spaces.id);
