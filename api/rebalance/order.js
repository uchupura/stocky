// POST /api/rebalance/order — 리밸런싱 매도 (메리츠 해외 주식, LOC)
//   본문 { action: 'info' }                          → { meritzAccountId, orderEnabled }
//   본문 { action: 'prepare', stockId, refPrice? }   → 확인 창 값 (주문 없음)
//   본문 { action: 'submit', stockId, qty, price }    → 서버가 다시 계산해 같을 때만 전송 (409 면 preview 에 새 값)
//   LOC_ORDER_ENABLED=1 이 아니면 시험 모드 (주문 안 나감)
import { requireUser, HttpError } from '../../server/auth.js'
import { orderInfo, prepareOrder, submitOrder } from '../../server/rebalance.js'

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } })

export async function POST(request) {
  try {
    const user = await requireUser(request)
    const body = await request.json().catch(() => ({}))
    if (body.action === 'info') return json(await orderInfo(user.id))
    if (!(Number(body.stockId) > 0)) return json({ error: '종목을 다시 골라 주세요.' }, 400)
    if (body.action === 'prepare') return json(await prepareOrder(user.id, { stockId: Number(body.stockId), refPrice: body.refPrice }))
    if (body.action === 'submit') {
      if (!(Number(body.qty) > 0) || !(Number(body.price) > 0)) return json({ error: '확인 창에서 주문을 다시 확인해 주세요.' }, 400)
      console.log('[rebalance] 전송 요청', user.email?.replace(/(.).+@/, '$1***@'), `stock#${body.stockId}`, body.qty, body.price)
      return json(await submitOrder(user.id, { stockId: Number(body.stockId), qty: Number(body.qty), price: Number(body.price) }))
    }
    return json({ error: '알 수 없는 요청이에요.' }, 400)
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message, ...(e.preview ? { preview: e.preview } : {}) }, e.status)
    console.error('[api/rebalance/order]', e)
    return json({ error: e.message || '주문을 처리하지 못했어요.' }, 502)
  }
}
