import { useState } from 'react';
import { CloudAlert, CloudOff, CloudSun } from 'lucide-react';
import { features, routes } from './integration';
import { stamp, type Client } from './model';
import { Feedback, useData } from './serverShared';
import { CurrentWeather } from './CurrentWeather';

interface WeatherAlert {
  title: string;
  level: string;
  area: string;
  issued_at: string;
  effective_at: string;
  released_at: string | null;
  status: 'ACTIVE' | 'EXPECTED' | 'RELEASED';
}

interface Weather {
  collection_status: 'OK' | 'DELAYED' | 'FAILED';
  last_success_at: string | null;
  source_label: string;
  reference_at: string;
  supported_types?: string[];
  alerts: WeatherAlert[];
}

function isActive(alert: WeatherAlert) {
  return alert.status === 'ACTIVE' && !alert.released_at;
}

function alertLabel(alert: WeatherAlert, fresh: boolean) {
  if (alert.released_at || alert.status === 'RELEASED') return '해제';
  if (alert.status === 'EXPECTED') return '예정';
  return fresh ? '발효' : '이전 자료';
}

export function WeatherCard({ data }: { data: Weather }) {
  const { alerts, collection_status } = data;
  const fresh = collection_status === 'OK' && Array.isArray(alerts);
  const count = alerts?.filter(isActive).length ?? 0;
  const Icon = !fresh ? CloudOff : count ? CloudAlert : CloudSun;
  const status = fresh ? '수집 정상' : collection_status === 'DELAYED' ? '수집 지연' : '수집 실패';
  const headline = count ? '발효 중인 특보 ' + count + '건' : '발효 중인 특보 없음';

  return (
    <section className={'climate climate-' + (fresh && count ? 'issued' : 'normal')}>
      <h3><Icon size={21} />{fresh ? headline : '현재 특보 확인 불가'}</h3>
      <div className="climate-meta"><span>지역 기상특보</span><small>{status}</small></div>
      {!fresh && alerts?.length > 0 && <p>마지막 수집 자료입니다. 현재 상태와 다를 수 있습니다.</p>}
      {alerts?.map((alert, index) => (
        <details key={index} open={fresh && isActive(alert)}>
          <summary>{alert.area} {alert.title} {alert.level} ({alertLabel(alert, fresh)})</summary>
          <p>
            발표 {stamp(alert.issued_at)}
            <br />
            발효 {stamp(alert.effective_at)}
            <br />
            해제 {stamp(alert.released_at, '미기록')}
          </p>
        </details>
      ))}
      <p>
        {data.source_label} · 기준 {stamp(data.reference_at)}
        <br />
        마지막 수집 성공 {stamp(data.last_success_at, '이력 없음')}
      </p>
      {data.supported_types && <small>제공 범위 {data.supported_types.join(' · ')}</small>}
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

function WeatherAlerts({ clients, revision = 0, regionId }: WeatherPanelProps) {
  const [selected, setSelected] = useState('');
  const [retries, setRetries] = useState(0);
  const areas = new Map(clients?.map(({ region }) => [region.id, region.district_name + ' ' + region.name]));
  const id = regionId ?? (areas.has(selected) ? selected : areas.keys().next().value);
  const path = id ? routes.weather(id) : null;
  const { value, error } = useData<Weather>(path, revision + retries);

  if (!id) {
    return (
      <section className="climate">
        <h3><CloudOff size={21} />기상특보 확인 대기</h3>
        <div className="climate-meta"><span>기후위험</span><small>특보 자료 미제공</small></div>
        <p>조회할 지역 정보가 없습니다.</p>
      </section>
    );
  }

  return (
    <div className="weather-panel">
      {!regionId && (
        <label className="field">
          특보 지역
          <select value={id} onChange={event => setSelected(event.target.value)}>
            {[...areas].map(([code, name]) => <option value={code} key={code}>{name}</option>)}
          </select>
        </label>
      )}
      {value
        ? <WeatherCard data={value} />
        : <Feedback error={error} retry={() => setRetries(n => n + 1)} />}
    </div>
  );
}

export function WeatherPanel(props: WeatherPanelProps) {
  return (
    <>
      {!props.regionId && <CurrentWeather />}
      {features.weather && <WeatherAlerts {...props} />}
    </>
  );
}
