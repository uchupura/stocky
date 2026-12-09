# Stocky

주식 포트폴리오를 한눈에 보여주는 웹 페이지입니다.
보유 종목의 평가금액과 수익을 카드/표 형태로 보여주고, 드래그 앤 드롭으로 순서를 바꾸면 DB에 저장됩니다.

- 프론트엔드: Vue 3 + Vite
- 백엔드/DB: Supabase (Postgres)
- 서버 API: Vercel Functions (`api/`) — 한국투자증권 KIS Open API 로 실시간 현재가 조회, 네이버 로그인
- 로그인: 네이버 로그인 → 허용한 계정(`ALLOWED_EMAILS`)만 본인 포트폴리오 보기

> 🔒 `007_auth_owner.sql` 적용 후에는 로그인한 **본인**만 포트폴리오를 읽고 쓸 수 있습니다.
> 적용 전(001~006)에는 **누구나 읽기·쓰기 가능**하니 실제 자산 정보를 넣기 전에 반드시 적용하세요.

## 폴더 구조

```
stocky/
├── index.html                    # 앱 진입 HTML (메타 태그, 폰트)
├── public/
│   └── favicon.svg               # 브라우저 탭 아이콘
├── src/
│   ├── main.js                   # Vue 앱 시작
│   ├── App.vue                   # 페이지 전체 (로딩/에러/정상 화면, 토스트)
│   ├── assets/main.css           # 전체 스타일 (반응형, 다크 모드)
│   ├── components/
│   │   ├── AppHeader.vue         # 상단 바 (로고, 메뉴, 검색, 이름·로그아웃)
│   │   ├── HomeTab.vue           # 홈 탭 (총 자산 · 누적 원금 · 원금 대비 수익률 · 계좌 현황 · 배당 그래프)
│   │   ├── CumReturnChart.vue    # 계좌 현황 그래프 (계좌 총액 · 누적 입금액 선, 월별, SVG)
│   │   ├── AutoTradeTab.vue      # 자동매매 탭 — LOC 분할매수 수동 운영 (설정 · 오늘 주문 · 주문 넣기 · 결과 · 날짜별 내역)
│   │   ├── ProfitHistory.vue     # 익절 히스토리 (끝난 사이클 · 누적 실현 수익 · 사이클별 날짜별 내역)
│   │   ├── DividendChart.vue     # 배당 그래프 (월별·연도별·누적, 계좌·종목 필터, SVG)
│   │   ├── ReturnsTab.vue        # 수익률 탭 (누적 수익률 · 월별 표 8칸 · 월말 총 자산 입력)
│   │   ├── ReturnsChart.vue      # 수익률 그래프 (월별 ± 막대 · 누적 선, SVG)
│   │   ├── SnapshotSheet.vue     # 월말 총 자산 입력·수정 창 (지금 총 자산으로 기록 버튼)
│   │   ├── LoginScreen.vue       # 로그인 화면 (네이버 로그인 버튼)
│   │   ├── PortfolioSummary.vue  # 총 자산·주식 수익률·원금·국내/해외·예수금·비중
│   │   ├── HoldingList.vue       # 보유 주식 목록 + 드래그 앤 드롭
│   │   ├── HoldingItem.vue       # 종목 한 줄 — 평가 보기 / 시세 보기 (USD 배지, 편집 모드)
│   │   ├── Sparkline.vue         # 하루 주가 그래프 (SVG, 전일 종가 점선, 오르면 빨강·내리면 파랑)
│   │   ├── AddHoldingSheet.vue   # 주식 추가 창 (종목 검색 / 새 종목 등록 / 매수 환율)
│   │   ├── EditHoldingSheet.vue  # 보유 정보 수정 창 (수량 · 평균 단가 · 매수 환율)
│   │   ├── CashSheet.vue         # 예수금 수정 창 (계좌별 원화 · 달러)
│   │   ├── AccountPicker.vue     # 계좌 선택 칸 (+ 새 계좌) — 주식 추가·수정, 예수금, 월말 입력 공용
│   │   ├── AccountBar.vue        # 내 투자 계좌 필터(계좌별 금액) · 계좌 미지정 안내 · 일괄 지정
│   │   ├── DepositsTab.vue       # 입출금 탭 (누적 원금 · 계좌별 원금 · 월별 내역)
│   │   ├── DepositSheet.vue      # 입출금 추가·수정 창 (입금/출금 · 금액 · 계좌 · 일자 · 메모)
│   │   ├── AccountsSheet.vue     # 계좌 관리 창 (이름 변경 · 삭제)
│   │   ├── DividendsTab.vue      # 배당 탭 (누적·연도별 배당, 월별 내역)
│   │   ├── DividendSheet.vue     # 배당 추가·수정 창 (종목 · 금액 · 지급일 환율 · 계좌 · 메모)
│   │   └── BaseSheet.vue         # 공통 창 (모바일 하단 시트 / 데스크톱 가운데)
│   ├── composables/
│   │   ├── useAuth.js            # 로그인 상태 · 로그아웃
│   │   ├── useCharts.js          # 하루 그래프 불러오기 (4종목씩)
│   │   ├── useDeposits.js        # 입출금 · 계좌 조회·저장, 누적 원금 계산
│   │   ├── useDividends.js       # 배당 조회·저장, 누적·연도별 합계
│   │   ├── useSnapshots.js       # 총 자산 기록 조회·저장·삭제 (012)
│   │   ├── useLocCycles.js       # LOC 사이클 설정 저장 · 날짜별 내역 읽기 (014)
│   │   └── usePortfolio.js       # Supabase 조회 · 추가 · 삭제 · 순서 저장
│   ├── lib/
│   │   ├── supabase.js           # Supabase 클라이언트 (.env 값 사용)
│   │   └── api.js                # 우리 서버(/api) 호출 — 현재가 조회
│   └── utils/
│       ├── format.js             # 금액·수익률 표시 형식
│       └── returns.js            # 월 수익률(Modified Dietz) · 누적 입금액 대비 수익률 계산
├── api/
│   ├── auth/naver/login.js       # GET  /api/auth/naver/login    — 네이버 로그인 시작
│   ├── auth/naver/callback.js    # GET  /api/auth/naver/callback — 네이버 로그인 완료 → 세션 발급
│   ├── cron/loc.js               # GET  /api/cron/loc — cron-job.org(한국 월~금 18:00), LOC 자동 주문 (CRON_SECRET 검사)
│   ├── cron/rebalance.js         # GET  /api/cron/rebalance?market=KR|US — cron-job.org (평일 09:00~15:30 KST 30분마다 국내) · GitHub Actions(.github/workflows/rebalance.yml, 손으로 실행만), 리밸런싱 자동 매도 (CRON_SECRET 검사)
│   ├── cron/snapshot.js          # GET  /api/cron/snapshot — 월말 총 자산 기록 (CRON_SECRET 검사) · Cron 일정은 삭제, 직접 호출용으로만 남김
│   ├── loc/preview.js            # POST /api/loc/preview — 오늘 LOC 주문 계산 · 날짜별 내역 저장 · 사이클 종료 판정 (주문 없음)
│   ├── loc/submit.js             # POST /api/loc/submit  — 오늘 LOC 주문 전송 (LOC_ORDER_ENABLED=1 일 때만, 아니면 시험 모드)
│   ├── chart.js                  # GET  /api/chart   — 가장 최근 거래일 하루 주가 그래프
│   ├── fx.js                     # GET  /api/fx      — 날짜별 원/달러 환율 (주말·휴일은 직전 영업일)
│   ├── quote.js                  # GET  /api/quote   — 종목 현재가 (+ 해외는 환율)
│   └── refresh.js                # POST /api/refresh — 보유 종목 현재가·환율 일괄 갱신
├── server/
│   ├── auth.js                   # 허용 목록·토큰 검사, Supabase 세션 발급 (서버 전용)
│   ├── chart.js                  # 하루 그래프 10분 간격 (국내 일별분봉 120개씩 ~4회→10분, 해외 10분봉 1회 · 캐시 5분/장 마감 60분)
│   ├── fx.js                     # 날짜별 원/달러 환율 (KIS FX@KRW 종가, fx_daily 저장)
│   ├── kis.js                    # KIS 토큰·시세 조회 (서버 전용, 조회 API 만 사용)
│   ├── meritz.js                 # 메리츠증권 Open API — 잔고·시세·일봉·체결·주문 내역 조회, LOC 주문 (서버 전용)
│   ├── brokerSync.js             # 메리츠 계좌 → stocky 연결 계좌 맞추기 (보유 종목·평균 단가·예수금)
│   ├── notify.js                 # 알림 저장 — [새로고침] 결과, 지난 미국 거래일 LOC 매수 결과 (날짜마다 1개)
│   ├── loc/engine.js             # LOC 분할매수 계산 엔진 (계단식 LOC · 하루 주문 계획 · 합친 방식 planLoopDay) + engine.test.js
│   ├── loc/lots.js               # 합친 방식 — 체결 내역 → 묶음 · 판 금액 · 실현 수익 · 인출 (순수 계산)
│   ├── loc/manual.js             # 오늘 주문 계산 (증권사 값으로 쓴 금액·남은 예산·신저가) · 안전장치 · 전송
│   ├── loc/cycles.js             # 사이클 DB — 본인 확인, 날짜별 내역 저장, 종료 기록
│   ├── loc/auto.js               # LOC 자동 주문 — [계산] → [주문 넣기] 와 같은 순서·안전장치, 결과 알림
│   ├── cron.js                   # Cron 호출 확인 (CRON_SECRET)
│   ├── refresh.js                # 현재가·환율 갱신 → stocks·exchange_rates 저장 (1분 제한)
│   └── snapshot.js               # 월말 총 자산 기록 → asset_snapshots (새로고침 때 지난달 말일 기록이 없으면 저장, 직접 입력은 보존)
├── scripts/
│   └── sync-stock-master.mjs     # 전체 상장 종목 목록 → stock_master 동기화
├── supabase/
│   ├── schema.sql                # 테이블·뷰·함수·RLS 정책
│   ├── seed.sql                  # 예시 데이터
│   └── migrations/               # 기존 DB 에 추가로 적용할 변경 SQL
├── .env.example                  # 환경변수 목록 (값 없음)
├── vite.config.js                # 로컬 개발 시 /api 를 api/ 함수로 연결
├── vercel.json                   # Vercel 배포 설정 (빌드, 보안 헤더, 함수 실행 시간)
└── package.json
```

