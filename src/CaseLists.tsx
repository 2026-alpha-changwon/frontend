import { useEffect, useState } from 'react';
import { CalendarDays, ChevronRight, Plus, RefreshCw, Search } from 'lucide-react';
import {
  stamp, channelLabels, currentGrade, gradeLabels, gradeTone, householdLabel, localTime,
  monday, recommendationReason, weekLabel, type Client, type Plan
} from './model';
import { Feedback, PAGE_SIZE, Pages, useCollection, useData, type Remote } from './serverShared';
import type { DetailTab } from './ServerWorkspace';
import { GeneratePlans, PlanScore, ReviewEvidence } from './PlanReview';
import { canLinkPlan } from './ContactConflict';
import { label } from './CaseEvidence';
import { PublicAccessPanel } from './PublicAccessPanel';

interface Props {
  clients: Remote<Client[]>;
  plans: Remote<Plan[]>;
  pilotRegions?: Client['region'][];
  week: string;
  revision: number;
  retry: () => void;
  open: (id: string, tab?: DetailTab, planId?: string) => void;
}

function listField(client: Client, key: string, text: string) {
  const info = client.field_info?.[key];

  return info && info.status !== 'AVAILABLE'
    ? <span title={info.reason ?? undefined}>{label(info.status)}</span>
    : text;
}

function Person({ client }: { client: Client }) {
  return (
    <span className="case-person">
      <strong>{client.name} <span className="tiny">(가상)</span></strong>
      <small>
        <span>{listField(client, 'age', client.age === null ? '나이 미확인' : client.age + '세')}</span>
        <span>{listField(client, 'household_type', householdLabel(client.household_type))}</span>
        <span>{client.region.name}</span>
      </small>
    </span>
  );
}

function RegionOptions({ clients, pilotRegions }: Pick<Props, 'clients' | 'pilotRegions'>) {
  const regions = pilotRegions ?? clients.value?.map(client => client.region) ?? [];
  const names = new Map(regions.map(({ id, district_name, name }) => [id, [district_name, name].filter(Boolean).join(' ')]));
  return [...names].sort(([, a], [, b]) => a.localeCompare(b, 'ko'))
    .map(([id, name]) => <option key={id ?? name} value={id}>{name}</option>);
}

const defaultFilters = { search: '', dong: '', risk: '', sort: 'priority:desc', days: '' };

type ClientFilters = typeof defaultFilters;

function filteredClientsPath(filters: ClientFilters, week: string, page: number) {
  const { search, dong, risk, days, sort } = filters;
  const params = new URLSearchParams();
  if (search.trim()) params.set('search', search.trim());
  if (dong) params.set('region_id', dong);
  if (risk === 'benefit') {
    params.set('needs_benefit_review', 'true');
  } else if (risk === 'no-benefit') {
    params.set('needs_benefit_review', 'false');
  } else if (risk === 'unchecked') {
    params.set('unchecked_week_start', week);
  } else if (risk) params.set('current_risk_grade', risk);
  if (days) params.set('unchecked_days', days);
  if (sort !== 'priority:desc') {
    const [by, order] = sort.split(':');
    params.set('sort_by', by);
    params.set('sort_order', order);
  }
  if (!params.size) return null;
  params.set('page', String(page));
  return '/clients?' + params;
}

