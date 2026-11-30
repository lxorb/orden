update users set totp_secret = null, totp_at = null, totp_step = null
 where totp_secret is not null or totp_at is not null or totp_step is not null;

drop table recovery_codes;

delete from cached where scope in ('second-half', 'second-pending');

delete from limits where scope in ('second', 'second-from');
