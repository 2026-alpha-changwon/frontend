import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

const vite = await createServer({
  configFile: false,
  optimizeDeps: { noDiscovery: true },
  server: { middlewareMode: true, hmr: false, watch: null },
  appType: 'custom'
});

after(() => vite.close());

const load = name => vite.ssrLoadModule('/src/' + name);
const html = (component, props) => renderToStaticMarkup(createElement(component, props));
const { factorWidth, Review } = await load('ServerWorkspace.tsx');
const { ContactForm, ContactReceipt, retainAnswers } = await load('ContactForm.tsx');
const { CaseFacts, EventDetail } = await load('CaseEvidence.tsx');
const { eligibleSuggestions, BenefitCard } = await load('ServerServices.tsx');

const { AreaComparison, WeatherCard, WeatherPreview, FacilityDirectory } = await load('RegionalData.tsx');

const { pagesFor } = await load('Session.tsx');
const { attemptFor } = await load('serverShared.tsx');
const { ClientList, PlansPage, VisitSummary } = await load('CaseLists.tsx');
const { ReportDetails } = await load('WeeklyReport.tsx');
const { contactBody } = await load('workspace.ts');
const at = '2026-12-07T08:44:00+09:00';
const week = '2026-12-07';

const client = {
  id: 'id',
  name: '테스트',
  region: { name: '배정 동', district_name: '배정 구' },
  organization: { name: '담당 기관' },
  workers: [],
  last_attempt_at: '2026-12-11T11:00:00+09:00',
  last_success_at: at,
  next_check_date: '2026-12-15',
  risk: {
    score: 80,
    grade: 'HIGH',
    calculation_status: 'COMPLETE',
    completeness: 'COMPLETE'
  }
};

const plan = {
  plan_id: 'p',
  client_id: 'id',
  review_status: 'RECOMMENDED',
  score: 40,
  rank: 5,
  batch_as_of_at: at,
  last_success_at: at,
  channel: 'PHONE',
  recommended_channel: 'PHONE',
  needs_benefit_review: true,
  recommendation_reason: '확인할 혜택이 있습니다'
};

const noop = () => { };

test('정규화 수치와 미산정의 표시 폭', () => {
  assert.deepEqual([-5, 0, 40, 80, 100, 102, null, NaN].map(factorWidth), ['0%', '0%', '40%', '80%', '100%', '100%', null, null]);
});

test('최신 점수와 계획의 추천 당시 점수, 연락 시도와 성공 시점을 섞지 않는다', () => {
  const props = {
    clients: { value: [client] },
    plans: { value: [plan] },
    week,
    revision: 0,
    retry: noop,
    open: noop
  };
  const list = html(ClientList, { ...props, initialFilter: '', pick: noop });
  const plans = html(PlansPage, { ...props, onSaved: noop, onWeek: noop });
  for (const text of ['80점', '최근 연락 시도', '최근 성공 확인', '2026-12-11 11:00', '2026-12-07 08:44', '다음 확인일', '2026-12-15']) assert.ok(list.includes(text), text);
  for (const text of ['40점', '추천 당시 점수', '2026-12-07 08:44', '혜택 확인 필요', plan.recommendation_reason]) assert.ok(plans.includes(text), text);
  assert.doesNotMatch(plans, /80점/);
});

test('권한 제한과 결측은 제공된 원문을 숨기며 0과 거짓은 유효하다', () => {
  const d = {
    ...client,
    age: 0,
    address: '숨길 주소',
    phone_masked: '010-****-1111',
    location: { latitude: 0, longitude: 0 },
    profile: { fall_history: false, health_flags: ['기록 노출 금지'] },
    field_info: {
      address: { status: 'RESTRICTED' },
      'profile.health_flags': { status: 'MISSING', reason: '검토 대기', checked_at: at }
    }
  };
  const result = html(CaseFacts, { d });
  for (const text of ['0세', '아니요', '0, 0', '권한 제한', '자료 누락', '검토 대기', '010-****-1111', '2026-12-07 08:44']) assert.ok(result.includes(text), text);
  assert.doesNotMatch(result, /숨길 주소|기록 노출 금지/);
  assert.doesNotMatch(html(CaseFacts, {
    d: { ...d, field_info: { profile: { status: 'RESTRICTED' } } }
  }), /기록 노출 금지/);
});

const questions = Array.from({ length: 7 }, (_, i) => ({
  question_id: 'id' + i,
  question_code: 'Q' + i,
  label: '문항 ' + i,
  is_required: true,
  allowed_answers: ['NO_RISK', 'UNCONFIRMED', 'RISK_FOUND']
}));

