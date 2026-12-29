drop table web_keys;
drop table web_states;
drop table web_chunks;
drop table space_entries;
drop table push_reminders;

alter table users drop column web_sync;
alter table devices drop column public_key;
alter table spaces drop column web_store;
