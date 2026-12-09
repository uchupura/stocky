import { test } from 'node:test'
import assert from 'node:assert/strict'
import { autoRefreshMessage } from './refreshAuto.js'

const ok = { skipped: false, updated: 5, total: 5, failed: [], fxRate: 1400 }
const same = { added: 0, updated: 0, removed: 0, cashChanged: false, skipped: [] }

test('바뀐 것도 실패도 없으면 알림 없음', () => {
  assert.equal(autoRefreshMessage(ok, same), null)
  assert.equal(autoRefreshMessage({ skipped: true, fxRate: 1400 }, same), null) // 1분 안 재갱신 건너뜀
  assert.equal(autoRefreshMessage(ok, null), null) // 메리츠 연결 안 됨
})

test('메리츠 보유·예수금이 바뀌면 알림', () => {
  const m = autoRefreshMessage(ok, { ...same, updated: 2, cashChanged: true })
  assert.equal(m.failed, false)
  assert.equal(m.body, '메리츠 계좌 맞춤: 수정 2 · 예수금')
})

test('실패는 알림 (확인 필요)', () => {
  assert.match(autoRefreshMessage(ok, { error: '토큰 실패' }).body, /메리츠 계좌 맞춤 실패: 토큰 실패/)
  assert.match(autoRefreshMessage({ ...ok, failed: [{ symbol: 'SOXL' }] }, same).body, /현재가 갱신 실패: SOXL/)
  assert.match(autoRefreshMessage({ error: 'KIS 오류' }, same).body, /현재가·환율 갱신 실패: KIS 오류/)
  assert.equal(autoRefreshMessage({ error: 'x' }, same).failed, true)
  assert.equal(autoRefreshMessage({ error: 'x' }, same).title, '자동 새로고침 확인 필요')
})
