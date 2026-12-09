// GET /api/cron/refresh
//   cron-job.org 가 장 시간에 30분마다 호출 (국내 평일 09:00~15:30 · 미국 23:30~06:00 KST, 작업 2개)
//   → 보유 주식 자동 새로고침 (server/refreshAuto.js): 메리츠 보유·예수금 맞춤 + 현재가·환율 갱신 — 주문 없음
//   "Authorization: Bearer <CRON_SECRET>" 이 맞을 때만 실행
import { runRefreshAuto } from '../../server/refreshAuto.js'
import { cronDenyReason } from '../../server/cron.js'

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  })

const LOG = '[cron/refresh]'

export async function GET(request) {
  const agent = request.headers.get('user-agent') || '-'
  const reason = cronDenyReason(request)
  if (reason) {
    console.warn(LOG, 401, reason, `ua=${agent}`)
    return json({ error: 'Unauthorized' }, 401)
  }
  try {
    const r = await runRefreshAuto()
    // 응답은 개수만 (종목·금액은 앱에서)
    const out = {
      date: r.date, ran: r.ran, skipped: r.skipped,
      prices: r.prices?.error ? { error: r.prices.error } : r.prices && { skipped: r.prices.skipped, updated: r.prices.updated, total: r.prices.total, failed: (r.prices.failed || []).length },
      broker: r.broker?.error ? { error: r.broker.error } : r.broker && { added: r.broker.added, updated: r.broker.updated, removed: r.broker.removed, cashChanged: r.broker.cashChanged },
      notified: r.notified, snapshot: r.snapshot,
    }
    console.log(LOG, 200, JSON.stringify(out), `ua=${agent}`)
    return json(out)
  } catch (e) {
    console.error(LOG, 500, e)
    return json({ error: e.message || '자동 새로고침을 실행하지 못했어요.' }, 500)
  }
}
