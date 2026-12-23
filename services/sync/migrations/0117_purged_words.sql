update notes set front = null
 where deleted = 1 and deleted_at is null and size = 0 and hash = '' and front is not null;
