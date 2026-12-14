import test from 'node:test';
import assert from 'node:assert/strict';
import {
  combinePage, facilityPath, fetchAddressIndex, fetchFacilities, getFacilityDetail,
  getFacilityStops, getWalkLink, toFacility
} from '../src/facilityApi.ts';
import { isMappedPlace, naverPlaceLink } from '../src/publicAccess.ts';

const names = new Map([['4812300000', '성산구'], ['4812354000', '사파동']]);
const site = {
  facility_id: 'WC-SEONGSAN', type: '노인복지관', name: '성산노인종합복지관',
  district_code: '4812300000', dong_code: '4812354000', road_address: '창이대로 781',
  latitude: 35.216904, longitude: 128.705203, coordinate_status: 'MATCHED',
  phone: '055-714-9178', opening_hours: '월~토 09:00~17:00',
  source: { source: '시설 이용 안내', source_url: 'https://ssswc.cwwf.or.kr/', reference_date: '2026-12-13' },
  missing_reasons: {}
};
const stop = {
  stop_id: 'CWB379000995', mobile_code: '203913', name: '성원3차APT.노인종합복지관',
  latitude: 35.21568401, longitude: 128.7058056, distance_m: 146.3
};
const page = { page: 1, page_size: 2, total: 1, items: [site], available_types: ['노인복지관', '경로당'], unmapped_count: 0 };
const signal = new AbortController().signal;

function mockPublicApi(t, respond) {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls.push({ url: new URL(url), init });
    return Response.json({ data: respond(calls.length), error: null });
  });
  return calls;
}

test('시설 검색은 행정기관코드, 검색어, 유형과 페이지를 서버에 전달한다', async t => {
  const calls = mockPublicApi(t, () => page);
  const path = facilityPath('4812354000', site.type, ' 성산 & 복지 ', 1, 2);
  assert.deepEqual(await fetchFacilities(path, signal), page);
  const [{ url, init }] = calls;
  assert.equal(url.pathname, '/facilities');
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    region_code: '4812354000', page: '1', page_size: '2', facility_type: '노인복지관', search: '성산 & 복지'
  });
  assert.equal(init.signal, signal);
  assert.equal(init.credentials, 'include');
  assert.throws(() => facilityPath('wrong', '', '', 1, 20), /행정기관코드/);
});

test('명부와 추가 자료가 만나는 페이지에서 시설이 중복되거나 빠지지 않는다', () => {
  const extras = [
    { id: 'old', type: '경로당' }, { id: 'a', type: '마을회관' },
    { id: 'b', type: '건강증진센터' }, { id: 'c', type: '그늘막쉼터' }
  ];
  const first = combinePage(page, extras, names);
  const second = combinePage({ ...page, page: 2, items: [] }, extras, names);
  assert.equal(first.total, 4);
  assert.deepEqual([...first.items, ...second.items].map(row => row.id), ['WC-SEONGSAN', 'a', 'b', 'c']);
  assert.equal(first.items[0].district, '성산구');
  assert.equal(first.items[0].dong, '사파동');
  assert.equal(first.items[0].hours, site.opening_hours);
  assert.equal(first.items[0].date, '2026-12-13');
});

test('주소 포함 검색은 선택 지역의 명부를 끝까지 조회하고 잘못된 페이지는 거부한다', async t => {
  const calls = mockPublicApi(t, n => ({
    ...page, page: n, page_size: 100, total: 101,
    items: n === 1 ? Array.from({ length: 100 }, (_, i) => ({ ...site, facility_id: 'SC-' + i })) : [site]
  }));
  const list = await fetchAddressIndex('4812300000', signal);
  assert.equal(list.length, 101);
  assert.equal(list.at(-1).road_address, '창이대로 781');
  assert.equal(calls[1].url.searchParams.get('page'), '2');
  assert.equal(calls[1].url.searchParams.get('region_code'), '4812300000');
  await assert.rejects(fetchFacilities(facilityPath('4812300000', '', '', 1, 20), signal), /페이지/);
});