const sheet = {
  client_version: 10,
  version_code: 'v2',
  checklist_version_id: 'check',
  name: '확인',
  questions
};

test('제공된 문항 수와 선택지를 사용하며 실패·거부에는 성공 응답과 위기 표시를 보내지 않는다', () => {
  const props = { client, sheet, week, done: noop };
  const result = html(ContactForm, props);
  assert.equal(result.match(/확인 결과 선택/g).length, 7);
  assert.match(result, /success_reason/);
  assert.equal(html(ContactForm, {
    ...props,
    sheet: { ...sheet, questions: questions.slice(0, 1) }
  }).match(/확인 결과 선택/g).length, 1);
  const f = new FormData();
  f.set('success_reason', '별도 조치 없음');
  f.set('reason', '부재');
  f.set('crisis', 'on');
  f.set('at', '2026-12-07T10:00');
  f.set('id0', 'UNCONFIRMED');
  const body = contactBody(f, sheet, 'SUCCESS');
  assert.equal(body.no_action_reason, '별도 조치 없음');
  assert.deepEqual(body.answers, [{ question_id: 'id0', answer_code: 'UNCONFIRMED' }]);
  const refused = contactBody(f, sheet, 'REFUSED');
  assert.deepEqual(refused.answers, questions.map(q => ({ question_id: q.question_id, answer_code: 'UNCONFIRMED' })));
  assert.equal(refused.crisis_detected, null);
  assert.equal(refused.no_action_reason, '부재');
});

test('새 양식에서 뜻이 바뀐 문항과 폐기된 선택지만 다시 묻는다', () => {
  const next = {
    ...sheet,
    questions: [questions[0], { ...questions[1], label: '새 질문' }, { ...questions[2], allowed_answers: ['NO_RISK'] }]
  };
  assert.deepEqual(retainAnswers(sheet, next, {
    id0: 'UNCONFIRMED',
    id1: 'RISK_FOUND',
    id2: 'RISK_FOUND',
    id4: 'NO_RISK'
  }), { id0: 'UNCONFIRMED' });
});

test('연락 저장과 혜택은 독립된 요청 키를 쓰며 재시도는 같은 키를 쓴다', () => {
  const contact = attemptFor('/contacts', { expected_version: 1 });
  const benefit = attemptFor('/benefits/b/actions', { contact_id: 'c' }, contact);
  assert.notEqual(contact.key, benefit.key);
  assert.equal(attemptFor('/benefits/b/actions', { contact_id: 'c' }, benefit).key, benefit.key);
  assert.notEqual(attemptFor('/contacts', { expected_version: 2 }, contact).key, contact.key);
  const receipt = html(ContactReceipt, {
    saved: {
      ...client,
      contact_id: 'contact-42',
      result: 'SUCCESS',
      occurred_at: at,
      channel: 'PHONE',
      calculation_status: 'PENDING'
    },
    clientId: 'id',
    open: noop
  });
  assert.doesNotMatch(receipt, /contact-42/);
  assert.match(receipt, /계산 대기/);
  assert.doesNotMatch(receipt, /계산 완료/);
});

test('현장 문답, 혜택 전후 상태, 기관 결과별로 이력을 펼쳐 볼 수 있다', () => {
  const event = { summary: '이력', occurred_at: at };
  const view = (event_type, detail) => html(EventDetail, { event: { ...event, event_type, detail }, open: noop });
  assert.match(view('CONTACT', {
    answers: [{ question_id: 'q', question_text: '낙상', answer_code: 'RISK_FOUND' }]
  }), /위험 발견/);
  const benefit = view('BENEFIT', {
    action: 'APPLICATION_ASSISTED',
    before_state: { support_status: 'GUIDED' },
    after_state: { support_status: 'APPLIED' }
  });
  assert.match(benefit, /안내 완료.*신청 완료/);
  assert.match(benefit, /혜택 상세 보기/);
  assert.match(benefit, /연결 미확인/);
  assert.match(view('REFERRAL_STATUS_CHANGE', {
    requested_action: '조치',
    current_result: '완료 기록'
  }), /완료 기록.*연계 상세 보기/);
});

