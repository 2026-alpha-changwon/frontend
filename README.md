# 먼저가요, 창원

React, TypeScript, Vite로 만든 창원 복지 사례관리 프론트엔드입니다. 현재 배정된 가상 대상자와 업무 기록을 개발 서버에서 조회합니다. 계획 검토, 현장 기록, 혜택 지원 행동과 기관 연계 처리는 같은 서버에 저장됩니다. [배포된 API 명세](https://haeyoenupi.tail2927aa.ts.net/docs)

## 실행

Node.js 22.12 이상에서 실행합니다. 테스트는 Node.js 24에서 확인할 수 있습니다.

```sh
npm ci
npm run dev
```

개발 서버와 로컬 Vite 미리보기는 같은 출처의 `/api` 요청을 `https://haeyoenupi.tail2927aa.ts.net`으로 전달합니다. Vite를 실행하는 컴퓨터에서 해당 호스트에 연결할 수 있어야 합니다. 배포한 정적 사이트에서는 브라우저가 기본 API 주소로 직접 요청하므로 백엔드의 `CORS_ORIGINS`에 프론트엔드 출처가 필요합니다. 자체 역방향 프록시가 있으면 빌드 시 `VITE_API_BASE_URL=/api`로 지정할 수 있습니다.

```sh
node --test tests/*.test.mjs
npm run build
npm run preview
```

## 화면과 데이터

| 화면 | 데이터 |
| --- | --- |
| 내 업무 | 선택한 주간의 대시보드, 배정 목록, 주간 계획과 창원 도심의 현재 날씨 |
| 대상자 관리 | 이름·대상자 번호 검색, 행정동·위험도·혜택·미확인 조건, 상세, 위험점수와 근거, 통합 이력 |
| 방문·전화 계획 | 주간 계획과 오늘의 확정 방문, 추천 생성, 확정·보류·일정 변경, 현장 기록 연결 |
| 혜택·기관 연계 | 서버의 신청 안내와 지원 상태, 근거 연락별 기관, 배정 대상자에게서 보낸 요청, 기관 수신함과 처리 이력 |
| 지역 현황 | 창원시 5개 구·55개 읍면동 주민등록 인구, 구별 복지 지표, 공개 시설·정류장 지도. 개발 서버의 가상 배정 현황은 별도 집계 |
| 주간 보고 | 현재 배정 대상자의 기간별 이력과 연계 목록을 모든 페이지까지 조회하여 집계. 확인 실패·거부, 반복 확인과 혜택 행동을 구분 |

기본 설정에서는 쿠키 없이 공통 담당자를 사용합니다. 수신함 처리 권한은 백엔드가 지정한 개발 수신 담당자에게 적용됩니다. 화면 나가기는 이 브라우저의 업무 화면을 닫습니다.

조회 오류는 재시도할 수 있고, 빈 명단과 빈 주간은 그대로 표시됩니다. 저장 요청은 폼 내용과 버전에 해당하는 요청 키를 사용합니다. 이전 브라우저 데모의 수동 입력 기록은 서버에 자동 전송되지 않습니다.

현장 기록을 저장하면 기록 번호와 연락 시각, 다음 확인일, 위험점수 계산 상태를 표시합니다. 같은 입력의 재시도에는 같은 요청 키를 사용합니다. 다른 사람이 기록을 바꾼 경우에는 입력 중인 양식을 유지한 채 최신 정보와 비교합니다. 필수 문항에 응답해야 하는 실패·거부 기록은 서버가 허용한 미확인 응답을 사용합니다. 성공 시 고른 답변을 실패 기록에 복사하지 않습니다.

## 요청과 저장 처리

- [api.ts](src/api.ts)에서 HTTP 요청, 응답 오류, 페이지 순회를 처리합니다. [workspace.ts](src/workspace.ts)에서는 대상자별 이력과 연계 요청을 모아 주간·월간 집계에 전달합니다.
- 현장 기록을 저장할 때 보내는 값은 [contactPayload.ts](src/contactPayload.ts)에서 구성합니다. 서버 자료가 변경됐을 때 기존 답변을 유지할 기준은 [ContactConflict.tsx](src/ContactConflict.tsx)에 있습니다.

## 백엔드 기능 연결

새 기능의 경로와 필드명은 프론트에서 정한 연결안입니다. 실제 서버 명세를 받으면 [연동 설정](src/integration.ts)의 `routes`, `transport`, `decode`에서 각각 경로, 요청·인증, 응답을 맞춥니다. 기존 응답 봉투는 `{data, error}`입니다. 변경된 혜택과 계획 요청은 같은 파일의 `benefitLink`, `reviewFields`에서 조정합니다. API 주소는 `VITE_API_BASE_URL`로 변경할 수 있습니다.

1. [.env.example](.env.example)을 참고해 프론트엔드 루트의 `.env.local`에 지원되는 기능만 지정합니다. 예를 들어 특보와 혜택 연락 연결이 배포됐다면 `VITE_API_FEATURES=weather,benefitContact`로 설정합니다.
2. Vite를 다시 시작합니다. 배포용 설정을 바꿨다면 다시 빌드합니다. Vite 환경변수는 브라우저에 노출되므로 비밀번호나 토큰을 넣지 않습니다.
3. 연결된 기능의 정상 응답, 빈 결과, 권한 거부, 오류 후 재시도를 확인합니다. 기존 화면의 가상 데이터 검사는 유지합니다. 조회 실패 시 임의의 사례나 다른 지역의 자료로 대체하지 않습니다.

| 설정 이름 | 요청 또는 추가 필드 | 화면이 기대하는 응답과 동작 |
| --- | --- | --- |
| `auth` | `POST /auth/login`에 username, password. `GET /auth/session`, `POST /auth/logout`, 관리자용 `GET /users/assignments` | [Session](src/Session.tsx)의 user, role, organization, regions, scopes, expires_at. 쿠키 세션과 401 재인증을 가정합니다. 관리자는 배정 집계, 연계 처리자는 수신함만 읽습니다. 담당자별 권한은 서버에서도 검사해야 합니다. |
| `weather` | `GET /weather/alerts?region_id=…` | [Weather](src/WeatherPanel.tsx)의 collection_status, last_success_at, source_label, reference_at, alerts. 정상 수집 상태일 때만 특보 없음을 표시합니다. 일반 날씨는 이 설정과 무관하게 조회합니다. |
| `regions` | `GET /regions/overview` | [Overview](src/RegionalData.tsx)의 districts와 dongs에 코드, 지표, 출처, 시설, 검증 여부를 포함합니다. 시설 미제공은 null, 조회 결과 없음은 빈 배열입니다. 연결하면 지역 현황과 계획의 공개시설 화면 모두 서버 자료를 사용합니다. |
| `weekly` | `GET /reports/weekly?week_start=…&month=…&scope_id=…` | [Report](src/reporting.ts)에 맞춥니다. 허용 범위 선택지는 세션의 scopes입니다. scope_id 생략 시 전체 허용 범위입니다. 집계 전용 사용자는 evidence를 생략합니다. |
| `benefitContact` | 기존 혜택 행동 POST에 `contact_id` 추가 | 같은 대상자의 성공한 연락만 선택합니다. 별도 상담은 null입니다. 이력에 연결 번호가 없을 때 명시적인 별도 상담은 `contact_link_status=SEPARATE`로 구분하며 과거 기록은 연결 미확인으로 남깁니다. |
| `successReason` | 기존 연락 POST에서 성공 시에도 `no_action_reason` 입력 허용 | 성공 사유 저장과 이력 반환을 지원하는 배포본에서 켭니다. 실패·거부 사유는 기본 설정에서도 입력합니다. |
| `basisReview` | 기존 계획 검토 POST에 `basis_reviewed`와 제공된 `recommendation_version` 추가 | 확인란은 기본 해제 상태입니다. 확정·일정 변경 때만 전송하고 보류와 단순 열람은 제외합니다. 확인자와 확인시각은 서버가 기록합니다. |
| `nextCheck` | `GET /clients/{id}/next-check`와 같은 경로의 POST | [Check](src/ContactForm.tsx)의 status, client_version, contact_id, recommended_check_date, reason, basis, as_of_at, rule_version. 유효한 권장일을 담당자가 명시적으로 적용할 때만 버전과 요청 키를 포함해 저장합니다. |

### 기존 응답에 필드가 추가되는 기능

- 체크리스트 문항 수와 선택지는 `contact-form`을 따릅니다. 계획은 서버 순서와 추천 점수를 그대로 쓰고 `needs_benefit_review`와 `recommendation_reason`을 표시합니다. 오늘 방문의 검증된 정류장과 도보 안내는 [Visit.access](src/CaseLists.tsx)에 맞춥니다.
- 혜택은 `precheck_status`, `application_timing`, `income_check_status`, `jurisdiction` 및 `guidance`의 기준일과 검증 상태를 표시합니다. 수급 확인 후에는 일반 변경을 막습니다. 수급 정정이 지원되는 경우만 별도 양식에서 `RECEIPT_CORRECTED`와 근거, 일시, 사유를 제출합니다.
- 기관 조회의 `suggestions`는 [Suggestion](src/ReferralForm.tsx) 형식을 따릅니다. 성공 연락의 위험 발견 응답과 대조할 수 있도록 문항 ID 목록 또는 이력과 일치하는 문항 코드를 제공합니다. 등록된 기관과 업무가 일치할 때만 추천을 채울 수 있습니다. 담당자가 검토 후 제출합니다.

### 주간·월간 검증 기준

- 통합 보고가 꺼져 있으면 현재 배정 명단과 주간 이력을 조회합니다. 월간 지원은 월 전체를 별도로 조회합니다. 위기 최초 저장일 기준 모집단과 주초 명단을 이 자료에서 추정하지 않습니다.
- 통합 보고는 한국 월요일 0시에 유효 점수 인원의 상위 20%를 올림한 고정 명단에 대해 고유 성공 인원을 받습니다. 근거 검토율의 분모는 계획별 마지막 유효 확정입니다. 과거 검토 여부가 누락된 경우 미측정으로 표시합니다.
- `crisis_referrals`는 위기를 처음 저장한 주간으로 묶어 전달합니다. 최초 저장부터 첫 접수까지 72시간 이내인지 판정한 뒤 표시용 시간을 반올림합니다. 다음 주 접수도 포함하고 미접수, 초과 미접수, 접수 전 반려, 누락, 역전을 구분합니다. 서버가 이미 집계했다면 `handoff`만 전달해도 됩니다.
- 공유 서버에 기록을 만들지 않고 `node --test tests/*.test.mjs`로 권한별 메뉴, 요청 필드, 화면 렌더링, 중복 방지, 집계 경계를 확인합니다. 실제 저장·재인증·인쇄는 배포 대상에서 별도로 확인합니다.

## 지도와 날씨

[네이버 클라우드 Maps](https://navermaps.github.io/maps.js.ncp/docs/tutorial-1-Getting-Client-ID.html)에서 Dynamic Map을 사용하는 애플리케이션을 등록하고 Web 서비스 URL에 프론트엔드 접속 주소를 등록합니다. 로컬 기본값은 `http://127.0.0.1`입니다. 포트와 경로는 제외합니다. 배포 도메인은 별도로 등록합니다.

`.env.local`에 공개 Client ID를 넣고 개발 서버를 다시 시작합니다. 정적 배포는 빌드 전에 같은 환경변수를 지정합니다. Client Secret은 프론트엔드에 넣지 않습니다.

```dotenv
VITE_NAVER_MAP_CLIENT_ID=발급받은_공개_Client_ID
```

- 지역 현황이나 방문·전화 계획의 공개 시설 목록에서 시설을 고르면 네이버 지도에 해당 시설과 가까운 정류장 3곳이 표시됩니다. 번호 마커와 정류장 목록은 같은 항목을 선택합니다. 인증 정보가 없거나 지도를 불러오지 못하면 공개 좌표 배치도와 네이버 지도 링크를 사용할 수 있습니다.
- 직선거리는 공개 좌표로 계산합니다. 실제 보행 경로는 네이버 지도의 도보 길찾기에서 확인합니다. 지도와 날씨 서비스로 대상자 이름, 주소, 위치, 담당자 ID를 보내지 않습니다.
- 내 업무에서 [Open-Meteo](https://open-meteo.com/en/docs)의 창원 도심 지점(35.228, 128.682) 기상 모델 데이터를 한국 시각 기준 15분마다 갱신합니다. 현재 기온, 체감온도, 습도, 풍속과 오늘의 예상 최저·최고 기온을 표시합니다. 이전 날짜나 30분이 지난 응답은 표시하지 않습니다. [무료 API 이용 조건](https://open-meteo.com/en/terms)은 비상업적 사용입니다.
- 기상특보는 기상청 확인 링크와 기존 서버의 `weather` 설정을 사용합니다. 모델 예측값을 특보나 개인 위험점수에 사용하지 않습니다.

## 공개 지역 자료

기본 화면은 아래 기준일의 공개자료를 사용합니다. 정적 자료를 갱신할 때는 원본을 교체하고 표 구조와 기준일을 확인한 후 스크립트를 실행합니다. `regions`를 켜면 서버의 구·동 정보와 시설 목록을 사용합니다.

| 자료 | 기준과 범위 | 생성 스크립트 및 입력 순서 |
| --- | --- | --- |
| 주민등록 인구 | 2026년 6월 말, 창원시 5개 구 55개 읍면동. 행정안전부와 KOSIS의 같은 달 자료를 대조 | `scripts/import-city-population.py`에 통반 단위 주민등록 인구, 도로명별 주민등록 인구, 읍면동별 5세 단위 고령인구 CSV 전달 |
| 복지 지표 | KOSIS 2025년 가구, 2024년 노인여가복지시설. 시·구 합계만 제공 | `scripts/import-district-welfare.py`에 연령별 1인가구, 고령자 일반가구, 노인여가복지시설 CSV 전달 |
| 시설과 정류장 | 2025~2026년 경로당·마을회관·그늘막쉼터·건강증진센터 1,377건. SGIS 2025년 6월 읍면동 경계와 대조하고 2025년 말 정류장 3,526곳 중 시설별 가장 가까운 3곳 계산 | `python scripts/import-city-facilities.py ../자료 ../changwon/tmp/public-15037805.csv` |
| 성산구 추가 자료 | 급식소·노인교실 4곳 및 구별 고령자통계, 횡단보도, [경로당 명부](https://www.data.go.kr/data/3077748/fileData.do) | `scripts/import-public-data.ps1`, `scripts/import-public-access.py` |

시설 목록은 위치와 구역이 일치하지 않는 3건과 중복 1건을 제외했습니다. 같은 주소의 서로 다른 시설은 분리했습니다. 연도·출처가 다른 공식 시설 통계와 지도 목록의 수가 다를 수 있습니다. 읍면동 단위 자료가 없는 경우 구 전체 기준을 명시하거나 자료 없음으로 표시합니다.