test('좌표가 미확인인 명부는 누락 사유만 표시하며 상세 응답의 시설 ID를 검사한다', async t => {
  const row = toFacility({ ...site, coordinate_status: 'UNCONFIRMED', missing_reasons: { coordinates: '위치 미확인' } }, names);
  assert.equal(row.missing.coordinates, '위치 미확인');
  assert.equal(isMappedPlace(row), false);
  assert.equal(naverPlaceLink(row), null);
  const calls = mockPublicApi(t, () => site);
  assert.ok(isMappedPlace(await getFacilityDetail(site.facility_id, signal)));
  assert.equal(calls[0].url.pathname, '/facilities/WC-SEONGSAN');
  await assert.rejects(getFacilityDetail('SC-OTHER', signal), /일치/);
});

test('공개 시설 주변 정류장은 검색어와 시설 ID로 조회하고 거리순과 소수점을 유지한다', async t => {
  const next = { ...stop, stop_id: 'CWB379000999', distance_m: 500.1 };
  const calls = mockPublicApi(t, n => ({ items: n === 1 ? [next, stop] : [stop, stop], distance_method: 'STRAIGHT_LINE' }));
  const { stops } = await getFacilityStops(site.facility_id, ' 성원 ', signal);
  assert.equal(calls[0].url.pathname, '/bus-stops');
  assert.deepEqual(Object.fromEntries(calls[0].url.searchParams), {
    facility_id: 'WC-SEONGSAN', page_size: '3', search: '성원'
  });
  assert.deepEqual(stops.map(row => [row.id, row.metres, row.within500m]), [
    ['CWB379000995', 146.3, true], ['CWB379000999', 500.1, false]
  ]);
  await assert.rejects(getFacilityStops(site.facility_id, '', signal), /정류장/);
});

test('도보 길찾기는 공개 지점 ID 두 개만 전송하고 다른 제공자와 개인 UUID를 차단한다', async t => {
  const request = { origin_id: stop.stop_id, destination_id: site.facility_id, mode: 'walk' };
  const link = 'https://map.kakao.com/link/by/walk/stop,35,128/site,35,128';
  const calls = mockPublicApi(t, n => ({ ...request, provider: 'KAKAO_MAP', url: n === 1 ? link : 'https://example.org/' }));
  assert.equal(await getWalkLink(stop.stop_id, site.facility_id, signal), link);
  assert.equal(calls[0].url.pathname, '/routes/link');
  assert.deepEqual(Object.fromEntries(calls[0].url.searchParams), request);
  await assert.rejects(getWalkLink(stop.stop_id, site.facility_id, signal), /링크/);
  await assert.rejects(getWalkLink('12345678-1234-1234-1234-123456789abc', site.facility_id, signal), /공개/);
  assert.equal(calls.length, 2);
});

test('서버 명부 선택 시 같은 정류장을 네이버 지도와 서버의 도보 경로에 사용한다', async t => {
  const { createServer } = await import('vite');
  const { createElement } = await import('react');
  const { renderToStaticMarkup } = await import('react-dom/server');
  const kakao = 'https://map.kakao.com/link/by/walk/stop,35,128/site,35,128';
  const loaded = {
    ...page,
    page_size: 20
  };
  const sdkSite = toFacility(site, names);
  const sdkStop = { id: stop.stop_id, number: stop.mobile_code, name: stop.name, lat: stop.latitude, lng: stop.longitude, metres: stop.distance_m };
  const vite = await createServer({
    configFile: false,
    envFile: false,
    optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    appType: 'custom',
    plugins: [{
      name: 'facility-map-fixture',
      load(id) {
        if (!id.endsWith('/src/serverShared.tsx')) return;
        return `
          export * from '/src/serverShared.tsx?original';
          export function useResource(key) {
            if (!key) return {};
            if (key.includes('/facilities?')) return {value: ${JSON.stringify(loaded)}};
            if (key.includes('CWB379000995')) return {value: ${JSON.stringify(kakao)}};
            if (JSON.parse(key)[0] === 'stops') return {value: {stops: [${JSON.stringify(sdkStop)}]}};
            return {value: ${JSON.stringify(sdkSite)}};
          }
        `;
      }
    }]
  });
  t.after(() => vite.close());
  const { FacilityDirectory } = await vite.ssrLoadModule('/src/FacilityDirectory.tsx');
  const html = renderToStaticMarkup(createElement(FacilityDirectory, {
    title: '성산구', server: { regionCode: '4812300000', names, revision: 0 }, rows: []
  }));
  assert.ok(html.includes('성산구 사파동'));
  assert.ok(html.includes('146.3m'));
  assert.ok(html.includes('https://map.naver.com/p/directions/'));
  assert.ok(html.includes(kakao));
});