function ClientRow({ client, plan, hasPlans, open }: { client: Client; plan?: Plan; hasPlans: boolean; open: Props['open'] }) {
  const grade = currentGrade(client.risk);
  const scoreInfo = client.field_info?.['risk.score'];
  const restricted = scoreInfo?.status === 'RESTRICTED';

  return (
    <tr className="clickable" onClick={() => open(client.id)}>
      <td className="case-rank">
        <span className={'rank ' + (plan?.rank && plan.rank <= 3 ? 'first' : '')}>{plan?.rank ?? '–'}</span>
      </td>
      <td className="case-name"><Person client={client} /></td>
      <td className="case-risk">
        <small className="risk-label">위험도</small>
        <span className={'badge ' + gradeTone[grade]}>{gradeLabels[grade]}</span>
        {(restricted || !client.risk.stale) && (
          <small className="score" title={scoreInfo?.reason ?? undefined}>
            {restricted ? '권한 제한' : client.risk.score === null ? '미산정' : client.risk.score + '점'}
          </small>
        )}
      </td>
      <td className="case-history">
        <div className="case-date">
          <small>최근 연락 시도</small>
          <span>{listField(client, 'last_attempt_at', stamp(client.last_attempt_at, '이력 없음'))}</span>
        </div>
        <div className="case-date">
          <small>최근 성공 확인</small>
          <span>{listField(client, 'last_success_at', stamp(client.last_success_at, '이력 없음'))}</span>
        </div>
      </td>
      <td className="case-next">
        <div className="case-date">
          <small className="case-inline-label">다음 확인일</small>
          <strong>{listField(client, 'next_check_date', client.next_check_date || '미정')}</strong>
        </div>
      </td>
      <td className="case-action">
        <small className="case-inline-label">추천 조치</small>
        {plan
          ? <strong>{channelLabels[plan.channel]}</strong>
          : hasPlans ? '주간 계획 없음' : '–'}
        {client.needs_benefit_review && <span className="badge medium">혜택 확인</span>}
        {plan && <small className="score">{recommendationReason(plan)}</small>}
      </td>
      <td className="case-open">
        <button type="button" className="btn text" aria-label={client.name + ' 상세 보기'}>
          <ChevronRight size={19} />
        </button>
      </td>
    </tr>
  );
}

