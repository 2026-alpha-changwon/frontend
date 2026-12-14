import test from 'node:test';
import assert from 'node:assert/strict';
import { contactBody, request, readPages, readWeek, summarizeWeek } from '../src/workspace.ts';
import { API_ORIGIN, currentGrade, monday, localTime, weekLabel } from '../src/model.ts';

const week = '2026-12-07';
const success = data => Response.json({ data, error: null });

const list = (items, total = items.length, page = 1) => ({ items, total, page, page_size: 100, data_mode: 'DEMO' });

const event = (id, at, type, detail) => ({
  event_id: id,
  occurred_at: at,
  event_type: type,
  detail,
  clientId: 'a',
  clientName: '연습 대상'
});

const contact = (id, at, result, extra = {}) => event(id, at, 'CONTACT', {
  channel: 'VISIT',
  result,
  crisis_detected: false,
  ...extra
});

test('server lists preserve filters, follow every page and send no browser credentials', async t => {
  const urls = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const u = new URL(url);
    urls.push(u);
    assert.equal(u.origin, API_ORIGIN);
    assert.equal(u.pathname, '/clients');
    assert.equal(init.credentials, 'omit');
    assert.equal(init.method, 'GET');

    return success(list([Number(u.searchParams.get('page'))], 2, Number(u.searchParams.get('page'))));
  });
  assert.deepEqual(await readPages('/clients?search=' + encodeURIComponent('김&박')), [1, 2]);
  assert.equal(urls.length, 2);
  assert.ok(urls.every(u => u.searchParams.get('page_size') === '100' && u.searchParams.get('search') === '김&박'));
});

test('empty server list is valid and broken later pages cannot become a partial report', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => success(list([])));
  assert.deepEqual(await readPages('/clients'), []);
  fetch.mock.mockImplementation(async url => {
    const p = Number(new URL(url).searchParams.get('page'));
    if (p === 1) return success(list(['one'], 2));
    return new Response('', { status: 503 });
  });
  await assert.rejects(readPages('/clients'), /503/);
});

test('HTTP, connection, invalid envelope, and aborted requests never fall back to a demo case', async t => {
  const f = t.mock.method(globalThis, 'fetch', async () => success({ items: [], data_mode: 'unexpected' }));
  await assert.rejects(request('/clients'), /가상 사례/);
  f.mock.mockImplementation(async () => new Response('<h1>bad gateway</h1>', { status: 502 }));
  await assert.rejects(request('/plans/today'), /502/);
  f.mock.mockImplementation(async () => success(null));
  await assert.rejects(request('/plans/today'), /업무 데이터/);
  f.mock.mockImplementation(async () => {
    throw new TypeError('offline');
  });
  await assert.rejects(request('/clients'), /연결할 수 없습니다/);
  const controller = new AbortController();
  controller.abort();
  f.mock.mockImplementation(async () => {
    throw controller.signal.reason;
  });
  await assert.rejects(request('/clients', undefined, controller.signal), { name: 'AbortError' });
});

test('mutations send the supplied version and request key and surface server conflicts', async t => {
  const body = {
    request_key: 'stable-key',
    expected_version: 3,
    action: 'DEFER',
    reason: '일정 재확인'
  };
  const attempts = [];
  const f = t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url, API_ORIGIN + '/plans/server-id/review');
    assert.equal(init.method, 'POST');
    assert.equal(init.headers['Content-Type'], 'application/json');
    attempts.push(JSON.parse(init.body));
    return Response.json({ data: null, error: { message: '서버 버전 변경' } }, { status: 409 });
  });
  await assert.rejects(request('/plans/server-id/review', body), /서버 버전 변경/);
  f.mock.mockImplementation(async (_url, init) => {
    attempts.push(JSON.parse(init.body));
    return success({ version: 4 });
  });
  assert.deepEqual(await request('/plans/server-id/review', body), { version: 4 });
  assert.deepEqual(attempts, [body, body]);
});

