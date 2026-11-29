create index users_avatar_small on users(json_extract(avatar, '$.s'));
create index users_avatar_large on users(json_extract(avatar, '$.l'));
