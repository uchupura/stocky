// =====================================================================
// 메리츠증권 Open API — 서버 전용 (키: MERITZ_APP_KEY / MERITZ_APP_SECRET, .env)
//   * 토큰(12시간)은 메모리에 저장해 재사용 (로컬 개발 서버용 — 자동화 단계에서 DB 로 옮김)
//   * 모든 요청에 mac_address 헤더 필수 (값은 임의 12자리여도 통과)
//   * 주문 API 는 placeLoc 만 사용 — 성공(0001) 뒤에도 미국 브로커가 거부할 수 있으므로
//     전송 후 todayOrders() 로 실제 상태를 확인할 것
// =====================================================================

const BASE = 'https://openapi.imeritz.com:9443'
const MAC = 'A1B2C3D4E5F6'
// 잔고의 거래소 코드(벤더) → 시세 API 의 거래소 구분
export const MARKET_OF = { '0066': 'AX', '0321': 'NY', '0537': 'OQ' }

let tokenCache = null // { token, exp }
const TOKEN_MAX_AGE = 30 * 60 * 1000
/** 토큰 만료·무효 응답인지 (예: 401 "기간이 만료된 token 입니다.") */
export const isTokenError = (status, body = {}) => status === 401 || /token|토큰/i.test(`${body.rsp_msg || ''} ${body.error_description || ''} ${body.error || ''}`)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

export class MeritzError extends Error {
  constructor(message, detail) { super(message); this.detail = detail }
}

