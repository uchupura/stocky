-- =====================================================================
-- 024: 리밸런싱 기준 금액 (리밸런싱 탭)
--
--   rebalance_targets : 보유 종목(계좌별)마다 내가 정한 기준 평가 금액 — 종목 통화 그대로 (미국 = 달러, 국내 = 원화)
--                       수익률 + 이고 평가 금액이 기준을 넘으면, 넘는 만큼 매도 수량을 계산해 보여줌 (주문은 직접)
--                       보유를 다 팔아 holdings 에서 지워져도 기준은 남음 (다시 사면 그대로 적용)
--                       account_id 가 비어 있으면 = 계좌 미지정 보유
--
--   권한: 본인 포트폴리오 것만
--   여러 번 실행해도 안전
--   실행: Supabase 대시보드 → SQL Editor → 붙여넣고 Run  (023 다음)
--   필요: PostgreSQL 15 이상 (unique nulls not distinct — 013 과 같음)
-- =====================================================================

create table if not exists public.rebalance_targets (
  id            bigint generated always as identity primary key,
  portfolio_id  bigint not null references public.portfolios (id) on delete cascade,
  stock_id      bigint not null references public.stocks (id) on delete cascade,
  account_id    bigint,
  target_amount numeric(18, 2) not null check (target_amount > 0), -- 기준 평가 금액 (종목 통화)
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  -- 계좌는 같은 포트폴리오 것만, 계좌를 지우면 그 계좌 기준도 지움
  foreign key (account_id, portfolio_id) references public.accounts (id, portfolio_id) on delete cascade
);
comment on table public.rebalance_targets is '리밸런싱 기준 평가 금액 — 종목·계좌별, 종목 통화 기준';

-- 같은 포트폴리오·종목·계좌에는 하나만 (계좌 미지정끼리도 하나)
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'rebalance_targets_one') then
    alter table public.rebalance_targets
      add constraint rebalance_targets_one unique nulls not distinct (portfolio_id, stock_id, account_id);
  end if;
end $$;

drop trigger if exists rebalance_targets_set_updated_at on public.rebalance_targets;
create trigger rebalance_targets_set_updated_at
  before update on public.rebalance_targets
  for each row execute function public.set_updated_at();

-- 권한
alter table public.rebalance_targets enable row level security;
do $$
declare op text;
begin
  foreach op in array array['읽기', '추가', '수정', '삭제'] loop
    execute format('drop policy if exists %I on public.rebalance_targets', 'rebalance_targets: 본인 ' || op);
  end loop;
end $$;
create policy "rebalance_targets: 본인 읽기" on public.rebalance_targets for select to authenticated
  using (exists (select 1 from public.portfolios p where p.id = portfolio_id and p.owner_id = (select auth.uid())));
create policy "rebalance_targets: 본인 추가" on public.rebalance_targets for insert to authenticated
  with check (exists (select 1 from public.portfolios p where p.id = portfolio_id and p.owner_id = (select auth.uid())));
create policy "rebalance_targets: 본인 수정" on public.rebalance_targets for update to authenticated
  using (exists (select 1 from public.portfolios p where p.id = portfolio_id and p.owner_id = (select auth.uid())))
  with check (exists (select 1 from public.portfolios p where p.id = portfolio_id and p.owner_id = (select auth.uid())));
create policy "rebalance_targets: 본인 삭제" on public.rebalance_targets for delete to authenticated
  using (exists (select 1 from public.portfolios p where p.id = portfolio_id and p.owner_id = (select auth.uid())));

notify pgrst, 'reload schema';
