-- "New" badge, switched on per piece by the admin (off for every existing piece)
alter table public.products add column is_new boolean not null default false;

-- Same trigger function as 0007, with is_new added to the product fields that are compared,
-- so toggling "New" appears in the Publish preview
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
  product_keys constant text[] := array['name', 'slug', 'price_inr', 'category_id', 'description', 'is_visible', 'is_sold_out', 'is_featured', 'is_new'];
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
