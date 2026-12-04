# 석재 단가표 — 개발 인수인계 (2026-12-04)

이어서 개발하는 사람/AI가 이 문서 하나로 현재 상태를 파악하도록 정리한 문서.
사용자(배화대리석 박세연 과장)는 코드를 직접 보지 않고 바이브코딩으로 개발한다 → **결과물은 링크 + 단일 `index.html`로 전달**, zip은 폰에서 못 열어서 선호하지 않음.

---

## 1. 개발 개요

| 항목 | 내용 |
|---|---|
| 목적 | Pickle 안의 미니앱 「석재 단가표」를 Pickle·AI 토큰 없이 쓰는 독립형 모바일 웹앱(PWA)으로 재구현 |
| 사용자 | 석재 수입·가공 업체 구매/견적 담당. 업체별 석재 단가를 기록·검색·비교 |
| 플랫폼 | iPhone 우선 반응형 웹앱, 홈 화면 추가(standalone) |
| 언어 | 한국어 UI, 현장 석재 용어 그대로(헤베, 버너, 잔다듬, 혼드, 30T, 800폭, 산지, 하문 등) |
| 데이터 | 브라우저 IndexedDB 로컬 저장. 서버·로그인·AI API·유료 API 없음 |
| 스택 | React 18.3 + TypeScript 5.9 + Vite 5.4, Dexie 4.4 + dexie-react-hooks 1.1, vite-plugin-singlefile 2.3 |
| 빌드 산출물 | `dist/index.html` 1파일(JS/CSS 인라인, 약 290KB) + `sw.js`, `manifest.webmanifest`, 아이콘 3개 |
| 배포 | GitHub Pages: https://seyeoni923-cloud.github.io/analysis/ (`seyeoni923-cloud/analysis` 저장소 `gh-pages` 브랜치 = dist 6파일 + `.nojekyll`). 소스는 `claude/stone-price-table-dialog` 브랜치(현재 기본 브랜치) |
| 원본 자료 | 사용자 개발노트(약 330줄) + 28초 화면 녹화. 본 문서 §6·§7에 핵심 반영 |

### 명령어

```bash
npm install
npm run dev       # 개발 서버 (--host: 같은 와이파이 폰에서 접속 가능)
npm run build     # tsc -b && vite build → dist/
npm run preview   # 빌드 결과 확인 (service worker는 preview/배포에서만 등록)
```

---

## 2. 현재 상태 요약

**P0(MVP) 전부 구현 완료, P1 대부분 구현.** 빌드 무오류, Playwright 모바일(390×844) 자동 테스트 통과.

테스트로 확인한 것:
- 빈 상태 → 필수값 누락 저장 시 에러 표시 → 전체 필드 입력 저장 → IndexedDB 저장값 검증(`price: 340000` 숫자, `finish: "연마/버너"`, `quantity: 1180`, `priceUnit: "PALLET"`)
- 샘플 11건 삽입 → 그룹 5개, 건수·거래처 수 정확
- 602 포천석 그룹에 KRW/파렛트 기록이 섞여도 ★최저가는 USD/M2 비교군의 `$8.75`에만 표시
- 검색 `602` → 5건, +두께 30T → 4건, +거래처 신영석재 → 2건, +화암석재 → 0건(빈 상태) → 필터 초기화 → 12건
- 상세 펼침 → 삭제(확인) → 새로고침 후 유지, service worker 등록 1건, 콘솔 에러 0

**실기기(iPhone Safari/홈 화면) 테스트는 아직 안 함.**

---

## 3. 파일 구조와 역할

