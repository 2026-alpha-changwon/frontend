import { ChevronDown, ExternalLink } from 'lucide-react';
import { Feedback, type Remote } from './serverShared';
import { populationOf, type Region, type RegionIndicators } from './regionData';
import './city-population.css';

const format = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 2 });

function amount(value: number | null, unit: string) {
  return value == null ? '자료 없음' : format.format(value) + unit;
}

interface CityPopulationProps {
  regions: Region[];
  current: Region;
  district?: Region;
  stats: Remote<RegionIndicators>;
  comparison: Remote<RegionIndicators[]>;
  expanded: boolean;
  onSelect: (code: string) => void;
  onToggle: (open: boolean) => void;
  retry: () => void;
  retryComparison: () => void;
}

export function CityPopulation({
  regions, district, current, stats, comparison, expanded, onSelect, onToggle, retry, retryComparison
}: CityPopulationProps) {
  const city = regions.find(item => item.level === 'CITY');
  const districts = regions.filter(item => item.level === 'DISTRICT');
  const town = current.level === 'EUP_MYEON_DONG' ? current : undefined;
  const title = district ? [district.name, town?.name ?? '전체'].join(' ') : '창원시 전체';
  const population = stats.value && populationOf(stats.value);
  const source = stats.value?.public_indicators.find(item => item.metric === 'population_total')?.source;
  const rankingTitle = district ? district.name + ' 읍면동별 고령비율' : '창원시 구별 고령비율';
  const ranking = comparison.value?.map(area => ({
    ...area.region, ...populationOf(area),
    assigned: area.assignment.assigned_count > 0, month: area.reference_month
  }));
  const comparable = ranking?.every(item => item.month === stats.value?.reference_month);
  if (comparable) ranking?.sort((a, b) => (b.ratio ?? -1) - (a.ratio ?? -1));
  const ranks = new Map<number, number>();
  if (comparable) ranking?.forEach(({ ratio }, index) => {
    if (ratio != null && !ranks.has(ratio)) ranks.set(ratio, index + 1);
  });

  return (
    <section className="panel city-population" aria-label="창원시 주민등록 인구">
      <div className="panel-head">
        <div>
          <h2>{title} 주민등록 인구</h2>
          {stats.value && (
            <p><time dateTime={stats.value.reference_month}>{stats.value.reference_month}</time> 기준 · {source?.source ?? '출처 미제공'}</p>
          )}
        </div>
        <div className="population-filters">
          <select aria-label="인구 통계 구" value={district?.code ?? city?.code}
            onChange={event => onSelect(event.target.value)}>
            {city && <option value={city.code}>창원시 전체</option>}
            {districts.map(item => <option value={item.code} key={item.code}>{item.name}</option>)}
          </select>
          <select aria-label="인구 통계 읍면동" value={town?.code ?? ''}
            onChange={event => onSelect(event.target.value || district?.code || current.code)}>
            <option value="">읍면동 전체</option>
            {(district ? [district] : districts).map(group => (
              <optgroup key={group.code} label={group.name}>
                {regions.filter(item => item.parent_code === group.code).map(({ code, name }) => (
                  <option key={code} value={code}>{name}</option>
                ))}
              </optgroup>
            ))}
          </select>
        </div>
      </div>
      <div className="panel-body">
        {population ? (
          <div className="region-population" aria-live="polite" aria-atomic="true">
            <div><h3>총인구</h3><strong>{amount(population.total, '명')}</strong></div>
            <div><h3>65세 이상</h3><strong>{amount(population.older, '명')}</strong></div>
            <div><h3>고령비율</h3><strong>{amount(population.ratio, '%')}</strong></div>
          </div>
        ) : <Feedback error={stats.error} retry={retry} />}
        <details className="region-ranking" open={expanded} onToggle={event => onToggle(event.currentTarget.open)}>
          <summary>{rankingTitle}<ChevronDown size={18} aria-hidden="true" /></summary>
          {!ranking ? <Feedback error={comparison.error} retry={retryComparison} /> : (
            <div className="table-wrap">
              {!comparable && <p className="tiny">기준월이 달라 순위를 표시하지 않습니다.</p>}
              <table aria-label={rankingTitle}>
                <thead>
                  <tr><th>순위</th><th>{district ? '읍면동' : '구'}</th><th>총인구</th><th>65세 이상</th><th>고령비율</th></tr>
                </thead>
                <tbody>
                  {ranking.map(({ code, name, total, older, ratio, assigned }) => (
                    <tr key={code}>
                      <td>{ratio == null ? '–' : ranks.get(ratio) ?? '–'}</td>
                      <td>
                        <button type="button" className="btn text" aria-pressed={town?.code === code}
                          onClick={() => onSelect(code)}>
                          {name}
                        </button>
                        {assigned && <small>서버 배정 사례</small>}
                      </td>
                      <td data-label="총인구">{amount(total, '명')}</td>
                      <td data-label="65세 이상">{amount(older, '명')}</td>
                      <td>
                        <div className="population-ratio">
                          {ratio != null && <span aria-hidden="true"><i style={{ width: ratio + '%' }} /></span>}
                          {amount(ratio, '%')}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {ranking?.length === 0 && <p>비교 가능한 하위 지역이 없습니다.</p>}
        </details>
        {stats.value && (
          <details className="population-sources tiny">
            <summary>통계 출처와 계산 방법</summary>
            <p>고령비율은 같은 달 말의 전체 주민등록 인구 중 만 65세 이상인 사람의 비율입니다.</p>
            {source && /^https?:\/\//i.test(source.source_url) && (
              <a href={source.source_url} target="_blank" rel="noreferrer">
                {source.source} <ExternalLink size={14} aria-hidden="true" />
              </a>
            )}
          </details>
        )}
      </div>
    </section>
  );
}