async function token() {
  if (tokenCache && Date.now() < tokenCache.exp) return tokenCache.token
  const key = process.env.MERITZ_APP_KEY
  const secret = process.env.MERITZ_APP_SECRET
  if (!key || !secret) throw new MeritzError('메리츠 앱키가 설정되지 않았어요 (.env 의 MERITZ_APP_KEY / MERITZ_APP_SECRET).')
  const r = await fetch(`${BASE}/oauth2/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'client_credentials', client_id: key, client_secret: secret, scope: 'login' }),
  })
  const d = await r.json().catch(() => ({}))
  if (!d.access_token) throw new MeritzError(`메리츠 토큰을 받지 못했어요 (HTTP ${r.status}).`)
  // 메리츠는 아직 살아 있는 토큰을 다시 주면서 expires_in 은 늘 12시간으로 알려줌 → 실제로는 더 일찍 만료될 수 있음
  //   그래서 길어도 30분만 기억하고, 그 사이 만료되면 request() 가 새로 받아 한 번 더 시도
  tokenCache = { token: d.access_token, exp: Date.now() + Math.min((Number(d.expires_in || 3600) - 120) * 1000, TOKEN_MAX_AGE) }
  return tokenCache.token
}

async function request(method, path, params = {}, retried = false) {
  const headers = { authorization: `Bearer ${await token()}`, mac_address: MAC }
  let url = `${BASE}${path}`
  const init = { method, headers }
  if (method === 'GET') url += `?${new URLSearchParams(params)}`
  else { headers['content-type'] = 'application/json; charset=utf-8'; init.body = JSON.stringify(params) }
  const r = await fetch(url, init)
  const text = await r.text()
  let d
  try { d = JSON.parse(text) } catch { d = { raw: text.slice(0, 300) } }
  await sleep(150) // API 별 초당 10건 한도 안쪽
  // 토큰이 만료·무효면 기억한 토큰을 버리고 새로 받아 한 번만 다시 (주문 POST 도 토큰 단계에서 거부된 것이라 중복 접수 없음)
  if (!retried && isTokenError(r.status, d)) {
    console.warn('[meritz] 토큰 만료 응답 → 새 토큰으로 다시', r.status, d.rsp_msg || d.error || '')
    tokenCache = null
    return request(method, path, params, true)
  }
  return { status: r.status, body: d, data: d.data }
}
const first = (data) => (Array.isArray(data) ? data[0] : data) || {}

/** 해외 잔고에서 종목 한 줄 (없으면 null) */
export async function holding(symbol) {
  const r = await request('GET', '/accounts/v1/me/overseas/holdings')
  if (!Array.isArray(r.data)) throw new MeritzError(`잔고를 불러오지 못했어요: ${r.body.rsp_msg || r.status}`)
  const h = r.data.find((x) => x.ovrs_stck_symb_iscd === symbol)
  if (!h) return null
  return {
    // 보유 수량 = 잔고 수량 (매도 가능 수량은 걸려 있는 매도 주문만큼 줄어서 쓰면 안 됨)
    qty: Math.floor(Number(h.rmnd_dqty || 0)),
    sellable: Math.floor(Number(h.seln_able_dqty || 0)),
    avg: Number(h.avrg_unpr),
    vendor: h.ovrs_exch_vndr_idno,
    price: Number(h.psnt_prc),
  }
}

/** 현재가 · 전일 종가 */
export async function quote(symbol, market) {
  const r = await request('GET', '/market/v1/overseas/prices', { mrkt_div_code: 'OV', mrkt_cls_code: market, iscd: symbol, dely_rltm_cls_code: '0' })
  const q = first(r.data)
  if (!(Number(q.prpr) > 0)) throw new MeritzError(`현재가를 불러오지 못했어요: ${r.body.rsp_msg || r.status}`)
  return { price: Number(q.prpr), prevClose: Number(q.prdy_clpr), name: q.kor_isnm || q.eng_isnm || symbol }
}

/**
 * 일봉 종가 [{ date, close }] (from~to, YYYYMMDD) — 기간을 2주씩 나눠 조회
 *   이 API 는 기간에 증권사 기준 '오늘'이 들어가면 첫날을 빼고 줄 때가 있음 (11/02 종가 빠짐)
 *   → 묶음마다 하루 앞에서 시작해 앞 묶음과 하루씩 겹치게 (빠지는 첫날은 이미 받은 날)
 */
export async function dailyCloses(symbol, market, from, to) {
  const out = new Map()
  const d = (s) => new Date(`${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}T12:00:00Z`)
  const ymd = (x) => x.toISOString().slice(0, 10).replaceAll('-', '')
  for (let a = d(from); a <= d(to); a.setUTCDate(a.getUTCDate() + 14)) {
    const b = new Date(a); b.setUTCDate(b.getUTCDate() + 13)
    const end = b > d(to) ? to : ymd(b)
    const start = new Date(a); start.setUTCDate(start.getUTCDate() - 1) // 하루 겹침
    const r = await request('GET', '/market/v1/overseas/candles/days', { mrkt_div_code: 'OV', mrkt_cls_code: market, iscd: symbol, dely_rltm_cls_code: '0', mod_stpr_cls_code: '1', from: ymd(start), to: end })
    for (const x of Array.isArray(r.data) ? r.data : []) if (x.date >= from && x.date <= to) out.set(x.date, Number(x.prpr))
  }
  return [...out].sort(([a], [b]) => a.localeCompare(b)).map(([date, close]) => ({ date, close }))
}

/** 체결 내역 (from 이후, 체결된 것만) — [{ date, no, side, qty, price, amount, type }] */
export async function fills(symbol, from) {
  const rows = []
  let key = null
  for (let page = 0; page < 20; page++) {
    const p = { oder_sta_date: from, oder_fin_date: '20991231', seln_byov_clcd: '0', cntg_cls_code: '1' }
    if (key) Object.assign(p, { tr_cont: '1', tr_cont_key: key })
    const r = await request('GET', '/trading/v1/overseas/orders/history', p)
    if (!Array.isArray(r.data)) break
    rows.push(...r.data)
    if (r.body.tr_cont !== '1' || !r.body.tr_cont_key) break
    key = r.body.tr_cont_key
  }
  return rows
    .filter((o) => (o.iscd || '').split('.')[0] === symbol && Number(o.cntg_dqty) > 0)
    .map((o) => ({
      date: o.oder_date,
      no: String(o.oder_no),
      side: o.seln_byov_clcd === '2' ? 'buy' : 'sell',
      qty: Number(o.cntg_dqty),
      price: Number(o.cntg_crnc_prc),
      amount: Number(o.cntg_camt) || Number(o.cntg_dqty) * Number(o.cntg_crnc_prc),
      type: o.aspr_type_code, // 5 = LOC
    }))
}

/** 오늘 주문 (해당 종목) — [{ no, origNo, side, qty, price, open, filled, cancelled, rejected }] */
export async function todayOrders(symbol) {
  const r = await request('GET', '/trading/v1/overseas/orders/today', { cntg_cls_code: '0', seln_byov_clcd: '0' })
  return (Array.isArray(r.data) ? r.data : [])
    .filter((o) => o.ovrs_stck_symb_iscd === symbol)
    .map((o) => ({
      no: String(o.oder_no),
      origNo: String(o.orgl_oder_no || 0),
      side: o.seln_byov_clcd === '2' ? 'buy' : 'sell',
      qty: Number(o.odqt),
      price: Number(o.ovrs_stck_oder_prc),
      open: Number(o.ncnt_qty),
      filled: Number(o.cntg_qty),
      cancelled: Number(o.cncl_cnfr_qty),
      rejected: o.ovrs_stck_rfus_reas || '',
      at: o.oder_exec_ymdh,
    }))
}

/** LOC 주문 1건 (side: 'buy' | 'sell') → { ok, no, message } — 경고(warn_cls_code≠0)는 재전송하지 않고 실패로 */
export async function placeLoc({ symbol, vendor, side, qty, price }) {
  const path = side === 'buy' ? '/trading/v1/overseas/orders/buy' : '/trading/v1/overseas/orders/sell'
  const r = await request('POST', path, {
    ovrs_stck_symb_iscd: symbol, ovrs_exch_vndr_idno: vendor,
    oder_cls_code: '32', oder_cond_cls_code: '7', // LOC · 종가
    odqt: qty, ovrs_stck_oder_prc: Number(price).toFixed(2),
  })
  const o = first(r.data)
  const warn = o.warn_cls_code && o.warn_cls_code !== '0'
  const ok = r.body.rsp_cd === '0001' && !!o.oder_no && !warn
  return {
    ok,
    no: o.oder_no ? String(o.oder_no) : null,
    message: [r.body.rsp_msg, r.body.rsp_sub_msg, warn ? `경고 ${o.warn_cls_code}: ${o.warn_msg}` : ''].filter(Boolean).join(' · '),
    raw: { status: r.status, rsp_cd: r.body.rsp_cd },
  }
}

/** 특정 날짜(YYYYMMDD, 주문일)의 해당 종목 주문 전체 (체결 여부 무관) */
export async function ordersOn(symbol, date) {
  const rows = []
  let key = null
  for (let page = 0; page < 10; page++) {
    const p = { oder_sta_date: date, oder_fin_date: date, seln_byov_clcd: '0', cntg_cls_code: '0' }
    if (key) Object.assign(p, { tr_cont: '1', tr_cont_key: key })
    const r = await request('GET', '/trading/v1/overseas/orders/history', p)
    if (!Array.isArray(r.data)) break
    rows.push(...r.data)
    if (r.body.tr_cont !== '1' || !r.body.tr_cont_key) break
    key = r.body.tr_cont_key
  }
  return rows
    .filter((o) => (o.iscd || '').split('.')[0] === symbol)
    .map((o) => ({
      no: String(o.oder_no),
      origNo: String(o.orgl_oder_no || 0),
      side: o.seln_byov_clcd === '2' ? 'buy' : 'sell',
      type: o.aspr_type_code,
      kind: o.rctf_cncl_cls_name || '',          // 정정·취소 구분 이름
      qty: Number(o.oder_dqty),
      price: Number(o.ovrs_stck_oder_prc),
      filled: Number(o.cntg_dqty),
      fillPrice: Number(o.cntg_crnc_prc),
      open: Number(o.ncnt_odqt),
      rejected: o.ovrs_stck_rfus_reas || '',
      at: o.oder_exec_ymdh,
    }))
}

/** 다음 페이지가 있으면 이어서 조회 (tr_cont '1' + tr_cont_key) — 실패하면 MeritzError */
async function allPages(path, params, label) {
  const rows = []
  let key = null
  for (let page = 0; page < 20; page++) {
    const p = key ? { ...params, tr_cont: '1', tr_cont_key: key } : params
    const r = await request('GET', path, p)
    if (!Array.isArray(r.data)) {
      if (r.status === 200 && r.body.rsp_cd === '5820') break // 조회할 내역 없음
      throw new MeritzError(`${label}을(를) 불러오지 못했어요: ${r.body.rsp_msg || r.status}`)
    }
    rows.push(...r.data)
    if (r.body.tr_cont !== '1' || !r.body.tr_cont_key) break
    key = r.body.tr_cont_key
  }
  return rows
}

/**
 * 같은 종목 여러 줄 → 한 줄 (예: 해외 잔고는 '일반' 26주 + '소수점' 0.730429주를 따로 줌)
 *   수량 = 합계, 평균 단가 = 수량 비율로 섞은 값
 */
export function mergeRows(rows) {
  const by = new Map()
  for (const r of rows) {
    const m = by.get(r.symbol)
    if (!m) { by.set(r.symbol, { ...r }); continue }
    const qty = m.qty + r.qty
    m.avg = qty > 0 ? (m.qty * m.avg + r.qty * r.avg) / qty : m.avg
    m.qty = qty
  }
  return [...by.values()]
}

/**
 * 계좌 전체 (조회만) — 하나라도 실패하면 MeritzError (중간 결과로 맞추지 않게)
 *   kr  : 국내 잔고 [{ symbol, name, qty, avg }]  (국내 잔고 API 는 해외 종목도 같이 줌 → 코드에 '.' 있는 줄은 뺌)
 *   us  : 해외 잔고 [{ symbol, name, qty, avg, vendor }]
 *   krw : 원화 예수금 — 출금 가능 금액 (drng_able_amt, 메리츠 앱과 같은 값)
 *         tfam(오늘 기준)은 결제 대기 매도 대금이 빠져 있어 쓰지 않음 (예: 국내 매도 뒤 D+2 까지 1천만 원 넘게 적게 나옴)
 *   usd : 달러 예수금 — 결제 전 매수 금액까지 뺀 값 (estm_frcr_amt)
 */
export async function account() {
  const kr = mergeRows((await allPages('/accounts/v1/me/holdings', {}, '국내 잔고'))
    .filter((h) => h.iscd && !h.iscd.includes('.') && Number(h.rmnd_qty) > 0)
    .map((h) => ({ symbol: h.iscd.replace(/^A/, ''), name: h.isnm, qty: Number(h.rmnd_qty), avg: Number(h.byng_unpr) })))
  const us = mergeRows((await allPages('/accounts/v1/me/overseas/holdings', {}, '해외 잔고'))
    .filter((h) => Number(h.rmnd_dqty) > 0)
    .map((h) => ({ symbol: h.ovrs_stck_symb_iscd, name: h.isnm, qty: Number(h.rmnd_dqty), avg: Number(h.avrg_unpr), vendor: h.ovrs_exch_vndr_idno })))
  const dep = first((await request('GET', '/accounts/v1/me/deposit')).data)
  if (dep.drng_able_amt == null) throw new MeritzError('원화 예수금을 불러오지 못했어요.')
  const cur = await request('GET', '/accounts/v1/me/overseas/currencies')
  if (!Array.isArray(cur.data)) throw new MeritzError(`달러 예수금을 불러오지 못했어요: ${cur.body.rsp_msg || cur.status}`)
  const usdRow = cur.data.find((c) => c.crcd === 'USD')
  return { kr, us, krw: Number(dep.drng_able_amt), usd: usdRow ? Number(usdRow.estm_frcr_amt) : 0 }
}

// ===== 국내 주식 (리밸런싱 매도) — 종목 코드는 6자리 ('005930'), 증권사에는 'A' 를 붙여 보냄 =====
const kstYmd = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()).replaceAll('-', '')

/**
 * 국내 잔고에서 종목 하나 (없으면 null) — { qty, avg, sellable }
 *   qty·avg = 주식일반 + 신용 합친 값 (화면·계산과 같게), sellable = 주식일반 줄 수량 (신용 잔고는 일반 매도로 못 팖)
 *   잔고 API 에 매도 가능 수량 칸이 없음 → 걸린 매도 주문은 krOpenSells 로 따로 확인
 */
export async function krHolding(code) {
  const rows = (await allPages('/accounts/v1/me/holdings', {}, '국내 잔고'))
    .filter((h) => h.pros_trgt_cls_code === '1' && h.iscd === `A${code}` && Number(h.rmnd_qty) > 0)
  if (!rows.length) return null
  const [m] = mergeRows(rows.map((h) => ({ symbol: code, qty: Number(h.rmnd_qty), avg: Number(h.byng_unpr) })))
  const sellable = rows.filter((h) => h.mksc_cls_name === '주식일반').reduce((s, h) => s + Number(h.rmnd_qty), 0)
  return { qty: m.qty, avg: m.avg, sellable: Math.floor(sellable) }
}

/** 국내 현재가 (KRX) — { price, tick, halted } · 없는 코드도 '0000' 으로 와서 단축코드·가격으로 확인 */
export async function krQuote(code) {
  const r = await request('GET', '/market/v1/prices', { mrkt_div_code: 'J', iscd: code })
  const q = r.data || {}
  if (!q.shrn_iscd || !(Number(q.stck_prpr) > 0)) throw new MeritzError(`${code} 현재가를 불러오지 못했어요: ${r.body.rsp_msg || r.status}`)
  return { price: Number(q.stck_prpr), tick: Number(q.aspr_unit) || 1, halted: q.tmpr_susp_yn === 'Y', name: q.kor_isnm || code }
}

/** 오늘 걸려 있는 국내 매도 주문 (미체결 수량 있는 것, 거부 제외) — [{ no, qty, price, open }] */
export async function krOpenSells(code) {
  const rows = await allPages('/trading/v1/orders/history',
    { oder_date: kstYmd(), deal_cls_code: '1', cntg_cls_code: '2', iscd: `A${code}` }, '국내 주문 내역')
  return rows
    .filter((o) => o.iscd === `A${code}` && Number(o.ncnt_qty) > 0 && o.oder_pros_stat_cls_code !== '3')
    .map((o) => ({ no: String(o.oder_no), qty: Number(o.odqt), price: Number(o.oder_unpr), open: Number(o.ncnt_qty) }))
}

/** 국내 지정가 매도 1건 (KRX, 일반 조건) → { ok, no, message } — 경고·보류(warn_cls_code≠0)는 재전송하지 않고 실패로 */
export async function placeKrLimitSell({ code, qty, price }) {
  const r = await request('POST', '/trading/v1/orders/sell', {
    iscd: `A${code}`, oder_unpr: Math.round(price), odqt: qty,
    oder_cls_code: '01', oder_cond_cls_code: '0', // 지정가 · 일반
    orgl_oder_no: 0, whol_rctf_cncl_yn: 'N', warn_cnfr_yn: 'N', exch_kind_code: '01', // KRX
  })
  const o = r.data || {}
  const warn = o.warn_cls_code != null && o.warn_cls_code !== '0'
  const ok = r.body.rsp_cd === '0001' && o.oder_no != null && !warn
  return {
    ok,
    no: o.oder_no != null ? String(o.oder_no) : null,
    message: [r.body.rsp_msg, r.body.rsp_sub_msg, warn ? `경고 ${o.warn_cls_code}: ${o.warn_msg}` : ''].filter(Boolean).join(' · '),
    raw: { status: r.status, rsp_cd: r.body.rsp_cd },
  }
}
