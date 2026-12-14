import { useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { FacilityDirectory, type Facility } from './FacilityDirectory';
import { loadCityFacilities, facilitySources } from './facilityData';
import { publicFacilities, publicSources } from './publicAccess';
import { Feedback, useResource } from './serverShared';

export function SourceLink({ source }: { source: { url: string; name: string; } }) {
  const parts = source.name.split(' · ');
  const title = parts.pop();

  return (
    <>
      {parts.length > 0 && <span>{parts.join(' ')}</span>}
      <a className="source-link" href={source.url} target="_blank" rel="noreferrer" aria-label={source.name}>
        {title} <ExternalLink size={14} aria-hidden="true" />
      </a>
    </>
  );
}

const extraSites: Facility[] = publicFacilities('').map(site => ({
  ...site,
  verified: true,
  district: '성산구',
  source_label: site.type === '노인교실' ? publicSources.schools.name : publicSources.meals.name
}));

function FacilitySources({ rows }: { rows: Facility[] }) {
  const near = rows.filter(row => row.stops?.[0]?.within500m).length;
  return (
    <details className="facility-sources tiny">
      <summary>자료 출처와 정류장 거리 기준</summary>
      <p>위치를 확인한 시설 {rows.length.toLocaleString('ko-KR')}곳 중 가장 가까운 정류장까지 직선거리 500m 이내인 시설은 {near.toLocaleString('ko-KR')}곳입니다. 같은 주소의 서로 다른 시설을 포함합니다.</p>
      <p>행정동은 공개 좌표를 국가데이터처 SGIS 통계지역경계와 대조해 분류했습니다. 원자료의 주소와 위치가 일치하지 않는 시설은 제외했습니다.</p>
      <ul>
        {Object.values(facilitySources).map(source => (
          <li key={source.url}><SourceLink source={source} /> · {source.date}</li>
        ))}
        <li><SourceLink source={publicSources.schools} /> · 성산구 일부</li>
        <li><SourceLink source={publicSources.meals} /> · 성산구 일부</li>
      </ul>
    </details>
  );
}

export function PublicAccessPanel({ district = '', dong = '' }: { district?: string; dong?: string }) {
  const [attempt, setAttempt] = useState(0);
  const { value, error } = useResource(String(attempt), loadCityFacilities);
  const area = [district || '창원시', dong].filter(Boolean).join(' ');

  if (!value) {
    return (
      <section className="panel panel-body">
        <h2>{area} 공개 시설과 정류장</h2>
        <Feedback error={error} retry={() => setAttempt(n => n + 1)} />
      </section>
    );
  }

  const rows = [...extraSites, ...value].filter(row =>
    (!district || district === row.district) && (!dong || dong === row.dong)
  );

  return (
    <FacilityDirectory
      key={area}
      title={area + ' 공개 시설과 정류장'}
      rows={rows}
      sources={<FacilitySources rows={rows} />}
    />
  );
}
