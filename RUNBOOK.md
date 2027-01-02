# 운영 런북 (RUNBOOK) — 챗봇

대상: GOWON Chat(Next.js 14 / Vercel). 최종 갱신 2026-09-09.
이 문서는 **장애·복구 상황에서 그대로 따라 하는 절차서**다. 추정이나 예시가 아니라 실제 동작하는 명령만 적는다.

---

## 0. 30초 상태 점검

```bash
curl -s https://chatbot-gowon.vercel.app/api/health | jq
```

| 항목 | 정상 | 이상일 때 |
|---|---|---|
| `ok` | `true` | 배포 실패 → §4 롤백 |
| `flags.monitoring` | 운영 `true` | `false`면 `SENTRY_DSN` 미설정 → §3 |
| `flags.adminAuthRequired` | 현재 `false`(승인 전) | 승인 후 `true` 여야 함 |
| `build.commit` | 배포하려던 커밋 앞 7자리 | 다르면 배포 미반영 |
| `status` | `ok` | `degraded`면 저장소 오류 → §1-1 |
| `dependencies.storage.driver` | `file`(단일서버) / `memory` | 예상과 다르면 `STORAGE_DRIVER` 확인 |
| `dependencies.storage.namespaces[].health` | `ok` 또는 `empty` | `error`면 `lastError` 확인, `readonly`면 Vercel 정상(백업 API 사용) |
| `dependencies.tenants[].entries` | 이음 `10` | 0이거나 `skipped>0`이면 FAQ 적재 실패 → 관리 콘솔 "고객사 자료" 메뉴에서 사유 확인 |
| `dependencies.tenants[].ctaFromEnv` | 운영 `true` | `false`면 신청 버튼이 코드 기본값 → `EUM_APPLY_URL` 미설정 |

응답 헤더/로그 상관관계 키는 `x-request-id`. 고객 문의 시 이 값을 받아 로그에서 바로 찾는다.

### 0-1. 전체 흐름 점검(2분)

```bash
npm run smoke                                   # 라이브 대상
SMOKE_BASE_URL=https://<미리보기>.vercel.app npm run smoke   # 배포 직후 확인
```

핵심 흐름 8건(health·이음 FAQ 적재·embed.js·위젯·FAQ 답변의 근거와 CTA·모를 때 단정 금지·잘못된 입력 400)을 실제 요청으로 확인한다.
종료코드 **0** 통과 · **1** 검사 실패(어느 검사가 왜 실패했는지 한 줄씩 출력) · **2** 대상 접속 불가 → §4 롤백 판단.
매일 07:00 KST 에 GitHub Actions `Smoke (live)` 가 같은 검사를 돌린다.

---

## 1. 무엇을 백업하는가

저장은 `src/lib/storage.ts` 어댑터가 담당한다(드라이버 `memory` | `file`, 네임스페이스별 파일 `<STORAGE_DIR>/<ns>.json`).

> 단일 서버 운영(JUNE, 고객사 서버)은 **`CHAT_DATA_DIR`(빌드 폴더 밖)** 을 반드시 설정한다. 설정, 손상 복구, 백업, 고객사 이관은 [docs/STORAGE.md](docs/STORAGE.md).
> 운영 서버(`NODE_ENV=production` + `CHAT_DATA_DIR`)는 `ADMIN_TOKEN` 이 없으면 관리 API 를 전부 막는다.

| 데이터 | 네임스페이스 | 저장 여부 | 백업 방법 | 개인정보 |
|---|---|---|---|---|
| KB(지식), 룰 오버라이드, 커스텀 룰 | `admin` | 저장(파일 드라이버) | `/api/admin/backup` GET | 없음 |
| 감사 로그 | `audit` | 저장(파일 드라이버) | `/api/admin/audit?format=csv` | 없음 |
| 파트너·고객사 계약 귀속 | `partners` | 저장(파일 드라이버) | `/api/admin/backup` GET(`partners` 키) | 없음(담당자 이름만, 연락처 미저장) |
| 상담 티켓 | `tickets` | **미저장 — `PERSIST_PII=true` [승인 필요]** | 승인 전 없음(메모리) | 있음 |
| 대화 로그 | `convlog` | **미저장 — `PERSIST_PII=true` [승인 필요]** | 승인 전 없음(메모리) | 있음 |

