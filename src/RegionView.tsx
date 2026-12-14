import { useMemo, useRef, useState } from 'react';
import { MapPinned } from 'lucide-react';
import { stamp, type Client } from './model';
import { Feedback, useData, useResource, type Remote } from './serverShared';
import { PublicAccessPanel, SourceLink } from './PublicAccessPanel';
import { CityPopulation } from './CityPopulation';
import { districtIndicators } from './districtWelfare';
import { AreaComparison, comparisonArea, IndicatorDetails, WeatherPanel } from './RegionalData';
import { changwonCode, createIndicatorReader, type Region, type RegionIndicators, type RegionList } from './regionData';
import { routes } from './integration';
import { crossingCounts, facilityCoverage, publicSources as sources, seniorDistrict } from './publicAccess';

const fmt = new Intl.NumberFormat('ko-KR');

interface AssignmentProps {
  clients: Remote<Client[]>;
  retry: () => void;
  selected: string;
  select: (code: string) => void;
  regions: Region[];
  stats: Remote<RegionIndicators>;
}

function AssignmentPanel({ clients, retry, selected, select, regions, stats }: AssignmentProps) {
  const names = new Map(regions.map(item => [item.code, item.name]));
  const options = regions.filter(item => item.code === selected || item.level === 'CITY' || item.region_id);
  const assignment = stats.value?.assignment;
  const ids = new Set(regions.filter(item => item.region_id && (
    selected === changwonCode || item.code === selected || item.parent_code === selected
  )).map(item => item.region_id));
  const assigned = clients.value?.filter(client => ids.has(client.region.id));
  const workers = assigned?.flatMap(client => client.workers.map(worker => worker.id)) ?? [];
  const perWorker = workers.length && assigned?.length === assignment?.assigned_count
    ? (workers.length / new Set(workers).size).toFixed(1) + '명' : null;

  return (
    <section className="panel region-assignment">
      <div className="panel-head assignment-heading">
        <h2>담당자 배정 현황</h2>
        <select aria-label="배정 지역" value={selected} onChange={event => select(event.target.value)}>
          {options.map(item => (
            <option key={item.code} value={item.code}>
              {item.level === 'CITY' ? '전체 배정 지역' : item.level === 'DISTRICT' ? item.name
                : [names.get(item.parent_code ?? ''), item.name].filter(Boolean).join(' ')}
            </option>
          ))}
        </select>
        <p>개발 서버의 가상 사례 · 주민등록 통계와 별도 집계</p>
      </div>
      <div className="panel-body">
        {assignment ? (
          <>
            <div className="assignment-figures">
              <div><span>배정 대상자</span><strong>{assignment.assigned_count}명</strong></div>
              <div><span>위험등급 높음</span><strong>{assignment.high_risk_count}명</strong></div>
              <div><span>위험도 미확인</span><strong>{assignment.unknown_risk_count}명</strong></div>
            </div>
            {assignment.ambiguous_count > 0 && <p className="tiny">행정동을 특정할 수 없어 제외한 대상자 {assignment.ambiguous_count}명</p>}
            <div className="assignment-links">
              <p className="tiny">{perWorker && <>담당자 1인당 배정 {perWorker} · </>}조회 {stamp(assignment.queried_at)}</p>
              <a className="btn text" href="#clients">담당 대상자 보기</a>
            </div>
          </>
        ) : <Feedback error={stats.error} retry={retry} />}
      </div>
    </section>
  );
}

