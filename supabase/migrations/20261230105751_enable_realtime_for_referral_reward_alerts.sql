do $$
begin
  if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='referral_rewards') then
    alter publication supabase_realtime add table public.referral_rewards;
  end if;
end $$;
