import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { createFacilityMap } from '../src/naverMaps.ts';
import { publicFacilities } from '../src/publicAccess.ts';

test('네이버 지도는 공개 시설과 세 정류장의 위도·경도를 사용하고 선택 이벤트를 해제한다', () => {
  const markers = new Set();
  const clicks = new Map();
  let bounds, size, destroyed = false;
  class Point {
    constructor(a, b) { this.values = [a, b]; }
  }
  const sdk = {
    Map: class {
      fitBounds(points) { bounds = points.map(point => point.values); }
      setSize(next) { size = next.values; }
      destroy() { destroyed = true; }
    },
    Marker: class {
      constructor(options) { this.options = options; markers.add(this); }
      setMap(value) { if (value === null) markers.delete(this); }
    },
    Event: {
      addListener(marker, event, handler) {
        assert.equal(event, 'click');
        clicks.set(marker, handler);
        return marker;
      },
      removeListener(listener) { clicks.delete(listener); }
    },
    LatLng: Point, Size: Point, Point
  };

  const [first, second] = publicFacilities('');
  const view = createFacilityMap(sdk, { clientWidth: 340, clientHeight: 280 }, first);
  let selected;
  view.show(first, first.stops, first.stops[1].id, id => { selected = id; });
  assert.deepEqual(bounds, [first, ...first.stops].map(p => [p.lat, p.lng]));
  assert.equal(markers.size, 4);
  assert.match([...markers][2].options.icon.content, /current/);
  clicks.get([...markers][3])();
  assert.equal(selected, first.stops[2].id);
  view.resize();
  assert.deepEqual(size, [340, 280]);
  view.show(second, [], '', () => {});
  assert.equal(markers.size, 1);
  assert.equal(clicks.size, 0);
  view.destroy();
  assert.ok(destroyed);
  assert.equal(markers.size, 0);
});

async function mapServer(t, clientId) {
  const vite = await createServer({
    configFile: false,
    optimizeDeps: { noDiscovery: true },
    envFile: false,
    define: { 'import.meta.env.VITE_NAVER_MAP_CLIENT_ID': JSON.stringify(clientId) },
    server: { middlewareMode: true, hmr: false, watch: null, ws: false },
    appType: 'custom'
  });
  t.after(() => vite.close());
  return vite;
}

test('공개 ID가 있으면 시설 목록에 네이버 지도 영역과 세 정류장이 표시된다', async t => {
  const vite = await mapServer(t, 'test-client');
  const { FacilityDirectory } = await vite.ssrLoadModule('/src/FacilityDirectory.tsx');
  const site = { ...publicFacilities('')[0], verified: true };
  const html = renderToStaticMarkup(createElement(FacilityDirectory, { title: '시설', rows: [site] }));
  assert.ok(html.includes(site.name + ' 네이버 지도'));
  assert.match(html, /class="naver-canvas"/);
  assert.equal(html.match(/type="radio"/g)?.length, 3);
  assert.match(html, /https:\/\/map\.naver\.com\/p\/directions\//);
  assert.doesNotMatch(html, /네이버 지도 연결 전/);
});

test('공개 ID가 없으면 좌표 배치도와 네이버 지도 링크를 제공한다', async t => {
  const vite = await mapServer(t, '');
  const { FacilityMap } = await vite.ssrLoadModule('/src/FacilityMap.tsx');
  const site = { ...publicFacilities('')[0], verified: true };
  const html = renderToStaticMarkup(createElement(FacilityMap, { site }));
  assert.match(html, /공개 좌표 배치도/);
  assert.match(html, /https:\/\/map\.naver\.com\/p\/search\//);
  assert.doesNotMatch(html, /naver-canvas/);
});

test('인증 실패 후 다시 요청할 수 있고 동시 호출은 SDK 하나만 로드한다', async t => {
  const vite = await mapServer(t, 'test-client');
  const scripts = [];
  const events = new EventTarget();
  globalThis.window = Object.assign(events, { setTimeout, clearTimeout });
  globalThis.document = {
    head: { appendChild(script) { scripts.push(script); } },
    createElement() { return { remove() { scripts.splice(scripts.indexOf(this), 1); } }; }
  };
  t.after(() => {
    delete globalThis.window;
    delete globalThis.document;
  });

  const { loadNaverMaps } = await vite.ssrLoadModule('/src/naverMaps.ts');
  const first = loadNaverMaps();
  assert.equal(first, loadNaverMaps());
  assert.equal(scripts.length, 1);
  const url = new URL(scripts[0].src);
  assert.equal(scripts[0].referrerPolicy, 'strict-origin-when-cross-origin');
  assert.equal(url.origin + url.pathname, 'https://oapi.map.naver.com/openapi/v3/maps.js');
  assert.equal(url.searchParams.get('ncpKeyId'), 'test-client');
  assert.deepEqual([...url.searchParams.keys()], ['ncpKeyId', 'callback']);
  window.navermap_authFailure();
  await assert.rejects(first, /불러오지 못했습니다/);
  assert.equal(scripts.length, 0);
  const next = loadNaverMaps();
  window.naver = { maps: { Map: class {}, Marker: class {} } };
  window[url.searchParams.get('callback')]();
  assert.equal(await next, window.naver.maps);
  assert.equal(await loadNaverMaps(), window.naver.maps);
  assert.equal(scripts.length, 1);
});
