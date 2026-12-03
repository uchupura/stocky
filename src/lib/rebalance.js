// =====================================================================
// 리밸런싱 계산 (순수 함수, 주문·DB 없음) — 리밸런싱 탭
//
//   기준 금액(target) = 내가 정한 평가 금액, 종목 통화 그대로 (미국 = 달러, 국내 = 원화)
//   매도 대상 : ① 수익률 > 0 (종목 통화 기준 — 현재가 > 평단)  ② 평가 금액 > 기준 금액
//   매도 수량 : ⌊(평가 금액 − 기준 금액) ÷ 현재가⌋ 주 (정수 주만, 보유 정수 주까지)
//               → 현재가에 팔면 매도 뒤 평가 금액 = (보유 − 매도) × 현재가 ≥ 기준 금액
//   참고 매도가 = 현재가. 이보다 높게 팔면 매도 뒤 평가 금액은 더 커짐 (기준 이상 유지)
// =====================================================================

/** 상태: 'sell' 매도 · 'no-target' 기준 없음 · 'loss' 수익률 0 이하 · 'under' 기준 이하 · 'small' 넘는 금액이 1주 값보다 작음 · 'no-price' 현재가 없음 */
export const REASON = {
  'no-target': '기준 금액 없음',
  'no-price': '현재가 없음',
  loss: '수익률 0 이하',
  under: '기준 금액 이하',
  small: '넘는 금액이 1주 값보다 작음',
  'no-sellable': '매도 가능 수량 없음 (이미 걸린 매도 주문 확인)',
}

/**
 * 보유 줄 하나의 리밸런싱 계산
 * @param {{ quantity: number|string, avg_price: number|string, current_price: number|string }} h 보유 (holding_values 한 줄)
 * @param {number|null} target 기준 평가 금액 (종목 통화), 없으면 null
 * @returns {{ status: string, qty, price, avg, value, cost, rate, target, excess, sellQty, proceeds, after, realized }}
 */
export function rebalanceRow(h, target) {
  const qty = Number(h.quantity) || 0
  const price = Number(h.current_price) || 0
  const avg = Number(h.avg_price) || 0
  const value = qty * price
  const cost = qty * avg
  const rate = cost > 0 ? ((value - cost) / cost) * 100 : 0
  const t = Number(target) > 0 ? Number(target) : null
  const base = { qty, price, avg, value, cost, rate, target: t, excess: t === null ? null : value - t, sellQty: 0, proceeds: 0, after: value, realized: 0 }

  if (t === null) return { ...base, status: 'no-target' }
  if (!(price > 0)) return { ...base, status: 'no-price' }
  if (!(price > avg)) return { ...base, status: 'loss' }
  if (!(value > t)) return { ...base, status: 'under' }

  // 정수 주만 · 보유 정수 주까지 (소수점 보유분은 팔지 않음)
  let sellQty = Math.min(Math.floor(qty + 1e-9), Math.floor((value - t) / price + 1e-9))
  // 부동소수 오차로 기준 아래로 내려가면 1주 덜
  while (sellQty > 0 && (qty - sellQty) * price < t - 1e-6) sellQty--
  if (sellQty <= 0) return { ...base, status: 'small' }

  return {
    ...base,
    status: 'sell',
    sellQty,
    proceeds: sellQty * price,
    after: (qty - sellQty) * price,
    realized: sellQty * (price - avg),
  }
}

// ===== 국내 주식 주문 (메리츠 장중 지정가) =====

/** 지정가를 호가 단위로 올림 (매도는 올려야 판 뒤 평가 ≥ 기준 유지) — unit: 현재가 조회의 aspr_unit */
export function ceilToTick(price, unit) {
  const p = Number(price)
  const u = Number(unit) > 0 ? Number(unit) : 1
  return Math.ceil(p / u - 1e-9) * u
}

/** 국내 정규장 (평일 09:00~15:30 KST, 15:20~ 는 종가 동시호가) — 휴장일은 모름 (증권사가 거부) */
export function krMarketOpen(now = new Date()) {
  const k = new Date(now.getTime() + 9 * 3600 * 1000) // KST 를 UTC 칸으로
  const day = k.getUTCDay()
  const min = k.getUTCHours() * 60 + k.getUTCMinutes()
  return day >= 1 && day <= 5 && min >= 9 * 60 && min < 15 * 60 + 30
}