관련 환경변수: `STORAGE_DRIVER`(기본 `file`) · `STORAGE_DIR`(기본 `<cwd>/data`) · `PERSIST_PII`(기본 미설정=차단) ·
`ADMIN_PERSIST=false`(전체 저장 끄기) · `ADMIN_PERSIST_FILE`(admin 경로 지정, 하위 호환).

> Vercel 런타임은 파일시스템이 읽기전용·휘발성이다. 이 경우 저장은 실패하지만 **조용히 넘어가지 않는다** —
> 상태가 `readonly`로 표시되고(`/api/health`, `/admin` → 작업 기록 메뉴 → 저장소 상태) 서비스는 메모리로 계속 동작한다.
> **Vercel 환경의 유일한 백업 수단은 `/api/admin/backup` 스냅샷이다.**

### 1-1. 저장소가 `error` 상태일 때

1. `/api/health` → `dependencies.storage.namespaces[].lastError` 에서 코드 확인(`ENOTDIR`·`ENOENT` 등).
2. `EROFS`·`EACCES`는 `readonly`로 분류되며 Vercel에서는 정상이다(조치 불필요, 백업 API 사용).
3. 그 외 코드면 `STORAGE_DIR` 경로·권한을 확인한다. 데이터는 메모리에 남아 있으므로 **먼저 `/api/admin/backup`으로 내보낸 뒤** 조치한다.
4. 급하면 `ADMIN_PERSIST=false`로 저장을 끄고(메모리 운영) 백업 API로 콘텐츠를 보존한다.

---

## 2. 백업 (일 1회 · 콘텐츠 변경 직후 필수)

```bash
# ADMIN_TOKEN 이 설정된 환경
curl -s -H "x-admin-token: $ADMIN_TOKEN" \
  https://chatbot-gowon.vercel.app/api/admin/backup \
  -o "backup-$(date +%Y%m%d-%H%M).json"

# 무결성 확인 — kb 건수가 0이면 저장하지 말 것
jq '{version, savedAt, kb: (.kb|length), rules: (.customRules|length)}' backup-*.json
```

브라우저에서는 `/admin` → 백업 내려받기 (또는 `?token=` 쿼리) 로도 같은 파일을 받는다.
보관: 최근 14개 + 월말본 12개월. 스냅샷에는 개인정보가 없으므로 일반 사내 스토리지에 보관 가능.

---

## 3. 복구 절차

### 3-1. 콘텐츠 유실(KB·룰이 기본값으로 돌아감)

원인: 인스턴스 재시작 또는 잘못된 복원. 소요 1~2분.

```bash
# 1) 복원 전 현재 상태를 먼저 뜬다(되돌릴 여지 확보)
curl -s -H "x-admin-token: $ADMIN_TOKEN" .../api/admin/backup -o pre-restore.json

# 2) 복원 — 전체 교체(무효 항목은 건너뛴다)
curl -s -X POST -H "x-admin-token: $ADMIN_TOKEN" -H 'Content-Type: application/json' \
  --data @backup-YYYYMMDD-HHMM.json .../api/admin/backup

# 3) 응답의 kb/overrides/customRules(및 partners/accounts) 건수가 백업본과 같은지 확인
jq '{kb:(.kb|length), rules:(.customRules|length), partners:(.partners.partners|length), accounts:(.partners.accounts|length)}' backup-YYYYMMDD-HHMM.json
```

- 복원은 **되돌릴 수 없는 전체 교체**다. 1단계(pre-restore)를 건너뛰지 않는다.
- 본문 상한 1MB(`MAX_IMPORT_BYTES`). 초과 시 `payload_too_large` 로 거부된다.
- 복원 이력은 감사 로그(`backup.restore`)에 남는다 → `/api/admin/audit`.
- `partners` 키가 없는 예전 백업도 그대로 복원되며, 이때 기존 파트너·귀속 데이터는 **지워지지 않는다**.
  파트너 스냅샷만 형식이 어긋난 경우 응답의 `partnersError`에 사유가 담긴다(조용히 넘어가지 않는다).

