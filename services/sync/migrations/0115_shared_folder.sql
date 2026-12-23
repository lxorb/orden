alter table notes add column shares_folder text;

update notes
   set shares_folder = folder_id
 where folder_id is not null
   and id in (select item from space_members where item <> ''
              union select item from guest_members where item <> '' and declined_at is null
              union select item from space_links where item <> ''
              union select item from space_requests where item <> ''
              union select item from once_shared where item <> '')
   and (lower(name) in ('index.md', '_index.md')
        or (lower(substr(name, -3)) = '.md'
            and substr(name, 1, length(name) - 3) = (select name from folders where id = notes.folder_id)));