## DB 준비 (최초 1회)

Supabase 대시보드 → **SQL Editor** 에서 순서대로 실행합니다.

1. `supabase/schema.sql`
2. `supabase/seed.sql` (예시 데이터)

이미 위 SQL 을 실행한 DB 라면 `supabase/migrations/` 의 파일을 번호 순서대로 추가 실행합니다.

| 파일 | 내용 |
|---|---|
| `002_holdings_delete.sql` | 보유 종목 삭제 허용 (주식 삭제 기능용) — 이미 `schema.sql` 에 포함 |
| `003_stock_master.sql` | 전체 종목 목록 `stock_master`, KIS 토큰 보관 `kis_tokens`(서버 전용), `stocks.exchange` |
| `004_search_stock_master.sql` | 종목 검색 함수 (한글·영문명·코드, 정확도순) |
| `005_search_ticker.sql` | 티커 검색 개선 — `BRK.B`·`BRK-B`·`BRKB` 모두 검색, 티커 일치 우선 정렬 (004 함수 교체) |
| `006_fx_and_refresh.sql` | 매수 환율 `holdings.avg_fx_rate`, 환차익·달러 기준 수익 계산 |
| `007_auth_owner.sql` | 🔒 로그인한 본인만 — `portfolios.owner_id`, anon 접근 차단, 본인 포트폴리오만 읽기·쓰기 |
| `008_cash_balances.sql` | 원화·달러 예수금 `cash_balances`(본인만), 요약에 예수금·총 자산 |
| `009_quote_view.sql` | 시세 보기 — `stocks.prev_close`(전일 종가), 하루 그래프 캐시 `intraday_cache`(서버 전용) |
| `010_deposits.sql` | 입출금 — 계좌 `accounts`, 입출금 내역 `deposits` (본인만, 내역 있는 계좌 삭제 불가) |
| `015_dividend_cash.sql` | 배당 → 예수금 자동 반영 여부 `dividends.cash_applied` (수정·삭제 시 되돌림 기준) |
| `016_notifications.sql` | 알림 `notifications` — 서버만 만들고, 본인은 읽기·읽음 표시(`read_at`)만. 같은 알림 중복 방지(`dedup_key`) |
| `017_notification_kinds.sql` | 알림 종류에 `loc_order`(LOC 자동 주문 결과 · 사이클 종료) 추가 |
| `018_loc_strategy.sql` | LOC 사이클 방식 `strategy`(b · loop) · 묶음 매도 기준 `lot_sell_pct`(기본 5) · 인출 비율 `withdraw_pct`(기본 50) — 기존 사이클은 b |
| `019_loc_daily_pnl.sql` | 날짜별 내역에 합친 방식 매도 수익 저장 — 내 방식(묶음 매수가 대비) · 증권사 앱 기준(평단 대비) · 인출 · 판 묶음 · 묶음이 팔린 날 |
| `020_loc_low_only.sql` | LOC 사이클 "평단 매수 멈춤" `low_only` — 켜면 ① 평단 매수 없이 ② 신저가 매수만 (기본 꺼짐) |
| `021_loc_sell_lots.sql` | LOC 사이클 "하루 매도 묶음 수" `sell_lots`(1~3, 기본 1) — 가장 싼 묶음 N개를 각자 매수가 +기준%에 따로 매도 |
| `022_loc_buy_paused.sql` | LOC 사이클 "매수 중지" `buy_paused`(기본 false) — 켜면 매수 주문 없이 묶음 매도만 |
| `023_loc_sell_paused.sql` | LOC 사이클 "매도 멈춤" `sell_paused`(기본 false) — 켜면 매도 주문 없이 매수만 (022 와 같이 켜면 주문 없음) |
| `024_rebalance_targets.sql` | 리밸런싱 기준 금액 `rebalance_targets`(종목·계좌별, 종목 통화) — 본인 RLS, 보유를 다 팔아도 기준은 남음 |
| `025_rebalance_notifications.sql` | 알림 종류 `rebalance` 추가 (리밸런싱 자동 매도 결과) |
| `014_loc_cycles.sql` | 자동매매 — LOC 사이클 설정 `loc_cycles`(진행 중은 포트폴리오당 1개, 종료 시 실현 수익) · 날짜별 내역 `loc_daily`(서버만 씀) |
| `013_holding_accounts.sql` | 계좌별 — 보유 주식·예수금·월말 기록에 `account_id`(비어 있으면 미지정/전체), 같은 종목을 계좌별로 따로 보유, `holding_values.account_id` (PostgreSQL 15 이상) |
| `012_asset_snapshots.sql` | 수익률 — 날짜별 총 자산 기록 `asset_snapshots` (auto = 새로고침 때 자동 기록, manual = 직접 입력) |
| `011_dividends.sql` | 배당 — `dividends`(받은 통화 금액·지급일 환율·원화 환산 자동), 날짜별 환율 `fx_daily`, 집계 뷰 `dividend_monthly`·`dividend_yearly` |