```
index.html               메타(viewport-fit=cover, apple-mobile-web-app-*), manifest/아이콘 링크
vite.config.ts           base './', react(), viteSingleFile()
public/
  manifest.webmanifest   name, standalone, theme #2563eb, 아이콘
  sw.js                  CACHE='stone-price-table-v1'. 화면 network-first, 나머지 cache-first
  icon-192.png / icon-512.png / apple-touch-icon.png   (스큐어모픽 석판 3장+황동 가격표, 글자 없음. 원본 tools/icon.svg, 생성 tools/make-icon.cjs → Chromium 1024px 렌더 후 PIL 축소)
src/
  main.tsx               렌더 + navigator.storage.persist() 요청 + SW 등록(프로덕션만)
  types.ts               StonePriceRecord, Filters, EMPTY_FILTERS
  options.ts             모든 칩 선택지 상수 + COLORS(값/라벨/hex) + 통화/단위 라벨
  db.ts                  Dexie DB 'stone-price-table' v1, 테이블 records
  utils.ts               가격/물량 파싱, 포맷, 검색, 필터, 그룹, 최저가, 중복 판정, 백업 검증, CSV, 파일 저장
  sample.ts              샘플 11건(메모 '[샘플]'). 버튼으로만 삽입
  App.tsx                메인 화면 전체 + FilterRow
  components/
    ChipField.tsx        칩 선택(단일/복수) + 직접 입력칸 공용 컴포넌트
    RecordForm.tsx       새 단가 / 수정 / 복사해서 추가 시트
    RecordCard.tsx       가격 카드 + 상세 펼침(수정·복사·삭제)
    Settings.tsx         데이터 관리 시트(백업·가져오기·CSV·샘플·전체 삭제)
  styles.css             전체 스타일(CSS 변수, 모바일 우선, safe-area)
README.md                사용자용 설치/배포/홈 화면/백업 안내 + 가정 목록
```

---

## 4. 데이터 모델

```ts
interface StonePriceRecord {
  id: string;              // UUID. 수정 시 유지
  date: string;            // 'YYYY-MM-DD'
  vendor: string;          // 거래처
  stoneNumber: string;     // 석번. 문자열(leading zero 보존)
  stoneName: string;       // 석종이름
  finish: string;          // 복수 선택 시 '연마/버너'
  thickness: string;       // '30T', '40-50T'
  stoneType: string;       // 화강석/대리석/라임스톤/사용자값
  color: string;           // 블랙/그레이/백색/노랑/주황/레드
  width: string;           // '800폭'
  workLocation: string;    // 산지/내주(청도)/하문/국내/사용자값. 빈값 = 미지정
  route: string;           // 운송 경로 '하문-인천' (v2). 빈값 허용
  currency: 'USD' | 'KRW';
  price: number;           // 항상 숫자. 대표(첫 번째) 단가 = 최저가 비교·정렬 기준
  extraPrices: number[];   // 추가 단가 (v3). '$53 / $64 / $74.5' → price 53, extraPrices [64, 74.5]. 구간 설명은 memo
  priceUnit: 'M2' | 'M' | 'EA' | 'PALLET';   // 표시: /M2 /M /개 /1파렛트
  quotationCompany: string;// 견적문의 업체
  quantity: number | null;
  quantityUnit: string;    // 기본 'M2'
  memo: string;
  createdAt: string;       // ISO datetime
  updatedAt: string;
}
```

Dexie 인덱스: `id, date, vendor, stoneNumber, stoneName, updatedAt`.
현재 Dexie **v3** (v1→v2: `route: ''`, v2→v3: `extraPrices: []` 채움, 인덱스 변경 없음). **스키마를 또 바꾸면 `db.version(4)`로 올리고 upgrade 함수 작성. 기존 사용자 데이터 손실 금지.**

백업 JSON 형식:
```json
{ "app": "stone-price-table", "version": 1, "exportedAt": "...", "count": 11, "records": [ ... ] }
```
가져오기는 배열 단독(`[...]`)도 허용. 필드별 검증 실패 시 "N번째 항목의 ○○가 올바르지 않습니다" 형태로 거부.

---

## 5. 구현된 동작 규칙 (바꿀 때 주의)

