import { useEffect, useState } from 'react';
import { CloudAlert, CloudOff, CloudSun } from 'lucide-react';
import { routes } from './integration';
import { stamp, type Client } from './model';
import { changwonCode } from './regionData';
import { Feedback, useData } from './serverShared';
import { CurrentWeather } from './CurrentWeather';

const types = { HEAT: '폭염', COLD: '한파' };
const levels = { ADVISORY: '주의보', WARNING: '경보' };
const statuses = { SUCCESS: '수집 정상', DELAYED: '수집 지연', FAILED: '수집 실패', UNAVAILABLE: '자료 미제공' };

interface WeatherAlert {
  alert_id: string;
  kind: keyof typeof types;
  severity: keyof typeof levels;
  source_region: string | null;
  issued_at: string;
  effective_at: string;
  ended_at: string | null;
}

interface Weather {
  region_code: string;
  area_name: string;
  supported_types: (keyof typeof types)[];
  fetch_status: keyof typeof statuses;
  alert_status: 'ACTIVE' | 'NONE' | 'UNKNOWN';
  source_url: string;
  as_of_at: string;
  last_success_at: string | null;
  valid_until: string | null;
  active_alerts: WeatherAlert[] | null;
  scheduled_alerts: WeatherAlert[] | null;
  released_alerts: WeatherAlert[] | null;
}

export function WeatherCard({ data, showSource = true }: { data: Weather; showSource?: boolean }) {
  const fresh = data.fetch_status === 'SUCCESS';
  const active = fresh && data.alert_status === 'ACTIVE'
    ? data.active_alerts?.filter(item => !item.ended_at) ?? []
    : [];
  const none = fresh && data.alert_status === 'NONE' && data.active_alerts?.length === 0;
  const Icon = active.length ? CloudAlert : none ? CloudSun : CloudOff;
  const headline = active.length
    ? '발효 중인 특보 ' + active.length + '건'
    : none ? '발효 중인 특보 없음' : '현재 특보 확인 불가';

  function details(alert: WeatherAlert, status: string) {
    return (
      <details key={alert.alert_id} open={status === '발효'}>
        <summary>{alert.source_region || data.area_name} {types[alert.kind]} {levels[alert.severity]} ({status})</summary>
        <p>
          발표 {stamp(alert.issued_at)}
          <br />
          발효 {stamp(alert.effective_at)}
          <br />
          해제 {stamp(alert.ended_at, '미기록')}
        </p>
      </details>
    );
  }

  return (
    <section className={'climate climate-' + (active.length ? 'issued' : 'normal')}>
      <h3><Icon size={21} />{headline}</h3>
      <div className="climate-meta">
        <span>기상청 {data.area_name} · {data.supported_types?.map(type => types[type]).join(' · ')}</span>
        <small>{statuses[data.fetch_status]}</small>
      </div>
      {active.map(alert => details(alert, '발효'))}
      {fresh && data.scheduled_alerts?.map(alert => details(alert, '예정'))}
      {data.released_alerts?.filter(alert => alert.ended_at).map(alert => details(alert, '해제'))}
      <p>
        기준 {stamp(data.as_of_at)}
        <br />
        마지막 수집 성공 {stamp(data.last_success_at, '이력 없음')}
      </p>
      {showSource && /^https?:\/\//i.test(data.source_url) && (
        <a className="source-link" href={data.source_url} target="_blank" rel="noreferrer">기상청 특보 원문</a>
      )}
    </section>
  );
}

const scenarios = [
  { value: 'active', label: '발효', message: '한파 특보 발효' },
  { value: 'none', label: '없음', message: '발효 중인 특보 없음' },
  { value: 'late', label: '수집 지연', message: '특보 자료 수집 지연' },
  { value: 'error', label: '수집 실패', message: '특보 자료 수집 실패' }
];

export function WeatherPreview() {
  const [preview, setPreview] = useState('');
  const scenario = scenarios.find(item => item.value === preview);

  return (
    <details className="weather-preview">
      <summary>시연 시나리오 변경</summary>
      <label className="field">
        특보 표시 예시
        <select value={preview} onChange={event => setPreview(event.target.value)}>
          <option value="">예시 선택</option>
          {scenarios.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      {scenario && (
        <p className="notice" role="status">
          <b>가상 시나리오</b>
          <br />
          {scenario.message}
          <br />
          표시 예시이며 실제 특보와 위험점수에는 영향을 주지 않습니다.
        </p>
      )}
    </details>
  );
}

interface WeatherPanelProps {
  clients?: Client[];
  revision?: number;
  regionId?: string;
}

export function WeatherPanel({ regionId, revision = 0 }: WeatherPanelProps) {
  const [attempt, refresh] = useState(0);
  // 전 지역에 동일한 창원 특보 구역이 적용된다. 대상자의 UUID는 특보 조회에 사용하지 않는다.
  const code = regionId ?? changwonCode;
  const path = /^\d{10}$/.test(code) ? routes.weather(code) : null;
  const { value, error } = useData<Weather>(path, revision + attempt);

  useEffect(() => {
    if (!value) return;
    const now = Date.now();
    const expires = Date.parse(value.valid_until ?? '');
    const next = expires > now ? expires : now + 300_000;
    function check() {
      if (!document.hidden && Date.now() >= next) refresh(n => n + 1);
    }
    const timer = window.setTimeout(check, Math.max(1000, next - now));
    document.addEventListener('visibilitychange', check);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', check);
    };
  }, [value]);

  return (
    <>
      {!regionId && <CurrentWeather />}
      <div className="weather-panel">
        {value && value.region_code === code
          ? <WeatherCard data={value} showSource={!!regionId} />
          : <Feedback error={!path || value ? '선택한 지역의 기상특보를 확인할 수 없습니다.' : error} retry={() => refresh(n => n + 1)} />}
      </div>
    </>
  );
}
