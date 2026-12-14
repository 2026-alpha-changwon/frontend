import { localTime } from './model.ts';

// 창원 도심의 고정 지점을 조회한다. 담당 지역 코드와 대상자 위치는 전송하지 않는다.
const query = new URLSearchParams({
  latitude: '35.228',
  longitude: '128.682',
  timezone: 'Asia/Seoul',
  forecast_days: '1',
  temperature_unit: 'celsius',
  wind_speed_unit: 'ms',
  current: 'temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,is_day',
  daily: 'temperature_2m_min,temperature_2m_max'
});
const endpoint = 'https://api.open-meteo.com/v1/forecast?' + query;

export const refreshPeriod = 15 * 60_000;

type Fields = Record<string, unknown>;

function fields(value: unknown): Fields {
  return value && typeof value === 'object' ? value as Fields : {};
}

function measure(value: unknown, min: number, max: number) {
  return typeof value === 'number' && value >= min && value <= max ? value : null;
}

function temperature(value: unknown, unit: unknown) {
  return unit === '°C' ? measure(value, -90, 70) : null;
}

export function parseForecast(payload: unknown, now = new Date()) {
  const data = fields(payload);
  const current = fields(data.current);
  const units = fields(data.current_units);
  const time = current.time;
  const degrees = temperature(current.temperature_2m, units.temperature_2m);
  if (degrees === null || data.utc_offset_seconds !== 32400 ||
      typeof time !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(time)) {
    throw new Error('창원 날씨의 기온이나 기준 시각을 확인할 수 없습니다.');
  }

  const at = new Date(time + '+09:00');
  const age = now.getTime() - at.getTime();
  const today = localTime(now).slice(0, 10);
  if (!Number.isFinite(age) || age > 2 * refreshPeriod || age < -refreshPeriod ||
      localTime(at) !== time || time.slice(0, 10) !== today) {
    throw new Error('최신 날씨가 아직 제공되지 않았습니다.');
  }

  const daily = fields(data.daily);
  const dailyUnits = fields(data.daily_units);
  const day = Array.isArray(daily.time) ? daily.time.indexOf(today) : -1;
  function dailyTemperature(key: string) {
    const values = daily[key];
    return Array.isArray(values) ? temperature(values[day], dailyUnits[key]) : null;
  }
  const low = dailyTemperature('temperature_2m_min');
  const high = dailyTemperature('temperature_2m_max');

  return {
    time,
    degrees,
    code: typeof current.weather_code === 'number' ? current.weather_code : null,
    night: current.is_day === 0,
    feelsLike: temperature(current.apparent_temperature, units.apparent_temperature),
    humidity: units.relative_humidity_2m === '%' ? measure(current.relative_humidity_2m, 0, 100) : null,
    wind: units.wind_speed_10m === 'm/s' ? measure(current.wind_speed_10m, 0, 150) : null,
    range: low !== null && high !== null && low <= high ? { low, high } : null
  };
}

export type Forecast = ReturnType<typeof parseForecast>;

export async function fetchForecast(signal: AbortSignal): Promise<Forecast> {
  const timeout = AbortSignal.timeout(10_000);
  let data: unknown;
  try {
    const response = await fetch(endpoint, {
      signal: AbortSignal.any([signal, timeout]),
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      cache: 'no-store'
    });
    if (!response.ok) throw new Error(String(response.status));
    data = await response.json();
  } catch (error) {
    if (signal.aborted) throw error;
    throw new Error(timeout.aborted ? '날씨 조회 시간이 초과되었습니다.' : '창원 날씨를 불러오지 못했습니다.');
  }
  return parseForecast(data);
}
