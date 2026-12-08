-- İki adımlı doğrulama kaldırıldı (kullanıcı isteği): kısıtlayıcı kuralları ve yardımcı fonksiyonu sil.
do $$
declare t text;
begin
  foreach t in array array['categories', 'series', 'entries', 'payments', 'savings', 'settings', 'push_subscriptions']
  loop
    execute format('drop policy if exists second_step on public.%I', t);
  end loop;
end $$;
drop function if exists public.second_step_ok();