### 3-2. 모니터링이 꺼져 있음 (`flags.monitoring:false`)

Vercel 프로젝트 환경변수에 `SENTRY_DSN` 추가 → 재배포. DSN 미설정 상태에서도 서비스는 정상 동작한다(no-op).

### 3-3. 대화 API 오류가 급증

1. 로그에서 `"event":"request"` 중 `status>=500` 또는 `code:"engine_error"` 를 집계한다.
2. `x-request-id` 로 개별 요청을 추적한다(로그에는 대화 본문·연락처가 없다. 재현은 고객 동의 후 별도 수집).
3. 대화 엔진 오류는 고객에게 **상담원 연결 안내로 폴백**되며 오류를 삼키지 않는다(모니터링 전송 + 로그 기록).
4. 원인이 배포라면 §4.

### 3-4. 전체 장애

Vercel 대시보드 → Deployments → 직전 정상 배포 **Promote to Production**. 콘텐츠는 §3-1로 복원.

---

## 4. 롤백

```bash
git revert <commit> && git push   # 코드 되돌리기(자동 배포)
```
또는 Vercel에서 직전 배포 Promote(수초 내 반영, 코드 변경 없음). **먼저 Promote로 서비스를 세우고, 원인 수정은 그다음.**

---

## 5. 복구 리허설 기록

복구 절차가 문서에만 있고 실제로는 동작하지 않는 사고를 막기 위해, 스냅샷 export → 유실 → import 복구를
**자동화 테스트로 매 실행 검증**한다(`tests/runtime.test.mjs`, TS를 실제 컴파일해 실행).

```bash
node --test "tests/*.test.mjs"
```

| 일시 | 방식 | 시나리오 | 결과 |
|---|---|---|---|
| 2026-09-02 | 자동(runtime 테스트) | KB 항목·룰 오버라이드 생성 → 전체 유실 → 백업본 복원 | 성공 · 건수·항목·오버라이드 일치 |
| 2026-09-02 | 자동(runtime 테스트) | 손상 스냅샷 6종(null·문자열·필드 누락 등) 복원 시도 | 전부 거부 · 기존 데이터 보존 |
| 2026-09-02 | 자동(runtime 테스트) | 무효 항목 섞인 스냅샷 복원 | 유효 1건만 반영 · 나머지 건너뜀 |
| 2027-01-01 | 확인 서버에서 손으로(파일 저장소, 가짜 자료) | 백업 받기 → 자료 지우기 → 백업으로 되살리기 → 다시 켜기 | 성공, 다시 켠 뒤에도 자료 있음 |

- 실제로 해 본 것은 위 2027-01-01 확인 서버의 파일 저장소까지다. 앞 판으로 코드 되돌리기는 해 보지 않았다.
- **미실시:** 운영 서버 대상 리허설. 콘텐츠 전체 교체를 동반하므로 **[승인 필요]**.
- 다음 리허설: 관리자 인증(`ADMIN_AUTH_REQUIRED=true`) 전환 시점에 운영 대상 1회.

---

## 6. 연락·에스컬레이션

| 상황 | 조치 |
|---|---|
| 서비스 다운 | Vercel 직전 배포 Promote → 원인 분석 |
| 콘텐츠 유실 | §3-1 |
| 개인정보 유출 의심 | 즉시 서비스 담당자 보고. 로그·모니터링에는 마스킹된 값만 남으나, 원본 유입 경로(입력 폼·상담 이관)를 우선 점검 |
| 고객 문의(특정 대화) | `x-request-id` 확보 → 로그 조회. 대화 본문은 로그에 없으므로 고객 동의 후 별도 확인 |

> 담당자·연락처·근무시간은 계약 확정 후 사람이 채운다(임의 기재 금지).

---

## 7. 고객 서버에 설치하고 넘기기 (B66, 2026-12-30)

앞의 0~6절은 Vercel 체험 사이트 운영 기준이다. 이 절은 **고객 서버에 따로 설치해 넘길 때** 순서다. 저장 폴더와 백업은 [docs/STORAGE.md](docs/STORAGE.md)가 원본이고, 여기서는 되풀이하지 않고 가리킨다. 값(비밀번호, 주소)은 이 문서에 적지 않는다.
한 설치는 고객사 한 곳이다. 문서를 올리는 곳(관리 콘솔)이 서버당 하나라서, 고객사마다 폴더와 프로세스를 따로 둔다(STORAGE.md 2절).

