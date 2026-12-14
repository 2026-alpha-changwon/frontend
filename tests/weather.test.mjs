import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { fetchForecast, parseForecast } from '../src/weather.ts';
import { localTime } from '../src/model.ts';

function response(time = '2026-12-14T00:00') {
  return {
    utc_offset_seconds: 32400,
    current_units: {
      temperature_2m: '°C', apparent_temperature: '°C',
      relative_humidity_2m: '%', wind_speed_10m: 'm/s'
    },
    current: {
      time, temperature_2m: 0, apparent_temperature: -2.4,
      relative_humidity_2m: 70, wind_speed_10m: 0, weather_code: 71, is_day: 0
    },
    daily_units: { temperature_2m_min: '°C', temperature_2m_max: '°C' },
    daily: {
      time: [time.slice(0, 10)], temperature_2m_min: [-3], temperature_2m_max: [5]
    }
  };
}

const now = new Date('2026-12-13T15:08:00Z');

test('한국 날짜로 오늘 기온 범위를 고르고 0°C와 무풍을 유지한다', () => {
  const model = response();
  const data = parseForecast(model, now);
  assert.equal(data.degrees, 0);
  assert.equal(data.wind, 0);
  assert.equal(data.feelsLike, -2.4);
  assert.deepEqual(data.range, { low: -3, high: 5 });
  model.daily.time[0] = '2026-12-13';
  assert.equal(parseForecast(model, now).range, null);
});

test('오래된 시각, 이전 날짜, 누락 기온과 단위 불일치를 현재 날씨로 사용하지 않는다', () => {
  for (const time of ['2026-12-13T23:59', '2026-12-14T08:00', 'invalid']) {
    assert.throws(() => parseForecast(response(time), now));
  }
  assert.throws(() => parseForecast(response(), new Date('2026-12-14T01:00:00+09:00')));
  const model = response();
  model.current_units.wind_speed_10m = 'km/h';
  model.current.relative_humidity_2m = 101;
  model.daily.temperature_2m_max = [null];
  const data = parseForecast(model, now);
  assert.equal(data.wind, null);
  assert.equal(data.humidity, null);
  assert.equal(data.range, null);
  model.current_units.temperature_2m = '°F';
  assert.throws(() => parseForecast(model, now));
  model.current_units.temperature_2m = '°C';
  model.current.temperature_2m = null;
  assert.throws(() => parseForecast(model, now));
});

test('공개 지점과 조회 항목만 전송하고 응답을 새로 읽는다', async t => {
  let count = 0;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const { origin, pathname, searchParams } = new URL(url);
    assert.equal(origin + pathname, 'https://api.open-meteo.com/v1/forecast');
    assert.equal(searchParams.get('latitude'), '35.228');
    assert.equal(searchParams.get('longitude'), '128.682');
    assert.equal(searchParams.get('timezone'), 'Asia/Seoul');
    assert.equal(searchParams.get('wind_speed_unit'), 'ms');
    assert.equal(searchParams.size, 8);
    assert.equal(options.credentials, 'omit');
    assert.equal(options.referrerPolicy, 'no-referrer');
    assert.equal(options.cache, 'no-store');
    const model = response(localTime(new Date()));
    model.current.temperature_2m = ++count;
    return Response.json(model);
  });
  const { signal } = new AbortController();
  assert.equal((await fetchForecast(signal)).degrees, 1);
  assert.equal((await fetchForecast(signal)).degrees, 2);
});

test('조회 취소를 전파하고 서버 실패와 잘못된 응답을 표시용 오류로 처리한다', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', (_, { signal }) =>
    new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)))
  );
  const controller = new AbortController();
  const pending = fetchForecast(controller.signal);
  controller.abort();
  await assert.rejects(pending, { name: 'AbortError' });

  for (const reply of [new Response(null, { status: 429 }), new Response('<html>')]) {
    fetch.mock.mockImplementation(async () => reply);
    await assert.rejects(fetchForecast(new AbortController().signal), /불러오지 못했습니다/);
  }
});

const vite = await createServer({
  configFile: false,
  optimizeDeps: { noDiscovery: true },
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  appType: 'custom'
});
after(() => vite.close());

test('예측 자료의 출처와 시각을 밝히고 기상특보 발효 여부를 추정하지 않는다', async () => {
  const { ForecastDetails } = await vite.ssrLoadModule('/src/CurrentWeather.tsx');
  const { WeatherPanel } = await vite.ssrLoadModule('/src/WeatherPanel.tsx');
  const forecast = parseForecast(response(), now);
  const view = renderToStaticMarkup(createElement(ForecastDetails, { forecast }));
  assert.match(view, /0°C/);
  assert.match(view, /눈/);
  assert.match(view, /12.14 00:00/);
  assert.match(view, /모델 예측값/);
  assert.match(view, /https:\/\/open-meteo.com\//);
  assert.doesNotMatch(view, /특보 없음|발효|시연/);
  const home = renderToStaticMarkup(createElement(WeatherPanel));
  assert.match(home, /창원 도심 날씨/);
  assert.match(home, /기상청 특보 확인/);
  assert.doesNotMatch(home, /시연 시나리오/);
  const local = renderToStaticMarkup(createElement(WeatherPanel, { regionId: 'dong' }));
  assert.doesNotMatch(local, /창원 도심 날씨/);
});
