import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { readMonthlyReport, readWeeklyReport } from '../src/reportApi.ts';
import { rate, reviewRate, snapshotRate } from '../src/reporting.ts';

const week = '2026-12-14';
const signal = new AbortController().signal;
const period = {
  data_mode: 'DEMO',
  period_start: '2026-12-13T15:00:00Z',
  period_end: '2026-12-20T15:00:00Z',
  queried_at: '2026-12-22T11:10:00+09:00'
};

const activity = {
  visit_count: 1, phone_count: 1, crisis_count: 1, no_action_count: 1,
  discovered_count: 1, visit_discovered_count: 1, application_assisted_count: 1,
  referral_requested_count: 1, referral_completed_count: 2,
  requested_then_completed_count: 1, referral_completion_rate_percent: 100,
  crisis_acceptance: {
    status: 'AVAILABLE', numerator: 1, denominator: 1, rate_percent: 100, average_hours: 72,
    pending_count: 3, overdue_pending_count: 2, rejected_before_acceptance_count: 1,
    missing_time_count: 2, invalid_order_count: 1
  },
  contacts: [
    { contact_id: 'v', client_id: 'a', channel: 'VISIT', result: 'SUCCESS', occurred_at: '2026-12-14T09:00:00+09:00', crisis_detected: true },
    { contact_id: 'p', client_id: 'a', channel: 'PHONE', result: 'SUCCESS', occurred_at: '2026-12-14T10:00:00+09:00' },
    { contact_id: 'f', client_id: 'b', channel: 'PHONE', result: 'REFUSED', occurred_at: '2026-12-14T11:00:00+09:00', no_action_reason: '대상자 거부' }
  ],
  benefit_actions: [
    { action_id: 'a1', client_id: 'a', action: 'DISCOVERED', occurred_at: '2026-12-14T10:30:00+09:00',
      contact_link_status: 'LINKED', contact_channel: 'VISIT', contact_occurred_at: '2026-12-14T09:00:00+09:00' },
    { action_id: 'a2', client_id: 'a', action: 'APPLICATION_ASSISTED', occurred_at: '2026-12-14T11:30:00+09:00', contact_link_status: 'STANDALONE' },
    { action_id: 'a3', client_id: 'a', action: 'APPLICATION_ASSISTED', occurred_at: '2026-12-16T14:30:00+09:00', contact_link_status: 'UNKNOWN' }
  ],
  referrals: [
    { referral_id: 'current', client_id: 'a', status: 'COMPLETED', requested_at: '2026-12-14T14:00:00+09:00',
      accepted_at: '2026-12-17T10:00:00+09:00', completed_at: '2026-12-18T12:00:00+09:00',
      crisis_measurement: 'MEASURED', within_72_hours: true, contact_to_acceptance_hours: 73, request_to_acceptance_hours: 68 },
    { referral_id: 'previous', client_id: 'a', status: 'COMPLETED', requested_at: '2026-12-10T11:00:00+09:00',
      completed_at: '2026-12-14T15:00:00+09:00', crisis_measurement: null }
  ]
};

const weekly = {
  ...period, activity, week_start: week, baseline_at: period.period_start,
  eligible_count: 13, excluded_count: 2, numerator: 2, denominator: 3,
  status: 'AVAILABLE', unavailable_reason: null, rate_percent: 66.67,
  evidence_review: { status: 'AVAILABLE', numerator: 0, denominator: 4, unmeasured_count: 0, rate_percent: 0 }
};

const monthly = {
  ...period, month: '2026-12', activity,
  period_start: '2026-12-01T00:00:00+09:00', period_end: '2027-01-01T00:00:00+09:00'
};

function mockReport(t, data) {
  return t.mock.method(globalThis, 'fetch', async () => Response.json({ data, error: null }));
}

test('주간 보고는 담당자 세션에서 월요일만 전달하고 주초 명단과 서버 집계를 보존한다', async t => {
  const fetch = mockReport(t, weekly);
  const report = await readWeeklyReport(week, signal);
  assert.equal(fetch.mock.callCount(), 1);
  const [url, init] = fetch.mock.calls[0].arguments;
  assert.equal(new URL(url).pathname + new URL(url).search, '/reports/weekly?week_start=2026-12-14');
  assert.equal(init.method, 'GET');
  assert.equal(init.credentials, 'include');
  assert.equal(init.signal, signal);
  assert.equal(snapshotRate(report.top20, week), '2 / 3 · 66.67%');
  assert.equal(reviewRate(report.review), '0 / 4 · 0%');
  const { totals, evidence, handoff } = report;
  assert.equal(totals.confirmed, 1);
  assert.equal(totals.failures, 1);
  assert.deepEqual(totals.reasons, [['대상자 거부', 1]]);
  assert.deepEqual([totals.requested, totals.completed, totals.completedThisWeek], [1, 1, 2]);
  assert.deepEqual([handoff.average, handoff.fieldAverage, handoff.requestAverage], [72, 73, 68]);
  assert.deepEqual([handoff.within, handoff.measured, handoff.pending, handoff.overdue], [1, 1, 3, 2]);
  assert.deepEqual([handoff.missing, handoff.invalid, handoff.rejected], [2, 1, 1]);
  assert.equal(evidence.length, 8);
  assert.equal(evidence.find(e => e.id === 'a1').reason, '방문 · 2026-12-14 09:00');
  assert.equal(evidence.find(e => e.id === 'a2').reason, '별도 상담');
  assert.equal(evidence.find(e => e.id === 'a3').reason, '연결 미확인');
});

