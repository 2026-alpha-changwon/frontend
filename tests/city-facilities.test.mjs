import test from 'node:test';
import assert from 'node:assert/strict';
import { facilitySources, loadCityFacilities } from '../src/facilityData.ts';
import snapshot from '../public/changwon-facilities.json' with { type: 'json' };
import population from '../src/city-population.json' with { type: 'json' };

test('the public snapshot covers all 55 administrative areas including 117 Seongsan senior centers', async t => {
  const controller = new AbortController();
  t.mock.method(globalThis, 'fetch', async (url, { signal }) => {
    assert.equal(url, '/changwon-facilities.json');
    assert.equal(signal, controller.signal);
    return Response.json(snapshot);
  });
  const sites = await loadCityFacilities(controller.signal);
  const counts = {};
  const expected = population.districts.flatMap(d => d.dongs.map(town => d.name + ' ' + town.name));
  assert.equal(new Set(expected).size, 55);
  assert.deepEqual(new Set(sites.map(s => s.district + ' ' + s.dong)), new Set(expected));
  assert.equal(sites.filter(s => s.district === '성산구' && s.type === '경로당').length, 117);
  assert.equal(new Set(sites.map(s => s.id)).size, sites.length);

  for (const site of sites) {
    counts[site.type] = (counts[site.type] ?? 0) + 1;
    assert.equal(site.verified, true);
    assert.ok(site.address.includes(site.district));
    assert.ok(Object.values(facilitySources).some(s => s.name === site.source_label && s.date === site.date));
  }
  assert.deepEqual(counts, { 경로당: 1040, 마을회관: 19, 그늘막쉼터: 315, 건강증진센터: 3 });
});

test('each facility links to three distinct stops by straight-line distance, using unrounded metres for coverage', async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json(snapshot));
  const sites = await loadCityFacilities(new AbortController().signal);
  const rad = Math.PI / 180;
  for (const site of sites) {
    assert.equal(new Set(site.stops.map(stop => stop.id)).size, 3);
    let previous = 0;
    for (const stop of site.stops) {
      const p = site.lat * rad;
      const q = stop.lat * rad;
      const angle = Math.sin(p) * Math.sin(q) + Math.cos(p) * Math.cos(q) * Math.cos((site.lng - stop.lng) * rad);
      const distance = 6371000 * Math.acos(Math.min(1, angle));
      assert.ok(stop.metres >= previous);
      assert.equal(stop.metres, Math.round(distance));
      assert.equal(stop.within500m, distance <= 500);
      previous = stop.metres;
    }
  }
  assert.equal(sites.filter(s => s.stops[0].within500m).length, 1360);
});

test('missing files, invalid coordinates and unresolved stop IDs cannot yield verified facilities', async t => {
  const signal = new AbortController().signal;
  const site = snapshot.facilities[0];
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 404 }));
  await assert.rejects(loadCityFacilities(signal), /공개 시설/);
  for (const payload of [
    { facilities: [{ ...site, lat: 0 }], stops: snapshot.stops },
    { facilities: [site], stops: [] },
    { facilities: [{ ...site, stops: Array(3).fill(site.stops[0]) }], stops: snapshot.stops },
    { facilities: [site, site], stops: snapshot.stops },
    { facilities: [{ ...site, type: '미확인' }], stops: snapshot.stops }
  ]) {
    fetch.mock.mockImplementation(async () => Response.json(payload));
    await assert.rejects(loadCityFacilities(signal), /위치 또는 정류장/);
  }
});