> 처음부터 새로 만드는 경우: `schema.sql` → `seed.sql` → `003` → `004` → `005` → `006` → `007` → `008` → `009` → `010` → `011` → `012` → `013` → `014` → `015` → `016` → `017` → `018` → `019` → `020` → `021` → `022` → `023` → `024` → `025` 순서 (`002` 는 건너뜀)

### 종목 목록 채우기 (최초 1회 + 가끔)

```bash
npm run sync:stocks          # 코스피·코스닥·나스닥·뉴욕·아멕스 약 1.7만 종목 저장 (몇 초)
npm run sync:stocks -- --dry # 저장하지 않고 미리보기만
```

한국투자증권이 공개하는 종목 마스터 파일을 사용합니다. 신규 상장·상장 폐지를 반영하려면 가끔 다시 실행하세요.

## 로컬 실행

Node.js 20.19 이상이 필요합니다.

```bash
# 1. 환경변수 파일 만들기 → 값 채우기 (아래 "환경변수" 표 참고)
cp .env.example .env

# 2. 라이브러리 설치
npm install

# 3. 개발 서버 실행 → http://localhost:5173
npm run dev
```

| 명령 | 설명 |
|---|---|
| `npm run dev` | 개발 서버 (코드 수정 시 화면 자동 갱신) |
| `npm run build` | 배포용 파일을 `dist/` 에 생성 |
| `npm run preview` | 빌드 결과를 로컬에서 미리 보기 (`/api` 는 동작 안 함) |
| `npm run sync:stocks` | 전체 상장 종목 목록 동기화 |
| `npm test` | 서버 계산 시험 (LOC 엔진, Node 내장 테스트) |