### 7-1. 필요한 것

| 항목 | 기준 |
|---|---|
| 서버 | Windows 또는 Linux 한 대. Node.js 18.17 이상(작업 확인은 24 에서 함) |
| 디스크, 메모리 | 프로그램 폴더 1GB 안팎(설치 후), 빌드할 때 여유 메모리 2GB 이상. 빌드는 따로 한 번만 하고 올려도 된다 |
| 네트워크 | 처음 `npm ci` 때 npm 저장소 접속. 이후 운영에는 바깥 접속이 필요 없다(대화 생성 AI 는 꺼져 있고 켜려면 승인이 필요하다) |
| 도메인 | 고객 홈페이지에 붙일 주소 하나(https). 위젯과 관리 콘솔이 같은 주소를 쓴다 |

### 7-2. 받아서 설치하기

```bash
git clone <저장소 주소> chatbot-<고객사>     # 또는 받은 압축 파일을 풀기
cd chatbot-<고객사>
npm ci
npm run build
```

`npm ci` 는 `package-lock.json` 그대로 깐다(`npm install` 로 바꾸지 않는다). 빌드는 몇 분 걸리고 끝나면 `.next` 폴더가 생긴다.

### 7-3. 환경 값 이름과 뜻

서버의 시작 스크립트에만 넣는다. 저장소나 문서에 적지 않는다.

| 이름 | 꼭 필요한가 | 뜻 |
|---|---|---|
| `CHAT_DATA_DIR` | 예 | 데이터 폴더. **빌드 폴더 밖**에 둔다(예: 고객사별 `C:\GOWON\data\chatbot-<고객사>`) |
| `ADMIN_TOKEN` | 예 | 관리자 비밀번호 역할. 아래 7-5 로 정한다 |
| `NODE_ENV` | 자동 | `npm run start` 가 `production` 으로 둔다. `CHAT_DATA_DIR` 와 함께 있으면 운영 서버로 보고 `ADMIN_TOKEN` 없이는 관리 화면을 막는다 |
| `PERSIST_PII` | 아니오(승인 후) | `true` 일 때만 상담 접수와 대화 기록을 파일에 쓴다. 7-6 |
| `TICKET_RETENTION_DAYS` | 아니오 | 끝난 상담의 대화와 접수 내용을 지우기까지의 날수. 기본 30, 1~365 |
| `EUM_APPLY_URL` 등 고객사 신청 주소 | 해당할 때 | 고객사 프리셋의 버튼 주소를 덮는다 |

켜기 전에 승인이 필요한 값(`CHAT_LLM_LIVE`, `KAKAO_CHANNEL_LIVE`, `NOTIFY_EMAIL_ENABLED` 등)은 위 「승인 대기 스위치」 절을 따른다. 설치 때는 켜지 않는다.

### 7-4. DB 만들기

DB 는 쓰지 않는다. 데이터 폴더에 JSON 파일로 저장한다(STORAGE.md 3절). 폴더는 처음 저장할 때 만들어지고, `npm run start` 를 돌리는 계정에 쓰기 권한이 있어야 한다.

### 7-5. 켜고 관리자 로그인 정하기

1. 관리자 비밀번호(`ADMIN_TOKEN`)를 정한다. 16자 이상, 다른 곳에서 쓰지 않는 값, 영문과 숫자가 섞인 임의 문자열. 비밀번호 관리 도구로 만들어 고객 담당자에게 따로(메신저 말고 전화나 대면) 전한다. 만든 사람이 복사해 두지 않는다.
2. 서버 시작 스크립트에 환경 값 두 개를 넣고 켠다(값 자리는 비워 둔 예):
   ```powershell
   $env:CHAT_DATA_DIR = '<데이터 폴더 경로>'
   $env:ADMIN_TOKEN   = '<위에서 정한 값>'
   npm run start -- -p <포트>
   ```
