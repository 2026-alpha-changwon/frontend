import { useState } from 'react';
import { hasValue, type Indicator, type RegionIndicators } from './regionData';

export { FacilityDirectory, filterFacilities, type Facility } from './FacilityDirectory';
export { WeatherCard, WeatherPreview, WeatherPanel } from './WeatherPanel';

interface Comparable {
  name: string;
  value: number | null;
  unit: string;
  denominator?: number | null;
  reference_date?: string | null;
  source_label?: string;
}

interface Area {
  code: string;
  name: string;
  indicators: Comparable[];
}

export function comparisonArea({ region, public_indicators }: RegionIndicators): Area {
  return {
    code: region.code,
    name: region.name,
    indicators: public_indicators.map(item => ({
      name: item.label,
      value: item.value,
      denominator: item.denominator,
      unit: item.unit,
      reference_date: item.source?.reference_date || item.source?.reference_month,
      source_label: item.source?.source
    }))
  };
}

function compareDongs(dongs: Area[], type: string) {
  const rows = dongs.map(dong => {
    const indicator = dong.indicators.find(item => item.name === type);
    const value = indicator && hasValue(indicator) ? indicator.value : null;
    return { dong, indicator, value };
  });
  const available = rows.filter(row => row.value !== null);
  const baseline = available[0]?.indicator;
  const comparable = !!baseline?.reference_date && available.every(({
    indicator
  }) => indicator?.reference_date === baseline.reference_date && indicator?.unit === baseline.unit);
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
                <td data-label={columns[2]}>{indicator && value != null ? value.toLocaleString('ko-KR') + indicator.unit : '자료 없음'}</td>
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

export function IndicatorDetails({ indicator }: { indicator: Indicator }) {
  const { value, source, rank, ranked_regions } = indicator;
  const available = value != null && hasValue(indicator);
  const reference = source?.reference_date ?? source?.reference_month;
  const showRatio = indicator.numerator != null || indicator.denominator != null;
  return (
    <details>
      <summary>
        <span>{indicator.label}</span>
        <strong className={available ? undefined : 'missing'}>
          {available ? value.toLocaleString('ko-KR') + indicator.unit : '자료 없음'}
        </strong>
      </summary>
      <p className="indicator-source">
        <span>{indicator.definition}</span>
        {showRatio && <span>분자 {indicator.numerator?.toLocaleString('ko-KR') ?? '미제공'} · 분모 {indicator.denominator?.toLocaleString('ko-KR') ?? '미제공'}</span>}
        {available && rank != null && ranked_regions != null && <span>창원시 같은 단위 지역 {ranked_regions}곳 중 {rank}위</span>}
        {indicator.missing_reason && <span>{indicator.missing_reason}</span>}
        {reference && <span>기준 {reference}</span>}
        {source && (/^https?:\/\//i.test(source.source_url)
          ? <a className="source-link" href={source.source_url} target="_blank" rel="noreferrer">{source.source}</a>
          : <span>{source.source}</span>)}
      </p>
    </details>
  );
}
