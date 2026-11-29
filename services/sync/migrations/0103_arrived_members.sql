update space_members set joined_at = seen_at
 where joined_at is null and seen_at is not null;