3. `https://<주소>/admin` 을 열고 비밀번호를 입력해 들어간다. 계정을 따로 만드는 단계는 없다. 비밀번호를 바꾸려면 시작 스크립트의 값을 바꾸고 서버를 다시 켠다. 연속 5번 틀리면 10분 잠긴다(7-9 참고).

### 7-6. 상담 저장 켜기와 30일 삭제

기본은 **꺼짐**이다. 상담 접수와 대화 기록은 서버를 다시 켜면 사라진다. 고객이 접수 내용을 남기기를 원하고 개인정보 처리 안내(`/privacy`)를 고객이 확인했을 때만 켠다.

1. 시작 스크립트에 `PERSIST_PII` = `true` 를 넣고 서버를 다시 켠다.
2. 데이터 폴더에 상담 접수와 대화 기록 파일이 생기고, 다시 켠 뒤에도 남는지 본다(`/api/health` 의 `dependencies.storage.piiApproved` 가 `true`).
3. **끝난 상담(완료, 취소)의 대화, 접수 내용, 요약, 메모는 끝낸 날부터 30일이 지나면 지워진다.** 접수번호, 상태, 시각만 남는다. 연락처는 끝낼 때 바로 지운다. 날수는 `TICKET_RETENTION_DAYS` 로 바꾼다. 지우는 일은 서버를 켤 때, 접수를 읽을 때, 그리고 한 시간마다 일어난다. 접수 변경은 응답하기 전에 파일에 쓰고, 개인정보 파일의 `.bak` 는 지금 파일과 같게 둔다. 폴더 백업(STORAGE.md 4절)에는 뜬 시점의 내용이 남으므로 백업 폴더도 30일 뒤 지운다. 옛 백업을 되살리면 기간이 지난 것은 켜는 즉시 다시 지워지지만, 백업 뒤에 끝낸 상담의 연락처는 되돌아온다.
4. 대화 기록(챗봇과 주고받은 말)은 날수가 아니라 **최근 500건**만 보관한다. 30일 삭제 대상이 아니다. 고객이 30일 삭제를 요구하면 대화 기록 파일을 지우는 방법을 따로 정해야 한다(남은 일).

### 7-7. 고객 홈페이지에 붙이는 한 줄

고객 홈페이지의 `</body>` 바로 앞에 한 줄을 넣는다.

```html
<script src="https://<설치 주소>/embed.js" async></script>
```

- 고객사 프리셋을 쓰는 경우 `data-tenant="<고객사 식별자>"` 를 더한다. 식별자는 소문자와 숫자만 되고, 한 글자라도 틀리면 상담창은 뜨지만 **기본 안내 자료**로 답한다. 관리 콘솔의 「상담창 설치」 화면이 맞는 줄을 보여 주니 복사해 쓴다.
- 위치는 `data-position`(`left`, `right`), 여백은 `data-offset`, 쌓임 순서는 `data-z` 로 바꾼다.
- 붙인 뒤 고객 홈페이지를 휴대폰과 PC 에서 열어 말풍선이 뜨고 답이 오는지 본다.

### 7-8. 됐는지 확인하기

| 확인 | 정상 |
|---|---|
| `https://<주소>/api/health` | `ok: true`, `dependencies.storage.driver` 가 `file`, `namespaces[]` 의 `admin` 이 `ok` 또는 `empty` |
| 관리 화면 로그인 | 비밀번호 없이 열리면 안 된다(환경 값 확인) |
| 관리 화면에서 답변 지식 하나 등록 → 서버 다시 켜기 → 그대로 있음 | 데이터 폴더에 `admin.json` 이 생김 |
| `SMOKE_BASE_URL=https://<주소> npm run smoke` | 종료코드 0 |

### 7-9. 매일 백업과 되살리기

STORAGE.md 4절 그대로다(데이터 폴더를 날짜 이름으로 복사, 관리 화면 「백업 다운로드」와 「백업 복원」). 복원은 지금 자료를 덮어쓰니 먼저 현재 상태를 내려받아 둔다(3-1절). 상담 저장을 켠 고객은 폴더 복사 백업에 접수 내용과 대화 기록 파일이 함께 들어가므로 백업 파일의 보관 위치와 기간도 고객에게 알린다.

