// =====================================================================
// 리밸런싱 매도 주문 — 서버 전용 (메리츠 연결 계좌: 해외 = LOC 매도, 국내 = 장중 지정가 매도)
//
//   화면이 보낸 값은 믿지 않음: 기준 금액 = DB, 수량·평단 = 증권사 잔고, 현재가 = 증권사 시세 → 같은 규칙으로 다시 계산
//   해외 LOC 매도 @ 현재가: 종가 ≥ 현재가일 때만 체결 → 판 뒤 평가 = 남은 수량 × 종가 ≥ 남은 수량 × 현재가 ≥ 기준 금액
//   국내 지정가 매도 @ 현재가 (호가 단위 올림, KRX): 현재가 이상에만 체결 → 판 뒤 평가(그 가격 기준) ≥ 기준 금액
//            평일 09:00~15:30 KST 에만 전송 (실제 주문 모드일 때)
//   안전장치: 메리츠 연결 계좌(MERITZ_ACCOUNT_ID) 보유만 · 확인 창에서 본 수량·가격과 같을 때만 · 같은 종목에 걸린 매도 주문 있으면 거부
//            LOC_ORDER_ENABLED=1 아니면 시험 모드 (주문 안 나감)
// =====================================================================
import { adminDb } from './kis.js'
import { HttpError } from './auth.js'
import { linkedAccount } from './brokerSync.js'
import { account as meritzAccount, holding, quote, todayOrders, placeLoc, MARKET_OF, krHolding, krQuote, krOpenSells, placeKrLimitSell } from './meritz.js'
import { orderEnabled, REF_PRICE_TOLERANCE } from './loc/manual.js'
import { rebalanceRow, ceilToTick, krMarketOpen } from '../src/lib/rebalance.js'

const cents = (v) => Math.round(Number(v) * 100) / 100
/** 확인 창에서 본 가격(ref)이 지금 현재가와 2% 안이면 그 값 (같은 주문이 나오게), 아니면 현재가 */
const pickPrice = (live, ref) => (Number(ref) > 0 && Math.abs(live - Number(ref)) / live <= REF_PRICE_TOLERANCE ? Number(ref) : live)

/** 화면 표시용: 메리츠 연결 계좌 id · 실제 주문 모드 여부 */
export async function orderInfo(userId) {
  const linked = await linkedAccount(userId)
  return { meritzAccountId: linked?.accountId ?? null, orderEnabled: orderEnabled() }
}

/**
 * 주문 계산 (주문 없음) — 확인 창에 보여줄 값
 * @param {{ stockId: number, refPrice?: number }} p refPrice: 확인 창에서 본 가격 — 지금 현재가와 2% 안이면 그 값으로 (같은 주문이 나오게)
 */
export async function prepareOrder(userId, { stockId, refPrice = null }) {
  const linked = await linkedAccount(userId)
  if (!linked) throw new HttpError(400, '메리츠 연결 계좌가 없어요.')
  const db = adminDb()
  const { data: stock, error: se } = await db.from('stocks').select('id, symbol, name, currency').eq('id', Number(stockId)).maybeSingle()
  if (se) throw se
  if (!stock) throw new HttpError(404, '종목을 찾지 못했어요.')
  if (!['USD', 'KRW'].includes(stock.currency)) throw new HttpError(400, `${stock.currency} 종목은 주문할 수 없어요.`)
  const { data: t, error: te } = await db.from('rebalance_targets').select('target_amount')
    .eq('portfolio_id', linked.portfolioId).eq('stock_id', stock.id).eq('account_id', linked.accountId).maybeSingle()
  if (te) throw te
  if (!t) throw new HttpError(400, `${stock.name} 의 메리츠 계좌 기준 금액이 없어요.`)
  const target = Number(t.target_amount)
  return stock.currency === 'KRW' ? prepareKr(stock, target, refPrice) : prepareUs(stock, target, refPrice)
}

/** 국내: 잔고(주식일반 = 매도 가능) · KRX 현재가 → 지정가 매도 @ 현재가 */
async function prepareKr(stock, target, refPrice) {
  const b = await krHolding(stock.symbol)
  if (!b || !(b.qty > 0)) throw new HttpError(400, `메리츠 계좌에 ${stock.name}(${stock.symbol}) 보유가 없어요.`)
  const q = await krQuote(stock.symbol)
  if (q.halted) throw new HttpError(400, `${stock.name} 은 지금 거래가 정지돼 있어요.`)
  const price = ceilToTick(pickPrice(q.price, refPrice), q.tick)

  const r = rebalanceRow({ quantity: b.qty, avg_price: b.avg, current_price: price }, target)
  const sellQty = Math.min(r.sellQty, b.sellable)
  const open = await krOpenSells(stock.symbol)
  return {
    stockId: stock.id, symbol: stock.symbol, name: stock.name, currency: 'KRW', orderType: 'limit',
    status: r.status === 'sell' && sellQty <= 0 ? 'no-sellable' : r.status,
    qty: b.qty, avg: b.avg, price, livePrice: q.price, tick: q.tick, value: r.value, target, rate: r.rate,
    sellQty, sellable: b.sellable, after: (b.qty - sellQty) * price, proceeds: sellQty * price, realized: sellQty * (price - b.avg),
    openSells: open,
    marketOpen: krMarketOpen(),
    orderEnabled: orderEnabled(),
  }
}

