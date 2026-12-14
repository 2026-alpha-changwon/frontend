import test from 'node:test';
import assert from 'node:assert/strict';
import { handoffStats, benefitTotals, snapshotRate, reviewRate, verifyReport } from '../src/reporting.ts';
import { request, readBenefitMonth, readCollection, summarizeWeek } from '../src/workspace.ts';
import { ApiError, features, routes, reviewFields, benefitLink, transport } from '../src/integration.ts';

const week = '2026-12-07';
const start = '2026-12-07T00:00:00+09:00';
const cutoff = '2026-12-16T18:00:00+09:00';
const iso = (h, ms = 0) => new Date(Date.parse(start) + h * 3600000 + ms).toISOString();

const referral = (id, end, overrides = {}) => ({
  referral_id: id,
  status: 'IN_PROGRESS',
  crisis_recorded_at: start,
  accepted_at: end,
  ...overrides
});

test('위기 최초 저장 기준으로 72시간 경계와 다음 주에 접수된 원래 주의 요청을 구분한다', () => {
  const r = handoffStats([
    referral('a', iso(72)),
    referral('a', iso(72)),
    referral('b', iso(72, 1)),
    referral('c', iso(173), {
      crisis_recorded_at: iso(165)
    }),
    referral('d', iso(1), { crisis_recorded_at: iso(-1) }),
    referral('e', iso(169), { crisis_recorded_at: iso(168) })
  ], week, cutoff);
  assert.equal(r.measured, 3);
  assert.equal(r.within, 2);
  assert.ok(r.average > 50);
});

test('위기 저장부터 73시간, 현장부터 74시간, 연계 요청부터 69시간을 별도로 센다', () => {
  const row = referral('a', iso(83), { crisis_recorded_at: iso(10), occurred_at: iso(9), requested_at: iso(14) });
  const r = handoffStats([row], week, cutoff);
  assert.deepEqual([r.within, r.average, r.fieldAverage, r.requestAverage], [0, 73, 74, 69]);
});

test('반려와 미접수, 누락, 역전 시각을 유효한 접수에 넣지 않는다', () => {
  const r = handoffStats([
    referral('r', null, { status: 'REJECTED' }),
    referral('p', null, { status: 'REQUESTED' }),
    referral('q', null, { status: 'REQUESTED', crisis_recorded_at: iso(1) }),
    referral('old', iso(4), {
      crisis_recorded_at: null,
      occurred_at: iso(1)
    }),
    referral('bad', iso(-1)),
    referral('m', null)
  ], week, iso(73));
  assert.deepEqual([r.pending, r.overdue, r.rejected, r.missing, r.invalid], [2, 1, 1, 2, 1]);
  assert.equal(r.average, null);
  assert.equal(r.measured, 0);
  assert.equal(r.fieldAverage, 3);
});

test('기준 명단과 검토 기록의 누락을 0% 처리하지 않는다', () => {
  const snap = { valid: 8, selected: 2, confirmed: 1, snapshot_at: start };
  assert.equal(snapshotRate(snap, week), '1 / 2 · 50%');
  for (const v of [null, { ...snap, selected: 1 }, { ...snap, snapshot_at: iso(1) }, { ...snap, selected: 0, valid: 0 }]) assert.equal(snapshotRate(v, week), '산출 불가');
  assert.equal(reviewRate({ confirmed: 5, reviewed: 3, unmeasured: 0 }), '3 / 5 · 60%');
  assert.equal(reviewRate({ confirmed: 5, reviewed: 3, unmeasured: 1 }), '미측정');
  assert.equal(reviewRate({ confirmed: 0, reviewed: 0, unmeasured: 0 }), '산출 불가');
});

test('통합 보고는 주간, 집계 월, 요청 범위 및 가상 사례가 일치해야 한다', () => {
  const report = {
    data_mode: 'DEMO',
    week_start: week,
    scope_id: 'a',
    scope_label: '지역',
    as_of_at: cutoff,
    totals: { reasons: [] },
    monthly: { month: '2026-12' },
    crisis_referrals: [referral('a', iso(72))]
  };
  assert.equal(verifyReport(report, week, 'a', '2026-12').handoff.within, 1);
  for (const patch of [{ data_mode: 'LIVE' }, { week_start: '2026-12-14' }, { scope_id: 'b' }, { monthly: { month: '2026-11' } }]) {
    assert.throws(() => verifyReport({ ...report, ...patch }, week, 'a', '2026-12'));
  }
});

const event = (type, id, detail, clientId = 'test', occurred_at = iso(12)) => ({
  event_type: type,
  event_id: id,
  clientId,
  detail,
  occurred_at
});

const benefit = (id, contact_id, extra = {}) => event('BENEFIT', id, {
  benefit_id: id,
  action: 'DISCOVERED',
  contact_id,
  ...extra
});

