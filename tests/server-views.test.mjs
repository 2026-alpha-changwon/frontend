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

const { CareHome } = await vite.ssrLoadModule('/src/CareHome.tsx');
const { ClientList, PlansPage } = await vite.ssrLoadModule('/src/CaseLists.tsx');
const { Review } = await vite.ssrLoadModule('/src/PlanReview.tsx');
const { RegionView } = await vite.ssrLoadModule('/src/RegionView.tsx');
const { WorkspaceShell } = await vite.ssrLoadModule('/src/WorkspaceShell.tsx');
const { ReferralsPage } = await vite.ssrLoadModule('/src/ServerServices.tsx');
const { Assignments } = await vite.ssrLoadModule('/src/Session.tsx');
const { WeeklyReport } = await vite.ssrLoadModule('/src/WeeklyReport.tsx');

const client = {
  id: 'server-id',
  client_number: 'TEST-801',
  name: '조회용 대상자',
  age: 74,
  household_type: 'WITH_FAMILY',
  region: { id: 'test-dong', name: '합성동', district_name: '마산회원구' },
  workers: [{ id: 'w', name: '테스트 담당자' }],
  risk: {
    grade: 'LOW',
    score: 0,
    stale: false,
    calculation_status: 'COMPLETE',
    completeness: 'COMPLETE'
  },
  needs_benefit_review: true,
  last_success_at: null,
  next_check_date: null
};

const plan = {
  plan_id: 'p',
  client_id: client.id,
  client_name: client.name,
  region_id: client.region.id,
  region_name: client.region.name,
  rank: 4,
  channel: 'VISIT',
  recommendation_reason: '서버의 추천 근거',
  review_status: 'RECOMMENDED',
  execution_status: 'NOT_STARTED'
};

const summary = {
  assigned_count: 1,
  unchecked_count: 1,
  needs_benefit_review_count: 1,
  risk_grade_counts: { HIGH: 0, MEDIUM: 0, LOW: 1, UNKNOWN: 0 },
  plan_counts: { VISIT: 1, PHONE: 0, MONITOR: 0 }
};

const base = {
  week: '2026-12-07',
  revision: 0,
  clients: { value: [client] },
  plans: { value: [plan] },
  retry() { },
  open() { },
  onWeek() { }
};

const html = (component, props) => renderToStaticMarkup(createElement(component, props));

test('existing hero, metrics and priority rows show API region, reason and rank', () => {
  const result = html(CareHome, { ...base, summary: { value: summary } });
  for (const value of [
    'care-hero',
    'overview-row',
    'care-list-row',
    '오늘의 돌봄 업무',
    '마산회원구',
    client.name,
    plan.recommendation_reason,
    '04'
  ]) assert.ok(result.includes(value), value);
  assert.doesNotMatch(result, /로컬 시연 데이터|시연 주간/);
});

test('a failed query shows retry and unknown counts, a successful empty list shows its empty state', () => {
  const props = { ...base, plans: { error: '연결 실패' }, summary: { error: '연결 실패' } };
  const failed = html(CareHome, props);
  assert.match(failed, /다시 불러오기/);
  assert.match(failed, /연결 실패/);
  assert.equal(failed.match(/연결 실패/g).length, 1);
  assert.doesNotMatch(failed, /추천 대상자가 없습니다|모두 확인했어요/);
  const empty = html(CareHome, {
    ...base,
    plans: { value: [] },
    summary: { value: { ...summary, assigned_count: 0, unchecked_count: 0 } }
  });
  assert.match(empty, /배정된 이웃이 없습니다/);
  assert.match(empty, /추천 대상자가 없습니다/);
});

test('확정 일정은 한국 시각 순으로 보여 주고 추천 대상자의 원래 순서는 유지한다', () => {
  const visit = { ...plan, review_status: 'CONFIRMED' };
  const items = [
    { ...visit, plan_id: 'later', client_name: '오후 방문', scheduled_at: '2026-12-07T14:10:00+09:00' },
    { ...visit, plan_id: 'unscheduled', client_name: '시각 미정', scheduled_at: null },
    { ...visit, plan_id: 'earlier', client_name: '오전 방문', scheduled_at: '2026-12-07T00:30:00Z' },
    { ...visit, plan_id: 'done', client_name: '완료한 방문', execution_status: 'CONFIRMED' },
    { ...plan, plan_id: 'deferred', client_name: '보류한 방문', review_status: 'DEFERRED' }
  ];
  const result = html(CareHome, { ...base, workerName: '담당자', plans: { value: items }, summary: { value: summary } });
  const agenda = result.slice(result.indexOf('class="agenda"'), result.indexOf('class="priority-section"'));
  const list = result.slice(result.indexOf('class="care-list"'));
  assert.match(result, /담당자 선생님/);
  assert.match(agenda, /진행 전 확정 일정/);
  assert.match(agenda, /오전 방문.*12\.07 09:30.*오후 방문.*12\.07 14:10.*시각 미정.*시간 미정/s);
  assert.doesNotMatch(agenda, /보류한 방문|완료한 방문/);
  assert.match(list, /오후 방문.*시각 미정.*오전 방문/s);
  assert.equal(items[0].plan_id, 'later');
});

