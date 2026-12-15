-- The owner moved the Google Maps work into the daily maps task in Claude Code at 11:00 Tashkent
-- (2026-12-15): it syncs the menu (scripts/maps-menu-sync.mjs triggers /api/google-reviews/run?task=menu),
-- replies to every review (scripts/google-reviews.mjs) and sends the Google report to the Team group.
-- So the two Supabase Cron jobs from 266/284/295 stop. The invoke functions stay, so a job can be
-- scheduled again later. The 08:00 daily reports job is unchanged.

create extension if not exists pg_cron with schema pg_catalog;

do $$
declare
  existing_job_id bigint;
begin
  for existing_job_id in
    select jobid
    from cron.job
    where jobname in ('zar-kebab-google-review-replies', 'zar-kebab-google-menu-sync')
  loop
    perform cron.unschedule(existing_job_id);
  end loop;
end;
$$;
