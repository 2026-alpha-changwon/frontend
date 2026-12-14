import test from 'node:test';
import assert from 'node:assert/strict';
import snapshot from '../src/district-welfare.json' with { type: 'json' };
import { districtIndicators } from '../src/districtWelfare.ts';

test('창원시 고령 가구와 노인여가복지시설 수는 각각 5개 구의 합계와 같다', () => {
  const { 창원시: city, ...districts } = snapshot.rows;
  assert.equal(Object.keys(districts).length, 5);
  for (const [key, expected] of Object.entries(city)) {
    assert.equal(Object.values(districts).reduce((sum, row) => sum + row[key], 0), expected, key);
  }
  assert.deepEqual(districtIndicators('').map(item => item.value), ['48,964가구', '84,087가구', '1,060곳']);
  assert.deepEqual(districtIndicators('창원시'), districtIndicators(''));
});

test('연령별 성별 합계를 한 번만 세고 읍면동에는 구의 값을 배분하지 않는다', () => {
  const [single, allOlder, facilities] = districtIndicators('성산구');
  assert.equal(single.value, '6,710가구');
  assert.match(single.note, /2025년.*75세 이상.*2,315가구/);
  assert.equal(allOlder.value, '12,718가구');
  assert.match(allOlder.note, /103,707가구 중 12.3%/);
  assert.equal(facilities.value, '119곳');
  assert.match(facilities.note, /2024년.*경로당 114곳/);
  assert.deepEqual(districtIndicators('사파동'), []);
  assert.deepEqual(districtIndicators('toString'), []);
});
