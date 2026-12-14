import { useRef, useState } from 'react';
import { MapPinned } from 'lucide-react';
import region from './public-regions.json';
import { currentGrade, type Client } from './model';
import { Feedback, type Remote } from './serverShared';
import { PublicAccessPanel, SourceLink } from './PublicAccessPanel';
import { CityPopulation } from './CityPopulation';
import { districtIndicators } from './districtWelfare';
import { ServerRegions } from './RegionalData';
import { features } from './integration';
import { crossingCounts, facilityCoverage, publicSources as sources, seniorDistrict } from './publicAccess';

const fmt = new Intl.NumberFormat('ko-KR');

interface AssignmentProps {
  clients: Remote<Client[]>;
  retry: () => void;
  selected: string;
  select: (area: string) => void;
}

function areaName({ region }: Client) {
  return region.district_name.split(' ').at(-1) + ' ' + region.name;
}

function AssignmentPanel({ clients, retry, selected, select }: AssignmentProps) {
  const areas = [...new Set(clients.value?.map(areaName))].sort((a, b) => a.localeCompare(b, 'ko'));
  const options = selected && !areas.includes(selected) ? [...areas, selected] : areas;
  const assigned = clients.value?.filter(client =>
    !selected || areaName(client) === selected || client.region.district_name.split(' ').at(-1) === selected
  );
  const assignments = assigned?.flatMap(client => client.workers.map(worker => worker.id)) ?? [];
  const workers = new Set(assignments).size;
  const perWorker = workers ? (assignments.length / workers).toFixed(1) + '명' : assigned?.length ? '담당자 미확인' : '배정 없음';

  return (
    <section className="panel region-assignment">
      <div className="panel-head assignment-heading">
        <h2>담당자 배정 현황</h2>
        <select aria-label="배정 지역" value={selected} onChange={event => select(event.target.value)}>
          <option value="">전체 배정 지역</option>
          {options.map(name => <option key={name}>{name}</option>)}
        </select>
        <p>개발 서버의 가상 사례 · 주민등록 통계와 별도 집계</p>
      </div>
      <div className="panel-body">
        {assigned
          ? (
            <div className="assignment-figures">
              <div>
                <span>배정 대상자</span>
                <strong>{assigned.length}명</strong>
              </div>
              <div>
                <span>위험등급 높음</span>
                <strong>
                  {assigned.filter(client => currentGrade(client.risk) === 'HIGH').length}
                  명
                </strong>
              </div>
              <div>
                <span>담당자 1인당 배정</span>
                <strong>{perWorker}</strong>
              </div>
            </div>
          )
          : <Feedback error={clients.error} retry={retry} />}
        <div className="assignment-links">
          <p className="tiny">{selected || areas.join(', ')}</p>
          <a className="btn text" href="#clients">담당 대상자 보기</a>
        </div>
      </div>
    </section>
  );
}

function seongsanIndicators(dong: string) {
  const rows = region.facilities.filter(row => !dong || row.dong === dong);
  const crossings = crossingCounts(dong);
  const access = facilityCoverage(dong);
  const { assistance, basicPension, fatalAccidents } = seniorDistrict;
  const indicators = [
    ['노인 부부 가구', '자료 없음', '부부 모두 65세 이상인 가구 수는 제공되지 않았습니다.', sources.seniors],
    [
      '고령자 국민기초생활보장 수급률',
      dong ? '자료 없음' : assistance.publishedPercent.toFixed(1) + '%',
      dong
        ? '성산구 집계만 확인 · 동별 고령 수급자 수와 같은 시점의 고령 주민등록인구 필요'
        : `${assistance.year}년 말 수급자 ${fmt.format(assistance.recipients)}명, 만 65세 이상 주민등록인구 대비 공표율 (분모 수 미공표)`,
      sources.seniors
    ],
    [
      '고령자 기초연금 수급률',
      dong ? '자료 없음' : basicPension.publishedPercent.toFixed(1) + '%',
      dong ? '동별 공표값 미확보' : `${basicPension.year}년 말 · 기초연금 수급자 ÷ 만 65세 이상 주민등록인구 (보고서 공표율)`,
      sources.seniors
    ],
    [
      '고령자 사고사망률',
      dong ? '자료 없음' : fatalAccidents.per100k.toFixed(1) + '명 / 10만 명',
      dong ? '동별 공표값 미확보' : `${fatalAccidents.year}년 사고사망자 ÷ 고령 주민등록 연앙인구 × 10만 (운수사고·추락 등 합계)`,
      sources.seniors
    ],
    [
      '횡단보도 턱 낮춤',
      crossings?.curbKnown ? `${crossings.lowered} / ${crossings.curbKnown}건` : '자료 없음',
      crossings
        ? `${sources.crosswalks.date} 공개 ${crossings.rows}행 중 존재 ‘유’ ${crossings.present}건 (턱 상태가 확인된 행만 분모)`
        : `${sources.crosswalks.date} · 이 동과 일치하는 행 미확보`,
      sources.crosswalks
    ],
    ['119 출동·고령자 낙상', '자료 없음', '성산구·동별 고령자 낙상 출동 집계와 전체 출동 범위를 확인할 공개자료 미확보', sources.ems],
    ['야간 보행 조명', '자료 없음', '성산구 모든 동에 동일하게 적용할 최신 설치·점등 자료 미검증', sources.lights],
    [
      '경로당',
      rows.length + '행',
      region.facilitySource.date + ' 기준 · ' + new Set(rows.map(f => f.locationKey)).size + '개 정규화 주소',
      region.facilitySource
    ],
    [
      '정류장 500m 이내 급식소·노인교실',
      access ? `${access.near} / ${access.total}곳` : '자료 없음',
      access
        ? '위치를 확인한 무료급식소·노인교실만 집계 · 주민 도보 접근률이 아닌 참고값'
        : '이 동에서 위치를 검증해 연결한 시설 없음 · 0곳 또는 0%로 집계하지 않음',
      sources.stops
    ]
  ] as const;
  return indicators.map(([name, value, note, source]) => ({ name, value, note, source }));
}

