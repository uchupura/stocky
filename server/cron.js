// =====================================================================
// Vercel Cron 호출 확인 — "Authorization: Bearer <CRON_SECRET>" 이 맞을 때만 실행
// =====================================================================
import { timingSafeEqual } from 'node:crypto'

/** 거부 이유 (로그용 — 비밀값 자체는 절대 남기지 않음), 통과면 '' */
export function cronDenyReason(request) {
  // 앞뒤 공백·줄바꿈은 무시 (복사할 때 끝에 줄바꿈이 붙어 Vercel·GitHub 값이 달라지는 경우)
  const secret = (process.env.CRON_SECRET || '').trim()
  if (secret.length < 16) return 'CRON_SECRET 없음(또는 16자 미만) — Vercel 환경변수 확인' // 항상 거부
  const header = (request.headers.get('authorization') || '').trim()
  if (!header) return 'Authorization 헤더 없음'
  const got = Buffer.from(header)
  const want = Buffer.from(`Bearer ${secret}`)
  if (got.length === want.length && timingSafeEqual(got, want)) return ''
  // 길이만 기록 (값은 남기지 않음) — 길이가 다르면 복사 실수, 같으면 값 자체가 다름
  const sent = header.replace(/^Bearer\s+/i, '')
  return `비밀값 불일치 (받은 길이 ${sent.length}, Vercel 값 길이 ${secret.length})`
}
