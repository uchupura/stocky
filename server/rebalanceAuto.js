// =====================================================================
// 리밸런싱 자동 매도 — 서버 전용 (GitHub Actions 가 /api/cron/rebalance 로 호출)
//   메리츠 연결 계좌(MERITZ_ACCOUNT_ID)에 기준 금액을 넣은 종목 중 market(KR | US) 종목마다
//   [주문] → [확정] 과 같은 경로: prepareOrder 로 증권사 값 다시 계산 → 매도 대상이면 submitOrder
//   안전장치는 버튼과 같음 (걸린 매도 주문 있으면 안 보냄 · 판 뒤 평가 ≥ 기준 · 국내는 장 시간만)
//   실제 전송은 LOC_ORDER_ENABLED=1 과 REBALANCE_AUTO_ENABLED=1 이 둘 다 있을 때만 — 아니면 보낼 목록만 계산해 알림
//   장중 30분마다 호출됨 → 걸린 매도가 있으면 건너뜀(중복 주문 없음) · 장 시간 밖(늦게 실행)은 조용히 건너뜀
//   알림(025 'rebalance'): 새 주문은 주문 번호마다, 시험 모드·거부·오류는 같은 내용이면 하루 1개
// =====================================================================
import { adminDb } from './kis.js'
import { kstToday } from './fx.js'
import { notify } from './notify.js'
import { orderEnabled } from './loc/manual.js'
import { prepareOrder, submitOrder } from './rebalance.js'

const flag = (v) => ['1', 'true'].includes(String(v || '').trim().replace(/^['"]|['"]$/g, '').toLowerCase())
/** 자동 매도 스위치 (REBALANCE_AUTO_ENABLED = 1 / true) */
export const rebalanceAutoEnabled = () => flag(process.env.REBALANCE_AUTO_ENABLED)

const CURRENCY = { KR: 'KRW', US: 'USD' }
const money = (cur, v) => (cur === 'USD' ? `$${Number(v).toFixed(2)}` : `${Math.round(v).toLocaleString('ko-KR')}원`)

/** MERITZ_ACCOUNT_ID 계좌 → { accountId, portfolioId, ownerId } | null */
async function linked(db) {
  const id = Number(String(process.env.MERITZ_ACCOUNT_ID || '').trim().replace(/^["']|["']$/g, ''))
  if (!(id > 0)) return null
  const { data, error } = await db.from('accounts').select('id, portfolio_id, portfolios!inner(owner_id)').eq('id', id).maybeSingle()
  if (error) throw error
  return data ? { accountId: data.id, portfolioId: data.portfolio_id, ownerId: data.portfolios.owner_id } : null
}

/**
 * @param {'KR'|'US'} market
 * @returns {{ market, send, items: [{ symbol, name, result, qty?, price?, no?, message? }] }}
 */
export async function runRebalanceAuto(market) {
  const currency = CURRENCY[market]
  if (!currency) throw new Error(`market 은 KR 또는 US 여야 해요 (받은 값: ${market})`)
  const db = adminDb()
  const acct = await linked(db)
  if (!acct) return { market, send: false, items: [], skipped: 'MERITZ_ACCOUNT_ID 없음' }

  const { data: targets, error } = await db.from('rebalance_targets')
    .select('stock_id, stocks!inner(symbol, name, currency)')
    .eq('portfolio_id', acct.portfolioId).eq('account_id', acct.accountId).eq('stocks.currency', currency)
  if (error) throw error

  const send = orderEnabled() && rebalanceAutoEnabled()
  const items = []
  for (const t of targets) {
    const base = { symbol: t.stocks.symbol, name: t.stocks.name }
    try {
      const p = await prepareOrder(acct.ownerId, { stockId: t.stock_id })
      if (p.status !== 'sell' || !(p.sellQty > 0)) { items.push({ ...base, result: 'none', reason: p.status }); continue }
      if (p.openSells.length) { items.push({ ...base, result: 'open', reason: `걸린 매도 #${p.openSells.map((o) => o.no).join(', #')}` }); continue }
      if (!send) { items.push({ ...base, result: 'dry', qty: p.sellQty, price: p.price }); continue }
      if (p.marketOpen === false) { items.push({ ...base, result: 'closed' }); continue } // GitHub 예약이 늦게 돌아 장이 끝난 경우
      const r = await submitOrder(acct.ownerId, { stockId: t.stock_id, qty: p.sellQty, price: p.price })
      items.push({ ...base, result: r.ok ? 'sent' : 'rejected', qty: p.sellQty, price: p.price, no: r.no, message: r.message })
    } catch (e) {
      items.push({ ...base, result: 'error', message: e.message })
    }
  }

  const lines = items.map((x) => {
    if (x.result === 'sent') return `${x.name} 매도 ${x.qty}주 @ ${money(currency, x.price)} 접수 #${x.no}`
    if (x.result === 'dry') return `${x.name} 매도 ${x.qty}주 @ ${money(currency, x.price)} (시험 — 안 보냄)`
    if (x.result === 'rejected') return `${x.name} 증권사 거부: ${x.message}`
    if (x.result === 'error') return `${x.name} 오류: ${x.message}`
    return null // 매도 대상 아님 · 걸린 매도 있음 · 장 시간 밖 → 알림에 안 씀 (30분마다 쌓이지 않게)
  }).filter(Boolean)
  // 같은 날 같은 내용이면 알림 1개 — 새 주문은 주문 번호가 달라 새 알림
  const signature = items.filter((x) => ['sent', 'dry', 'rejected', 'error'].includes(x.result))
    .map((x) => `${x.symbol}:${x.result}${x.result === 'sent' ? `:${x.no}` : ''}`).sort().join(',')
  // 보낼 것·문제가 있을 때만 알림 (매일 '없음' 알림은 안 만듦)
  if (lines.length) {
    const label = market === 'KR' ? '국내' : '미국'
    try {
      await notify(acct.portfolioId, {
        kind: 'rebalance',
        title: `리밸런싱 자동 매도 · ${label}${send ? '' : ' (시험 모드)'}`,
        body: lines.join('\n'),
        data: { market, send, items },
        dedupKey: `rebalance:${market}:${kstToday()}:${signature}`,
      })
    } catch (e) {
      console.error('[rebalance-auto] 알림 저장 실패 (025 실행했는지 확인)', e.message)
    }
  }
  return { market, send, items }
}