test('수급 확정은 변경을 차단하고 검토일, 자료 기준일과 검증 상태를 각각 표시한다', () => {
  const entry = {
    name: '신청 제도',
    benefit_id: 'x',
    version: 2,
    is_active: true,
    receipt_status: 'CONFIRMED',
    receipt_verified_at: at,
    receipt_evidence: '기관 회신',
    action_history: [],
    guidance: {
      rule_version: 'rule-9',
      source_status: 'UNVERIFIED',
      reviewed_at: at,
      reference_date: '2026-11-30',
      source_url: 'javascript:forbidden'
    }
  };
  const result = html(BenefitCard, { entry, path: '/benefits', done: noop });
  for (const text of ['수급 중', '기관 회신', 'rule-9', '검증 전', '2026-11-30', '2026-12-07 08:44']) assert.ok(result.includes(text), text);
  assert.doesNotMatch(result, /지원 행동 저장|javascript:/);
  const linked = html(BenefitCard, {
    entry: { ...entry, receipt_status: 'UNKNOWN' },
    contacts: [{ id: 'phone-3', channel: 'PHONE', at }],
    initial: 'phone-3',
    path: '/benefits',
    done: noop
  });
  assert.match(linked, /phone-3/);
  assert.match(linked, /별도 상담/);
});

test('추천 근거 검토는 확정 시에만 표시하고 처음에는 선택하지 않는다', () => {
  const props = { p: plan, done: noop };
  const result = html(Review, props);
  assert.match(result, /name="evidence_reviewed"/);
  assert.doesNotMatch(result, /checked=""/);
  assert.doesNotMatch(html(Review, { ...props, p: { ...plan, review_status: 'CONFIRMED' } }), /name="evidence_reviewed"/);
});

test('성공 연락의 위험 발견 항목에 대응하는 관내 기관만 중복을 제거해 추천한다', () => {
  const orgs = [{ id: 'org', services: [{ service_type: 's' }] }];
  const contact = {
    detail: {
      result: 'SUCCESS',
      answers: [
        { question_code: 'fall', answer_code: 'RISK_FOUND' },
        { question_code: 'mobility', answer_code: 'UNCONFIRMED' }
      ]
    }
  };
  const s = {
    target_organization_id: 'org',
    service_type: 's',
    question_codes: ['fall'],
    reason: '낙상'
  };
  const result = eligibleSuggestions(contact, orgs, [
    s,
    { ...s, reason: '두 번째 이유' },
    { ...s, service_type: 'other' },
    { ...s, target_organization_id: 'outside' },
    { ...s, question_codes: ['mobility'] }
  ]);
  assert.equal(result.length, 1);
  assert.match(result[0].reason, /두 번째 이유/);
  assert.deepEqual(eligibleSuggestions({ detail: { ...contact.detail, result: 'FAILED' } }, orgs, [s]), []);
});

test('기상 특보 미발효, 발효, 수집 지연과 실패를 구분한다', () => {
  const view = (fetch_status, active_alerts = []) => html(WeatherCard, {
    data: {
      fetch_status, active_alerts, alert_status: active_alerts.length ? 'ACTIVE' : 'NONE',
      supported_types: ['COLD', 'HEAT'], last_success_at: at, area_name: '창원'
    }
  });
  assert.match(view('SUCCESS'), /특보 없음/);
  assert.match(view('SUCCESS', [{ alert_id: 'a', kind: 'COLD', severity: 'ADVISORY' }]), /한파 주의보 \(발효\)/);
  for (const status of ['DELAYED', 'FAILED', 'UNAVAILABLE']) {
    const result = view(status);
    assert.match(result, /확인 불가/);
    assert.doesNotMatch(result, /특보 없음/);
  }
});

test('오늘 방문 목록은 처리 상태를 표시하고 대상자 좌표를 노출하지 않는다', () => {
  const visit = { region_name: '석전동', execution_status: 'CONFIRMED', location: null };
  assert.match(html(VisitSummary, { visit }), /석전동 · 확인 완료 · 위치 정보 없음/);
  const result = html(VisitSummary, { visit: {
    ...visit, execution_status: 'CONTACT_FAILED', location: { latitude: 35.217, longitude: 128.675 }
  } });
  assert.match(result, /연락 실패.*주변 시설과 정류장/);
  assert.doesNotMatch(result, /35\.217|128\.675|href=/);
});

