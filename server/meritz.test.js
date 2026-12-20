import { test } from 'node:test'
import assert from 'node:assert/strict'

process.env.MERITZ_APP_KEY = 'test-key'
process.env.MERITZ_APP_SECRET = 'test-secret'
const { isTokenError, krHolding } = await import('./meritz.js')

test('토큰 만료 응답 판정', () => {
  assert.equal(isTokenError(401, {}), true)
  assert.equal(isTokenError(200, { rsp_msg: '기간이 만료된 token 입니다.' }), true)
  assert.equal(isTokenError(200, { rsp_cd: '5766', rsp_msg: '조회가 완료되었습니다.' }), false)
  assert.equal(isTokenError(200, { rsp_msg: '주문가능수량을 초과하였습니다.' }), false)
})

test('토큰이 만료되면 새 토큰을 받아 한 번만 다시 시도', async () => {
  const calls = []
  let issued = 0
  const real = globalThis.fetch
  globalThis.fetch = async (url, init) => {
    const u = String(url)
    if (u.includes('/oauth2/token')) { issued++; return new Response(JSON.stringify({ access_token: `T${issued}`, expires_in: 43200 })) }
    const auth = init.headers.authorization
    calls.push(auth)
    // T1 은 만료된 토큰 → 메리츠가 거부, T2 는 정상
    if (auth === 'Bearer T1') return new Response(JSON.stringify({ rsp_msg: '기간이 만료된 token 입니다.' }), { status: 401 })
    return new Response(JSON.stringify({ rsp_cd: '5766', data: [{ pros_trgt_cls_code: '1', iscd: 'A498400', rmnd_qty: '10', byng_unpr: '15000', mksc_cls_name: '주식일반' }] }))
  }
  try {
    const h = await krHolding('498400')
    assert.deepEqual(h, { qty: 10, avg: 15000, sellable: 10 })
    assert.deepEqual(calls, ['Bearer T1', 'Bearer T2']) // 만료 1번 → 새 토큰으로 1번
    assert.equal(issued, 2)
  } finally {
    globalThis.fetch = real
  }
})

test('새 토큰도 거부되면 더 반복하지 않고 오류', async () => {
  let n = 0
  const real = globalThis.fetch
  globalThis.fetch = async (url) => {
    if (String(url).includes('/oauth2/token')) return new Response(JSON.stringify({ access_token: 'X', expires_in: 43200 }))
    n++
    return new Response(JSON.stringify({ rsp_msg: '기간이 만료된 token 입니다.' }), { status: 401 })
  }
  try {
    await assert.rejects(krHolding('498400'), /국내 잔고/)
    assert.equal(n, 2) // 처음 1번 + 다시 1번
  } finally {
    globalThis.fetch = real
  }
})