test('successful contacts, unique benefit actions and referral measures use the selected Korean week', () => {
  const at = '2026-12-06T15:00:00Z';
  const events = [
    contact('prior', '2026-12-06T14:59:59Z', 'SUCCESS'),
    contact('first', at, 'SUCCESS', {
      crisis_detected: true
    }),
    contact('repeat', at, 'SUCCESS', { channel: 'PHONE' }),
    contact('fail', at, 'FAILED', {
      crisis_detected: true,
      no_action_reason: '부재'
    }),
    contact('refused', at, 'REFUSED', {
      no_action_reason: '부재'
    }),
    contact('next', '2026-12-13T15:00:00Z', 'SUCCESS'),
    ...['DISCOVERED', 'GUIDED', 'DISCOVERED', 'APPLICATION_ASSISTED'].map((a, i) => event('b' + i, at, 'BENEFIT', {
      benefit_id: 'one',
      action: a
    }))
  ];
  const referrals = [
    {
      contact_id: 'first',
      requested_at: at,
      accepted_at: '2026-12-06T17:00:00Z',
      completed_at: at,
      status: 'COMPLETED'
    },
    {
      contact_id: 'old',
      requested_at: '2026-12-01T00:00:00Z',
      completed_at: at,
      status: 'COMPLETED'
    }
  ];
  const r = summarizeWeek(events, referrals, week);
  assert.deepEqual([r.visits, r.calls, r.confirmed, r.crises, r.failures], [1, 1, 1, 1, 2]);
  assert.deepEqual([r.discoveries, r.assists, r.requested, r.completed, r.completedThisWeek], [1, 1, 1, 1, 2]);
  assert.deepEqual(r.reasons, [['부재', 2]]);
  assert.deepEqual(r.handoffs, [2]);
});

test('contact uses server checklist IDs, KST and only the explicitly linked plan', () => {
  const form = new FormData();
  for (const [key, value] of Object.entries({
    at: '2026-12-07T09:15',
    channel: 'PHONE',
    next: '2026-12-09',
    crisis: 'on',
    'question-id': 'NO_RISK',
    reason: '부재'
  })) form.set(key, value);
  const sheet = {
    client_version: 7,
    checklist_version_id: 'sheet-id',
    questions: [{ question_id: 'question-id' }]
  };
  const saved = contactBody(form, sheet, 'SUCCESS');
  assert.equal(saved.occurred_at, '2026-12-07T00:15:00.000Z');
  assert.deepEqual(saved.answers, [{ question_id: 'question-id', answer_code: 'NO_RISK' }]);
  assert.equal(saved.expected_version, 7);
  assert.equal(saved.no_action_reason, null);
  assert.equal('plan_id' in saved, false);
  const failed = contactBody(form, sheet, 'FAILED', { plan_id: 'plan-id', version: 2 });
  assert.deepEqual(failed.answers, []);
  assert.equal(failed.crisis_detected, null);
  assert.equal(failed.no_action_reason, '부재');
  assert.equal(failed.plan_id, 'plan-id');
  assert.equal(failed.plan_version, 2);
});

test('week uses only assigned IDs and all pages of date-filtered history; empty roster sends no request', async t => {
  const paths = [];
  t.mock.method(globalThis, 'fetch', async url => {
    const u = new URL(url);
    paths.push(u.pathname);
    assert.match(u.pathname, /^\/clients\/known\/(history|referrals)$/);
    if (u.pathname.endsWith('/referrals')) return success(list([]));
    assert.equal(u.searchParams.get('from_date'), week);
    assert.equal(u.searchParams.get('to_date'), '2026-12-13');
    const p = Number(u.searchParams.get('page'));
    return success(list([contact('c' + p, '2026-12-07T12:00:00+09:00', 'SUCCESS')], 2, p));
  });
  const s = new AbortController().signal;
  assert.equal((await readWeek([], week, s)).visits, 0);
  assert.deepEqual(paths, []);
  const report = await readWeek([{ id: 'known', name: '테스트' }], week, s);
  assert.equal(report.visits, 2);
  assert.equal(report.confirmed, 1);
  assert.equal(paths.length, 3);
});

test('week boundaries and missing or stale scores remain distinct from a valid zero', () => {
  assert.equal(monday('2027-01-03'), '2026-12-28');
  assert.equal(weekLabel('2026-12-28'), '12.28 – 01.03');
  assert.equal(localTime(new Date('2026-12-06T15:10:00Z')), '2026-12-07T00:10');
  const risk = {
    score: 0,
    grade: 'LOW',
    calculation_status: 'COMPLETE',
    completeness: 'COMPLETE',
    stale: false
  };
  assert.equal(currentGrade(risk), 'LOW');
  assert.equal(currentGrade({ ...risk, stale: true }), 'UNKNOWN');
  assert.equal(currentGrade({ ...risk, score: null }), 'UNKNOWN');
});
