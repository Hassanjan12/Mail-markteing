insert into markets (code, name, timezone, default_languages, send_hours_start, send_hours_end, mailbox_ref)
values
 ('RO','Romania','Europe/Bucharest','{ro}',9,17,'RO'),
 ('LB','Lebanon','Asia/Beirut','{ar-lb}',9,17,'LB')
on conflict (code) do nothing;
-- After creating your login user in Supabase Auth, make yourself the admin:
-- insert into admin_users (user_id) select id from auth.users where email = 'YOUR_EMAIL';
