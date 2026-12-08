-- 1) İki adımlı doğrulama açık olan kullanıcı, kodu girmeden (sadece şifreyle) verilere erişemez.
create or replace function public.second_step_ok() returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
      or not exists (
        select 1 from auth.mfa_factors f
        where f.user_id = (select auth.uid()) and f.status = 'verified'
      )
$$;
revoke all on function public.second_step_ok() from public;
grant execute on function public.second_step_ok() to authenticated;

do $$
declare t text;
begin
  foreach t in array array['categories', 'series', 'entries', 'payments', 'savings', 'settings', 'push_subscriptions']
  loop
    execute format(
      'create policy second_step on public.%I as restrictive for all to authenticated using ((select public.second_step_ok())) with check ((select public.second_step_ok()))',
      t);
  end loop;
end $$;

-- 2) Hatırlatma kontrolü 15 yerine 5 dakikada bir.
select cron.alter_job(
  (select jobid from cron.job where jobname = 'send-reminders'),
  schedule := '*/5 * * * *'
);
