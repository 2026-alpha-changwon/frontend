import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { request } from '../src/api.ts';
import { ApiError, routes } from '../src/integration.ts';

const vite = await createServer({
  configFile: false, envFile: false,
  optimizeDeps: { noDiscovery: true },
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  appType: 'custom'
});
after(() => vite.close());

const { pilotOptions, referralAccess } = await vite.ssrLoadModule('/src/App.tsx');
const { NearbyList } = await vite.ssrLoadModule('/src/NearbyResources.tsx');

test('필터는 시범 지역 중 현재 세션에 허용된 업무 ID를 사용하고 특보와 지표는 행정코드를 사용한다', () => {
  const area = { region_id: 'worker-area', pilot: true, code: '4812351000', name: '반송동' };
  const other = { ...area, region_id: 'denied' };
  const session = { regions: [{ id: area.region_id, district_name: '성산구' }] };
  const items = [area, other, { ...area, pilot: false }, { ...area, region_id: null }];
  assert.deepEqual(pilotOptions({ items }, session), [{ id: 'worker-area', name: '반송동', district_name: '성산구' }]);
  assert.deepEqual(pilotOptions({ items }, { regions: [] }), []);
  assert.equal(routes.pilotRegions, '/regions?pilot_only=true');
  assert.equal(routes.indicators(area.code), '/regions/4812351000/indicators');
  assert.equal(routes.weather(area.code), '/regions/4812351000/weather');
});

test('수신 권한은 담당자와 관리자의 역할과 별도로 확인한다', () => {
  assert.equal(referralAccess({ role: 'WORKER', can_process_referrals: false }), 'sent');
  assert.equal(referralAccess({ role: 'WORKER', can_process_referrals: true }), 'both');
  assert.equal(referralAccess({ role: 'ADMIN', can_process_referrals: true }), 'inbox');
});

test('주변 자원은 대상자 ID로만 조회하고 좌표와 내부 ID는 표시하지 않는다', async t => {
  const data = {
    data_mode: 'DEMO', location_status: 'AVAILABLE', coverage: '공개자료',
    facilities: [{ facility_id: 'internal-id', name: '경로당', distance_m: 0, latitude: 35.12345 }],
    stops: [{ stop_id: 'private-id', name: '정류장', distance_m: 1380 }]
  };
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(new URL(url).pathname + new URL(url).search, '/clients/a%2Fb/nearby?limit=3');
    assert.equal(init.credentials, 'include');
    return Response.json({ data });
  });
  const result = await request(routes.nearby('a/b'));
  const render = data => renderToStaticMarkup(createElement(NearbyList, { data }));
  assert.match(render(result), /직선거리.*경로당.*0 m.*정류장.*1\.4 km/);
  assert.doesNotMatch(render(result), /35\.12345|internal-id|private-id|href=/);
  assert.doesNotMatch(render({ ...data, location_status: 'UNAVAILABLE' }), /경로당/);
});

test('다른 연락의 권장일 또는 잘못된 추천 응답은 표시하지 않는다', async t => {
  const path = routes.recommendations('a', 'b');
  const data = {
    contact_id: 'b', data_mode: 'DEMO', next_check: { status: 'PENDING' },
    manual_question_codes: [], referrals: []
  };
  t.mock.method(globalThis, 'fetch', async () => Response.json({ data }));
  assert.equal(path, '/clients/a/contacts/b/recommendations');
  assert.equal((await request(path)).next_check.status, 'PENDING');
  data.contact_id = 'other';
  await assert.rejects(request(path), /응답 형식/);
  data.contact_id = 'b';
  data.next_check.status = 'RECOMMENDED';
  await assert.rejects(request(path), /응답 형식/);
});

test('422의 입력 항목과 사유는 표시하고 범위 밖 404 응답의 상세 내용은 숨긴다', async t => {
  const f = t.mock.method(globalThis, 'fetch', async () => Response.json({
    error: { code: 'INVALID_REQUEST', message: '입력을 확인하세요.', details: [{ field: 'answers', message: '필수 항목 누락' }] }
  }, { status: 422 }));
  await assert.rejects(request('/clients/a/contacts', {}), e => e instanceof ApiError && /answers.*필수 항목 누락/.test(e.message));
  f.mock.mockImplementation(async () => Response.json({ error: { message: '숨겨야 할 정보' } }, { status: 404 }));
  await assert.rejects(request('/clients/a'), e => e.status === 404 && !e.message.includes('숨겨야 할 정보'));
});