test('검증된 공개 좌표와 경로만 연결하고 누락된 지표에는 순위를 붙이지 않는다', () => {
  const facility = {
    id: 'f',
    dong: '동',
    type: '급식소',
    name: '공공시설',
    address: '공개주소',
    lat: 35,
    lng: 128,
    routes: [{
      verified: false,
      url: 'https://example.org/hidden'
    }]
  };
  assert.doesNotMatch(html(FacilityDirectory, { rows: [facility] }), /href=/);
  assert.match(html(FacilityDirectory, { rows: [{ ...facility, verified: true }] }), /https:\/\/map\.naver\.com\/p\/search\//);
  const compare = html(AreaComparison, {
    dongs: [{
      code: '1',
      name: '동',
      indicators: [{ name: '비율', denominator: 0, value: 0, unit: '%' }]
    }],
    select: noop
  });
  assert.match(compare, /자료 없음/);
  assert.doesNotMatch(compare, /0%/);
});

test('관리자는 담당자 배정과 처리 권한을 받은 수신함만 연다', () => {
  assert.deepEqual(pagesFor('RECEIVER'), []);
  assert.deepEqual(pagesFor('ADMIN', true), ['assignments', 'referrals']);
  assert.deepEqual(pagesFor('ADMIN', false), ['assignments']);
  assert.ok(pagesFor('WORKER').includes('clients'));
  assert.deepEqual(pagesFor('UNSUPPORTED'), []);
});

test('보고서 초안과 인쇄 문구에 같은 서버 기준 수치를 표시한다', () => {
  const totals = {
    visits: 2,
    calls: 1,
    crises: 1,
    failures: 0,
    confirmed: 2,
    assists: 1,
    requested: 0,
    completed: 0,
    completedThisWeek: 0,
    unaccepted: 0,
    reasons: []
  };
  const report = {
    week_start: week,
    totals,
    top20: {
      snapshot_at: week + 'T00:00:00+09:00',
      valid: 8,
      selected: 2,
      confirmed: 1,
      excluded: 0
    },
    review: { confirmed: 5, reviewed: 3, unmeasured: 0 },
    evidence: [
      { id: 'hidden-referral-id', kind: '연계', at, result: '복지센터 접수' },
      { id: 'contact-number', kind: '방문', at, result: '확인 완료' }
    ]
  };
  const result = html(ReportDetails, { report, period: week });
  assert.match(result, /1 \/ 2 · 50%/);
  assert.match(result, /3 \/ 5 · 60%/);
  assert.match(result, /print-only report-copy/);
  assert.doesNotMatch(result, /hidden-referral-id/);
  assert.match(result, /복지센터 접수/);
  assert.match(result, /contact-number/);
  assert.match(result, /미측정/);
});

test('신청 시기, 소득 조건, 판정 보류와 별도 수급 정정 절차를 구분한다', () => {
  const entry = {
    benefit_id: 'benefit',
    name: '기초연금',
    precheck_status: 'ON_HOLD',
    status: 'INCOMPLETE',
    missing_conditions: ['가구 형태'],
    reason: '확인할 조건이 남았습니다',
    income_standard_year: 2026,
    income_check_status: 'NEEDS_CONFIRMATION',
    application_timing: {
      age_threshold_month: '2027-01-01',
      earliest_application_on: '2026-12-01',
      reaches_age_next_month: true,
      status: 'OPEN'
    }
  };
  const result = html(BenefitCard, { entry, path: '/benefits', done: noop });
  for (const s of ['신청 가능일 2026-12-01', '다음 달 기준 연령 도달', '판정 보류', '가구 형태', '소득 확인']) assert.ok(result.includes(s), s);
  const corrected = html(BenefitCard, {
    entry: {
      ...entry,
      precheck_status: 'RECEIVING',
      version: 2,
      receipt_status: 'CONFIRMED',
      action_history: [],
      is_active: true
    },
    path: '/benefits',
    done: noop
  });
  assert.match(corrected, /정정 사유/);
  assert.match(corrected, /기관 재확인 근거/);
  assert.doesNotMatch(corrected, /지원 행동 저장/);
});

test('미확인 선택지가 없는 실패 기록은 정상 답변을 임의로 만들지 않는다', () => {
  const f = new FormData();
  f.set('at', '2026-12-08T13:00');
  const changed = {
    ...sheet,
    questions: [{ ...questions[0], allowed_answers: ['NO_RISK', 'NOT_APPLICABLE'] }]
  };
  assert.throws(() => contactBody(f, changed, 'FAILED'), /미확인 응답/);
  f.set('unreached-id0', 'NOT_APPLICABLE');
  assert.equal(contactBody(f, changed, 'FAILED').answers[0].answer_code, 'NOT_APPLICABLE');
});

test('홈의 특보 시연 선택은 실제 응답 영역과 독립적이다', () => {
  const preview = html(WeatherPreview, {});
  const live = html(WeatherCard, {
    data: { fetch_status: 'SUCCESS', active_alerts: [], alert_status: 'NONE', area_name: '창원', as_of_at: at, supported_types: ['COLD', 'HEAT'] }
  });
  assert.match(preview, /시연 시나리오 변경/);
  assert.doesNotMatch(preview, /기상청 창원|마지막 수집 성공/);
  assert.match(live, /기상청 창원/);
  assert.doesNotMatch(live, /시연 시나리오|<select/);
});
