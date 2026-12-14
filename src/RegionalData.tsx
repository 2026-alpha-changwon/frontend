import { useState } from 'react';
import { features, routes } from './integration';
import { stamp } from './model';
import { Feedback, useData } from './serverShared';
import { FacilityDirectory, type Facility } from './FacilityDirectory';
import { WeatherPanel } from './WeatherPanel';

export { FacilityDirectory, filterFacilities, type Facility } from './FacilityDirectory';
export { WeatherCard, WeatherPreview, WeatherPanel } from './WeatherPanel';

interface Indicator {
  name: string;
  value: number | null;
  unit: string;
  numerator?: number | null;
  denominator?: number | null;
  reference_date: string;
  source_label: string;
  source_url?: string;
  reason?: string;
}

interface Area {
  code: string;
  name: string;
  reference_date?: string;
  assignment?: {
    assigned_count: number;
    high_count: number;
    worker_count: number;
    queried_at: string;
  };
  indicators: Indicator[];
  facilities: Facility[] | null;
}

interface Overview {
  districts: (Area & { dongs: Area[] })[];
}

function hasValue(indicator?: Indicator): indicator is Indicator & { value: number } {
  return indicator?.value != null && indicator.denominator !== 0;
}

function compareDongs(dongs: Area[], type: string) {
  const rows = dongs.map(dong => {
    const indicator = dong.indicators.find(item => item.name === type);
    const value = hasValue(indicator) ? indicator.value : null;
    return { dong, indicator, value };
  });
  const available = rows.filter(row => row.value !== null);
  const baseline = available[0]?.indicator;
  const comparable = !!baseline?.reference_date && available.every(({
    indicator
  }) => indicator?.reference_date === baseline.reference_date && indicator.unit === baseline.unit);
  const ranks = new Map<number, number>();

  if (comparable) {
    rows.sort((a, b) => {
      if (a.value === null) return b.value === null ? 0 : 1;
      if (b.value === null) return -1;
      return b.value - a.value;
    });
    // 동점은 첫 번째 순위를 공유하고 다음 순위에서는 동점 인원을 모두 센다.
    rows.forEach(({ value }, index) => {
      if (value !== null && !ranks.has(value)) ranks.set(value, index + 1);
    });
  }
  return { rows, comparable, ranks };
}

