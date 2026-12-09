// =====================================================================
// 보유 주식 자동 새로고침 — 서버 전용 (cron-job.org 가 /api/cron/refresh 로 장 시간 30분마다 호출)
//   메리츠 연결 계좌(MERITZ_ACCOUNT_ID) 주인 기준으로 [새로고침] 버튼과 같은 일:
//     메리츠 보유·예수금 맞춤 → 현재가·환율 갱신 → 지난달 말 총 자산 기록 → LOC 매수 결과 알림
//   주문은 하나도 보내지 않음 (조회·기록만)
//   알림: 메리츠 맞춤에서 바뀐 게 있거나(추가·수정·삭제·예수금) 실패했을 때만
//         실패 알림은 같은 내용이면 하루 1개 (30분마다 같은 실패가 쌓이지 않게)
// =====================================================================
import { adminDb } from './kis.js'
import { kstToday } from './fx.js'
import { refreshPrices } from './refresh.js'
import { syncMeritz } from './brokerSync.js'
import { notify, checkLocBuys } from './notify.js'
import { ensureLastMonthSnapshot } from './snapshot.js'

/** MERITZ_ACCOUNT_ID 계좌 → { accountId, portfolioId, ownerId } | null */
async function linkedOwner(db) {
  const id = Number(String(process.env.MERITZ_ACCOUNT_ID || '').trim().replace(/^["']|["']$/g, ''))
  if (!(id > 0)) return null
  const { data, error } = await db.from('accounts').select('id, portfolio_id, portfolios!inner(owner_id)').eq('id', id).maybeSingle()
  if (error) throw error
  return data ? { accountId: data.id, portfolioId: data.portfolio_id, ownerId: data.portfolios.owner_id } : null
}

/**
 * 알림 내용 (순수 함수) — 알릴 게 없으면 null
 * @param prices refreshPrices() 결과 (실패면 { error })
 * @param broker syncMeritz() 결과 (실패면 { error }, 연결 안 됨이면 null)
 * @returns {{ title, body, failed: boolean } | null}
 */
export function autoRefreshMessage(prices, broker) {
  const changes = []
  const fails = []
  if (broker?.error) fails.push(`메리츠 계좌 맞춤 실패: ${broker.error}`)
  else if (broker) {
    const parts = [broker.added && `추가 ${broker.added}`, broker.updated && `수정 ${broker.updated}`, broker.removed && `삭제 ${broker.removed}`, broker.cashChanged && '예수금'].filter(Boolean)
    if (parts.length) changes.push(`메리츠 계좌 맞춤: ${parts.join(' · ')}`)
    if (broker.skipped?.length) fails.push(`메리츠에서 못 넣은 종목: ${broker.skipped.map((x) => x.name || x.symbol).join(', ')}`)
  }
  if (prices?.error) fails.push(`현재가·환율 갱신 실패: ${prices.error}`)
  else if (prices?.failed?.length) fails.push(`현재가 갱신 실패: ${prices.failed.map((f) => `${f.symbol}${f.error ? ` (${f.error})` : ''}`).join(', ')}`)
  if (!changes.length && !fails.length) return null
  return {
    title: fails.length ? '자동 새로고침 확인 필요' : '자동 새로고침 · 메리츠 계좌 바뀜',
    body: [...changes, ...fails].join('\n'),
    failed: fails.length > 0,
  }
}

/** 1회 실행 → { date, ran, prices, broker, notified, snapshot } (주문 없음) */
export async function runRefreshAuto({ now = new Date() } = {}) {
  const db = adminDb()
  const date = kstToday()
  const owner = await linkedOwner(db)
  if (!owner) return { date, ran: false, skipped: 'MERITZ_ACCOUNT_ID 없음 — 새로고침할 계좌가 없어요' }

  // 1) 메리츠 맞춤 (실패해도 현재가 갱신은 계속)
  let broker = null
  try {
    broker = await syncMeritz(owner.ownerId)
    if (broker) delete broker.plan
  } catch (e) {
    console.error('[refresh/auto] meritz sync', e)
    broker = { error: e.message || '메리츠 계좌를 맞추지 못했어요.' }
  }
  // 2) 현재가·환율
  let prices
  try {
    prices = await refreshPrices()
  } catch (e) {
    console.error('[refresh/auto] prices', e)
    prices = { error: e.message || '현재가를 갱신하지 못했어요.' }
  }
  // 3) 지난달 말 총 자산 기록 (한 달에 한 번)
  let snapshot = null
  try {
    const s = await ensureLastMonthSnapshot(owner.ownerId)
    snapshot = s && { date: s.date, saved: s.saved }
  } catch (e) {
    console.error('[refresh/auto] snapshot', e)
  }
  // 4) 알림 — 바뀐 게 있거나 실패했을 때만 + LOC 매수 결과 (날짜마다 1개)
  let notified = 0
  try {
    const m = autoRefreshMessage(prices, broker)
    if (m) {
      // 실패만 있으면 같은 내용 하루 1개 / 바뀐 게 있으면 매번 (실제 변화라 알릴 가치 있음)
      const dedupKey = m.failed && !/메리츠 계좌 맞춤:/.test(m.body) ? `refresh_auto:${date}:${m.body}`.slice(0, 200) : null
      if (await notify(owner.portfolioId, { kind: 'refresh', title: m.title, body: m.body, dedupKey, data: { auto: true, at: now.toISOString(), prices: prices?.error ? { error: prices.error } : { ...prices, failed: prices.failed || [] }, broker } })) notified++
    }
    notified += await checkLocBuys(owner.ownerId)
  } catch (e) {
    console.error('[refresh/auto] notify', e)
  }
  return { date, ran: true, prices, broker, notified, snapshot }
}