### 입력
- 입력 순서(사용자 지정 2026-12-04): 석번·석종이름 → 컬러 → 견적받은 날짜 → 거래처 → 마감·두께·구분·W·작업지·경로 → 단가 → 견적문의·물량 → 메모
- 필수: 날짜, 거래처, 석번 **또는** 석종이름, 단가. 통화(기본 USD)·단위(기본 M2)는 항상 선택된 상태
- 누락 시 저장 막고 첫 에러 칸으로 스크롤, 값 수정 시 해당 에러 즉시 해제
- 가격: `,` 공백 `$` `₩` `원` 제거 후 숫자 검사 → `parsePrice()`
- 물량: `1180`→M2, `120M`→M, `30개`→개, `㎡/헤베/m2`→M2 → `parseQuantity()`
- 두께·폭 숫자만 입력 시 `T`/`폭` 자동 부착
- 칩: 같은 칩 다시 누르면 해제. 마감만 복수 선택. 직접 입력칸은 칩 값과 같은 state에 바인딩
- 거래처 칩 = 기본 5개 + 저장된 데이터의 다른 거래처
- 중복 경고: date+vendor+stoneNumber+stoneName+thickness+finish+width 동일 시 `confirm` 후 저장 가능

### 목록
- 그룹 키 `stoneNumber|stoneName`, 제목 `"602 포천석"`
- 묶음 순서는 건수 많은 순 고정(사용자 요청으로 묶음 정렬 선택 제거). 묶음 안 정렬 select는 두께·마감과 한 줄(3칸): 최신순(기본)/단가순(같은 통화·단위끼리 묶은 뒤 낮은 가격부터, 환산 없음). localStorage `stone-price-table:sort`에 기억
- 헤더 우측 `N건 · 거래처 M곳`
- 카드: 보조줄 `거래처 · 작업지 · 운송경로 · ★ 최저가`, 본문 `마감 두께 · 폭`, 우측 파란 굵은 가격
- 카드 좌측 4px 스트립 = 기록 컬러 hex, 컬러 없으면 남색 `#1d3b8a`
- ▾ 버튼/카드 본문 탭 → 상세(날짜·구분·컬러·견적문의·물량·메모) + 수정/복사해서 추가/삭제

### ★ 최저가 (`lowestIds()`)
- 비교군 = 같은 그룹 + 같은 통화 + 같은 priceUnit. 환율·단위 환산 없음
- 비교군 2건 이상 + 가격이 모두 같지 않을 때만 표시, 동률 최저가는 모두 표시
- **현재 검색·필터 결과 기준**으로 계산 → 두께/마감 필터를 걸면 사실상 "동일 조건 최저가"

### 검색·필터
- 검색 대상: 석번·석종·거래처·작업지·운송경로·마감·두께·구분·폭·견적문의·메모. 소문자 변환, 공백으로 나눈 단어 AND
- `useDeferredValue`로 입력 지연 처리
- 필터: 컬러(스와치)·두께(select)·마감(select, 포함 매칭)·작업지·거래처·구분(필터 패널 칩) 모두 AND
- 선택지 = 기본값 + 데이터에 있는 사용자 값. 작업지에 `미지정`(빈값) 추가. 거래처는 데이터 기준 건수순
- 필터 버튼 배지 = 패널 내 활성 필터 수. 검색/필터 활성 시 `결과 N건 / 전체 M건 · 필터 초기화`