function PublicIndicators({ district, dong }: { district: string; dong: string }) {
  const indicators = [
    ...districtIndicators(district).map(item => ({
      ...item,
      name: dong ? item.name + ' (' + district + ' 전체)' : item.name
    })),
    ...(district === region.district ? seongsanIndicators(dong) : [])
  ];
  const scope = district || '창원시';

  return (
    <section className="panel public-indicators">
      <div className="panel-head">
        <div>
          <h2>{[scope, dong].filter(Boolean).join(' ')} 복지·생활환경 지표</h2>
          <p>항목을 펼치면 기준 연도와 출처를 확인할 수 있습니다.</p>
        </div>
      </div>
      <div className="panel-body">
        <div className="indicator-list">
          {indicators.map(({ name, value, note, source }) => (
            <details key={name}>
              <summary>
                <span>{name}</span>
                <strong className={value === '자료 없음' ? 'missing' : ''}>{value}</strong>
              </summary>
              <p>{note} <SourceLink source={source} /></p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}

interface RegionViewProps {
  showCases?: boolean;
  revision?: number;
  clients: Remote<Client[]>;
  retry: () => void;
}

export function RegionView({ clients, retry, showCases = true, revision }: RegionViewProps) {
  const [district, setDistrict] = useState('');
  const [dong, setDong] = useState('');
  const [assignmentArea, setAssignmentArea] = useState('');
  const facilities = useRef<HTMLDivElement>(null);
  const assignment = showCases && (
    <AssignmentPanel clients={clients} retry={retry} selected={assignmentArea} select={setAssignmentArea} />
  );

  function showMap() {
    facilities.current?.focus({ preventScroll: true });
    facilities.current?.scrollIntoView({ block: 'start' });
  }

  const heading = (
    <div className="page-title region-heading">
      <div>
        <h1>지역 현황</h1>
        <p className="subtitle">인구와 복지 통계를 비교하고 가까운 시설과 정류장을 확인하세요.</p>
      </div>
      {!features.regions && (
        <button type="button" className="btn soft" onClick={showMap}>
          <MapPinned size={18} aria-hidden="true" /> 시설 지도 보기
        </button>
      )}
    </div>
  );

  if (features.regions) return <>{heading}<ServerRegions revision={revision} />{assignment}</>;

  function selectArea(nextDistrict: string, nextDong: string) {
    setDistrict(nextDistrict);
    setDong(nextDong);
    setAssignmentArea(nextDong ? nextDistrict + ' ' + nextDong : nextDistrict);
  }

  return (
    <>
      {heading}
      <CityPopulation district={district} dong={dong} onSelect={selectArea} clients={showCases ? clients.value : undefined} />
      <div className="region-summary">
        <PublicIndicators district={district} dong={dong} />
        {assignment}
      </div>
      <div className="facility-section" ref={facilities} tabIndex={-1}>
        <PublicAccessPanel district={district} dong={dong} />
      </div>
    </>
  );
}