### 7-10. 새 판 올리기와 되돌리기

1. 새 폴더에 새 판을 받아 `npm ci`, `npm run build` 를 한다(데이터 폴더는 그대로 둔다).
2. 서버를 멈추고 시작 스크립트의 폴더 경로를 새 폴더로 바꿔 켠다. 7-8 을 다시 확인한다.
3. 이상하면 시작 스크립트를 이전 폴더로 되돌려 켠다. 이전 폴더는 확인이 끝날 때까지 지우지 않는다.

### 7-11. 고장 났을 때

| 증상 | 볼 곳 | 할 일 |
|---|---|---|
| 상담창이 안 뜬다 | 고객 홈페이지의 `<script>` 주소, 브라우저 개발자 도구 | 주소와 https 를 맞춘다. 서버가 켜져 있는지 `/api/health` |
| 상담창은 뜨는데 엉뚱한 회사 안내가 나온다 | `data-tenant` 값 | 7-7 의 식별자를 맞춘다 |
| 관리 화면에 「설정이 끝나지 않아」 문구 | `ADMIN_TOKEN` | 시작 스크립트에 값을 넣고 다시 켠다 |
| 관리 화면 로그인이 잠긴다 | 연속 5번 틀림 | 10분을 기다리거나 서버를 다시 켠다 |
| 저장이 안 된다, `/api/health` 의 저장소가 `error` | `lastError` | 1-1절 |
| 다시 켰더니 지식이 기본으로 돌아갔다 | `CHAT_DATA_DIR` 경로와 권한 | 가장 최근 백업을 3-1절로 복원 |
| 다시 켰더니 상담 접수가 사라졌다 | `PERSIST_PII` | 꺼져 있으면 정상이다. 7-6 |

### 7-12. 고객에게 넘길 때 확인할 것

- [ ] 관리자 비밀번호를 전하고 고객 담당자가 로그인했다
- [ ] 고객 홈페이지에서 말풍선, 답, 상담원 연결 접수까지 해 보았다
- [ ] 답변 지식을 고객 자료로 채웠고 모르는 질문에 모른다고 답하는지 보았다
- [ ] 상담 저장을 켜기로 했는지(승인 포함), 30일 삭제를 고객에게 알렸다
- [ ] 백업 위치와 하루 1회 예약을 켰고, 복원을 한 번 해 보았다
- [ ] 이용약관, 개인정보처리방침(`/terms`, `/privacy`)에 고객 사업자 정보가 들어갔다(초안은 법률 검토 전)
- [ ] 장애 때 연락할 사람과 이 문서의 위치를 고객에게 알렸다

---

## 승인 대기 스위치 (build now, activate on approval)

코드는 완성되어 있고 **환경변수만 켜면 동작**한다. 켜기 전 확인 사항을 함께 적는다.
모든 값은 Vercel 환경변수로만 설정한다(코드·저장소에 시크릿을 두지 않는다).

### 1. LLM 생성 답변 — `CHAT_LLM_LIVE`

| 변수 | 기본값 | 설명 |
| --- | --- | --- |
| `CHAT_LLM_LIVE` | `false` | **[승인 필요]** `true` 여야 생성 모델을 호출한다. `false`면 네트워크 호출 자체가 없다 |
| `CHAT_LLM_PROVIDER` | `anthropic` | `anthropic` 또는 `openai`(OpenAI 호환 엔드포인트 포함) |
| `CHAT_LLM_MODEL` | 프로바이더 기본값 | 모델 식별자 |
| `ANTHROPIC_API_KEY` / `OPENAI_API_KEY` | 없음 | 없으면 호출 없이 `not_configured` 로 실패 → 결정적 폴백 |
| `CHAT_LLM_BASE_URL` | 프로바이더 기본값 | 사설 게이트웨이 사용 시 |
| `CHAT_LLM_MAX_INPUT_CHARS` | `6000` | 초과분은 **오래된 턴부터** 버린다(마지막 질문은 보존) |
| `CHAT_LLM_MAX_OUTPUT_TOKENS` | `400` | 생성 상한 |
| `CHAT_LLM_TIMEOUT_MS` | `8000` | 초과 시 `timeout` 처리 |
| `CHAT_LLM_RETRIES` | `1` | 429·5xx·네트워크 오류에만 재시도(4xx는 재시도 안 함) |
| `CHAT_LLM_MAX_CALLS_PER_MINUTE` | `60` | 인스턴스당 비용 안전장치 |
| `CHAT_LLM_MAX_CALLS_PER_DAY` | `200` | 하루(한국 시간) 호출 상한. 재시도도 센다. `0` 이면 부르지 않는다 |
| `CHAT_LLM_MAX_CALLS_PER_MONTH` | `3000` | 한 달(한국 시간) 호출 상한. `0` 이면 부르지 않는다 |