export function ClientList({ clients, plans, pilotRegions, week, revision, retry, open, initialFilter, pick }: Props & { initialFilter: string; pick: () => void }) {
  const [filters, setFilters] = useState({ ...defaultFilters, risk: initialFilter });
  const [page, setPage] = useState(1);
  const { search, dong, risk, sort, days } = filters;

  function update(next: Partial<ClientFilters>) {
    setFilters(previous => ({ ...previous, ...next }));
    setPage(1);
  }

  const path = filteredClientsPath(filters, week, page);
  const response = useData<{ items: Client[]; total: number }>(path, revision);
  const total = path ? response.value?.total : clients.value?.length;

  useEffect(() => {
    if (total !== undefined && (page - 1) * PAGE_SIZE >= total && page > 1) setPage(Math.max(1, Math.ceil(total / PAGE_SIZE)));
  }, [total, page]);

  const rows = path ? response.value?.items : clients.value?.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const byClient = new Map(plans.value?.map(p => [p.client_id, p]));

  return (
    <>
      <div className="page-title">
        <div>
          <h1>대상자 관리</h1>
          <p className="subtitle">배정된 대상자의 상황과 추천 근거를 함께 확인하세요.</p>
        </div>
        <button type="button" className="btn primary" onClick={pick}><Plus size={16} />현장 기록 작성</button>
      </div>
      <section className="panel case-list">
        <div className="panel-head">
          <h2 id="assigned-clients">담당 대상자 <small aria-live="polite">{total !== undefined && total + '명'}</small></h2>
          <span className="tiny">개발 서버의 가상 사례</span>
        </div>
        <div className="toolbar client-filters">
          <label className="search">
            <Search className="icon" />
            <input
              className="input"
              aria-label="대상자 검색"
              name="search"
              autoComplete="off"
              placeholder="이름 또는 대상자 번호 검색"
              value={search}
              onChange={e => {
                update({ search: e.target.value });
              }}
            />
          </label>
          <select
            aria-label="행정동 필터"
            name="region_id"
            value={dong}
            onChange={e => {
              update({ dong: e.target.value });
            }}
          >
            <option value="">전체 행정동</option>
            <RegionOptions clients={clients} pilotRegions={pilotRegions} />
          </select>
          <select
            aria-label="위험도 필터"
            name="risk"
            value={risk}
            onChange={e => {
              update({ risk: e.target.value });
            }}
          >
            <option value="">전체 위험도</option>
            {Object.entries(gradeLabels).map(([v, n]) => <option key={v} value={v}>{n}</option>)}
            <option value="benefit">혜택 확인 필요</option>
            <option value="no-benefit">혜택 확인 필요 없음</option>
            <option value="unchecked">선택 주간 미확인</option>
          </select>
          <select
            aria-label="정렬"
            name="sort"
            value={sort}
            onChange={e => {
              update({ sort: e.target.value });
            }}
          >
            <option value="priority:desc">우선순위순</option>
            <option value="priority:asc">위험점수 낮은순</option>
            <option value="last_success_at:asc">최근 확인 오래된순</option>
            <option value="last_success_at:desc">최근 확인 최신순</option>
            <option value="next_check_date:asc">다음 확인일순</option>
            <option value="next_check_date:desc">다음 확인 늦은순</option>
          </select>
          <div className="client-filter-tools">
            <details>
              <summary>상세 필터{days && ` (성공 확인 후 ${days}일 이상)`}</summary>
              <label className="field">
                성공 확인 경과 일수 이상
                <input
                  type="number"
                  name="unchecked_days"
                  inputMode="numeric"
                  min="1"
                  step="1"
                  value={days}
                  onChange={e => {
                    if (e.target.validity.valid) {
                      update({ days: e.target.value });
                    }
                  }}
                />
              </label>
            </details>
            <button type="button" className="btn text" onClick={() => update(defaultFilters)} aria-label="필터 초기화">
              <RefreshCw size={15} />
              초기화
            </button>
          </div>
        </div>
        {rows
          ? (
            <div className="table-wrap">
              <table className="client-dates" aria-labelledby="assigned-clients">
                <thead>
                  <tr>
                    {['우선순위', '대상자', '위험도', '연락 이력', '다음 확인일', '추천 조치', '상세'].map(h => <th key={h} scope="col">{h}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {rows.map(client => (
                    <ClientRow
                      key={client.id}
                      client={client}
                      plan={byClient.get(client.id)}
                      hasPlans={!!plans.value}
                      open={open}
                    />
                  ))}
                </tbody>
              </table>
              {!rows.length && <div className="empty">조건에 맞는 대상자가 없습니다.</div>}
            </div>
          )
          : (
            <div className="panel-body">
              <Feedback error={path ? response.error : clients.error} retry={retry} />
            </div>
          )}
        {rows && plans.error && <Feedback error={plans.error} retry={retry} />}
        {total !== undefined && (
          <div className="table-footer">
            <span>전체 {clients.value?.length ?? '–'}명 중 {total}명</span>
            {total > PAGE_SIZE && <Pages page={page} total={total} set={setPage} />}
          </div>
        )}
      </section>
    </>
  );
}

interface Visit extends Pick<Plan, 'plan_id' | 'client_id' | 'client_name' | 'region_name' | 'execution_status'> {
  order: number;
  scheduled_at: string;
  location: { latitude: number; longitude: number } | null;
}

const reviewLabel = { RECOMMENDED: '추천', CONFIRMED: '확정', DEFERRED: '보류' };

const executionLabel = { NOT_STARTED: '미진행', CONFIRMED: '확인 완료', CONTACT_FAILED: '연락 실패' };

export function VisitSummary({ visit }: { visit: Visit }) {
  return (
    <small className="tiny">
      {visit.region_name} · {executionLabel[visit.execution_status]} · {visit.location
        ? '대상자 상세에서 주변 시설과 정류장 확인'
        : '위치 정보 없음'}
    </small>
  );
}

const statuses = [
  {
    name: '추천',
    note: '담당자의 검토가 필요해요',
    match: (p: Plan) => p.review_status === 'RECOMMENDED'
  },
  {
    name: '확정',
    note: '오늘의 안부를 준비해요',
    match: (p: Plan) => p.review_status === 'CONFIRMED'
  },
  {
    name: '보류',
    note: '사유를 확인해 주세요',
    match: (p: Plan) => p.review_status === 'DEFERRED'
  },
  {
    name: '확인 완료',
    note: '현장 기록과 연결된 결과',
    match: (p: Plan) => p.execution_status === 'CONFIRMED'
  }
];

function TodayVisits({ revision, retry, open }: Pick<Props, 'revision' | 'retry' | 'open'>) {
  const [showFacilities, setShowFacilities] = useState(false);
  const today = useData<{ items: Visit[] }>('/plans/today', revision);

  return (
    <section className="panel today-visits">
      <div className="panel-head">
        <div><h2>오늘의 확정 방문 순서</h2><p>서버에서 조회한 오늘의 예정 시각순입니다.</p></div>
      </div>
      <div className="panel-body">
        {today.value
          ? today.value.items.length
            ? (
              <ol className="visit-order">
                {today.value.items.map(p => (
                  <li key={p.plan_id} value={p.order}>
                    <div>
                      <button type="button" className="btn text" onClick={() => open(p.client_id)}>
                        <time dateTime={p.scheduled_at}>{localTime(new Date(p.scheduled_at)).slice(11)}</time>
                        {p.client_name}
                      </button>
                      <VisitSummary visit={p} />
                    </div>
                  </li>
                ))}
              </ol>
            )
            : <p className="tiny">오늘 확정된 방문이 없습니다.</p>
          : <Feedback error={today.error} retry={retry} />}
        <details className="public-plans" onToggle={event => setShowFacilities(event.currentTarget.open)}>
          <summary>공개 시설 기준 정류장·도보 길찾기</summary>
          {showFacilities && <PublicAccessPanel />}
        </details>
      </div>
    </section>
  );
}

function PlanRow({ plan, client, open }: { plan: Plan; client?: Client; open: Props['open'] }) {
  const linkedPlanId = canLinkPlan(plan)
    ? plan.plan_id
    : undefined;
  const lastSuccess = plan.last_success_at === undefined ? client?.last_success_at : plan.last_success_at;
  const reviewTone = plan.review_status === 'CONFIRMED'
    ? 'low'
    : plan.review_status === 'DEFERRED' ? 'medium' : 'outline';

  return (
    <tr>
      <td className="case-name">
        <button type="button" className="plain" onClick={() => open(plan.client_id)}>
          {client ? <Person client={client} /> : plan.client_name}
        </button>
      </td>
      <td className="plan-channel">
        <strong>{plan.rank != null && <span className="rank">{plan.rank}순위</span>} {channelLabels[plan.channel]}</strong>
        {plan.channel !== plan.recommended_channel && plan.recommended_channel && <small className="score">최초 추천 {channelLabels[plan.recommended_channel]}</small>}
        {(plan.needs_benefit_review ?? client?.needs_benefit_review) && <small className="badge medium">혜택 확인 필요</small>}
      </td>
      <td className="plan-reason">
        {recommendationReason(plan)}
        {plan.defer_reason && <small className="score">보류 사유 · {plan.defer_reason}</small>}
        {plan.channel_change_reason && <small className="score">방식 변경 사유 · {plan.channel_change_reason}</small>}
        <PlanScore plan={plan} />
        <ReviewEvidence plan={plan} workers={client?.workers} />
      </td>
      <td className="case-history">
        <div className="case-date">
          <small>최근 성공 확인</small>
          <span>{stamp(lastSuccess, '이력 없음')}</span>
        </div>
        <div className="case-date">
          <small>예정일시</small>
          <strong>{plan.scheduled_at ? localTime(new Date(plan.scheduled_at)).replace('T', ' ') : '미정'}</strong>
        </div>
      </td>
      <td className="plan-status">
        <span className={'badge ' + reviewTone}>{reviewLabel[plan.review_status]}</span>
        <small className="score">{executionLabel[plan.execution_status]}</small>
      </td>
      <td className="plan-actions">
        <div className="actions">
          <button
            type="button"
            className="btn"
            disabled={plan.execution_status === 'CONFIRMED'}
            onClick={() => open(plan.client_id, 'plan', plan.plan_id)}
          >
            계획 검토
          </button>
          <button type="button" className="btn text" onClick={() => open(plan.client_id, 'record', linkedPlanId)}>현장 기록 작성</button>
        </div>
      </td>
    </tr>
  );
}

export function PlansPage({ clients, plans, pilotRegions, week, revision, retry, open, onWeek, onSaved }: Props & { onWeek: (s: string) => void; onSaved: (m: string) => void }) {
  const [dong, setDong] = useState('');
  const [channel, setChannel] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const byId = new Map(clients.value?.map(c => [c.id, c]));
  const regionPlans = useCollection<Plan>(
    dong ? '/plans?' + new URLSearchParams({ week_start: week, region_id: dong }) : null,
    revision
  );
  const selected = dong ? regionPlans : plans;
  const rows = selected.value?.filter(plan => {
    if (channel && plan.channel !== channel) return false;

    return !status || reviewLabel[plan.review_status] === status || executionLabel[plan.execution_status] === status;
  });
  const pageNow = Math.min(page, Math.max(1, Math.ceil((rows?.length ?? 0) / PAGE_SIZE)));

  return (
    <>
      <div className="page-title">
        <div>
          <h1>방문·전화 계획</h1>
          <p className="subtitle">방문·전화·모니터링 제안을 검토하고 일정과 방식을 확정하세요.</p>
        </div>
        <label className="date-chip">
          <CalendarDays size={16} />
          {weekLabel(week)} <input
            aria-label="계획 주간"
            name="week_start"
            type="date"
            value={week}
            onChange={e => {
              if (e.target.value) {
                onWeek(monday(e.target.value));
                setPage(1);
              }
            }}
          />
        </label>
      </div>
      <div className="plan-stats" role="group" aria-label="계획 상태별 필터">
        {statuses.map(({ name, match, note }) => (
          <button
            type="button"
            key={name}
            className="plan-stat"
            aria-pressed={status === name}
            onClick={() => {
              setStatus(status === name ? '' : name);
              setPage(1);
            }}
          >
            <span>{name}</span>
            <strong>
              {selected.value?.filter(match).length ?? '–'}
              <small>건</small>
            </strong>
            <small>{note}</small>
          </button>
        ))}
      </div>
      <TodayVisits revision={revision} retry={retry} open={open} />
      <section className="panel case-list">
        <div className="panel-head plan-list-head">
          <h2 id="weekly-plans">주간 계획 목록</h2>
          <GeneratePlans key={week} week={week} onGenerated={onSaved} />
        </div>
        <div className="toolbar plan-filters">
          <select
            aria-label="계획 행정동"
            name="region_id"
            value={dong}
            onChange={e => {
              setDong(e.target.value);
              setPage(1);
            }}
          >
            <option value="">전체 행정동</option>
            <RegionOptions clients={clients} pilotRegions={pilotRegions} />
          </select>
          <select
            aria-label="계획 방식"
            name="channel"
            value={channel}
            onChange={e => {
              setChannel(e.target.value);
              setPage(1);
            }}
          >
            <option value="">전체 방식</option>
            {Object.entries(channelLabels).map(([v, n]) => <option key={v} value={v}>{n}</option>)}
          </select>
          <select
            aria-label="계획 상태 필터"
            name="status"
            value={status}
            onChange={e => {
              setStatus(e.target.value);
              setPage(1);
            }}
          >
            <option value="">전체 상태</option>
            {[...Object.values(reviewLabel), ...Object.values(executionLabel)].map(s => <option key={s}>{s}</option>)}
          </select>
        </div>
        {clients.error && <Feedback error={clients.error} retry={retry} />}
        {rows
          ? (
            <>
              <div className="table-wrap">
                <table className="weekly-plans" aria-labelledby="weekly-plans">
                  <thead>
                    <tr>
                      {['대상자', '추천', '추천 근거 및 사유', '연락 및 일정', '검토 / 진행', '업무'].map(h => <th key={h} scope="col">{h}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.slice((pageNow - 1) * PAGE_SIZE, pageNow * PAGE_SIZE).map(plan => <PlanRow key={plan.plan_id} plan={plan} client={byId.get(plan.client_id)} open={open} />)}
                  </tbody>
                </table>
                {!rows.length && <div className="empty">이 조건의 주간 계획이 없습니다.</div>}
              </div>
              {rows.length > PAGE_SIZE && (
                <div className="table-footer">
                  <Pages page={pageNow} total={rows.length} set={setPage} />
                </div>
              )}
            </>
          )
          : <div className="panel-body"><Feedback error={selected.error} retry={retry} /></div>}
      </section>
    </>
  );
}