export function AreaComparison({ dongs, select }: { dongs: Area[]; select: (code: string) => void }) {
  const [choice, setChoice] = useState('');
  const types = [...new Set(dongs.flatMap(dong => dong.indicators.map(item => item.name)))];
  if (!types.length) return null;
  const type = types.includes(choice) ? choice : types[0];
  const { rows, comparable, ranks } = compareDongs(dongs, type);
  const columns = ['순위', '행정동', type, '기준일', '출처'];

  return (
    <section className="panel area-comparison">
      <div className="panel-head">
        <div>
          <h2>행정동별 공개 지표 비교</h2>
          <p>
            {comparable ? '같은 단위와 기준일의 수치를 큰 순서로 표시합니다.' : '자료의 단위나 기준일을 맞출 수 없어 순위를 표시하지 않습니다.'}
          </p>
        </div>
        <select aria-label="비교 지표" value={type} onChange={event => setChoice(event.target.value)}>
          {types.map(name => <option key={name}>{name}</option>)}
        </select>
      </div>
      <div className="table-wrap responsive-records">
        <table aria-label="행정동별 공개 지표 비교">
          <thead><tr>{columns.map(name => <th scope="col" key={name}>{name}</th>)}</tr></thead>
          <tbody>
            {rows.map(({ dong, indicator, value }) => (
              <tr key={dong.code}>
                <td data-label={columns[0]}>{value === null ? '–' : ranks.get(value) ?? '–'}</td>
                <td data-label={columns[1]}>
                  <button type="button" className="btn text" onClick={() => select(dong.code)}>{dong.name}</button>
                </td>
                <td data-label={columns[2]}>{hasValue(indicator) ? indicator.value + indicator.unit : '자료 없음'}</td>
                <td data-label={columns[3]}>{indicator?.reference_date || '미제공'}</td>
                <td data-label={columns[4]}>{indicator?.source_label || '미제공'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function IndicatorDetails({ indicator }: { indicator: Indicator }) {
  const { source_url, source_label } = indicator;
  const source = source_url && /^https?:\/\//i.test(source_url)
    ? (
      <a className="source-link" href={source_url} target="_blank" rel="noreferrer">{source_label}</a>
    )
    : source_label;

  return (
    <details>
      <summary>
        <span>{indicator.name}</span>
        <strong>
          {hasValue(indicator) ? indicator.value.toLocaleString('ko-KR') + indicator.unit : '자료 없음'}
        </strong>
      </summary>
      <p className="indicator-source">
        <span>분자 {indicator.numerator ?? '미제공'}</span>
        <span>분모 {indicator.denominator ?? '미제공'}</span>
        {indicator.reason && <span>{indicator.reason}</span>}
        <span>{indicator.reference_date}</span>
        <span>{source}</span>
      </p>
    </details>
  );
}

function AreaIndicators({ area, revision }: { area: Area; revision: number }) {
  return (
    <div className="panel-body area-indicators">
      <p className="tiny">지역 코드 {area.code} · 기준일 {area.reference_date || '지표별 확인'}</p>
      <div className="indicator-list">
        {area.indicators.map(item => <IndicatorDetails key={item.name} indicator={item} />)}
        {!area.indicators.length && <p>해당 범위의 공개 통계가 없습니다.</p>}
      </div>
      {features.weather && <WeatherPanel regionId={area.code} revision={revision} />}
    </div>
  );
}

function AreaAssignment({ area }: { area: Area }) {
  if (!area.assignment) return null;
  const { assigned_count, high_count, worker_count, queried_at } = area.assignment;
  const perWorker = worker_count ? (assigned_count / worker_count).toFixed(1) + '명' : '산출 불가';

  return (
    <section className="panel region-assignment">
      <div className="panel-head"><h2>{area.name} 배정 현황 · 가상 사례</h2></div>
      <div className="panel-body">
        <div className="assignment-figures">
          <div><span>배정</span><strong>{assigned_count}명</strong></div>
          <div><span>위험등급 높음</span><strong>{high_count}명</strong></div>
          <div><span>담당자 1인당</span><strong>{perWorker}</strong></div>
        </div>
        <p className="tiny">배정 통계 조회 {stamp(queried_at)}</p>
      </div>
    </section>
  );
}

export function ServerRegions({ revision = 0, compact = false }: { revision?: number; compact?: boolean }) {
  const [districtCode, setDistrictCode] = useState('');
  const [dongCode, setDongCode] = useState('');
  const [retries, setRetries] = useState(0);
  const { value, error } = useData<Overview>(routes.regions, retries + revision);
  if (!value) return <Feedback error={error} retry={() => setRetries(n => n + 1)} />;
  const district = value.districts.find(item => item.code === districtCode) ?? value.districts[0];
  if (!district) return <p className="empty">제공된 공개 지역 자료가 없습니다.</p>;
  const area = district.dongs.find(item => item.code === dongCode) ?? district;

  function selectDistrict(code: string) {
    setDistrictCode(code);
    setDongCode('');
  }

  return (
    <>
      <div className="region-summary">
        <section className="panel public-indicators">
          <div className="panel-head">
            <h2>{compact ? '공개 시설 경로' : '구·동 공개 통계'}</h2>
            <div className="population-filters">
              <select aria-label="구 선택" value={district.code} onChange={event => selectDistrict(event.target.value)}>
                {value.districts.map(item => <option key={item.code} value={item.code}>{item.name}</option>)}
              </select>
              <select aria-label="동 선택" value={dongCode} onChange={event => setDongCode(event.target.value)}>
                <option value="">구 전체</option>
                {district.dongs.map(item => <option key={item.code} value={item.code}>{item.name}</option>)}
              </select>
            </div>
          </div>
          {!compact && <AreaIndicators area={area} revision={revision} />}
        </section>
        {!compact && <AreaAssignment area={area} />}
      </div>
      {!compact && <AreaComparison dongs={district.dongs} select={setDongCode} />}
      <FacilityDirectory key={area.code} title={area.name + ' 공개 시설'} rows={area.facilities} />
    </>
  );
}