동작 보장:

- 근거 자료(연관 FAQ)가 없으면 **생성하지 않는다**(환각 방지). 룰·KB 답변은 LLM을 거치지 않는다.
- 실패하면 LLM이 꺼져 있을 때와 **동일한 결정적 폴백 답변**이 나가고, 사유는 구조화 로그에 `llm_<사유>` 로 남는다.
- 성공한 답변에는 AI 생성 고지가 붙는다.
- 연속 실패가 쌓이면 30초간 호출을 차단한다(서킷). `/api/health` 로 상태 확인.
- 하루나 한 달 상한을 넘으면 더 부르지 않고 같은 결정적 폴백 답변이 나간다. 로그에는 `llm_daily_limit`, `llm_monthly_limit` 로 남는다.
- 호출 건수는 `CHAT_DATA_DIR` 을 정한 설치에서 `llmusage.json` 에 남아 다시 켜도 이어 센다(건수와 날짜만, 질문과 답은 없다). 정하지 않으면 메모리로만 세어 다시 켤 때 0 이 된다.

켜기 전 점검: ① 키가 환경변수에만 있는가 ② 월 비용 상한을 프로바이더 콘솔에서 걸었는가
③ 분당, 하루, 한 달 호출 상한이 예상 트래픽과 예산에 맞는가 ④ 개인정보 마스킹 동작을 스테이징에서 눈으로 확인했는가.

### 2. 카카오 채널 웹훅 — `KAKAO_CHANNEL_LIVE` · 서명

| 변수 | 기본값 | 설명 |
| --- | --- | --- |
| `KAKAO_CHANNEL_LIVE` | `false` | **[승인 필요]** 채널 실연동 표시 |
| `KAKAO_SKILL_TOKEN` | 없음 | 설정 시 `x-skill-token` 일치 필수(상수 시간 비교) |
| `KAKAO_WEBHOOK_SECRET` | 없음 | 설정 시 HMAC 서명 검증 필수 |
| `KAKAO_SIGNATURE_REQUIRED` | `false` | `true` + 시크릿 없음 → **전면 차단**(설정 누락을 조용한 무방비로 두지 않는다) |

서명 규격: `HMAC-SHA256(secret, "v1:" + timestamp + ":" + 원문본문)` 의 hex.
헤더는 `x-kakao-signature`(`v1=` 접두 허용) · `x-kakao-timestamp`(초 또는 밀리초). 허용 시간창 ±5분.

재시도(중복 전달): 같은 이벤트가 다시 오면 대화 엔진을 **다시 돌리지 않고** 이전 응답을 그대로 반환한다
(티켓 중복 접수·대화 로그 중복 방지). 판정 캐시는 인스턴스 단위 60초 — 전역 멱등은 공유 저장소 도입 후 **[승인 필요]**.

상태 확인: `GET /api/kakao/webhook` → `live`, `signature.configured`, `signature.required` (시크릿 값은 노출하지 않는다).

### 3. 관리자 인증 — `ADMIN_AUTH_REQUIRED`

| 변수 | 기본값 | 설명 |
| --- | --- | --- |
| `ADMIN_AUTH_REQUIRED` | `false` | **[승인 필요]** `true` 면 모든 관리 API에 토큰 요구. `ADMIN_TOKEN` 미설정 시 전면 차단 |
| `ADMIN_TOKEN` | 없음 | 관리 토큰. 비교는 상수 시간 |
| `ADMIN_LOCK_THRESHOLD` | `5` | 연속 실패 이 횟수에서 잠금 |
| `ADMIN_LOCK_MINUTES` | `10` | 잠금 지속 시간(분) |

