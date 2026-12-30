-- 0009: remember old product web addresses so links already shared keep working.
-- The build turns each row into a 301 redirect to the product's current address.

create table public.product_slug_history (
  old_slug text primary key check (old_slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  product_id uuid not null references public.products (id) on delete cascade,
  created_at timestamptz not null default now()
);

create index product_slug_history_product_id_idx
  on public.product_slug_history (product_id);

alter table public.product_slug_history enable row level security;

revoke all on public.product_slug_history from anon, authenticated;
grant select on public.product_slug_history to anon, authenticated;

create policy "Anyone can read old product slugs"
  on public.product_slug_history for select
  to anon, authenticated
  using (true);

-- Rows point at the product id (not the next slug), so renames never form chains.
create or replace function public.track_product_slug_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- A slug that is live on a product must never also redirect.
  delete from public.product_slug_history where old_slug = new.slug;

  if tg_op = 'UPDATE' and new.slug is distinct from old.slug then
    insert into public.product_slug_history (old_slug, product_id)
    values (old.slug, new.id)
    on conflict (old_slug) do update
      set product_id = excluded.product_id,
          created_at = now();
  end if;

  return new;
end;
$$;

revoke all on function public.track_product_slug_change() from public, anon, authenticated;

create trigger products_track_slug_change
  after insert or update of slug on public.products
  for each row execute function public.track_product_slug_change();