test('확정 전에는 추천 계획으로 표기하고 날짜를 임의로 입력하지 않는다', () => {
  const result = html(CareHome, { ...base, summary: { value: summary } });
  assert.match(result, /추천 계획/);
  assert.match(result, /시간 미정/);
  assert.doesNotMatch(result, /진행 전 확정 일정/);
});

test('간소화한 메뉴에도 권한이 있는 화면만 표시하고 전체 이름을 읽을 수 있다', () => {
  const result = html(WorkspaceShell, { allowed: ['home', 'clients', 'plans'], page: 'home', count: 12,
    role: '공통 담당자', district: '창원시', week: base.week });
  assert.match(result, /aria-label="대상자 관리, 12명"/);
  assert.match(result, /aria-label="방문·전화 계획"/);
  assert.match(result, /aria-current="page"/);
  assert.doesNotMatch(result, /href="#assignments"|href="#reports"/);
});

test('메인은 기존 본문을 유지하고 업무 화면은 공통 그리드 안에 조회 범위와 제목을 표시한다', () => {
  const pages = {
    clients: ClientList, plans: PlansPage, referrals: ReferralsPage,
    regions: RegionView, reports: WeeklyReport, assignments: Assignments
  };
  const shell = { allowed: ['home', ...Object.keys(pages)], role: '담당자', district: '창원시', week: base.week };
  const home = html(WorkspaceShell, { ...shell, page: 'home' });
  assert.match(home, /<main class="content" id="workspace-content"/);
  assert.doesNotMatch(home, /work-page|data-page=|context-line/);

  for (const [page, component] of Object.entries(pages)) {
    const children = createElement(component, { ...base, district: shell.district, initialFilter: '' });
    const result = html(WorkspaceShell, { ...shell, page, children });
    const main = result.slice(result.indexOf('<main'), result.indexOf('</main>'));
    assert.ok(main.includes(`class="content work-page" data-page="${page}"`), page);
    assert.match(main, /class="context-line".*class="page-title[^"]*".*<h1>/s, page);
    assert.equal(main.match(/<h1>/g)?.length, 1, page);
  }
});

test('client and plan tables keep their local UI columns with server values', () => {
  const clients = html(ClientList, { ...base, initialFilter: '', pick() { } });
  for (const value of ['우선순위', '추천 조치', client.name, '가족 동거', '0점', plan.recommendation_reason, '혜택 확인']) assert.ok(clients.includes(value), value);
  const plans = html(PlansPage, { ...base, onSaved() { } });
  for (const value of ['오늘의 확정 방문 순서', '공개 시설 기준 정류장·도보 길찾기', '주간 계획 목록', client.name, plan.recommendation_reason]) assert.ok(plans.includes(value), value);
});

test('개발 시나리오는 추천 근거와 화면 읽기 설명에 노출되지 않는다', () => {
  const example = {
    ...plan,
    recommended_channel: 'VISIT',
    recommendation_reason: 'R05 개발 예시: 같은 날 방문 순서를 비교하는 사례',
    score: null,
    batch_as_of_at: '2026-11-18T19:41:00+09:00',
    defer_reason: '다음 주에 방문 요청'
  };
  const props = { ...base, plans: { value: [example] } };
  const weekly = html(PlansPage, props);
  const review = html(Review, { p: example });
  for (const view of [html(CareHome, { ...props, summary: { value: summary } }), html(ClientList, props), weekly, review]) {
    assert.doesNotMatch(view, /R05|개발 예시|순서를 비교|추천 당시 점수|미산정|2026-11-18/);
    assert.match(view, /추천 사유 미제공/);
  }
  assert.match(weekly, /보류 사유 · 다음 주에 방문 요청/);
  assert.match(review, /추천 방식 · 방문/);
  assert.doesNotMatch(weekly + review, /0점/);
});

test('추천 당시 0점과 정상 사유는 보존하고 유효한 기준시각만 표시한다', () => {
  const scored = { ...plan, score: 0, batch_as_of_at: null, recommendation_reason: 'R05 방문 후 재확인 필요' };
  for (const view of [html(PlansPage, { ...base, plans: { value: [scored] } }), html(Review, { p: scored })]) {
    assert.match(view, /추천 당시 점수 0점/);
    assert.match(view, /R05 방문 후 재확인 필요/);
    assert.doesNotMatch(view, /미제공 기준|미산정|추천 사유 미제공/);
  }
  for (const reason of [null, undefined, '   ', '개발 예시：시나리오']) {
    const review = html(Review, { p: { ...plan, recommendation_reason: reason } });
    assert.match(review, /추천 사유 미제공/);
    assert.doesNotMatch(review, /추천 당시 점수|개발 예시/);
  }
});

test('citywide statistics and the assigned case count remain independent', () => {
  const result = html(RegionView, { clients: base.clients, retry() { } });
  assert.match(result, /시설 지도 보기/);
  assert.match(result, /창원시 전체 주민등록 인구/);
  assert.match(result, /986,273명/);
  assert.match(result, /48,964가구/);
  assert.match(result, /마산회원구 합성동/);
  assert.match(result, /배정 대상자<\/span><strong>1명/);
  assert.match(result, /창원시 공개 시설과 정류장/);
});