잠금은 **토큰을 실제로 제시한 실패**만 센다. 성공하면 즉시 해제되고, 잠긴 동안 추가 실패는 잠금을 연장하지 않는다.
잠금 범위는 인스턴스 단위(IP 기준) — 전역 공유는 공유 저장소 도입 후 **[승인 필요]**.

운영자가 잠금에 걸렸을 때: 잠금 시간이 지나면 자동 해제된다. 즉시 해제가 필요하면 재배포(인스턴스 교체)로 초기화된다.

**로그인 화면에 「관리자 인증 설정이 끝나지 않아 로그인할 수 없습니다」가 뜰 때**: `ADMIN_AUTH_REQUIRED=true` 인데 `ADMIN_TOKEN` 이 비어 있다. 화면은 어느 환경변수가 비었는지 말하지 않는다(DS 29-3 — 거절 문장에 설정 이름을 싣지 않는다) — 배포 환경변수에서 `ADMIN_TOKEN` 을 설정하고 재배포하면 풀린다. 둘 중 하나만 설정된 상태는 관리 API **전면 차단**이 정상 동작이다(설정 누락을 개방으로 바꾸지 않는다).

### 4. 파트너 담당자 로그인(partner_admin) — `PARTNER_PORTAL_ENABLED`

| 변수 | 기본값 | 설명 |
| --- | --- | --- |
| `PARTNER_PORTAL_ENABLED` | `false` | **[승인 필요]** `true` 여야 파트너 토큰을 조회한다. `false`면 파트너 토큰은 존재해도 무시된다 |
| `PARTNER_TOKENS` | 없음 | `PTR-0001:토큰,PTR-0002:토큰2` 형식. 토큰은 **16자 이상**이어야 하며 짧거나 형식이 틀리면 조용히 버려진다 |
| `PARTNER_DEFAULT_FEE_RATE_BP` | 없음 | 파트너별 수수료율이 없을 때의 기본값(bp). 미설정이면 `null` = "미설정"으로 표시하고 정산 금액을 산출하지 않는다 |

권한 범위:

- 파트너 담당자는 **읽기 전용**이다(등록·수정·삭제는 403). 귀속·계약 정보를 파트너가 직접 고치면 정산 근거의 신뢰가 무너진다.
- 조회 범위는 요청 파라미터와 무관하게 자기 파트너로 **강제 고정**된다(`lib/rbac.scopeAccountFilter` 한 관문).
- 관리 콘솔은 조회 전용 계정에서 쓰기 UI를 감추고 안내 문구를 띄운다(서버는 별도로 403으로 막는다).

켜기 전 점검: ① 토큰을 파트너별로 다르게 발급했는가 ② `ADMIN_TOKEN` 과 다른 값인가
③ `/api/health` 의 `flags.partnerPortal.credentials` 수가 예상과 맞는가(값은 노출되지 않는다) ④ 파트너 계정으로 로그인해 **다른 파트너 고객사가 보이지 않음**을 확인했는가.

### 5. 정산 리포트

`GET /api/admin/settlement?month=YYYY-MM[&partnerId=PTR-0001][&format=csv]`

산출 규칙(모두 **입력된 값만** 사용한다):

- 대상 = 계약 상태(`contracted`) + 계약일이 기간 말일 이전인 파트너 귀속 고객사.
- 수수료 = 월 이용료(`monthlyFeeKrw`, 사람이 계약서 보고 입력) × 수수료율(bp) ÷ 10000, **원 단위 절사**.
- 월 이용료나 수수료율이 없으면 **0원으로 계산하지 않고** 미산출로 남기고 합계에서 제외한다. 합계는 `partial: true` 로 표시된다.
- 해지일을 기록하지 않으므로 기간 중 해지분은 현재 상태 기준으로 제외된다(리포트 주석에 명시).
- CSV 내보내기는 감사 로그(`settlement.export`)에 남는다.

**이 리포트는 산출 근거 자료이며 청구서가 아니다.** 실제 청구·지급은 계약서 확정 후 **[승인 필요]**.
