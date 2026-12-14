import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { changwonCode, createIndicatorReader, populationOf } from '../src/regionData.ts';

const city = { level: 'CITY', name: '창원시', code: changwonCode, parent_code: null };
const district = { level: 'DISTRICT', name: '성산구', code: '4812300000', parent_code: city.code };
const dong = { level: 'EUP_MYEON_DONG', name: '반송동', code: '4812351000', parent_code: district.code, region_id: 'pilot' };
const items = [city, district, dong];

function indicators(region, total = 1000, older = 225) {
  return {
    region, reference_month: '2026-11',
    public_indicators: [
      {
        metric: 'population_total', label: '전체 주민등록인구', unit: '명', value: total,
        source: { source: '행정안전부', reference_month: '2026-11', source_url: 'https://jumin.mois.go.kr/ageStatMonth.do' }
      },
      { metric: 'age65_plus', label: '65세 이상 주민등록인구', unit: '명', value: older },
      { metric: 'age65_percent', label: '고령인구 비율', unit: '%', value: 22.5, numerator: older, denominator: total },
      { metric: 'age65_single_households', label: '65세 이상 주민등록 1인세대', unit: '세대', value: 11 },
      { metric: 'elderly_living_alone', label: '독거노인 수', unit: '명', value: null, missing_reason: '동별 자료 미제공' }
    ],
    assignment: {
      data_mode: 'DEMO', scope: 'CURRENT_ASSIGNMENT', assigned_count: 2, high_risk_count: 1,
      unknown_risk_count: 0, ambiguous_count: 1, queried_at: '2026-12-14T11:12:00+09:00'
    }
  };
}

const weather = {
  region_code: changwonCode, area_name: '창원', supported_types: ['HEAT', 'COLD'],
  fetch_status: 'SUCCESS', alert_status: 'NONE', active_alerts: [], scheduled_alerts: [], released_alerts: [],
  last_success_at: '2026-12-14T11:12:00+09:00', as_of_at: '2026-12-14T11:13:00+09:00'
};

const vite = await createServer({
  configFile: false,
  optimizeDeps: { noDiscovery: true },
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  appType: 'custom',
  plugins: [{
    name: 'region-fixtures',
    load(id) {
      if (!id.endsWith('/src/serverShared.tsx')) return;
      return `
        export * from '/src/serverShared.tsx?original';
        export function useData(path) {
          if (path === '/regions') return {value: {items: ${JSON.stringify(items)}}};
          if (path === '/regions/${changwonCode}/weather') return {value: ${JSON.stringify(weather)}};
          return {};
        }
        export function useResource(key) {
          return key === '0:${changwonCode}' ? {value: ${JSON.stringify(indicators(city))}} : {};
        }
      `;
    }
  }]
});
after(() => vite.close());
const { RegionView } = await vite.ssrLoadModule('/src/RegionView.tsx');
const { CityPopulation } = await vite.ssrLoadModule('/src/CityPopulation.tsx');
const { WeatherCard } = await vite.ssrLoadModule('/src/WeatherPanel.tsx');

test('공개 통계, 가상 배정, 인구총조사와 기상특보를 각각 구분한다', () => {
  const html = renderToStaticMarkup(createElement(RegionView, { clients: { value: [] } }));
  for (const expected of [
    '창원시 전체 주민등록 인구', '2026-11', '1,000명', '225명', '22.5%', '분자 225 · 분모 1,000',
    '동별 자료 미제공', '11세대', '48,964가구', '발효 중인 특보 없음', '창원시 공개 시설과 정류장',
    '행정동을 특정할 수 없어 제외한 대상자 1명', '배정 대상자</span><strong>2명'
  ]) assert.ok(html.includes(expected), expected);
  assert.doesNotMatch(html, /986,273명/);
});

test('행정동의 순위와 고령비율은 같은 기준월과 유효한 분모가 있어야 한다', () => {
  const empty = indicators({ ...dong, code: '4812352000', name: '중앙동' }, 0, 0);
  assert.equal(populationOf(empty).ratio, null);
  const render = () => renderToStaticMarkup(createElement(CityPopulation, {
    current: dong, district, regions: [...items, empty.region], stats: { value: indicators(dong) },
    comparison: { value: [empty, indicators(dong)] }, expanded: true
  }));
  const html = render();
  assert.match(html, /성산구 반송동 주민등록 인구/);
  assert.match(html, /aria-pressed="true">반송동/);
  assert.match(html, /<tbody><tr><td>1<\/td>.*반송동.*<td>–<\/td>.*중앙동.*자료 없음/);
  assert.match(html, /jumin.mois.go.kr/);
  empty.reference_month = '2026-10';
  assert.match(render(), /기준월이 달라 순위를 표시하지 않습니다/);
});

test('유효한 10자리 코드로만 요청하고 비교표에서는 기존 응답을 재사용한다', async t => {
  const calls = [];
  let active = 0;
  let maxActive = 0;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(options.credentials, 'include');
    const path = new URL(url).pathname;
    calls.push(path);
    maxActive = Math.max(maxActive, ++active);
    await Promise.resolve();
    active--;
    const area = items.find(item => path === '/regions/' + item.code + '/indicators');
    return Response.json({ data: indicators(area ?? city), error: null });
  });
  const reader = createIndicatorReader();
  const { signal } = new AbortController();
  await assert.rejects(reader.read('pilot', signal), /행정기관코드/);
  assert.equal(calls.length, 0);
  await reader.compare(items, signal);
  await reader.read(dong.code, signal);
  assert.deepEqual(calls, items.map(item => '/regions/' + item.code + '/indicators'));
  assert.ok(maxActive <= 2);
  await assert.rejects(reader.read('4812354000', signal), /조회 범위/);
  await assert.rejects(reader.compare(items, AbortSignal.abort()), { name: 'AbortError' });
});

test('기상청 특보 예정과 공식 해제를 구분하고 수집 실패 시 발효 여부를 추정하지 않는다', () => {
  const event = { alert_id: 'cold', kind: 'COLD', severity: 'WARNING', ended_at: null };
  const render = data => renderToStaticMarkup(createElement(WeatherCard, { data: { ...weather, ...data } }));
  const scheduled = render({ scheduled_alerts: [event], released_alerts: [event] });
  assert.match(scheduled, /한파 경보 \(예정\)/);
  assert.doesNotMatch(scheduled, /한파 경보 \(해제\)/);
  const released = render({ released_alerts: [{ ...event, ended_at: '2026-12-13T08:00:00+09:00' }] });
  assert.match(released, /해제 2026-12-13 08:00/);
  for (const fetch_status of ['DELAYED', 'FAILED', 'UNAVAILABLE']) {
    const stale = render({ fetch_status, alert_status: 'UNKNOWN', active_alerts: null });
    assert.match(stale, /현재 특보 확인 불가.*마지막 수집 성공 2026-12-14 11:12/);
    assert.doesNotMatch(stale, /발효 중인 특보/);
  }
});
