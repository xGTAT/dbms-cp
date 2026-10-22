-- Supabase mode only: private Realtime channels secured by RLS on
-- realtime.messages (Supabase Realtime Authorization). Apply in the Supabase
-- SQL editor AFTER enabling private channels in Realtime settings.
-- The order table referenced here lives in the order service's schema; on
-- hosted Supabase both schemas can share one project (orders + dispatch DBs).
-- Do NOT run `alter table realtime.messages enable row level security` - it is
-- already enabled and the command fails with 42501.

create policy "customer reads own order channel" on realtime.messages
for select to authenticated
using (
  (select realtime.topic()) in (
    select 'order:' || order_id::text from public.orders where customer_id = auth.uid()::text
  )
);

create policy "assigned driver sends on order channel" on realtime.messages
for insert to authenticated
with check (
  (select realtime.topic()) in (
    select 'order:' || a.order_id::text from public.assignment a
    where a.driver_id = auth.uid() and a.status in ('ASSIGNED','PICKED_UP')
  )
);
