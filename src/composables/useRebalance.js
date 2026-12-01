import { ref } from 'vue'
import { supabase } from '../lib/supabase'

function friendly(e, fallback) {
  if (e?.code === '23514') return '기준 금액은 0보다 커야 해요.'
  if (e?.code === '23503') return '계좌를 다시 확인해 주세요.'
  if (e?.code === '42P01' || e?.code === '42P10' || /rebalance_targets/.test(e?.message || '')) {
    return '리밸런싱을 쓰려면 024_rebalance_targets.sql 을 먼저 실행해 주세요.'
  }
  return e?.message || fallback
}

/** 종목·계좌 → 키 (계좌 미지정은 '-') */
export const targetKey = (stockId, accountId) => `${stockId}:${accountId ?? '-'}`

/**
 * 리밸런싱 기준 금액 (024) — 종목·계좌별, 종목 통화 기준
 * @param {import('vue').Ref<number|null>} portfolioId
 */
export function useRebalance(portfolioId) {
  const targets = ref({}) // { '종목id:계좌id': 금액 }
  const meta = ref({})    // { '종목id:계좌id': { stockId, accountId, symbol, name, currency } } — 보유가 없어도 목록에 보이게
  const loading = ref(false)
  const loaded = ref(false)
  const error = ref('')

  async function load() {
    if (!portfolioId.value) return
    loading.value = true
    error.value = ''
    try {
      const { data, error: e } = await supabase
        .from('rebalance_targets')
        .select('stock_id, account_id, target_amount, stocks(symbol, name, currency)')
        .eq('portfolio_id', portfolioId.value)
      if (e) throw e
      targets.value = Object.fromEntries(data.map((t) => [targetKey(t.stock_id, t.account_id), Number(t.target_amount)]))
      meta.value = Object.fromEntries(data.map((t) => [targetKey(t.stock_id, t.account_id), { stockId: t.stock_id, accountId: t.account_id ?? null, symbol: t.stocks?.symbol, name: t.stocks?.name, currency: t.stocks?.currency }]))
      loaded.value = true
    } catch (e) {
      console.error(e)
      error.value = friendly(e, '기준 금액을 불러오지 못했어요.')
    } finally {
      loading.value = false
    }
  }

  /** 기준 금액 저장 — 금액이 비었거나 0 이하면 기준 삭제 */
  async function saveTarget(stockId, accountId, amount, info = null) {
    const key = targetKey(stockId, accountId)
    const n = Number(String(amount ?? '').replace(/,/g, ''))
    if (!(n > 0)) {
      let q = supabase.from('rebalance_targets').delete().eq('portfolio_id', portfolioId.value).eq('stock_id', stockId)
      q = accountId == null ? q.is('account_id', null) : q.eq('account_id', accountId)
      const { error: e } = await q
      if (e) throw new Error(friendly(e, '삭제하지 못했어요.'))
      const next = { ...targets.value }; delete next[key]; targets.value = next
      const m = { ...meta.value }; delete m[key]; meta.value = m
      return null
    }
    const row = { portfolio_id: portfolioId.value, stock_id: stockId, account_id: accountId ?? null, target_amount: Math.round(n * 100) / 100 }
    const { error: e } = await supabase.from('rebalance_targets').upsert(row, { onConflict: 'portfolio_id,stock_id,account_id' })
    if (e) throw new Error(friendly(e, '저장하지 못했어요.'))
    targets.value = { ...targets.value, [key]: row.target_amount }
    if (info) meta.value = { ...meta.value, [key]: { stockId, accountId: accountId ?? null, ...info } }
    return row.target_amount
  }

  return { targets, meta, loading, loaded, error, load, saveTarget }
}
