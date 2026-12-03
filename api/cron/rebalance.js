// GET /api/cron/rebalance?market=KR|US
//   GitHub Actions(.github/workflows/rebalance.yml)가 평일 정해진 시각에 호출 → 리밸런싱 자동 매도 (server/rebalanceAuto.js)
//   "Authorization: Bearer <CRON_SECRET>" 이 맞을 때만 실행 (Vercel Cron 과 같은 비밀값)
//   실제 전송은 LOC_ORDER_ENABLED=1 과 REBALANCE_AUTO_ENABLED=1 둘 다 있을 때만 (아니면 시험 모드 알림)
import { runRebalanceAuto } from '../../server/rebalanceAuto.js'
import { cronDenyReason } from '../../server/cron.js'

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  })

const LOG = '[cron/rebalance]'

export async function GET(request) {
  const agent = request.headers.get('user-agent') || '-'
  const reason = cronDenyReason(request)
  if (reason) {
    console.warn(LOG, 401, reason, `ua=${agent}`)
    return json({ error: 'Unauthorized' }, 401)
  }
  const market = new URL(request.url).searchParams.get('market')
  if (!['KR', 'US'].includes(market)) return json({ error: 'market 은 KR 또는 US 로 보내 주세요.' }, 400)
  try {
    const result = await runRebalanceAuto(market)
    console.log(LOG, 200, JSON.stringify(result), `ua=${agent}`)
    return json(result)
  } catch (e) {
    console.error(LOG, 500, e)
    return json({ error: e.message || '리밸런싱 자동 매도를 실행하지 못했어요.' }, 500)
  }
}