test('월간 보고는 주간 합산 없이 해당 월의 서버 발굴·중복 제외 신청지원 건수를 사용한다', async t => {
  const fetch = mockReport(t, monthly);
  const result = await readMonthlyReport('2026-12', signal);
  assert.equal(fetch.mock.callCount(), 1);
  const [url, init] = fetch.mock.calls[0].arguments;
  assert.equal(new URL(url).pathname + new URL(url).search, '/reports/monthly?month=2026-12');
  assert.equal(init.method, 'GET');
  assert.deepEqual([result.totals.discoveries, result.totals.visitDiscoveries, result.totals.assists], [1, 1, 1]);
  assert.equal(result.handoff.average, 72);
});

test('주초 명단 없음과 유효 대상자 없음, 검토 누락과 접수 미측정을 구별한다', async t => {
  const data = {
    ...weekly, status: 'UNAVAILABLE', unavailable_reason: 'NO_BASELINE', baseline_at: null,
    eligible_count: null, excluded_count: null, numerator: null, denominator: null, rate_percent: null,
    evidence_review: { status: 'UNMEASURED', numerator: 1, denominator: 2, unmeasured_count: 1, rate_percent: null },
    activity: { ...activity, crisis_acceptance: {
      ...activity.crisis_acceptance, status: 'UNMEASURED', numerator: 0, denominator: 0, rate_percent: null, average_hours: null
    } }
  };
  const fetch = mockReport(t, data);
  const report = await readWeeklyReport(week, signal);
  assert.equal(report.unavailableReason, 'NO_BASELINE');
  assert.equal(report.top20, null);
  assert.equal(reviewRate(report.review), '미측정');
  assert.equal(report.review.unmeasured, 1);
  assert.equal(report.handoff.average, null);
  assert.equal(rate(0, 0, '미측정', report.handoff.percent), '미측정');
  fetch.mock.mockImplementation(async () => Response.json({ data: {
    ...data, unavailable_reason: 'NO_ELIGIBLE_MEMBERS', baseline_at: period.period_start,
    eligible_count: 0, excluded_count: 4, numerator: 0, denominator: 0
  } }));
  const empty = await readWeeklyReport(week, signal);
  assert.equal(empty.unavailableReason, 'NO_ELIGIBLE_MEMBERS');
  assert.equal(snapshotRate(empty.top20, week), '산출 불가');
});

test('보고 기간, 가상 사례, 상세 내역이 일치하지 않으면 잘못된 집계를 노출하지 않는다', async t => {
  const fetch = mockReport(t, weekly);
  await assert.rejects(readWeeklyReport('2026-12-15', signal), /월요일/);
  assert.equal(fetch.mock.callCount(), 0);
  for (const patch of [
    { data_mode: 'LIVE' }, { week_start: '2026-12-07' }, { period_end: period.period_start },
    { activity: { ...activity, contacts: null } }, { evidence_review: null }
  ]) {
    fetch.mock.mockImplementation(async () => Response.json({ data: { ...weekly, ...patch } }));
    await assert.rejects(readWeeklyReport(week, signal), /가상/);
  }
  fetch.mock.mockImplementation(async () => Response.json({ data: { ...monthly, month: '2026-11' } }));
  await assert.rejects(readMonthlyReport('2026-12', signal), /가상/);
});

test('주간·월간 근거는 조회 권한이 있는 이름만 표시하며 연계 번호를 숨긴다', async t => {
  const vite = await createServer({
    configFile: false, envFile: false, optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: 'custom'
  });
  t.after(() => vite.close());
  const { ReportDetails, MonthlyDetails } = await vite.ssrLoadModule('/src/ReportDetails.tsx');
  mockReport(t, weekly);
  const report = await readWeeklyReport(week, signal);
  const clients = [{ id: 'a', name: '예시 담당 대상자' }];
  const weekView = renderToStaticMarkup(createElement(ReportDetails, { clients, report, period: week }));
  const monthView = renderToStaticMarkup(createElement(MonthlyDetails, { clients, data: report }));
  for (const output of [weekView, monthView]) {
    assert.match(output, /예시 담당 대상자/);
    assert.match(output, /비공개/);
    assert.match(output, /대상자 거부/);
    assert.match(output, /72시간 이내 접수/);
    assert.match(output, /별도 상담/);
    assert.match(output, /접수 2026-12-17 10:00/);
    assert.doesNotMatch(output, /current|previous|undefined|NaN/);
  }
  assert.match(weekView, /2 \/ 3 · 66.67%/);
  assert.match(monthView, /월간 보고 근거 기록/);
});