### 데이터 관리 (⚙️)
- JSON 백업: iOS는 `navigator.share({files})` 공유 시트, 그 외 `<a download>`
- 가져오기: 검증 → 합치기(같은 id 덮어쓰기) / 전체 교체(추가 확인)
- CSV 내보내기: UTF-8 BOM, CRLF, 한국어 헤더 18열(운송경로 포함)
- CSV 가져오기(`parseCSVRecords`): 머리글 이름으로 열 찾음(별칭 허용: 일자/업체/석종/가격/비고 등). 필수 = 날짜·거래처·석번 또는 석종이름·단가. 통화 없으면 USD(단가에 원/₩ 있으면 KRW), 단위 없으면 M2. 날짜 `26.11.20`, `2026/11/21`도 허용. UTF-8이 깨지면 CP949(엑셀 기본 CSV)로 다시 읽음. 오류는 "N행의 ○○" 형태
- CSV 합치기: id가 없으므로 같은 조건+같은 통화·단위·가격 기록(`isSameEntry`)은 건너뜀 → 같은 파일을 두 번 넣어도 중복 없음
- 마지막 백업: JSON 내보내기 성공(공유 시트 취소 제외) 시 localStorage `stone-price-table:lastBackup`에 시각·건수 저장. 데이터 관리에 표시. 메인 상단 노란 알림 = 샘플 아닌 기록이 있고 (백업한 적 없음 또는 14일 이상 지났고 그 뒤 변경 있음). 「나중에」는 이번 실행 동안만 숨김
- 샘플 넣기/샘플만 지우기(메모가 `[샘플]`로 시작), 전체 삭제(2단계 확인)

### 확인창
- `src/components/Dialog.tsx`의 `confirmDialog()` / `alertDialog()` (Promise 반환, `await`로 사용). `App`에 `<DialogHost />` 마운트. 위험 동작은 `danger: true`(빨간 버튼). 바깥 탭/Esc = 취소
- `window.confirm/alert`는 쓰지 말 것 (claude.ai 아티팩트 미리보기에서 막힘)
- 미리보기 아티팩트: https://claude.ai/artifact/EzK6n7dowYr1ph93frKn22 — 아티팩트 안에서는 파일 저장(JSON 백업·CSV)과 service worker가 막힘. 실사용은 GitHub Pages

---

## 6. 필요 기능 체크리스트 (개발노트 기준)

### P0 — MVP
- [x] 모바일 메인 목록 UI (헤더, 컬러칩, 검색, 필터 버튼, 두께/마감 dropdown, 그룹 카드)
- [x] 신규 등록 / 편집 / 삭제(확인)
- [x] IndexedDB 영속성
- [x] 검색 + 모든 필터 AND 조합
- [x] 그룹화 + 통화·단위 동일 조건 최저가
- [x] PWA manifest + service worker + 홈 화면 메타
- [x] JSON 백업 / 복원(검증·거부)

