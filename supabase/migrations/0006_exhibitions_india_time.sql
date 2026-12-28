-- "Upcoming" exhibitions are decided by today's date in India (Asia/Kolkata), not the database's
-- UTC date, so an exhibition disappears after its last day ends in India rather than at 5:30 AM.

drop policy "Public can read upcoming exhibitions" on public.exhibitions;

create policy "Public can read upcoming exhibitions"
  on public.exhibitions for select
  to anon, authenticated
  using (end_date >= (now() at time zone 'Asia/Kolkata')::date);