function seongsanIndicators(dong: string) {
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

interface PublicIndicatorProps {
  district: string;
  dong: string;
  stats: Remote<RegionIndicators>;
  retry: () => void;
}

function PublicIndicators({ district, dong, stats, retry }: PublicIndicatorProps) {
  // KOSIS 인구총조사의 1인 가구와 주민등록 1인세대는 조사 기준이 서로 다르다.
  const supplemental = [
    ...districtIndicators(district).map(item => ({
      ...item,
      name: dong ? item.name + ' (' + district + ' 전체)' : item.name
    })),
    ...(district === '성산구' ? seongsanIndicators(dong) : [])
  ];
  const scope = district || '창원시';

  return (
    <section className="panel public-indicators">
      <div className="panel-head">
        <div>
          <h2>{[scope, dong].filter(Boolean).join(' ')} 복지·생활환경 지표</h2>
          <p>항목을 펼치면 산정 기준과 출처를 확인할 수 있습니다.</p>
        </div>
      </div>
      <div className="panel-body area-indicators">
        <div className="indicator-list">
          {stats.value ? (
            stats.value.public_indicators.length
              ? stats.value.public_indicators.map(item => <IndicatorDetails key={item.metric} indicator={item} />)
              : <p>해당 범위의 공개 통계가 없습니다.</p>
          ) : <Feedback error={stats.error} retry={retry} />}
        </div>
        <details>
          <summary>인구총조사·시설 등 추가 공개자료</summary>
          <div className="indicator-list">
            {supplemental.map(({ name, value, note, source }) => (
              <details key={name}>
                <summary>
                  <span>{name}</span>
                  <strong className={value === '자료 없음' ? 'missing' : ''}>{value}</strong>
                </summary>
                <p>{note} <SourceLink source={source} /></p>
              </details>
            ))}
          </div>
        </details>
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

export function RegionView({ clients, retry, showCases = true, revision = 0 }: RegionViewProps) {
  const [code, setCode] = useState(changwonCode);
  const [assignmentCode, setAssignmentCode] = useState(changwonCode);
  const [rankingOpen, setRankingOpen] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const facilities = useRef<HTMLDivElement>(null);
  const catalog = useData<RegionList>(routes.regions, revision);
  const regions = catalog.value?.items ?? [];
  const current = regions.find(item => item.code === code);
  const district = current?.level === 'DISTRICT' ? current : regions.find(item => item.code === current?.parent_code);
  const parent = district?.code ?? changwonCode;
  const dong = current?.level === 'EUP_MYEON_DONG' ? current.name : '';
  const reader = useMemo(() => createIndicatorReader(), [revision]);
  const stats = useResource(current ? revision + ':' + code : null, signal => reader.read(code, signal));
  const separate = useResource(showCases && current && assignmentCode !== code ? revision + ':' + assignmentCode : null,
    signal => reader.read(assignmentCode, signal));
  const comparison = useResource(rankingOpen && stats.value ? [revision, parent, attempt].join(':') : null,
    signal => reader.compare(regions.filter(item => item.parent_code === parent), signal));

  function selectArea(next: string) {
    const selected = regions.find(item => item.code === next);
    const nextParent = selected?.level === 'EUP_MYEON_DONG' ? selected.parent_code : next;
    if (nextParent !== parent) setRankingOpen(false);
    setCode(next);
    setAssignmentCode(next);
  }

  function showMap() {
    facilities.current?.focus({ preventScroll: true });
    facilities.current?.scrollIntoView({ block: 'start' });
  }

  return (
    <>
      <div className="page-title region-heading">
        <div>
          <h1>지역 현황</h1>
          <p className="subtitle">인구와 복지 통계를 비교하고 가까운 시설과 정류장을 확인하세요.</p>
        </div>
        <button type="button" className="btn soft" onClick={showMap} disabled={!current}>
          <MapPinned size={18} aria-hidden="true" /> 시설 지도 보기
        </button>
      </div>
      {current ? (
        <>
          <CityPopulation
            current={current}
            district={district}
            regions={regions}
            onSelect={selectArea}
            onToggle={setRankingOpen}
            expanded={rankingOpen}
            stats={stats}
            comparison={comparison}
            retry={retry}
            retryComparison={() => setAttempt(n => n + 1)}
          />
          <div className="region-summary">
            <PublicIndicators district={district?.name ?? ''} dong={dong} stats={stats} retry={retry} />
            <div className="area-indicators">
              {showCases && (
                <AssignmentPanel
                  clients={clients}
                  regions={regions}
                  stats={assignmentCode === code ? stats : separate}
                  retry={retry}
                  selected={assignmentCode}
                  select={setAssignmentCode}
                />
              )}
              <section className="panel panel-body" aria-label="선택 지역 기상특보">
                <WeatherPanel regionId={code} revision={revision} />
              </section>
            </div>
          </div>
          {district && comparison.value && (
            <AreaComparison dongs={comparison.value.map(comparisonArea)} select={selectArea} />
          )}
          <div className="facility-section" ref={facilities} tabIndex={-1}>
            <PublicAccessPanel
              district={district?.name ?? ''}
              dong={dong}
              regionCode={code}
              regions={regions}
              revision={revision}
            />
          </div>
        </>
      ) : (
        <section className="panel panel-body">
          <Feedback error={catalog.value ? '선택한 지역의 행정기관코드가 없습니다.' : catalog.error} retry={retry} />
        </section>
      )}
    </>
  );
}