test('방문 성공의 대상자와 기록 번호가 일치해야 방문 중 발굴로 센다', () => {
  const a = event('CONTACT', 'v', { channel: 'VISIT', result: 'SUCCESS', no_action_reason: '별도 조치 불필요' });
  const rows = [
    a,
    event('CONTACT', 'f', { channel: 'VISIT', result: 'FAILED' }),
    event('CONTACT', 'p', {
      channel: 'PHONE',
      result: 'SUCCESS'
    }),
    benefit('one', 'v'),
    benefit('one', 'v'),
    benefit('two', 'p'),
    benefit('three', 'f'),
    benefit('four', null),
    {
      ...benefit('five', 'v'),
      clientId: 'other'
    },
    benefit('six', undefined),
    benefit('old', 'v', { first_discovered_at: iso(-5) })
  ];
  const r = summarizeWeek(rows, [], week);
  assert.deepEqual([r.discoveries, r.visitDiscoveries], [6, 1]);
  assert.ok(r.reasons.some(a => a[0] === '별도 조치 불필요'));
  assert.equal(benefitTotals([benefit('old', undefined)], week, '2026-12-13').visitDiscoveries, null);
});

test('서로 다른 주의 신청 지원도 한 달에 한 조합이며 월 전체를 다시 조회한다', async t => {
  const entries = [iso(1), iso(170)].map((at, i) => event('BENEFIT', 'action-' + i, {
    benefit_id: 'a',
    action: 'APPLICATION_ASSISTED'
  }, 'a', at));
  t.mock.method(globalThis, 'fetch', async url => {
    const u = new URL(url);
    assert.equal(u.searchParams.get('from_date'), '2026-12-01');
    assert.equal(u.searchParams.get('to_date'), '2026-12-31');
    return Response.json({ data: { items: entries, total: 2, page: 1, data_mode: 'DEMO' } });
  });
  const total = await readBenefitMonth([{ id: 'a' }], '2026-12', new AbortController().signal);
  assert.equal(total.assists, 1);
});

test('명단의 첫 조회 시각과 가상 표시를 보존한다', async t => {
  t.mock.method(globalThis, 'fetch', async url => {
    const page = Number(new URL(url).searchParams.get('page'));

    return Response.json({
      data: { items: [page], page, total: 2, queried_at: iso(page), data_mode: 'DEMO' }
    });
  });
  assert.deepEqual(await readCollection('/clients'), { items: [1, 2], queried_at: iso(1), data_mode: 'DEMO' });
});

test('기존 API 요청에서는 미래 필드와 인증 쿠키를 제외한다', () => {
  const f = new FormData();
  f.set('contact_id', 'stored');
  f.set('basis_reviewed', 'on');
  assert.deepEqual(benefitLink(f), {});
  assert.deepEqual(reviewFields(f, 'CONFIRM', 'v1'), {});
  assert.equal(transport('/clients', 'GET').credentials, 'omit');
  assert.equal(routes.weather('a&b'), '/weather/alerts?region_id=a%26b');
  const original = { ...features };

  try {
    Object.assign(features, { benefitContact: true, basisReview: true, auth: true });
    assert.deepEqual(benefitLink(f), { contact_id: 'stored' });
    assert.deepEqual(benefitLink(new FormData()), { contact_id: null });
    assert.deepEqual(reviewFields(f, 'DEFER', 'v1'), {});
    assert.deepEqual(reviewFields(f, 'CONFIRM', 'v1'), { basis_reviewed: true, recommendation_version: 'v1' });
    assert.deepEqual(reviewFields(new FormData(), 'RESCHEDULE'), { basis_reviewed: false });
    assert.equal(transport('/clients', 'GET').credentials, 'include');
  } finally {
    Object.assign(features, original);
  }
});

test('동시 수정과 권한 오류를 구분하며 서버 오류의 민감한 내용을 노출하지 않는다', async t => {
  const f = t.mock.method(globalThis, 'fetch', async () => Response.json({
    error: { code: 'VERSION_CONFLICT', message: '버전 변경' }
  }, { status: 409 }));
  await assert.rejects(request('/clients/a/contacts', {}), e => e instanceof ApiError && e.conflict && e.code === 'VERSION_CONFLICT');
  f.mock.mockImplementation(async () => Response.json({ error: { message: '비공개' } }, { status: 403 }));
  await assert.rejects(request('/clients/a'), e => e.status === 403 && !e.message.includes('비공개') && e.message.includes('권한'));
});

test('세션 모드의 빈 로그아웃 응답은 처리하고 형식이 잘못된 특보는 오류로 남긴다', async t => {
  const f = t.mock.method(globalThis, 'fetch', async (_url, init) => {
    assert.equal(init.credentials, 'include');
    return new Response(null, { status: 204 });
  });
  const previous = features.auth;

  try {
    features.auth = true;
    assert.deepEqual(await request(routes.logout, undefined, undefined, 'POST'), {});
    f.mock.mockImplementation(async () => Response.json({ data: { collection_status: 'OK' } }));
    await assert.rejects(request(routes.weather('east')), /응답 형식/);
    f.mock.mockImplementation(async () => Response.json({ data: { collection_status: 'FAILED', alerts: [] } }));
    assert.equal((await request(routes.weather('east'))).collection_status, 'FAILED');
  } finally {
    features.auth = previous;
  }
});
