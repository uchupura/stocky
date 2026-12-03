<script setup>
import { ref, computed, toRef, watch } from 'vue'
import BaseSheet from './BaseSheet.vue'
import { useRebalance, targetKey } from '../composables/useRebalance'
import { rebalanceRow, REASON } from '../lib/rebalance'
import { rebalanceOrder } from '../lib/api'
import { fmt, usdText, qtyText, timeText } from '../utils/format'

// 리밸런싱 탭: 종목을 검색해 등록(계좌별 기준 평가 금액) → 수익률 + 이고 기준을 넘으면 넘는 만큼 매도 수량 계산
//   메리츠 연결 계좌는 [주문] → 서버가 다시 계산해 확인 창 → [확정] 을 눌러야 전송 (해외 = LOC 매도, 국내 = 장중 지정가 매도 @ 현재가) · 나머지는 계산만
const props = defineProps({
  portfolioId: { type: Number, default: null },
  holdings: { type: Array, default: () => [] },  // holding_values (계좌별 한 줄)
  accounts: { type: Array, default: () => [] },
  priceAt: { type: String, default: null },     // 현재가·환율 갱신 시각
  refreshing: { type: Boolean, default: false },
})
const emit = defineEmits(['toast', 'refresh'])

const { targets, meta, loading, loaded, error, load, saveTarget } = useRebalance(toRef(props, 'portfolioId'))
watch(() => props.portfolioId, (id) => id && load(), { immediate: true })

// 메리츠 연결 계좌 · 실제 주문 모드 (서버에 물어봄 — 실패해도 계산은 보여줌)
const info = ref({ meritzAccountId: null, orderEnabled: false })
rebalanceOrder({ action: 'info' }).then((r) => { info.value = r }).catch(() => {})

const accountName = computed(() => Object.fromEntries(props.accounts.map((a) => [a.id, a.name])))
const acctLabel = (id) => (id == null ? (props.accounts.length ? '계좌 미지정' : '') : accountName.value[id] || '')
const money = (currency, v) => (currency === 'USD' ? usdText(v) : `${fmt(v)}원`)
const holdingByKey = computed(() => Object.fromEntries(props.holdings.map((h) => [targetKey(h.stock_id, h.account_id), h])))

// 등록한 종목만 — 매도 대상 먼저
const ORDER = { sell: 0, small: 1, under: 1, loss: 1, 'no-price': 1, 'not-held': 2 }
const rows = computed(() =>
  Object.keys(targets.value)
    .map((key) => {
      const h = holdingByKey.value[key]
      const m = meta.value[key] || {}
      if (!h) return { key, h: null, stockId: m.stockId, accountId: m.accountId ?? null, name: m.name || '종목', symbol: m.symbol || '', currency: m.currency || 'KRW', account: acctLabel(m.accountId ?? null), r: { status: 'not-held', target: targets.value[key] } }
      return { key, h, stockId: h.stock_id, accountId: h.account_id ?? null, name: h.name, symbol: h.symbol, currency: h.currency, account: acctLabel(h.account_id ?? null), r: rebalanceRow(h, targets.value[key]) }
    })
    .sort((a, b) => ORDER[a.r.status] - ORDER[b.r.status] || a.name.localeCompare(b.name)),
)
const sells = computed(() => rows.value.filter((x) => x.r.status === 'sell'))
const totalOf = (cur, f) => sells.value.filter((x) => x.currency === cur).reduce((t, x) => t + f(x.r), 0)
const totals = computed(() => ['USD', 'KRW'].map((cur) => ({ cur, proceeds: totalOf(cur, (r) => r.proceeds), realized: totalOf(cur, (r) => r.realized), n: sells.value.filter((x) => x.currency === cur).length })).filter((t) => t.n))
// 메리츠 연결 계좌에 보유 중인 종목 → 매도 대상이 아니어도 [주문] (서버가 증권사 값으로 다시 계산해 확인 창에서 판단)
const isMeritz = (x) => !!x.h && ['USD', 'KRW'].includes(x.currency) && info.value.meritzAccountId != null && x.accountId === info.value.meritzAccountId

