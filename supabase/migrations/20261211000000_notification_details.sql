-- Hangi bildirimin gönderildiğini (ve Apple'ın cevabını) görebilmek için.
alter table public.notification_log add column if not exists details jsonb;
