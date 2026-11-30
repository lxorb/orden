create table chat_reminders (
  id         text    primary key,
  user_id    text    not null references users(id) on delete cascade,
  chat_id    text    not null,
  message_id text    not null,
  author     text    not null,
  seq        integer not null,
  line       text    not null,
  at         integer not null,
  created_at integer not null,
  sent_at    integer,
  tries      integer not null default 0,
  retry_at   integer
);
create index chat_reminders_user on chat_reminders(user_id, at);
create index chat_reminders_due on chat_reminders(at) where sent_at is null;
create index chat_reminders_chat on chat_reminders(chat_id);
