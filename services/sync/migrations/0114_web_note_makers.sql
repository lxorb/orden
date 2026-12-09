alter table notes add column maker_guessed integer not null default 0;

update notes
   set made_by = coalesce((select user_id from devices where id = notes.updated_by),
                          (select user_id from spaces where id = notes.space_id)),
       maker_guessed = 1
 where made_by is null and (kind = 'url' or path like '%.url');

update notes
   set maker_guessed = 2
 where maker_guessed = 1 and deleted = 0 and version <= 2 and epoch = 1
   and space_id in (select space_id from space_members)
   and epoch_base = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'
   and exists (select 1 from devices where id = notes.doc_by and user_id = notes.made_by)
   and exists (select 1 from devices where id = notes.updated_by and user_id = notes.made_by)
   and not exists (select 1 from json_each(coalesce(notes.changes_by, '{}')) hand
                    where not exists (select 1 from devices where id = hand.key and user_id = notes.made_by));

update notes
   set seq = (select next from space_cursor where space_id = notes.space_id)
             + (select count(*) from notes other
                 where other.space_id = notes.space_id and other.maker_guessed = 2 and other.id < notes.id)
 where maker_guessed = 2 and exists (select 1 from space_cursor where space_id = notes.space_id);

update space_cursor
   set next = next + (select count(*) from notes where space_id = space_cursor.space_id and maker_guessed = 2)
 where space_id in (select space_id from notes where maker_guessed = 2);

update notes set maker_guessed = 0 where maker_guessed = 2;
