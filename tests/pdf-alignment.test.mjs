import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('public source snapshot reconciles 8 dongs, facility records and population totals', () => {
  const data = JSON.parse(readFileSync(new URL('../src/public-regions.json', import.meta.url), 'utf8'));
  assert.equal(data.dongs.length, 8);
  assert.equal(data.facilities.length, 117);
  assert.equal(data.dongs.reduce((a, b) => a + b.total, 0), 243777);
  assert.equal(data.dongs.reduce((a, b) => a + b.older, 0), 33357);
  assert.equal(new Set(data.facilities.map(r => r.id)).size, 117);
  assert.ok(data.facilities.every(f => data.dongs.some(d => d.name === f.dong) && f.address));
});
