import test from 'node:test';
import assert from 'node:assert/strict';
import {
  crossingCounts, facilityCoverage, publicFacilities, publicWalkLink, seniorDistrict, naverPlaceLink
} from '../src/publicAccess.ts';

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
    assert.deepEqual(site.stops.map(s => s.metres), site.stops.map(s => s.metres).sort((a, b) => a - b));
    const urls = site.stops.map(stop => new URL(publicWalkLink({ ...site, verified: true }, stop.id)));
    assert.equal(new Set(urls.map(u => u.href)).size, 3);
    urls.forEach((u, i) => {
      assert.equal(u.origin, 'https://map.naver.com');
      const [, p, directions, origin, destination, via, method] = u.pathname.split('/');
      assert.deepEqual([p, directions, via, method], ['p', 'directions', '-', 'walk']);
      for (const [raw, point] of [[origin, site.stops[i]], [destination, site]]) {
        const [x, y] = raw.split(',').map(Number);
        const lng = x / 6378137 * 180 / Math.PI;
        const lat = Math.atan(Math.sinh(y / 6378137)) * 180 / Math.PI;
        assert.ok(Math.abs(lng - point.lng) < 1e-7);
        assert.ok(Math.abs(lat - point.lat) < 1e-7);
      }
    });
  }
  const [first, second] = publicFacilities('');
  assert.equal(publicWalkLink({ ...first, verified: true }, second.stops[0].id), null);
  assert.equal(publicWalkLink(first, first.stops[0].id), null);
  assert.equal(naverPlaceLink(first), null);
  assert.equal(naverPlaceLink({ ...first, verified: true, lng: 0 }), null);
  const destination = new URL(naverPlaceLink({ ...first, verified: true }));
  assert.equal(destination.origin, 'https://map.naver.com');
  assert.equal(decodeURIComponent(destination.pathname), '/p/search/' + first.address);
});
