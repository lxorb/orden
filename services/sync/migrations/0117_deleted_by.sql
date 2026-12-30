alter table notes add column deleted_by text;

alter table folders add column deleted_by text;

update notes
   set deleted_by = coalesce((select user_id from devices where id = notes.updated_by),
                             (select id from guests where notes.updated_by like 'guest:%' and id = substr(notes.updated_by, 7)),
                             (select user_id from sessions where notes.updated_by like 'session:%'
                                 and token_hash between substr(notes.updated_by, 9) and substr(notes.updated_by, 9) || 'g' limit 1),
                             (select user_id from mcp_tokens where notes.updated_by like 'program:%'
                                 and token_hash between substr(notes.updated_by, 9) and substr(notes.updated_by, 9) || 'g' limit 1),
                             (select user_id from oauth_grants where notes.updated_by like 'program:%'
                                 and access_hash between substr(notes.updated_by, 9) and substr(notes.updated_by, 9) || 'g' limit 1))
 where deleted = 1 and deleted_at is not null;

update folders
   set deleted_by = coalesce((select user_id from devices where id = folders.updated_by),
                             (select id from guests where folders.updated_by like 'guest:%' and id = substr(folders.updated_by, 7)),
                             (select user_id from sessions where folders.updated_by like 'session:%'
                                 and token_hash between substr(folders.updated_by, 9) and substr(folders.updated_by, 9) || 'g' limit 1),
                             (select user_id from mcp_tokens where folders.updated_by like 'program:%'
                                 and token_hash between substr(folders.updated_by, 9) and substr(folders.updated_by, 9) || 'g' limit 1),
                             (select user_id from oauth_grants where folders.updated_by like 'program:%'
                                 and access_hash between substr(folders.updated_by, 9) and substr(folders.updated_by, 9) || 'g' limit 1))
 where deleted = 1 and deleted_at is not null;

update note_versions
   set by = coalesce((select user_id from devices where id = note_versions.device),
                             (select id from guests where note_versions.device like 'guest:%' and id = substr(note_versions.device, 7)),
                             (select user_id from sessions where note_versions.device like 'session:%'
                                 and token_hash between substr(note_versions.device, 9) and substr(note_versions.device, 9) || 'g' limit 1),
                             (select user_id from mcp_tokens where note_versions.device like 'program:%'
                                 and token_hash between substr(note_versions.device, 9) and substr(note_versions.device, 9) || 'g' limit 1),
                             (select user_id from oauth_grants where note_versions.device like 'program:%'
                                 and access_hash between substr(note_versions.device, 9) and substr(note_versions.device, 9) || 'g' limit 1),
                             by)
 where device is not null
   and not exists (select 1 from users where id = note_versions.by)
   and not exists (select 1 from guests where id = note_versions.by);
