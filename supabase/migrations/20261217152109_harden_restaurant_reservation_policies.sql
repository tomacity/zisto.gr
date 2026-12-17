create index restaurant_reservation_assignments_reservation_business_idx
  on public.restaurant_reservation_table_assignments (reservation_id, business_id);
create index restaurant_reservation_assignments_table_business_idx
  on public.restaurant_reservation_table_assignments (table_id, business_id);

drop policy restaurant_tables_manager_write on public.restaurant_tables;
create policy restaurant_tables_manager_insert
  on public.restaurant_tables for insert to authenticated
  with check (private.can_manage_business(business_id));
create policy restaurant_tables_manager_update
  on public.restaurant_tables for update to authenticated
  using (private.can_manage_business(business_id))
  with check (private.can_manage_business(business_id));
create policy restaurant_tables_manager_delete
  on public.restaurant_tables for delete to authenticated
  using (private.can_manage_business(business_id));

drop policy restaurant_reservation_settings_manager_write on public.restaurant_reservation_settings;
create policy restaurant_reservation_settings_manager_insert
  on public.restaurant_reservation_settings for insert to authenticated
  with check (private.can_manage_business(business_id));
create policy restaurant_reservation_settings_manager_update
  on public.restaurant_reservation_settings for update to authenticated
  using (private.can_manage_business(business_id))
  with check (private.can_manage_business(business_id));
create policy restaurant_reservation_settings_manager_delete
  on public.restaurant_reservation_settings for delete to authenticated
  using (private.can_manage_business(business_id));

drop policy restaurant_reservations_manager_write on public.restaurant_reservations;
create policy restaurant_reservations_manager_insert
  on public.restaurant_reservations for insert to authenticated
  with check (private.can_manage_business(business_id));
create policy restaurant_reservations_manager_update
  on public.restaurant_reservations for update to authenticated
  using (private.can_manage_business(business_id))
  with check (private.can_manage_business(business_id));
create policy restaurant_reservations_manager_delete
  on public.restaurant_reservations for delete to authenticated
  using (private.can_manage_business(business_id));

drop policy restaurant_reservation_assignments_manager_write on public.restaurant_reservation_table_assignments;
create policy restaurant_reservation_assignments_manager_insert
  on public.restaurant_reservation_table_assignments for insert to authenticated
  with check (private.can_manage_business(business_id));
create policy restaurant_reservation_assignments_manager_update
  on public.restaurant_reservation_table_assignments for update to authenticated
  using (private.can_manage_business(business_id))
  with check (private.can_manage_business(business_id));
create policy restaurant_reservation_assignments_manager_delete
  on public.restaurant_reservation_table_assignments for delete to authenticated
  using (private.can_manage_business(business_id));
