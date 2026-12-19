create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null default '',
  property_name text,
  unit_number text,
  rent_balance bigint not null default 0 check (rent_balance >= 0),
  created_at timestamptz not null default now()
);

create function public.create_resident_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name', ''));
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.create_resident_profile();

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  resident_id uuid not null references public.profiles (id),
  amount bigint not null check (amount > 0),
  phone text not null check (phone ~ '^254[17][0-9]{8}$'),
  status text not null default 'pending' check (status in ('pending', 'succeeded', 'failed')),
  checkout_request_id text unique,
  merchant_request_id text,
  mpesa_receipt_number text,
  result_description text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index payments_resident_created_idx
  on public.payments (resident_id, created_at desc);

alter table public.profiles enable row level security;
alter table public.payments enable row level security;

create policy "Residents can read their own profile"
  on public.profiles for select
  to authenticated
  using ((select auth.uid()) = id);

create policy "Residents can read their own payments"
  on public.payments for select
  to authenticated
  using ((select auth.uid()) = resident_id);

revoke all on public.profiles from anon, authenticated;
revoke all on public.profiles from public;
grant select on public.profiles to authenticated;
revoke all on public.payments from anon, authenticated;
revoke all on public.payments from public;
grant select on public.payments to authenticated;

create function public.create_payment_attempt(
  p_resident_id uuid,
  p_amount bigint,
  p_phone text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  available_balance bigint;
  pending_total bigint;
  new_payment_id uuid;
begin
  select rent_balance into available_balance
    from public.profiles
    where id = p_resident_id
    for update;
  if not found then
    raise exception 'RESIDENT_NOT_FOUND';
  end if;

  if exists (
    select 1 from public.payments
      where resident_id = p_resident_id
        and status = 'pending'
        and created_at >= now() - interval '30 seconds'
  ) then
    raise exception 'PAYMENT_PENDING';
  end if;

  select coalesce(sum(amount), 0) into pending_total
    from public.payments
    where resident_id = p_resident_id and status = 'pending';
  if p_amount < 1 or p_amount > available_balance - pending_total then
    raise exception 'INSUFFICIENT_BALANCE';
  end if;

  insert into public.payments (resident_id, amount, phone)
    values (p_resident_id, p_amount, p_phone)
    returning id into new_payment_id;
  return new_payment_id;
end;
$$;

create function public.confirm_mpesa_payment(
  p_payment_id uuid,
  p_receipt text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  payment_row public.payments%rowtype;
begin
  select * into payment_row
    from public.payments
    where id = p_payment_id
    for update;
  if not found or payment_row.status <> 'pending' then
    return;
  end if;

  update public.profiles
    set rent_balance = rent_balance - payment_row.amount
    where id = payment_row.resident_id
      and rent_balance >= payment_row.amount;
  if not found then
    raise exception 'INSUFFICIENT_BALANCE';
  end if;

  update public.payments
    set status = 'succeeded',
        mpesa_receipt_number = p_receipt,
        result_description = 'Payment confirmed by M-Pesa.',
        updated_at = now()
    where id = payment_row.id;
end;
$$;

revoke all on function public.create_payment_attempt(uuid, bigint, text) from public, anon, authenticated;
revoke all on function public.confirm_mpesa_payment(uuid, text) from public, anon, authenticated;
grant execute on function public.create_payment_attempt(uuid, bigint, text) to service_role;
grant execute on function public.confirm_mpesa_payment(uuid, text) to service_role;
