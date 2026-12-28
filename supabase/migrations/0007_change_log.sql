-- Change log for the admin's "Publish changes" preview.
-- Database triggers record each meaningful change to the catalog; publishing marks them as published.
-- Admins can read the log; nobody can write to it directly (only the trigger function can).

create table public.change_log (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  table_name text not null,
  action text not null check (action in ('insert', 'update', 'delete', 'reorder', 'main_photo')),
  record_id text,
  label text,
  old_values jsonb,
  new_values jsonb,
  published_at timestamptz
);

create index change_log_pending_idx on public.change_log (id) where published_at is null;

alter table public.change_log enable row level security;
revoke all on public.change_log from anon, authenticated;
grant select on public.change_log to authenticated;
grant select, update on public.change_log to service_role;

create policy "Admins can read the change log"
  on public.change_log for select
  to authenticated
  using (public.is_admin());

-- Keeps only the given keys of a JSON object (used to compare the fields that matter)
create or replace function public.jsonb_pick(j jsonb, keys text[])
returns jsonb
language sql
immutable
set search_path = public, pg_temp
as $$
  select coalesce(jsonb_object_agg(k, j -> k), '{}'::jsonb) from unnest(keys) as k
$$;

revoke execute on function public.jsonb_pick(jsonb, text[]) from public, anon, authenticated;

create or replace function public.log_catalog_change()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  o jsonb;
  n jsonb;
  r jsonb;
  v_action text := lower(tg_op);
  v_record text;
  v_label text;
  v_old jsonb;
  v_new jsonb;
  product_keys constant text[] := array['name', 'slug', 'price_inr', 'category_id', 'description', 'is_visible', 'is_sold_out', 'is_featured'];
  exhibition_keys constant text[] := array['title', 'venue', 'city', 'start_date', 'end_date', 'notes'];
begin
  if tg_op <> 'INSERT' then o := to_jsonb(old); end if;
  if tg_op <> 'DELETE' then n := to_jsonb(new); end if;
  r := coalesce(n, o);

  if tg_table_name = 'products' then
    v_record := r ->> 'id';
    v_label := r ->> 'name';
    if tg_op = 'UPDATE' then
      v_old := public.jsonb_pick(o, product_keys);
      v_new := public.jsonb_pick(n, product_keys);
      if v_old = v_new then return null; end if;
    elsif tg_op = 'INSERT' then
      v_new := public.jsonb_pick(n, array['price_inr', 'is_visible']);
    end if;

  elsif tg_table_name = 'product_images' then
    v_record := r ->> 'product_id';
    if tg_op = 'UPDATE' then
      if (n ->> 'sort_order')::int = 0 and (o ->> 'sort_order')::int <> 0 then
        v_action := 'main_photo';
      else
        return null;
      end if;
    end if;
    select p.name into v_label from public.products p where p.id::text = v_record;

  elsif tg_table_name in ('product_colors', 'product_materials') then
    if tg_op = 'UPDATE' then return null; end if;
    v_record := r ->> 'product_id';
    select p.name into v_label from public.products p where p.id::text = v_record;
    if tg_table_name = 'product_colors' then
      v_new := jsonb_build_object('option', (select c.name from public.colors c where c.id::text = r ->> 'color_id'));
    else
      v_new := jsonb_build_object('option', (select m.name from public.materials m where m.id::text = r ->> 'material_id'));
    end if;

  elsif tg_table_name in ('categories', 'colors', 'materials') then
    v_record := r ->> 'id';
    v_label := r ->> 'name';
    if tg_op = 'UPDATE' then
      if n -> 'name' is distinct from o -> 'name' then
        v_old := jsonb_build_object('name', o -> 'name');
        v_new := jsonb_build_object('name', n -> 'name');
      elsif n -> 'hex' is distinct from o -> 'hex' then
        v_new := jsonb_build_object('hex', n -> 'hex');
      elsif n -> 'sort_order' is distinct from o -> 'sort_order' then
        v_action := 'reorder';
      else
        return null;
      end if;
    end if;

  elsif tg_table_name = 'exhibitions' then
    v_record := r ->> 'id';
    v_label := r ->> 'title';
    if tg_op = 'UPDATE' then
      v_old := public.jsonb_pick(o, exhibition_keys);
      v_new := public.jsonb_pick(n, exhibition_keys);
      if v_old = v_new then return null; end if;
    elsif tg_op = 'INSERT' then
      v_new := public.jsonb_pick(n, exhibition_keys);
    end if;

  else
    return null;
  end if;

  insert into public.change_log (table_name, action, record_id, label, old_values, new_values)
  values (tg_table_name, v_action, v_record, v_label, v_old, v_new);
  return null;
end;
$$;

revoke execute on function public.log_catalog_change() from public, anon, authenticated;

create trigger log_change after insert or update or delete on public.products
  for each row execute function public.log_catalog_change();
create trigger log_change after insert or update or delete on public.product_images
  for each row execute function public.log_catalog_change();
create trigger log_change after insert or update or delete on public.product_colors
  for each row execute function public.log_catalog_change();
create trigger log_change after insert or update or delete on public.product_materials
  for each row execute function public.log_catalog_change();
create trigger log_change after insert or update or delete on public.categories
  for each row execute function public.log_catalog_change();
create trigger log_change after insert or update or delete on public.colors
  for each row execute function public.log_catalog_change();
create trigger log_change after insert or update or delete on public.materials
  for each row execute function public.log_catalog_change();
create trigger log_change after insert or update or delete on public.exhibitions
  for each row execute function public.log_catalog_change();

-- Called by the admin after a publish starts; also tidies up entries published more than 90 days ago
create or replace function public.mark_changes_published(up_to bigint)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  marked integer;
begin
  if not public.is_admin() then
    raise exception 'Only admins can publish changes' using errcode = '42501';
  end if;
  update public.change_log set published_at = now() where id <= up_to and published_at is null;
  get diagnostics marked = row_count;
  delete from public.change_log where published_at < now() - interval '90 days';
  return marked;
end;
$$;

revoke execute on function public.mark_changes_published(bigint) from public, anon;
grant execute on function public.mark_changes_published(bigint) to authenticated;