### 환경변수

| 이름 | 쓰는 곳 | 설명 |
|---|---|---|
| `VITE_SUPABASE_URL` | 브라우저·서버 | Supabase 프로젝트 URL |
| `VITE_SUPABASE_ANON_KEY` | 브라우저 | Supabase anon(public) 키 — 공개용 |
| `KIS_APP_KEY` | 서버 전용 | 한국투자증권 KIS Developers App Key |
| `KIS_APP_SECRET` | 서버 전용 | 한국투자증권 KIS Developers App Secret |
| `KIS_ENV` | 서버 전용 | `real`(실전) 또는 `mock`(모의투자) |
| `SUPABASE_SERVICE_ROLE_KEY` | 서버 전용 | Supabase service_role 키 — RLS 를 무시하는 관리자 키 |
| `NAVER_CLIENT_ID` | 서버 전용 | 네이버 개발자센터 애플리케이션 Client ID |
| `NAVER_CLIENT_SECRET` | 서버 전용 | 네이버 개발자센터 애플리케이션 Client Secret |
| `ALLOWED_EMAILS` | 서버 전용 | 로그인 허용할 네이버 **연락처 이메일** (쉼표로 여러 개) |
| `MERITZ_APP_KEY` · `MERITZ_APP_SECRET` | 서버 전용 | 메리츠증권 Open API 앱키 (자동매매 탭). 실계좌에 묶인 키 — 모의투자 없음 |
| `MERITZ_ACCOUNT_ID` | 서버 전용 | 메리츠 계좌와 맞출 stocky 계좌 번호(`accounts.id`). 있으면 내 투자 `새로고침` 때 그 계좌를 증권사 값으로 맞춤. 없으면 맞추지 않음 |
| `LOC_ORDER_ENABLED` | 서버 전용 | `1` 일 때만 자동매매 탭에서 실제 주문 전송. 없으면 시험 모드(보낼 주문 목록만) |
| `REBALANCE_AUTO_ENABLED` | 서버 전용 | `1` 이고 `LOC_ORDER_ENABLED=1` 일 때만 리밸런싱 자동 매도(`/api/cron/rebalance`)가 실제로 전송. 없으면 보낼 목록만 계산해 알림(시험 모드) |
| `LOC_AUTO_ENABLED` | 서버 전용 | `1` 이고 `LOC_ORDER_ENABLED=1` 일 때만 Cron 이 실제로 자동 주문. 없으면 Cron 은 보낼 주문 목록만 계산해 알림(시험 모드) — 자동 주문만 끄는 스위치 |
| `CRON_SECRET` | 서버 전용 | 예약 호출(cron-job.org · GitHub Actions) 확인용 비밀값 (16자 이상 무작위 문자열). 요청 헤더 `Authorization: Bearer <값>` 이 맞아야 실행 — 없으면 자동 주문이 항상 거부됨 |

