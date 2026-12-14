import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test, { after } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

const city = JSON.parse(readFileSync(new URL('../src/city-population.json', import.meta.url), 'utf8'));
const vite = await createServer({
  configFile: false,
  optimizeDeps: { noDiscovery: true },
  server: { middlewareMode: true, hmr: false, watch: null },
  appType: 'custom'
});
after(() => vite.close());
const { CityPopulation } = await vite.ssrLoadModule('/src/CityPopulation.tsx');

function render(district = '', dong = '', clients = []) {
  return renderToStaticMarkup(createElement(CityPopulation, { district, dong, clients, onSelect() {} }));
}

test('읍면동 합계와 행정안전부·KOSIS의 창원시 5개 구 합계가 일치한다', () => {
  assert.equal(city.date, '2026-06-30');
  assert.equal(city.total, 986273);
  assert.equal(city.older, 213013);
  assert.deepEqual(city.districts.map(area => area.dongs.length), [7, 8, 15, 12, 13]);
  const codes = new Set();
  for (const area of city.districts) {
    for (const town of area.dongs) {
      assert.ok(town.code.startsWith(area.code));
      assert.ok(town.older > 0 && town.older <= town.total);
      codes.add(town.code);
    }
    for (const key of ['total', 'older']) {
      assert.equal(area.dongs.reduce((sum, town) => sum + town[key], 0), area[key]);
    }
  }
  assert.equal(codes.size, 55);
  for (const key of ['total', 'older']) {
    assert.equal(city.districts.reduce((sum, area) => sum + area[key], 0), city[key]);
  }
});

test('창원시 기준일과 합계, 고령비율 순위, 통계 출처를 표시한다', () => {
  const html = render();
  for (const value of ['2026-06-30', '986,273명', '213,013명', '21.6%', 'DT_1B04005N', '15108074', '15108092']) {
    assert.ok(html.includes(value), value);
  }
  const table = html.split('<tbody>')[1];
  assert.equal(table.match(/<tr>/g).length, 5);
  assert.match(table, /마산합포구.*마산회원구.*의창구.*진해구.*성산구/);
});

test('구·읍면동별 인구와 고령인구 비율은 동일한 지역만 사용한다', () => {
  const cases = [{ region: { district_name: '창원시 성산구', name: '중앙동' } }];
  const district = render('성산구', '', cases);
  assert.match(district, /245,292명.*37,569명.*15.3%/);
  assert.match(district, /중앙동<\/button><small>서버 배정 사례/);
  const township = render('마산합포구', '진전면', cases);
  assert.match(township, /마산합포구 진전면.*3,548명.*2,038명.*57.4%/);
  assert.match(township, /aria-pressed="true">진전면/);
  assert.doesNotMatch(township, /서버 배정 사례/);
  assert.equal(township.split('<tbody>')[1].match(/<tr>/g).length, 15);
});