### P1 — 실사용 품질
- [x] CSV 내보내기(엑셀 한글)
- [x] 폼 validation + 중복 경고
- [x] 필터 활성 수 표시 / 초기화
- [x] 카드 상세 펼침 + 수정 메뉴 (+ 복사해서 추가)
- [x] 샘플 데이터는 버튼으로만
- [x] 빈 상태(0건) / 결과 없음 상태
- [ ] **iPhone 실기기 테스트** — 모달 스크롤, 키보드 올라올 때 하단 저장 버튼, date input, select, safe-area, 공유 시트 저장, 홈 화면 앱 재실행 후 데이터 유지
- [x] **GitHub Pages 배포** — `gh-pages` 브랜치에 dist 6파일. 업데이트: `npm run build` → dist/* 를 gh-pages 브랜치 루트에 복사·커밋·푸시 (Pages 빌드 1분 내외)

### 개선 후보 (사용자 확인 전, 우선순위 미정)
- [x] `window.confirm/alert` → 앱 내 다이얼로그 컴포넌트 (2026-12-04)
- [x] 그룹 내 정렬 옵션(가격순/날짜순), 그룹 정렬 옵션 (2026-12-04)
- [x] 한 기록에 여러 가격 (2026-12-04, DB v3). 단가 칸에 `53 / 64 / 74.5` 입력, 카드에 `$53 / $64 / $74.5/M2`. CSV는 `추가단가` 열(`64/74.5`)
- [x] 운송 경로 필드 (2026-12-04, DB v2)
- [ ] 메인 거래처 필터 축약 표시(원본: 한성/신영/화암/기타)
- [x] 마지막 백업 날짜 표시 + 오래되면 백업 알림 (2026-12-04, 14일)
- [x] 엑셀/CSV **가져오기** (2026-12-04. 엑셀 .xlsx 직접은 아님 → 엑셀에서 CSV로 저장 후)
- [ ] 다크 모드 (현재 라이트 고정 `color-scheme: light`)

### P2 — 2차 (MVP 범위 아님)
- [ ] 로그인 + 클라우드 백업/동기화, 팀 공유, 사용자별 권한
- [ ] 환율 API 환산(참고 표시, 원본가 보존)
- [ ] 견적서 이미지 첨부, 변경 이력

---

## 7. 원본 영상에서 확인한 UI (재현 기준)

- 상단: 「석재 단가표」 + 석재 아이콘, 우측 파란 「+ 단가 추가」 (⚙️ 데이터 관리 버튼은 이번에 추가)
- 컬러 칩: 전체 / 검정 / 회색 / 백색 / 노랑 / 주황 / 레드
- 검색 placeholder: `석번(602), 석종이름(포천석), 거래처, 작업`
- 필터 패널: 작업지(전체/산지/내주(청도)/하문/미지정), 거래처(전체/한성/신영/화암/기타), 구분(전체/화강석/대리석/라임스톤)
- 두께: 전체 두께, 20T, 30T, 40T, 50T, 40-50T
- 마감: 연마, 버너, 버너브러쉬, 혼드, 잔다듬, 샌딩, 잔다듬브러쉬, 샌딩브러쉬, 레더, 자연면 (+ 데이터에 `무광` 등 사용자 값)
- 폼 순서: 날짜(달력 선택) → 거래처(한성무역/신영석재/화암석재/민은석재/건성석재 + 직접) → 석번·석종이름 → 마감 → 두께 → 구분 → 컬러(블랙/그레이/백색/노랑/주황/레드) → 규격 폭(600~900폭 + 직접) → 작업지(산지/내주(청도)/하문/국내) → 통화($ 달러·수입 / 원 ₩·국내) + 단위(/M2 헤베당, /M 미터당, /개 개당, /1파렛트) + 단가 → 견적문의 업체 + 물량 → 기타 메모 → 닫기/저장
- 원본 목록은 건수 많은 그룹부터 보였음(602 포천석 8건 · 거래처 2곳, 앙골라블랙 5건, 해남고흥석 3건 …)

### 영상으로 확정 못 한 것 (현재 가정)
| 항목 | 현재 구현 |
|---|---|
| 카드 ▾ 버튼 동작 | 상세 펼침 + 수정/복사/삭제 |
| 최저가 비교에 두께·마감 포함 여부 | 포함 안 함. 필터로 좁히면 동일 조건 비교 |
| 카드 좌측 스트립 의미 | 기록 컬러 |
| 거래처 칩이 전체 업체 목록인지 | 기본 5개 + 사용자 입력 자동 추가 |
| 기존 데이터 양·이관 원본 | 미확인. 이관 안 함 |
| 기기 간 공유 필요 여부 | 미확인. 로컬 전용 |

---

## 7-1. 원가계산 연동 (2026-12-04)

- `public/calc.html` = 사용자의 「석재 구매원가 계산기」(stone_v73.html) 사본. 원본 계산 로직은 그대로 두고, 맨 위 `<head>` PWA 부분(자체 manifest·sw 등록)만 단가표 것으로 교체, 맨 아래 「석재 단가표 연동」 스크립트 추가
- 두 화면 맨 위 토글 **[단가표 | 원가계산]** (index.html ↔ calc.html 페이지 이동). 원가계산 탭 숫자 = 계산기 항목 목록 수
- 단가표 카드 상세 → 「구매원가 계산하기」 → `calc.html#buy=<JSON>` (`src/components/BuySheet.tsx`의 `buyUrl`). 단가가 여러 개면 먼저 단가 선택 창. 원화·파렛트 단가는 안내만 하고 안 넘김
- calc.html이 받으면: 두께(40-50T→45)·단가·단가단위(M2→헤베당, M→미터당, EA→개당)·폭·도착 항구(운송경로 끝이 인천/평택/광주)·항목명 채우고 **수량 칸만 비워 커서**. 미터당은 헤베로 입력(미터×폭)
- 계산기 상태(모든 입력칸, unitType, loadMode, overweightMode, items, nextItemId)는 localStorage `stone-calc:state`에 저장·복원 → 다녀와도 항목 목록 유지. 「새 계산」 버튼으로 초기화
- 수량을 넣고 「＋ 항목 목록에 추가」 없이 토글로 단가표에 가면 자동으로 목록에 담김(dirty 플래그). 항목 추가 시 단가 단위 드롭다운을 항목에도 반영(원본은 항상 /㎡로 담았음)
- 단가표의 검색·필터·펼친 카드·스크롤은 sessionStorage `stone-price-table:view`에 저장 → 계산기 다녀와도 유지
- 계산기 두께는 드롭다운(20/30/40/50/100T + 직접 입력, `#thickness-sel`)으로 고름. 계산은 여전히 `#thickness` 입력칸 값을 쓰고, 그 칸의 value 세터를 감싸서 코드가 값을 바꿔도(카톡 붙여넣기·복원·단가표 연동) 드롭다운이 따라옴. 목록에 없는 값이면 「직접 입력」+입력칸 표시
- 환율 칸 아래 「송금 보낼 때」 환율(`#fx-live`): 브라우저에서 은행 시세를 직접 못 불러와서(CORS), **GitHub Actions `.github/workflows/fx.yml`이 1시간마다** `scripts/fetch-fx.mjs`로 네이버 증권 API(`api.stock.naver.com/marketindex/exchange/FX_USDKRW/prices`의 `sendValue`, 하나은행 고시)를 받아 **gh-pages의 `fx.json`**에 커밋(환율이 바뀐 경우만). calc.html은 `./fx.json`을 읽어 표시, 3시간 넘게 오래되면 「갱신이 몇 시간 늦어짐」, 3일 넘으면 `open.er-api.com` 기준환율을 「기준환율(참고)」로 대체. 「적용」 눌러야 환율 칸에 들어감. sw.js는 fx.json을 캐시하지 않음. ※ 배포 때 gh-pages의 fx.json을 지우지 말 것. GitHub는 저장소에 60일간 활동이 없으면 예약 작업을 멈출 수 있음(Actions 탭에서 다시 켜기). 수동 실행: Actions → 송금환율 갱신 → Run workflow (debug 칸에 1 넣으면 응답 확인용 출력)
- 계산기 원본을 새 버전으로 바꿀 땐: 새 파일의 `<!-- PWA -->` 블록 교체 + 현재 calc.html 맨 아래 연동 블록(`<!-- ───── 석재 단가표 연동`부터 `</script>`까지) 옮겨 붙이기. 연동 코드는 계산기의 전역 함수/변수(setUnitType, addCurrentToItems, renderItems, calc, items, unitType 등) 이름에 의존

## 7-2. 거래처 구분·단가 흐름 (2026-12-04)

- 거래처는 `src/options.ts`에서 **수입**(`IMPORT_VENDORS`: 한성무역·신영석재·화암석재·민은석재·건성석재)과 **국내**(`DOMESTIC_VENDORS`: 알래스카타일앤석재·타이거석재·산돌석재·형제석재·한화무역·천복무역·대주스톤·기타업체)로 나눔. 필터와 입력 폼 칩이 두 줄로 표시. ※ 거래처 국내/수입 구분은 사용자 확인 완료 (건성석재 수입, 한화무역·천복무역·대주스톤·타이거석재 국내)
- DB v4: 예전 「알래스카타일앤석재/타이거석재」 기록 1건 → 두 업체 기록 2건으로 분리(타이거 = seed-046). 기본 데이터 46건
- **단가 흐름**: 거래처·석번·석종이름·두께·마감·폭·가공지·운송경로·통화·단위가 같은 기록 = 한 흐름(`seriesKey`/`buildSeries`, utils.ts). 목록엔 흐름의 최신 견적만 보이고, 카드에 이전 단가 대비 ▲(빨강)/▼(초록). 상세에 그래프 + 견적 이력(이전 건 수정·삭제 가능)
- 카드 상세 「단가 업데이트」 = 같은 조건 복사 + 오늘 날짜 + 단가 칸 비움(폼 mode `'update'`). 저장하면 새 기록이 추가되고 이전 기록은 이력으로 남음
- 두께: 20T·30T·40T·50T·100T (40-50T는 필터·입력 선택지에서 뺌, 기존 데이터 값은 유지). 폭(규격): W600~W900(각 제거), 새 기록 기본 W600. 표기는 「W+숫자」 — DB v5(800폭→800W)·v6(800W→W800) 변환, 입력 시 숫자·○○폭·○○W·w○○도 W○○로 저장. 컬러에 분홍 추가. 날짜 칸 이름 「견적받은 날짜」
- **컬러**: 입력 폼에서 석번·석종이름 바로 아래(`ColorField.tsx`). 「＋ 컬러 추가」로 사용자가 앱에서 새 컬러(이름+색) 추가 → localStorage `stone-price-table:colors`, JSON 백업에 `colors`로 포함·가져오기 시 합침. ⚙️ 「내가 추가한 컬러」에서 삭제. 필터 색 견본·카드 색 띠는 `allColors()`/`colorHex()` 사용
- 컬러를 저장할 때 같은 석재(석번+석종이름 동일)의 다른 기록 컬러가 다르면 「같이 지정」 물어봄. 새 기록에서 석번·석종이름을 입력하면 같은 석재의 컬러 자동 채움(직접 고르면 안 바꿈)
- 칩 선택지에 없는 기존 값(예: 구분·컬러의 예전 값)도 선택된 칩으로 표시 → 수정/업데이트 시 기존 정보가 그대로 선택돼 보임
- **마감 추가**: 입력 폼 마감 칩 끝 「＋ 마감 추가」(ChipField `onAdd`) → localStorage `stone-price-table:finishes`, JSON 백업 `finishes`, ⚙️ 「내가 추가한 마감」에서 삭제. 마감 필터에도 반영
- **카드 왼쪽 색 띠 = 거래처 색** (`vendorColor()`, options.ts. 빨강·초록은 ▲▼·최저가와 겹쳐 피함). 카드 첫 줄 거래처 이름도 같은 색, 필터 거래처 칩에 색 점. 석재 컬러는 묶음 제목 앞 동그라미로 표시
- 마감 이름 띄어쓰기: 「잔다듬 브러쉬」「샌딩 브러쉬」(DB v7에서 기존 「잔다듬브러쉬」「샌딩브러쉬」 변환). 「버너브러쉬」는 그대로
- 단위 표기는 **m²·m** 로 통일(화면 표시만). 카드에서는 단위를 금액 뒤가 아니라 **금액 아래 작은 글씨**(`unitCaption()`: 헤베당 · m² / 미터당 · m / 개당 / 1파렛트당)로, 단가 흐름 제목에도 한 번 표시. 저장값·타입은 그대로 `M2`/`M`(`PRICE_UNITS.suffix`, `qtyUnitLabel()`). CSV 내보내기 가격단위는 「/m²」, 가져오기는 M2·m²·㎡·헤베 모두 인식. 계산기(calc.html)의 ㎡도 m²로 바꿈

## 7-3. 대화 붙여넣기로 단가 추가 (2026-12-04, 무료·규칙 기반)
- 메인 화면 「💬 카톡·위챗 대화 붙여넣어 단가 추가」 → `src/components/PasteAssistant.tsx` 시트. 서버·AI 없음, 받아쓰기·음성 없음 (사용자 결정).
- `src/paste.ts`
  - `parsePaste()`: 채팅 머리말(카톡 [이름] [오후 2:31], 내보내기, 위챗 「이름 14:31」) 제거 → 줄·쉼표 구간마다 석번/석종·두께(T/mm/cm/公分)·마감(한·중 별칭)·W·경로(출발지+도착지)·작업지·단가($/불/美金, 원/만원)·단위 인식. 앞 줄 정보는 다음 줄로 이어짐. 「写错了…应该是 $12.8」「정정」 문장은 앞 품목 단가만 바꾸고 메모. 단가 없는 경로/작업지 줄은 앞 품목 빈칸에 적용.
  - 거래처를 알면 같은 거래처·석재의 기존 최신 기록이 하나뿐일 때 빈칸 채움(`fillFromExisting`).
  - `nextQuestion()`: 거래처 → 석재 → 두께 → 마감 → 경로(수입·USD) → 작업지 순, 칸마다 한 번만, 「모름」이면 넘어감. 칩으로 바로 답 가능.
  - `applyReply()`: 「~고/~이고」·쉼표·그리고로 구간 분리. 대상: 둘 다/모두/전부, N번(1·2번, 1~3번), 첫·두 번째, 마지막, 나머지, 석번(「602는 W800」). 지정이 없으면 질문 대상 품목 → 그 칸이 빈 품목. 「2번 빼줘」/「다시 넣어」, 「어제」「12월 3일」, 거래처 이름.
- 초안은 localStorage `stone-price-table:pasteDraft`에 유지(닫아도 이어서). 체크한 품목만 저장, 거래처·석재·단가 없으면 저장 제외. 컬러·구분은 같은 석재 기존 기록에서, 메모에 「대화 붙여넣기로 추가」.

## 8. 배포·전달 방식 (사용자 선호)

- gh-pages에 dist를 복사할 때 `.nojekyll`과 **`fx.json`(송금환율, Actions가 갱신)**은 남겨 둘 것

- GitHub Pages. 기존 앱은 `forhide/Stone-Quotation` 저장소에서 사용자 대신 AI가 직접 커밋·푸시하고, 매 업데이트마다 **사이트 링크 + 단일 index.html**을 함께 전달하는 방식
- 이 앱용 저장소는 아직 없음(예: `forhide/Stone-Price-Table` 신규 생성 필요)
- 올릴 파일: `npm run build` 후 `dist/` 안 7개(calc.html 포함)를 gh-pages 브랜치 루트에
- 아이콘·manifest·sw를 바꿨으면 `public/sw.js`의 `CACHE` 버전을 올릴 것
- iOS 주의: Safari 탭과 홈 화면 앱은 저장소가 분리됨 → 사용자에게 한쪽만 쓰라고 안내, 이동은 백업/가져오기

## 9. 작업 규칙

- 한국어 UI 문구는 현장 용어 유지. 임의로 표준어/영어로 바꾸지 말 것
- 가격은 항상 number로 저장, 통화·단위가 다른 값끼리 비교·합산 금지
- 시드: 사용자 요청으로 **실데이터 45건(`src/seed.ts`, 2026-12-04 기준 Pickle 데이터)을 기본 데이터로 내장**. 첫 실행 + DB 비어 있을 때만 자동 삽입(localStorage `stone-price-table:seeded`), 전체 삭제 후엔 재삽입 안 함. 설정 「기본 데이터 다시 넣기」= 없는 id(seed-001…)만 추가. 손대지 않은 시드는 백업 알림 대상 아님. 구분·컬러는 원본에 없어 비어 있음. **저장소·배포 사이트가 공개라 이 단가가 공개됨(사용자 확인 후 배포)**
- 그 밖의 가짜 샘플 자동 삽입 금지 (`sample.ts`는 현재 버튼 없음, 미사용)
- AI/유료 API, 불필요한 서버 추가 금지
- 변경 후 `npm run build` 무오류 확인, 가능하면 모바일 뷰포트로 동작 확인
- 사용자는 코드를 읽지 않으므로 변경 결과를 화면 기준으로 짧게 설명