- `.env` 는 `.gitignore` 에 등록되어 있어 Git 에 올라가지 않습니다.
- `VITE_` 로 시작하는 값만 브라우저로 전달됩니다. 서버 전용 키는 `api/`·`server/`·`scripts/` 에서만 읽습니다.
- 🔒 KIS **실전** 키는 주문 권한까지 있는 키입니다. 이 프로젝트는 시세 **조회** API 만 호출하지만, 키가 유출되지 않도록 주의하세요.
- KIS 접근토큰은 발급할 때마다 카카오 알림톡이 오며, 하루 동안 `kis_tokens` 테이블에 저장해 재사용합니다.

## 주요 기능

| 기능 | 설명 |
|---|---|
| 포트폴리오 요약 | **총 자산**(주식 + 원화 예수금 + 달러 예수금×현재 환율), **총 수익**(주식 수익금·수익률)·**일간 수익**(수량×(현재가−전일 종가)×오늘 환율 — 주가 변동만, 미국은 최근 미국장) 두 칸, 투자 원금, 국내·해외 평가금액, 예수금, 비중. 계좌를 고르면 그 계좌 기준 |
| 예수금 | 요약 카드의 `예수금 수정` → 원화(원)·달러($) 금액 입력. 달러는 현재 환율로 원화 환산 (환율 손익은 계산 안 함) |
| 보유 종목 목록 | 종목명, 보유 수량, 평가금액, 수익금/수익률 (데스크톱은 평균 단가·현재가 추가) |
| 탭 | **홈 / 내 투자 / 수익률 / 입출금 / 배당 / 자동매매** (모바일 상단 탭 — 넘치면 옆으로 넘김, 데스크톱 상단 메뉴). 홈이 첫 화면, 주소 `#invest` · `#returns` · `#deposits` · `#dividends` · `#auto` · `#auto-history` |
| 자동매매 | 미국 주식 **LOC 분할매수 사이클** — 사이클 설정(시작일·종목·총 투자금·분할 횟수→하루 투자금·매도 기준·제외 주문번호, DB 저장·자동 저장·접기). 탭을 열면 저장된 요약·날짜별 내역을 바로 표시. **[계산]**: 증권사(메리츠)에서 보유·평단·체결·일봉·오늘 주문을 불러와 남은 예산·신저가 계산 → 오늘 주문(매도 평단×(1+기준), ① 평단 50%, ② 신저가 50%, 계단식, 매수 상한 현재가×1.2, 예산 소진 시 매도만) · 종가별 예상 · 최근 거래일 주문 결과. **[주문 넣기]**: 서버가 다시 계산해 같을 때만 전송, 같은 날 중복·보유 수량 불일치 시 거부, `LOC_ORDER_ENABLED=1` 아니면 시험 모드. 전량 매도가 확인되면 사이클 종료 → [새 사이클 시작](총 투자금 직접 입력) · **자동 주문**: cron-job.org 가 한국 월~금 18:00 에 같은 순서로 계산·전송 (`LOC_ORDER_ENABLED=1` + `LOC_AUTO_ENABLED=1` 일 때만, 아니면 시험 모드 알림) · **방식 선택(018)**: B 방식(평단 +기준% 전량 매도 → 사이클 종료) / **합친 방식**(매수는 B 와 같음 · 매도는 들고 있는 묶음 중 가장 싼 묶음을 매수가 +5% 에 그 수량만큼 · 신저가 = 가장 싼 묶음 매수가 · 판 돈은 예산에 다시 넣음 · 보유가 전부 팔리면 수익 50% 인출 가능 알림 · 사이클 종료 없음). 묶음 목록(★ 다음 매도) · 매도 수익 · 수익률 · 묶음 매도 체결 알림 · 화면은 합친 방식만 · [새로고침]은 날짜별 내역만 증권사에서 다시 불러와 저장(019) — 매도한 날 수익(내 방식) 칸, 묶음을 산 날 ✓ 매도 표시, 요약에 누적 수익(원화 = 매도일 환율) · 다음 신저가 ★ · 평단 매수 멈춤 옵션(020) · 날짜 색: 빨강 = 지금 신저가 ★ / 파랑 = 그날 산 묶음이 팔린 날 ✓ · 하루 매도 묶음 수 1·2·3 (021) · [⏸ 매수 중지] / [▶ 매수 다시 시작] 버튼 — 중지 중엔 매도만 (022) · [⏸ 매도 멈춤] / [▶ 매도 다시 시작] 버튼 — 멈춤 중엔 매수만 (023) |
| 익절 히스토리 | 자동매매 탭의 [익절 히스토리 →] — 끝난 사이클의 누적 실현 수익·평균 수익률·기간, 사이클별 매수→매도·실현 수익, 눌러서 날짜별 내역 |
| 홈 | 맨 위 **총 자산**(주식 + 예수금), **누적 원금**(입금 − 출금), **누적 원금 대비 수익금·수익률**. 배당은 예수금으로 들어가므로 따로 더하지 않음 |
| 계좌 현황 그래프 | 홈 배당 그래프 위 — 월별 **계좌 총액**(빨강, 월말 총 자산 기록 · 이번 달은 지금 값, 기록 없는 달은 점선)과 **누적 입금액**(파랑) 선, 두 선 사이 = 누적 수익. 마우스/터치/키보드로 그 달 금액·누적 수익률 |
| 계좌별 보유 | 주식 추가·수정 창에서 **계좌** 지정(입출금 탭과 같은 계좌, `+ 새 계좌`), 같은 종목도 계좌별로 따로. 예수금도 계좌별. 내 투자 위쪽 **계좌 칩**(계좌별 총 자산 표시)으로 거르면 요약 카드가 그 계좌 기준. 기존 데이터는 "미지정" → `한 번에 지정`으로 일괄 지정(그 계좌에 이미 있는 종목은 그대로 둠) |
| 수익률 | 포트폴리오 **전체** 기준. 맨 위 **누적 수익률**(누적 수익 ÷ 누적 입금액)·계좌 총액·누적 입금액·누적 수익. 월별 표: 계좌 총액 / 월 입금액 / 월 수익 / 월 수익률 / 누적 입금액 / 누적 수익 / 누적 수익률 (모바일은 카드). 그래프: 월별 수익률 막대(+빨강 / −파랑)·누적 수익률 선 |
| 월말 총 자산 기록 | 다음 달 **첫 새로고침**(앱 열 때 · `새로고침` 버튼) 때 지난달 말일 기록이 없으면 그 시점 총 자산을 말일 값으로 **자동 저장** (Cron 없음, 한 달에 한 번, 직접 입력한 달은 그대로 · 늦게 열수록 실제 말일 값과 차이가 날 수 있음). 전체 + 계좌별(그 계좌 주식 + 예수금) 함께 저장 — 화면은 전체 기록만 사용(계좌별은 나중을 위해 보관). 지난 달들은 `+ 월말 자산 입력`으로 직접 입력, `지금 총 자산으로 기록`으로 오늘 값 저장. 이번 달은 지금 총 자산으로 "진행 중" 계산. 월 수익률은 월중 입출금을 날짜 비율로 반영(Modified Dietz) |
| 배당 그래프 | 홈 아래 — **월별**(연도 선택)·**연도별**(국내·해외 쌓은 막대)·**누적**(선). 계좌·종목 필터 동시 적용, 마우스/터치/키보드로 금액 표시, 화면 읽기용 표 |
| 배당 | 맨 위 **누적 배당**(세후·원화 환산)·올해·연도별. 종목(보유 종목 + 전체 검색)·금액(국내 원 / 미국 $)·지급일·계좌·메모. 미국 주식은 **지급일 원/달러 환율** 자동 적용(수정 가능), 원화 환산액은 지급일 가치로 고정. 홈 탭 그래프용 월별·연도별 집계 뷰 · **예수금 자동 반영**(기본 켜짐): 그 계좌 기존 예수금에 더함 — 한국 배당 = 원화, 미국 배당 = 달러. 수정하면 예전 금액을 빼고 다시 반영(계좌 변경 포함), 끄거나 삭제하면 뺌 |
| 리밸런싱 | **[+ 종목 추가]** 로 보유 종목을 검색해 계좌별 **기준 평가 금액**(미국 $ · 국내 원)을 등록 — 등록한 종목만 목록에 표시 (금액 수정 · [삭제]). 수익률 + 이고 평가 금액이 기준을 넘는 종목만 **매도 수량 = ⌊(평가 − 기준) ÷ 현재가⌋주** 계산 → 판 뒤에도 기준 이상. 넘는 금액·매도 금액·판 뒤 평가·예상 실현 수익, 매도 없는 종목은 이유 표시 (024). **[주문]**: 메리츠 연결 계좌(`MERITZ_ACCOUNT_ID`) 종목 — 누르면 서버가 증권사 잔고·현재가로 다시 계산해 확인 창에 보여 주고(주문 없음), **[확정]** 을 눌러야 확인 창과 같을 때만 전송 (`/api/rebalance/order`). 해외 = **LOC 매도 @ 현재가**, 국내 = **지정가 매도 @ 현재가**(KRX · 호가 단위 올림 · 평일 09:00~15:30 만 · 신용 잔고 제외). 같은 종목에 걸린 매도 주문이 있으면 거부, `LOC_ORDER_ENABLED=1` 아니면 시험 모드. 다른 계좌는 계산만 · **자동 매도**: cron-job.org 가 평일 장중 30분마다(09:00~15:30 KST, `Authorization: Bearer <CRON_SECRET>` 헤더) 국내 종목을 같은 경로로 계산·전송 (`LOC_ORDER_ENABLED=1` + `REBALANCE_AUTO_ENABLED=1` 일 때만, 아니면 시험 모드 알림 · 미국·수동 실행은 GitHub Actions 탭에서) (025) |
| 입출금 | 맨 위 **누적 원금**(총 입금 − 총 출금, 원화)과 계좌별 원금. 입금/출금 · 금액 · 계좌(직접 추가) · 일자 · 메모 입력, 계좌 필터, 월별 내역, 눌러서 수정·삭제, 계좌 관리 |
| 보기 전환 | 보유 주식 제목 옆 토글 — **평가**(수량·평단·현재가·평가금액·수익금) / **시세**(평단가·현재가·오늘 수익률 — 하루 그래프는 느려서 뺌). 고른 보기는 브라우저에 기억 |
| 주식 추가 | `+ 추가` → **전체 상장 종목 검색**(한글·영문·코드·티커, 예: "애플"·"aapl" → AAPL, "BRK.B" → 버크셔 B) → 현재가 자동 조회 → 보유 수량·평균 단가 입력 (예상 평가금액 미리보기). 검색에 없으면 직접 입력 |
| 주식 수정 | `편집` → 종목을 누르면 보유 수량 · 평균 단가 · 매수 환율(해외) 수정 |
| 주식 삭제 | `편집` → 종목의 휴지통 버튼 → 확인 후 삭제 |
| 현재가 · 환율 | 페이지를 열 때와 `새로고침` 때 보유 종목 현재가와 원/달러 환율을 KIS 에서 갱신 (서버가 1분에 한 번만 실제 조회) |
| 메리츠 계좌 맞추기 | `새로고침` 버튼을 누르면 `MERITZ_ACCOUNT_ID` 계좌를 메리츠 잔고로 맞춤 — 수량·평균 단가는 증권사 값, 판 종목은 삭제, 새 종목은 추가(매입 환율 = 그날 환율, 기존 종목의 매입 환율은 그대로), 원화 예수금 · 달러 예수금(결제 전 매수 금액까지 뺀 값) 덮어씀. 조회가 하나라도 실패하면 바꾸지 않음. 다른 계좌는 그대로 |
| 알림 | 헤더 알림 아이콘에 안 읽은 개수. `새로고침` 버튼 결과(현재가·환율 갱신 + 메리츠 계좌 맞춤), 지난 미국 거래일 LOC 매수 결과(체결 수량·금액·원화 환산 또는 미체결 — 갱신할 때마다 확인), LOC 자동 주문 결과(넣은 주문 수·매수 금액, 실패·거부 이유, 시험 모드, 사이클 종료). 누르면 읽음 → 목록에서 사라짐, 모두 읽음 |
| 해외 주식 수익 | 원화 수익 = 현재가×**현재 환율** − 평균 단가×**매수 환율** (환차익 포함) + **달러 기준 수익률** 함께 표시. 매수 환율 미입력 시 현재 환율로 계산(환율 손익 0) |
| USD 배지 | 해외(미국) 주식은 종목명 옆에 `USD` 표시 |
| 순서 변경 | `≡` 손잡이를 드래그 (마우스·터치), 또는 손잡이 선택 후 키보드 `↑` `↓` → DB 에 저장 |
| 반응형 | 모바일(~639px) / 태블릿(640~1023px) / 데스크톱(1024px~) 레이아웃 |
| 다크 모드 | 기기 설정에 따라 라이트/다크 테마 자동 적용 |

