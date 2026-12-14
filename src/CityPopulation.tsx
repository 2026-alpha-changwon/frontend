import { ChevronDown, ExternalLink } from 'lucide-react';
import population from './city-population.json';
import type { Client } from './model';
import './city-population.css';

const format = new Intl.NumberFormat('ko-KR');
const percent = new Intl.NumberFormat('ko-KR', {
  style: 'percent',
  minimumFractionDigits: 1,
  maximumFractionDigits: 1
});

interface CityPopulationProps {
  district: string;
  dong: string;
  onSelect: (district: string, dong: string) => void;
  clients?: Client[];
}

export function CityPopulation({ district, dong, onSelect, clients }: CityPopulationProps) {
  const area = population.districts.find(item => item.name === district);
  const town = area?.dongs.find(item => item.name === dong);
  const current = town ?? area ?? population;
  const title = area ? [area.name, town?.name ?? '전체'].join(' ') : '창원시 전체';
  const ranking = [...(area?.dongs ?? population.districts)].sort((a, b) => b.older / b.total - a.older / a.total);
  const rankingTitle = area ? area.name + ' 읍면동별 고령비율' : '창원시 구별 고령비율';
  const assigned = new Set(clients?.flatMap(({ region }) => {
    const districtName = region.district_name.split(' ').at(-1);
    if (!area) return [districtName];
    return area.name === districtName ? [region.name] : [];
  }));

  function selectTown(code: string) {
    if (!code) return onSelect(area?.name ?? '', '');
    for (const group of population.districts) {
      const selected = group.dongs.find(item => item.code === code);
      if (selected) return onSelect(group.name, selected.name);
    }
  }

  return (
    <section className="panel city-population" aria-label="창원시 주민등록 인구">
      <div className="panel-head">
        <div>
          <h2>{title} 주민등록 인구</h2>
          <p><time dateTime={population.date}>{population.date}</time> 기준 · 행정안전부</p>
        </div>
        <div className="population-filters">
          <select aria-label="인구 통계 구" value={area?.name ?? ''}
            onChange={event => onSelect(event.target.value, '')}>
            <option value="">창원시 전체</option>
            {population.districts.map(({ code, name }) => <option key={code}>{name}</option>)}
          </select>
          <select aria-label="인구 통계 읍면동" value={town?.code ?? ''}
            onChange={event => selectTown(event.target.value)}>
            <option value="">읍면동 전체</option>
            {(area ? [area] : population.districts).map(group => (
              <optgroup key={group.code} label={group.name}>
                {group.dongs.map(({ code, name }) => <option key={code} value={code}>{name}</option>)}
              </optgroup>
            ))}
          </select>
        </div>
      </div>
      <div className="panel-body">
        <div className="region-population" aria-live="polite" aria-atomic="true">
          <div><h3>총인구</h3><strong>{format.format(current.total)}명</strong></div>
          <div><h3>65세 이상</h3><strong>{format.format(current.older)}명</strong></div>
          <div><h3>고령비율</h3><strong>{percent.format(current.older / current.total)}</strong></div>
        </div>
        <details className="region-ranking" open>
          <summary>{rankingTitle}<ChevronDown size={18} aria-hidden="true" /></summary>
          <div className="table-wrap">
            <table aria-label={rankingTitle}>
              <thead>
                <tr><th>순위</th><th>{area ? '읍면동' : '구'}</th><th>총인구</th><th>65세 이상</th><th>고령비율</th></tr>
              </thead>
              <tbody>
                {ranking.map(({ code, name, total, older }, index) => (
                  <tr key={code}>
                    <td>{index + 1}</td>
                    <td>
                      <button type="button" className="btn text" aria-pressed={area && town?.code === code}
                        onClick={() => area ? onSelect(area.name, name) : onSelect(name, '')}>
                        {name}
                      </button>
                      {assigned.has(name) && <small>서버 배정 사례</small>}
                    </td>
                    <td data-label="총인구">{format.format(total)}</td>
                    <td data-label="65세 이상">{format.format(older)}</td>
                    <td>
                      <div className="population-ratio">
                        <span aria-hidden="true"><i style={{ width: percent.format(older / total) }} /></span>
                        {percent.format(older / total)}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
        <details className="population-sources tiny">
          <summary>통계 출처와 계산 방법</summary>
          <p>고령비율은 같은 달 말의 주민등록 인구 중 만 65세 이상인 사람의 비율입니다.
            통·반별 인구를 행정동별로 합산하고, 구별 합계는 도로명별 인구와 대조했습니다.</p>
          {population.sources.map(source => (
            <a href={source.url} key={source.url} target="_blank" rel="noreferrer">
              {source.name} <ExternalLink size={14} aria-hidden="true" />
            </a>
          ))}
        </details>
      </div>
    </section>
  );
}
