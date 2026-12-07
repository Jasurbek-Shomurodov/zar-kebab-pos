-- The owner wants the morning Team reports and the Google Maps bot at 08:00 Tashkent (2026-12-07).
--   Google review replies   03:40 -> 07:35 Tashkent (02:35 UTC)
--   Google menu sync        03:52 -> 07:47 Tashkent (02:47 UTC); each run is capped at 5 minutes
--   daily reports album     04:05 -> 08:00 Tashkent (03:00 UTC), still after the 04:00 KPI day end
-- The Vercel unavailable-products retry and salary watchdog moves from 08:00 to 09:00 (vercel.json)
-- so it never runs before the main report. The Tashkent date of every job is unchanged.
-- The invoke functions from 152/244/266 are reused as they are.

create extension if not exists pg_cron with schema pg_catalog;

do $$
declare
  existing_job_id bigint;
begin
  for existing_job_id in
    select jobid
    from cron.job
    where jobname in ('zar-kebab-google-review-replies', 'zar-kebab-google-menu-sync', 'zar-kebab-daily-reports')
  loop
    perform cron.unschedule(existing_job_id);
  end loop;

  perform cron.schedule(
    'zar-kebab-google-review-replies',
    '35 2 * * *',
    'select public.invoke_zar_kebab_google_review_replies();'
  );

  perform cron.schedule(
    'zar-kebab-google-menu-sync',
    '47 2 * * *',
    'select public.invoke_zar_kebab_google_menu_sync();'
  );

  perform cron.schedule(
    'zar-kebab-daily-reports',
    '0 3 * * *',
    'select public.invoke_zar_kebab_daily_reports();'
  );
end;
$$;
