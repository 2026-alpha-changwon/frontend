import test from 'node:test';
import assert from 'node:assert/strict';
import { crossingCounts, facilityCoverage, publicFacilities, publicWalkLink, seniorDistrict } from '../src/publicAccess.ts';

test('published district figures keep their year and denominator; partial coverage does not become zero', () => {
  const { households, assistance } = seniorDistrict;
  assert.equal((households.one / households.older * 100).toFixed(1), '31.4');
  assert.deepEqual(assistance, { recipients: 1548, publishedPercent: 5.9, year: 2022 });
  assert.deepEqual(crossingCounts(''), { rows: 270, present: 86, curbKnown: 86, lowered: 86 });
  assert.deepEqual(crossingCounts('사파동'), { rows: 2, present: 0, curbKnown: 0, lowered: 0 });
  assert.equal(crossingCounts('반송동'), null);
  assert.deepEqual(facilityCoverage('사파동'), { total: 2, near: 2 });
  assert.equal(facilityCoverage('중앙동'), null);
});

test('public pedestrian links use distinct selected stops; unknown and cross-facility IDs are rejected', () => {
  for (const site of publicFacilities('')) {
    assert.equal(new Set(site.stops.map(s => s.id)).size, 3);
    assert.deepEqual(site.stops.map(s => s.metres), site.stops.map(s => s.metres).sort((a, b) => a-b));
    const urls = site.stops.map(stop => new URL(publicWalkLink(site.id, stop.id)));
    assert.equal(new Set(urls.map(u => u.href)).size, 3);
    urls.forEach((u, i) => {
      assert.equal(u.origin, 'https://map.kakao.com');
      const [, link, by, walk, origin, destination] = u.pathname.split('/');
      assert.deepEqual([link, by, walk], ['link', 'by', 'walk']);
      assert.deepEqual(origin.split(',').slice(1).map(Number), [site.stops[i].lat, site.stops[i].lng]);
      assert.deepEqual(destination.split(',').slice(1).map(Number), [site.lat, site.lng]);
    });
  }
  const [first, second] = publicFacilities('');
  assert.equal(publicWalkLink(first.id, second.stops[0].id), null);
  assert.equal(publicWalkLink('CW-002', first.stops[0].id), null);
});