// ===== 기준 금액 수정 (칸을 벗어나거나 Enter → 저장) =====
const drafts = ref({})
const savingKey = ref('')
const fmt2 = (n) => Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 })
const draftOf = (key) => drafts.value[key] ?? (targets.value[key] != null ? fmt2(targets.value[key]) : '')
function onInput(key, e) { drafts.value = { ...drafts.value, [key]: e.target.value } }
function clearDraft(key) { const d = { ...drafts.value }; delete d[key]; drafts.value = d }
async function commit(x) {
  const raw = drafts.value[x.key]
  if (raw === undefined) return
  const n = Number(String(raw).replace(/,/g, '').trim())
  if (!(n > 0)) { emit('toast', '기준 금액은 0보다 큰 숫자로 넣어 주세요 (지우려면 [삭제])'); clearDraft(x.key); return }
  if (n === targets.value[x.key]) { clearDraft(x.key); return }
  savingKey.value = x.key
  try {
    const saved = await saveTarget(x.stockId, x.accountId, raw)
    clearDraft(x.key)
    emit('toast', `${x.name} 기준 금액을 ${money(x.currency, saved)}으로 바꿨어요`)
  } catch (e) { emit('toast', e.message) } finally { savingKey.value = '' }
}
async function remove(x) {
  if (!confirm(`${x.name}${x.account ? ` (${x.account})` : ''} 을 리밸런싱 목록에서 뺄까요?`)) return
  savingKey.value = x.key
  try {
    await saveTarget(x.stockId, x.accountId, '')
    clearDraft(x.key)
    emit('toast', `${x.name} 을 목록에서 뺐어요`)
  } catch (e) { emit('toast', e.message) } finally { savingKey.value = '' }
}

// ===== 종목 추가: 보유 종목 검색 → 고르고 기준 금액 → 등록 =====
const addOpen = ref(false)
const query = ref('')
const picked = ref(null)
const addAmount = ref('')
const adding = ref(false)
const addError = ref('')
const candidates = computed(() => {
  const q = query.value.trim().toLowerCase()
  return props.holdings
    .filter((h) => !(targetKey(h.stock_id, h.account_id) in targets.value))
    .filter((h) => !q || h.name.toLowerCase().includes(q) || h.symbol.toLowerCase().includes(q))
    .slice(0, 30)
})
function openAdd() { query.value = ''; picked.value = null; addAmount.value = ''; addError.value = ''; addOpen.value = true }
function pick(h) { picked.value = h; addAmount.value = ''; addError.value = '' }
async function addTarget() {
  const h = picked.value
  if (!h) return
  if (!(Number(String(addAmount.value).replace(/,/g, '')) > 0)) { addError.value = '기준 금액을 0보다 큰 숫자로 넣어 주세요.'; return }
  adding.value = true
  addError.value = ''
  try {
    const saved = await saveTarget(h.stock_id, h.account_id ?? null, addAmount.value, { symbol: h.symbol, name: h.name, currency: h.currency })
    addOpen.value = false
    emit('toast', `${h.name} 을 기준 ${money(h.currency, saved)}으로 등록했어요`)
  } catch (e) { addError.value = e.message } finally { adding.value = false }
}

// ===== [주문] — 서버가 증권사 잔고·현재가로 다시 계산한 값을 확인 창에 보여주고, 같을 때만 전송 =====
const orderOpen = ref(false)
const orderRow = ref(null)
const op = ref(null)        // 서버 계산 (prepare)
const orderBusy = ref(false)
const orderError = ref('')
const orderResult = ref(null)
async function openOrder(x) {
  orderRow.value = x; op.value = null; orderError.value = ''; orderResult.value = null; orderOpen.value = true
  orderBusy.value = true
  try {
    op.value = await rebalanceOrder({ action: 'prepare', stockId: x.stockId, refPrice: x.r.price })
  } catch (e) { orderError.value = e.message } finally { orderBusy.value = false }
}
// 국내는 실제 주문 모드에서 장 시간(평일 09:00~15:30) 밖이면 막음 (시험 모드는 계산 확인용으로 허용)
const marketClosed = computed(() => !!op.value?.orderEnabled && op.value?.marketOpen === false)
const orderBlocked = computed(() => !op.value || op.value.status !== 'sell' || !(op.value.sellQty > 0) || op.value.openSells?.length > 0 || marketClosed.value || !!orderResult.value)
const typeText = (o) => (o?.currency === 'KRW' ? '지정가 매도' : 'LOC 매도')
async function sendOrder() {
  if (orderBlocked.value || orderBusy.value) return
  orderBusy.value = true
  orderError.value = ''
  try {
    const r = await rebalanceOrder({ action: 'submit', stockId: op.value.stockId, qty: op.value.sellQty, price: op.value.price })
    orderResult.value = r
    if (r.dryRun) emit('toast', '시험 모드라 주문은 나가지 않았어요')
    else if (r.ok) emit('toast', `${op.value.name} ${typeText(op.value)} ${op.value.sellQty}주 주문을 넣었어요 (#${r.no})`)
    else orderError.value = `증권사가 주문을 받지 않았어요: ${r.message || '이유 없음'}`
  } catch (e) {
    orderError.value = e.message
    if (e.data?.preview) op.value = e.data.preview // 새 값으로 다시 확인
  } finally { orderBusy.value = false }
}
</script>

