create extension if not exists btree_gist;

create table public.restaurant_tables (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 60),
  area text not null default 'Εσωτερικός χώρος' check (length(btrim(area)) between 1 and 80),
  shape text not null default 'circle' check (shape in ('circle', 'square', 'rect')),
  capacity smallint not null default 2 check (capacity between 1 and 40),
  position_x integer not null default 24 check (position_x between 0 and 5000),
  position_y integer not null default 24 check (position_y between 0 and 5000),
  width_px smallint not null default 88 check (width_px between 48 and 500),
  height_px smallint not null default 76 check (height_px between 48 and 500),
  rotation smallint not null default 0 check (rotation between 0 and 359),
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, business_id)
);

create index restaurant_tables_business_sort_idx
  on public.restaurant_tables (business_id, is_active, area, sort_order);

create table public.restaurant_reservation_settings (
  business_id uuid primary key references public.businesses(id) on delete cascade,
  opening_hours jsonb not null default '{}'::jsonb check (jsonb_typeof(opening_hours) = 'object'),
  timezone text not null default 'Europe/Athens',
  default_duration_minutes smallint not null default 90 check (default_duration_minutes between 15 and 480),
  buffer_minutes smallint not null default 15 check (buffer_minutes between 0 and 240),
  slot_interval_minutes smallint not null default 15 check (slot_interval_minutes between 5 and 120),
  min_party_size smallint not null default 1 check (min_party_size between 1 and 40),
  max_party_size smallint not null default 12 check (max_party_size between min_party_size and 40),
  auto_confirm boolean not null default false,
  is_enabled boolean not null default false,
  updated_at timestamptz not null default now()
);

create table public.restaurant_reservations (
  id uuid primary key default gen_random_uuid(),
  public_token uuid not null default gen_random_uuid() unique,
  business_id uuid not null references public.businesses(id) on delete cascade,
  customer_name text not null check (length(btrim(customer_name)) between 1 and 100),
  customer_email text check (customer_email is null or length(customer_email) <= 254),
  customer_phone text check (customer_phone is null or length(customer_phone) <= 40),
  party_size smallint not null check (party_size between 1 and 40),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  status text not null default 'pending'
    check (status in ('pending', 'confirmed', 'seated', 'completed', 'cancelled', 'no_show', 'waitlist')),
  source text not null default 'smart_link'
    check (source in ('smart_link', 'dashboard')),
  notes text check (notes is null or length(notes) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at > starts_at),
  unique (id, business_id)
);

create index restaurant_reservations_business_starts_idx
  on public.restaurant_reservations (business_id, starts_at);
create index restaurant_reservations_business_status_starts_idx
  on public.restaurant_reservations (business_id, status, starts_at);

create table public.restaurant_reservation_table_assignments (
  reservation_id uuid not null,
  table_id uuid not null,
  business_id uuid not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  released_at timestamptz,
  created_at timestamptz not null default now(),
  primary key (reservation_id, table_id),
  foreign key (reservation_id, business_id)
    references public.restaurant_reservations (id, business_id) on delete cascade,
  foreign key (table_id, business_id)
    references public.restaurant_tables (id, business_id) on delete restrict,
  check (ends_at > starts_at),
  constraint restaurant_reservation_tables_no_overlap
    exclude using gist (
      table_id with =,
      tstzrange(starts_at, ends_at, '[)') with &&
    ) where (released_at is null)
);

create index restaurant_reservation_assignments_business_time_idx
  on public.restaurant_reservation_table_assignments (business_id, starts_at, ends_at);

create or replace function public.set_restaurant_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = pg_catalog, public, pg_temp
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger restaurant_tables_set_updated_at
before update on public.restaurant_tables
for each row execute function public.set_restaurant_updated_at();

create trigger restaurant_reservations_set_updated_at
before update on public.restaurant_reservations
for each row execute function public.set_restaurant_updated_at();

create trigger restaurant_reservation_settings_set_updated_at
before update on public.restaurant_reservation_settings
for each row execute function public.set_restaurant_updated_at();

create or replace function public.sync_restaurant_reservation_assignments()
returns trigger
language plpgsql
security invoker
set search_path = pg_catalog, public, pg_temp
as $$
begin
  update public.restaurant_reservation_table_assignments
  set starts_at = new.starts_at,
      ends_at = new.ends_at,
      released_at = case
        when new.status in ('completed', 'cancelled', 'no_show', 'waitlist')
          then coalesce(released_at, now())
        else null
      end
  where reservation_id = new.id
    and business_id = new.business_id;
  return new;
end;
$$;

create trigger restaurant_reservations_sync_assignments
after update of starts_at, ends_at, status on public.restaurant_reservations
for each row execute function public.sync_restaurant_reservation_assignments();

revoke all on function public.set_restaurant_updated_at() from public, anon, authenticated;
revoke all on function public.sync_restaurant_reservation_assignments() from public, anon, authenticated;
grant execute on function public.set_restaurant_updated_at() to service_role;
grant execute on function public.sync_restaurant_reservation_assignments() to service_role;

alter table public.restaurant_tables enable row level security;
alter table public.restaurant_reservation_settings enable row level security;
alter table public.restaurant_reservations enable row level security;
alter table public.restaurant_reservation_table_assignments enable row level security;

revoke all on public.restaurant_tables,
  public.restaurant_reservation_settings,
  public.restaurant_reservations,
  public.restaurant_reservation_table_assignments
from anon, authenticated;

grant select, insert, update, delete on public.restaurant_tables,
  public.restaurant_reservation_settings,
  public.restaurant_reservations,
  public.restaurant_reservation_table_assignments to authenticated;

grant all on public.restaurant_tables,
  public.restaurant_reservation_settings,
  public.restaurant_reservations,
  public.restaurant_reservation_table_assignments to service_role;

create policy restaurant_tables_member_read
  on public.restaurant_tables for select to authenticated
  using (private.is_business_member(business_id));
create policy restaurant_tables_manager_write
  on public.restaurant_tables for all to authenticated
  using (private.can_manage_business(business_id))
  with check (private.can_manage_business(business_id));

create policy restaurant_reservation_settings_member_read
  on public.restaurant_reservation_settings for select to authenticated
  using (private.is_business_member(business_id));
create policy restaurant_reservation_settings_manager_write
  on public.restaurant_reservation_settings for all to authenticated
  using (private.can_manage_business(business_id))
  with check (private.can_manage_business(business_id));

create policy restaurant_reservations_member_read
  on public.restaurant_reservations for select to authenticated
  using (private.is_business_member(business_id));
create policy restaurant_reservations_manager_write
  on public.restaurant_reservations for all to authenticated
  using (private.can_manage_business(business_id))
  with check (private.can_manage_business(business_id));

create policy restaurant_reservation_assignments_member_read
  on public.restaurant_reservation_table_assignments for select to authenticated
  using (private.is_business_member(business_id));
create policy restaurant_reservation_assignments_manager_write
  on public.restaurant_reservation_table_assignments for all to authenticated
  using (private.can_manage_business(business_id))
  with check (private.can_manage_business(business_id));

comment on table public.restaurant_tables is
  'Restaurant floor plan furniture stored per business; layout values are in CSS pixels.';
comment on table public.restaurant_reservations is
  'Restaurant table reservations submitted through Smart Links or the business dashboard.';
comment on table public.restaurant_reservation_table_assignments is
  'Table assignments for reservations; a GiST constraint prevents overlapping active assignments.';
comment on table public.restaurant_reservation_settings is
  'Per-business booking hours and rules. Online bookings remain disabled until enabled and configured.';
