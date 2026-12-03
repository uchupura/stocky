import { test } from 'node:test'
import assert from 'node:assert/strict'
import { rebalanceRow, ceilToTick, krMarketOpen } from './rebalance.js'

test('넘는 만큼 정수 주 매도 · 매도 뒤에도 기준 이상', () => {
  // 600주 × $50 = $30,000, 기준 $25,000 → (5,000 ÷ 50) = 100주
  const r = rebalanceRow({ quantity: 600, avg_price: 40, current_price: 50 }, 25000)
  assert.equal(r.status, 'sell')
  assert.equal(r.sellQty, 100)
  assert.equal(r.after, 25000)
  assert.equal(r.proceeds, 5000)
  assert.equal(r.realized, 1000) // 100 × (50 − 40)
  assert.equal(r.rate, 25)
})

test('나누어떨어지지 않으면 내림 — 매도 뒤 기준 이상', () => {
  // 국내: 100주 × 73,400원 = 7,340,000원, 기준 5,000,000원 → 2,340,000 ÷ 73,400 = 31.88 → 31주
  const r = rebalanceRow({ quantity: 100, avg_price: 60000, current_price: 73400 }, 5000000)
  assert.equal(r.sellQty, 31)
  assert.ok(r.after >= 5000000)
  assert.ok(r.after - 73400 < 5000000) // 1주 더 팔면 기준 아래
})

test('조건 안 맞으면 매도 없음 · 이유', () => {
  assert.equal(rebalanceRow({ quantity: 10, avg_price: 60, current_price: 50 }, 100).status, 'loss')   // 수익률 −
  assert.equal(rebalanceRow({ quantity: 10, avg_price: 50, current_price: 50 }, 100).status, 'loss')   // 수익률 0
  assert.equal(rebalanceRow({ quantity: 10, avg_price: 40, current_price: 50 }, 500).status, 'under')  // 평가 = 기준
  assert.equal(rebalanceRow({ quantity: 10, avg_price: 40, current_price: 50 }, 480).status, 'small')  // 넘는 $20 < 1주 $50
  assert.equal(rebalanceRow({ quantity: 10, avg_price: 40, current_price: 50 }, null).status, 'no-target')
  assert.equal(rebalanceRow({ quantity: 10, avg_price: 40, current_price: 0 }, 100).status, 'no-price')
  for (const s of [{ quantity: 10, avg_price: 60, current_price: 50 }]) assert.equal(rebalanceRow(s, 100).sellQty, 0)
})

test('소수점 보유 — 정수 주만 팔고, DB 문자열 숫자도 처리', () => {
  // 26.730429주 × $100 = $2,673.04, 기준 $100 → 25.73 → 보유 정수 26주 중 25주
  const r = rebalanceRow({ quantity: '26.730429', avg_price: '80.5', current_price: '100' }, 100)
  assert.equal(r.sellQty, 25)
  assert.ok(r.after >= 100)
})

test('국내 지정가 — 호가 단위로 올림', () => {
  assert.equal(ceilToTick(73400, 100), 73400) // 이미 맞으면 그대로
  assert.equal(ceilToTick(73410, 100), 73500)
  assert.equal(ceilToTick(1999, 1), 1999)
  assert.equal(ceilToTick(12345, 0), 12345)    // 단위 없음 → 1원
})

test('국내 정규장 판정 (KST 평일 09:00~15:30)', () => {
  const kst = (s) => new Date(`${s}+09:00`)
  assert.equal(krMarketOpen(kst('2026-12-03T08:59:00')), false)
  assert.equal(krMarketOpen(kst('2026-12-03T09:00:00')), true)
  assert.equal(krMarketOpen(kst('2026-12-03T15:29:00')), true)
  assert.equal(krMarketOpen(kst('2026-12-03T15:30:00')), false)
  assert.equal(krMarketOpen(kst('2026-12-05T10:00:00')), false) // 토요일
})
