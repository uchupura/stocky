-- =====================================================================
-- 023: LOC 사이클 — 매도 멈춤
--
--   sell_paused : true 면 매도 주문(묶음 매도 · B 방식 전량 매도)을 하나도 걸지 않음 · 매수는 그대로
--                 자동매매 탭 [매도 멈춤] / [매도 다시 시작] 버튼으로 바꿈. 기본 false
--                 매수 중지(022)와 같이 켜면 그날 주문 없음
--
--   기존 사이클 유지, 여러 번 실행해도 안전
--   실행: Supabase 대시보드 → SQL Editor → 붙여넣고 Run  (022 다음)
-- =====================================================================

alter table public.loc_cycles add column if not exists sell_paused boolean not null default false;
comment on column public.loc_cycles.sell_paused is '매도 멈춤 — 매수만 걸림';

notify pgrst, 'reload schema';
