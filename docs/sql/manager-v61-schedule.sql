-- Hosted installation only, after the worker has been deployed. Not run by CI.
-- This initializes the VAPID key in Vault. No device is subscribed here.
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;
update jc_private.push_config_v2 set enabled=true where singleton;
select cron.schedule('jc-manager-reminders-v61','*/10 * * * *',
  'select jc_private.push_wake_v2()');
select jc_private.push_wake_v2();