/** 해외: 잔고 · 시세 → LOC 매도 @ 현재가 */
async function prepareUs(stock, target, refPrice) {
  // 증권사 값: 수량·평단 = 잔고(일반 + 소수점 합친 값), 매도 가능 = 일반 줄의 매도 가능 수량, 현재가 = 시세
  const broker = await meritzAccount()
  const b = broker.us.find((x) => x.symbol === stock.symbol)
  if (!b || !(b.qty > 0)) throw new HttpError(400, `메리츠 계좌에 ${stock.symbol} 보유가 없어요.`)
  const h = await holding(stock.symbol)
  const market = MARKET_OF[h?.vendor || b.vendor]
  if (!market) throw new HttpError(400, `${stock.symbol} 거래소를 찾지 못했어요.`)
  const q = await quote(stock.symbol, market)
  const price = cents(pickPrice(q.price, refPrice))

  const r = rebalanceRow({ quantity: b.qty, avg_price: b.avg, current_price: price }, target)
  const sellable = h?.sellable ?? 0
  const sellQty = Math.min(r.sellQty, sellable)
  const open = (await todayOrders(stock.symbol)).filter((o) => o.side === 'sell' && o.open > 0 && !o.rejected)
  return {
    stockId: stock.id, symbol: stock.symbol, name: stock.name, currency: 'USD', orderType: 'loc', vendor: h?.vendor || b.vendor,
    // 매도 가능 수량이 0 이면(이미 걸린 매도 등) 주문 없음
    status: r.status === 'sell' && sellQty <= 0 ? 'no-sellable' : r.status,
    qty: b.qty, avg: b.avg, price, livePrice: q.price, value: r.value, target, rate: r.rate,
    sellQty, sellable, after: (b.qty - sellQty) * price, proceeds: sellQty * price, realized: sellQty * (price - b.avg),
    openSells: open.map((o) => ({ no: o.no, qty: o.qty, price: o.price, open: o.open })),
    marketOpen: true, // LOC 는 미리 걸어 두는 주문
    orderEnabled: orderEnabled(),
  }
}

/**
 * 주문 전송 — 서버가 다시 계산한 수량·가격이 확인 창 값(qty, price)과 같을 때만
 * @returns {{ dryRun: boolean, ok?: boolean, no?: string, message?: string, order }}
 */
export async function submitOrder(userId, { stockId, qty, price }) {
  const p = await prepareOrder(userId, { stockId, refPrice: price })
  if (p.status !== 'sell' || !(p.sellQty > 0)) throw new HttpError(409, '지금은 매도 조건이 아니에요 (수익률·기준 금액을 다시 확인해 주세요).')
  if (p.openSells.length) throw new HttpError(409, `${p.symbol} 에 이미 걸린 매도 주문이 있어요 (#${p.openSells.map((o) => o.no).join(', #')}). 증권사 앱에서 확인해 주세요.`)
  if (p.sellQty !== Number(qty) || p.price !== (p.currency === 'KRW' ? Number(price) : cents(price))) {
    const e = new HttpError(409, '그사이 잔고나 가격이 바뀌어 주문이 달라졌어요. 새 값을 확인한 뒤 다시 눌러 주세요.')
    e.preview = p
    throw e
  }
  // 마지막 확인: 판 뒤 평가 ≥ 기준 (가격 기준)
  if ((p.qty - p.sellQty) * p.price < p.target - 1e-6) throw new HttpError(409, '판 뒤 평가 금액이 기준보다 작아져 주문하지 않았어요.')

  if (p.currency === 'KRW') {
    const order = { symbol: p.symbol, type: 'limit', side: 'sell', qty: p.sellQty, price: p.price }
    if (!orderEnabled()) return { dryRun: true, order, preview: p }
    if (!p.marketOpen) throw new HttpError(409, '국내 주식은 장 시간(평일 09:00~15:30)에만 주문할 수 있어요.')
    const r = await placeKrLimitSell({ code: p.symbol, qty: p.sellQty, price: p.price })
    console.log('[rebalance] 국내 주문', JSON.stringify({ at: new Date().toISOString(), ...order, ok: r.ok, no: r.no, message: r.message }))
    return { dryRun: false, ok: r.ok, no: r.no, message: r.message, order, preview: p }
  }
  const order = { symbol: p.symbol, vendor: p.vendor, type: 'loc', side: 'sell', qty: p.sellQty, price: p.price }
  if (!orderEnabled()) return { dryRun: true, order, preview: p }
  const r = await placeLoc(order)
  console.log('[rebalance] 주문', JSON.stringify({ at: new Date().toISOString(), ...order, ok: r.ok, no: r.no, message: r.message }))
  return { dryRun: false, ok: r.ok, no: r.no, message: r.message, order, preview: p }
}
