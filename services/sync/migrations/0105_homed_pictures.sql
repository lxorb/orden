insert or ignore into space_blobs (space_id, hash, created_at)
  select distinct n.space_id, p.hash, cast(strftime('%s', 'now') as integer) * 1000
    from note_pictures p
    join notes n on n.id = p.note_id
    join spaces sp on sp.id = n.space_id
   where exists (select 1 from blobs b
                  where b.hash = p.hash
                    and (b.user_id = sp.user_id
                         or exists (select 1 from space_members m join users u on u.email = m.email
                                     where m.space_id = sp.id and m.item = '' and u.id = b.user_id)));
