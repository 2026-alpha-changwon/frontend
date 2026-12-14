import { useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { FacilityDirectory, type Facility } from './FacilityDirectory';
import { loadCityFacilities, facilitySources } from './facilityData';
import { publicFacilities, publicSources } from './publicAccess';
import { routes } from './integration';
import { changwonCode, type RegionList } from './regionData';
import { Feedback, useData, useResource } from './serverShared';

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
      <p>시설명 아래에서 각 자료의 출처와 기준일을 확인할 수 있습니다. 명부와 좌표가 일치하는 시설만 지도에 표시합니다.</p>
      <p>경로당과 복지관 등은 서버에서 조회합니다. 아래 추가 시설은 공개 좌표와 읍면동 경계를 대조하고, 가까운 정류장 3곳을 직선거리로 계산했습니다.</p>
      {rows.length > 0 && <p>이 지역의 추가 자료 {rows.length}곳 중 {near}곳이 정류장에서 직선거리 500m 이내에 있습니다.</p>}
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

interface PublicAccessProps {
  district?: string;
  dong?: string;
  regionCode?: string;
  regions?: RegionList['items'];
  revision?: number;
}

export function PublicAccessPanel({
  district = '', dong = '', regionCode, regions, revision = 0
}: PublicAccessProps) {
  const [attempt, setAttempt] = useState(0);
  const additional = useResource(String(attempt), loadCityFacilities);
  const regionList = useData<RegionList>(regions ? null : routes.regions, revision + attempt);
  const names = new Map((regions ?? regionList.value?.items ?? []).map(row => [row.code, row.name]));
  const area = [district || '창원시', dong].filter(Boolean).join(' ');
  const rows = [...extraSites, ...(additional.value ?? [])].filter(row =>
    (!district || district === row.district) && (!dong || dong === row.dong)
  );
  const error = additional.error || regionList.error;
  if (regionCode && !/^\d{10}$/.test(regionCode)) {
    return <section className="panel panel-body">시설을 조회할 행정기관코드를 확인할 수 없습니다.</section>;
  }

  return (
    <>
      {error && <Feedback error={error} retry={() => setAttempt(n => n + 1)} />}
      <FacilityDirectory
        key={regionCode ?? area}
        title={area + ' 공개 시설과 정류장'}
        rows={rows}
        server={{ regionCode: regionCode ?? changwonCode, names, revision }}
        sources={<FacilitySources rows={rows} />}
      />
    </>
  );
}