## 네이버 로그인 설정

1. [네이버 개발자센터](https://developers.naver.com) → Application → 애플리케이션 등록
   - 사용 API: **네이버 로그인**, 제공 정보: **연락처 이메일 주소(필수)**, 이름
   - 서비스 환경 **PC 웹** — Callback URL:
     - `http://localhost:5173/api/auth/naver/callback` (로컬 — 브라우저도 `localhost:5173` 으로 접속)
     - `https://<배포 주소>/api/auth/naver/callback`
2. Client ID / Secret 과 허용할 연락처 이메일을 `.env`(로컬)·Vercel 환경변수에 등록
3. 첫 로그인 때 주인 없는 포트폴리오가 그 계정에 연결됩니다 (`007` 적용 후)
   - 같은 이메일이라도 처음 로그인한 네이버 계정과 다르면 거부합니다

## 배포 (Vercel)

1. [vercel.com](https://vercel.com) → **Add New… → Project** → `uchupura/stocky` Import
2. **Environment Variables** 에 위 "환경변수" 표의 10개 모두 등록 (서버 전용 키는 **Sensitive** 권장)
3. **Deploy** (Framework·빌드 설정은 `vercel.json` 에 지정되어 있어 기본값 그대로)

이후 `main` 브랜치에 push 할 때마다 자동으로 다시 배포됩니다.
환경변수를 바꾼 경우에는 Vercel 에서 **Redeploy** 해야 반영됩니다.
LOC 자동 주문은 **cron-job.org** 가 배포된 사이트의 `/api/cron/loc` 를 한국 시간 월~금 18:00 정각에 부릅니다 (시간대 Asia/Seoul, `0 18 * * 1-5`, 헤더 `Authorization: Bearer <CRON_SECRET>`). 실행 기록은 cron-job.org 작업 기록과 Vercel Logs(`[cron/loc]`)에서 볼 수 있습니다. 미국 휴장일 달력은 없어서 휴장일에도 주문을 시도합니다(거부·소멸되면 알림).