<template>
  <div class="refresh-bar">
    <p class="refresh-info" aria-live="polite">
      <template v-if="refreshing">현재가·환율 갱신 중…</template>
      <template v-else>현재가 {{ priceAt ? `${timeText(priceAt)} 기준` : '저장된 값 기준' }} · 메리츠 계좌만 [주문]</template>
    </p>
    <button type="button" class="refresh-btn" :class="{ spinning: refreshing }" :disabled="refreshing" @click="emit('refresh')">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.64-6.36" /><path d="M21 3v6h-6" /></svg>
      새로고침
    </button>
  </div>

  <section v-if="error" class="card state" role="alert">
    <strong>리밸런싱 기준을 불러오지 못했어요</strong>
    {{ error }}
    <div><button class="retry" @click="load()">다시 시도</button></div>
  </section>
  <section v-else-if="loading && !loaded" class="card" aria-busy="true"><span class="skeleton" style="width: 40%; height: 20px" /><span class="skeleton" style="height: 120px" /></section>

  <template v-else>
    <!-- 요약: 매도 제안 -->
    <section class="card rb-summary">
      <p class="label">매도 제안</p>
      <p class="rb-big">{{ sells.length ? `${sells.length}종목` : '없음' }}</p>
      <p v-for="t in totals" :key="t.cur" class="rb-total">
        {{ t.cur === 'USD' ? '미국' : '국내' }} 매도 금액 <b>{{ money(t.cur, t.proceeds) }}</b> · 예상 실현 수익 <b class="up">+{{ money(t.cur, t.realized) }}</b>
      </p>
      <p class="rb-rule">수익률이 + 이고 평가 금액이 기준 금액을 넘는 종목만, 넘는 만큼 정수 주로 계산해요. 참고 가격(현재가) 이상에 팔면 판 뒤에도 기준 금액 이상이 남아요.</p>
    </section>

    <section class="card list-card">
      <div class="list-head">
        <div class="list-title"><h2>리밸런싱 종목<span>{{ rows.length }}</span></h2></div>
        <div class="list-actions"><button type="button" class="chip-btn primary" @click="openAdd">+ 종목 추가</button></div>
      </div>
      <p v-if="!rows.length" class="rb-empty">[+ 종목 추가]로 보유 종목을 검색해 기준 금액을 등록해 주세요.</p>
      <ul class="rb-list">
        <li v-for="x in rows" :key="x.key" class="rb-item" :class="{ sell: x.r.status === 'sell' }">
          <div class="rb-head">
            <div class="rb-name">
              <strong>{{ x.name }}</strong>
              <span>{{ x.symbol }}<template v-if="x.account"> · {{ x.account }}</template><template v-if="x.h"> · {{ qtyText(x.r.qty) }}</template></span>
            </div>
            <div v-if="x.h" class="rb-value">
              <strong>{{ money(x.currency, x.r.value) }}</strong>
              <span :class="x.r.rate > 0 ? 'up' : x.r.rate < 0 ? 'down' : ''">{{ x.r.rate > 0 ? '+' : '' }}{{ x.r.rate.toFixed(2) }}%</span>
            </div>
          </div>
          <div class="rb-target">
            <span>기준 금액</span>
            <div class="field-input">
              <input
                :value="draftOf(x.key)" inputmode="decimal" :disabled="savingKey === x.key" :aria-label="`${x.name} 기준 금액`"
                @input="onInput(x.key, $event)" @blur="commit(x)" @keydown.enter="$event.target.blur()"
              >
              <span class="suffix">{{ x.currency === 'USD' ? '$' : '원' }}</span>
            </div>
            <button type="button" class="chip-btn rb-del" :disabled="savingKey === x.key" @click="remove(x)">삭제</button>
          </div>
          <div v-if="x.r.status === 'sell'" class="rb-result">
            <div class="rb-order-row">
              <p class="rb-order">매도 <b>{{ x.r.sellQty.toLocaleString('ko-KR') }}주</b> · 참고 가격 <b>{{ money(x.currency, x.r.price) }}</b> 이상</p>
              <button v-if="isMeritz(x)" type="button" class="chip-btn rb-order-btn" @click="openOrder(x)">주문</button>
            </div>
            <dl class="rb-facts">
              <div><dt>넘는 금액</dt><dd>{{ money(x.currency, x.r.excess) }}</dd></div>
              <div><dt>매도 금액</dt><dd>{{ money(x.currency, x.r.proceeds) }}</dd></div>
              <div><dt>판 뒤 평가</dt><dd>{{ money(x.currency, x.r.after) }}</dd></div>
              <div><dt>예상 실현 수익</dt><dd class="up">+{{ money(x.currency, x.r.realized) }}</dd></div>
            </dl>
            <p v-if="!isMeritz(x)" class="rb-skip">메리츠 연결 계좌가 아니라 계산만 해요 — 증권사 앱에서 직접 주문해 주세요.</p>
          </div>
          <p v-else-if="x.r.status === 'not-held'" class="rb-skip">지금 보유 없음 · 다시 사면 이 기준으로 계산해요</p>
          <div v-else class="rb-order-row rb-none-row">
            <p class="rb-skip">매도 없음 · {{ REASON[x.r.status] }}<template v-if="x.r.status === 'under'"> (기준까지 {{ money(x.currency, x.r.target - x.r.value) }})</template></p>
            <button v-if="isMeritz(x)" type="button" class="chip-btn" @click="openOrder(x)">주문</button>
          </div>
        </li>
      </ul>
    </section>
  </template>

  <!-- 종목 추가 -->
  <BaseSheet :open="addOpen" title="리밸런싱 종목 추가" @close="addOpen = false">
    <div class="sheet-body">
      <template v-if="!picked">
        <label class="field"><span class="field-label">보유 종목 검색</span>
          <div class="field-input"><input v-model="query" autocomplete="off" placeholder="이름 또는 코드 (예: SOXL, 삼성)"></div></label>
        <ul class="rb-pick">
          <li v-for="h in candidates" :key="h.holding_id">
            <button type="button" @click="pick(h)">
              <span class="rb-pick-name"><strong>{{ h.name }}</strong><span>{{ h.symbol }}<template v-if="acctLabel(h.account_id ?? null)"> · {{ acctLabel(h.account_id ?? null) }}</template></span></span>
              <span class="rb-pick-value">{{ money(h.currency, Number(h.quantity) * Number(h.current_price)) }}</span>
            </button>
          </li>
          <li v-if="!candidates.length" class="rb-pick-empty">{{ holdings.length ? '찾는 보유 종목이 없어요 (이미 등록한 종목은 빠져요)' : '보유 종목이 없어요' }}</li>
        </ul>
      </template>
      <template v-else>
        <p class="sheet-note"><b>{{ picked.name }}</b> {{ picked.symbol }}<template v-if="acctLabel(picked.account_id ?? null)"> · {{ acctLabel(picked.account_id ?? null) }}</template><br>지금 평가 금액 {{ money(picked.currency, Number(picked.quantity) * Number(picked.current_price)) }}</p>
        <label class="field"><span class="field-label">기준 평가 금액</span>
          <div class="field-input"><input v-model="addAmount" inputmode="decimal" :placeholder="picked.currency === 'USD' ? '예: 25,000' : '예: 10,000,000'" @keydown.enter.prevent="addTarget"><span class="suffix">{{ picked.currency === 'USD' ? '$' : '원' }}</span></div></label>
        <p v-if="addError" class="form-error" role="alert">{{ addError }}</p>
        <div class="btn-row">
          <button type="button" class="secondary-btn" @click="picked = null">다른 종목</button>
          <button type="button" class="primary-btn" :disabled="adding" style="margin-top:0" @click="addTarget">{{ adding ? '등록 중…' : '등록' }}</button>
        </div>
      </template>
    </div>
  </BaseSheet>

  <!-- 주문 확인 -->
  <BaseSheet :open="orderOpen" title="리밸런싱 매도 주문" @close="orderOpen = false">
    <div class="sheet-body">
      <p v-if="orderBusy && !op" class="sheet-note">증권사 잔고·현재가로 다시 계산하는 중…</p>
      <template v-if="op">
        <p class="sheet-note">
          <b>{{ op.name }}</b> {{ op.symbol }} · 메리츠 · {{ op.currency === 'KRW' ? '지정가 매도 (KRX · 이 가격 이상에만 체결, 남은 수량은 장 마감까지 걸려 있음)' : 'LOC 매도 (종가가 주문 가격 이상일 때만 체결)' }}<br>
          아직 주문 전이에요 — 아래 값을 확인하고 <b>[확정]</b> 을 눌러야 {{ op.orderEnabled ? '실제로 주문이 나가요. 보낸 뒤에는 증권사 앱에서만 취소할 수 있어요.' : '시험해 봐요 (시험 모드라 주문은 나가지 않아요).' }}
        </p>
        <dl v-if="op.status === 'sell' && op.sellQty > 0" class="rb-facts rb-confirm">
          <div><dt>매도 수량</dt><dd class="up">{{ op.sellQty }}주</dd></div>
          <div><dt>{{ op.currency === 'KRW' ? '지정가' : 'LOC 가격' }}</dt><dd>{{ money(op.currency, op.price) }}</dd></div>
          <div><dt>매도 금액</dt><dd>{{ money(op.currency, op.proceeds) }}</dd></div>
          <div><dt>판 뒤 평가</dt><dd>{{ money(op.currency, op.after) }} <span class="rb-sub">≥ 기준 {{ money(op.currency, op.target) }}</span></dd></div>
          <div><dt>증권사 보유</dt><dd>{{ qtyText(op.qty) }}</dd></div>
          <div><dt>평단</dt><dd>{{ money(op.currency, op.avg) }}</dd></div>
          <div><dt>현재가</dt><dd>{{ money(op.currency, op.livePrice) }}</dd></div>
          <div><dt>예상 실현 수익</dt><dd class="up">+{{ money(op.currency, op.realized) }}</dd></div>
        </dl>
        <p v-else class="form-error" role="alert">증권사 값으로 다시 계산하니 지금은 매도 대상이 아니에요 · {{ REASON[op.status] || op.status }}</p>
        <p v-if="op.openSells?.length" class="form-error" role="alert">이미 걸린 {{ op.symbol }} 매도 주문이 있어 보내지 않아요: {{ op.openSells.map((o) => `#${o.no} ${o.open}주 @ ${money(op.currency, o.price)}`).join(' · ') }}</p>
        <p v-if="marketClosed" class="form-error" role="alert">국내 주식은 장 시간(평일 09:00~15:30)에만 주문할 수 있어요.</p>
      </template>
      <p v-if="orderError" class="form-error" role="alert">{{ orderError }}</p>
      <p v-if="orderResult" class="sheet-note rb-done" role="status">
        <template v-if="orderResult.dryRun">시험 모드 — 보냈다면: {{ typeText(op) }} {{ orderResult.order.qty }}주 @ {{ money(op.currency, orderResult.order.price) }}</template>
        <template v-else-if="orderResult.ok">주문 접수 #{{ orderResult.no }} — {{ typeText(op) }} {{ orderResult.order.qty }}주 @ {{ money(op.currency, orderResult.order.price) }} · 체결은 증권사 앱에서 확인해 주세요</template>
      </p>
      <div class="btn-row">
        <button type="button" class="secondary-btn" @click="orderOpen = false">{{ orderResult ? '닫기' : '취소' }}</button>
        <button v-if="!orderResult" type="button" :class="op?.orderEnabled ? 'danger-btn' : 'primary-btn'" :disabled="orderBlocked || orderBusy" style="margin-top:0" @click="sendOrder">
          {{ orderBusy ? '처리 중…' : op?.orderEnabled ? '확정 — 실제 주문' : '확정 (시험)' }}
        </button>
      </div>
    </div>
  </BaseSheet>
</template>
