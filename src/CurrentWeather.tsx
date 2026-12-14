import { useEffect, useReducer } from 'react';
import {
  Cloud, CloudDrizzle, CloudFog, CloudLightning, CloudMoon, CloudRain, CloudSnow,
  CloudSun, ExternalLink, Moon, RefreshCw, Sun
} from 'lucide-react';
import { Feedback, useResource } from './serverShared';
import { fetchForecast, refreshPeriod, type Forecast } from './weather';
import './weather.css';

function conditions({ code, night }: Forecast) {
  switch (code) {
    case 0: return { label: '맑음', Icon: night ? Moon : Sun };
    case 1: return { label: '대체로 맑음', Icon: night ? CloudMoon : CloudSun };
    case 2: return { label: '구름 조금', Icon: night ? CloudMoon : CloudSun };
    case 3: return { label: '흐림', Icon: Cloud };
    case 45: case 48: return { label: '안개', Icon: CloudFog };
    case 51: case 53: case 55: return { label: '이슬비', Icon: CloudDrizzle };
    case 56: case 57: case 66: case 67: return { label: '어는 비', Icon: CloudRain };
    case 61: case 63: case 65: return { label: '비', Icon: CloudRain };
    case 71: case 73: case 75: case 77: return { label: '눈', Icon: CloudSnow };
    case 80: case 81: case 82: return { label: '소나기', Icon: CloudRain };
    case 85: case 86: return { label: '눈 소나기', Icon: CloudSnow };
    case 95: case 96: case 99: return { label: '뇌우', Icon: CloudLightning };
    default: return { label: '날씨 상태 미확인', Icon: null };
  }
}

export function ForecastDetails({ forecast }: { forecast: Forecast }) {
  const { time, degrees, range, feelsLike, humidity, wind } = forecast;
  const { Icon, label } = conditions(forecast);
  return (
    <>
      <div className="weather-now">
        <strong>{Icon && <Icon size={30} aria-hidden="true" />}{degrees}°C</strong>
        <span>{label}</span>
      </div>
      <p className="weather-range">
        {range ? <><span>오늘 최저 <b>{range.low}°</b></span> · <span>최고 <b>{range.high}°</b></span></> : '오늘 최저·최고 기온 미제공'}
      </p>
      <dl className="weather-values">
        <div><dt>체감</dt><dd>{feelsLike === null ? '미제공' : feelsLike + '°C'}</dd></div>
        <div><dt>습도</dt><dd>{humidity === null ? '미제공' : humidity + '%'}</dd></div>
        <div><dt>풍속</dt><dd>{wind === null ? '미제공' : wind + ' m/s'}</dd></div>
      </dl>
      <small>
        <time dateTime={time + '+09:00'}>{time.slice(5, 10).replace('-', '.')} {time.slice(11)}</time>
        {' 한국 시간 · 모델 예측값'}
      </small>
      <small>
        <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo</a>
        {' · '}
        <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a>
      </small>
    </>
  );
}

export function CurrentWeather() {
  const [revision, refresh] = useReducer((n: number) => n + 1, 0);
  const { value, error } = useResource(String(revision), fetchForecast);

  useEffect(() => {
    const now = Date.now();
    const next = now + refreshPeriod - (now % refreshPeriod);
    const onVisible = () => {
      if (!document.hidden && Date.now() >= next) refresh();
    };
    const timer = window.setTimeout(() => {
      if (!document.hidden) refresh();
    }, next - now);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [revision]);

  return (
    <section className="current-weather" aria-label="창원 도심 현재 날씨">
      <div className="weather-heading">
        <h3>창원 도심 날씨</h3>
        {value && (
          <button type="button" className="more-link" onClick={refresh} aria-label="창원 도심 날씨 새로고침">
            <RefreshCw size={15} aria-hidden="true" />새로고침
          </button>
        )}
      </div>
      {value ? <ForecastDetails forecast={value} /> : <Feedback error={error} retry={refresh} />}
      <a className="more-link" href="https://www.weather.go.kr/w/special-report/overall.do" target="_blank" rel="noreferrer">
        기상청 특보 확인 <ExternalLink size={15} aria-hidden="true" />
      </a>
    </section>
  );
}
