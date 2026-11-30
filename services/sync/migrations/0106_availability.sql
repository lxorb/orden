alter table users add column availability text not null default 'online';
update users set availability = 'offline' where hidden = 1;
update users set availability = 'dnd'
 where availability = 'online'
   and json_valid(status)
   and json_extract(status, '$.quiet') = 1
   and (json_extract(status, '$.until') is null
        or json_extract(status, '$.until') > cast(strftime('%s', 'now') as integer) * 1000);
