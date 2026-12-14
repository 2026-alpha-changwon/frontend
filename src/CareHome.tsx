import { useState } from 'react';
import {
  CalendarDays, ClipboardPenLine, Footprints, HandHeart, HeartPulse, MapPin, Phone, Radio, Users
} from 'lucide-react';
import { WeatherPanel } from './RegionalData';
import {
  stamp, assignedWorker, assignmentDistrict, channelLabels, currentGrade, gradeLabels,
  gradeTone, monday, recommendationReason, weekLabel, type Channel, type Client, type Dashboard, type Grade,
  type Plan
} from './model';
import { Feedback, type Remote } from './serverShared';

interface Props {
  revision?: number;
  workerName?: string;
  district?: string;
  summary: Remote<Dashboard>;
  clients: Remote<Client[]>;
  plans: Remote<Plan[]>;
  week: string;
  onWeek: (date: string) => void;
  retry: () => void;
  onClients: (filter?: string) => void;
  onPlans: () => void;
  onReports: () => void;
  onRecord: () => void;
  onClient: (id: string) => void;
}

const channels = [{ code: 'VISIT', icon: Footprints }, { code: 'PHONE', icon: Phone }, { code: 'MONITOR', icon: Radio }] as const;

const grades = Object.keys(gradeLabels) as Grade[];

function PendingSummary({ data, period }: { data?: Dashboard; period: string }) {
  if (!data) return '담당 이웃의 주간 안부 확인 현황';
  if (!data.unchecked_count) return data.assigned_count ? '담당 이웃의 안부를 모두 확인했어요.' : '배정된 이웃이 없습니다.';

  return (
    <>{period} <strong>{data.unchecked_count}명</strong>의 이웃에게 안부 확인이 필요해요.</>
  );
}

function PriorityRow({ plan, client, onClient }: { plan: Plan; client?: Client; onClient: Props['onClient'] }) {
  const grade = client && currentGrade(client.risk);
  const needsReview = plan.needs_benefit_review ?? client?.needs_benefit_review;
  const reason = recommendationReason(plan);

  return (
    <button
      type="button"
      className="care-list-row"
      onClick={() => onClient(plan.client_id)}
      aria-label={[plan.client_name + ' 돌봄 상세 보기', plan.region_name, grade && gradeLabels[grade], needsReview && '혜택 확인 필요', reason].filter(Boolean).join(', ')}
    >
      <span className="priority-rank">{plan.rank === null ? '–' : String(plan.rank).padStart(2, '0')}</span>
      <span className="client-name">
        <strong>{plan.client_name}</strong>
        <small>{plan.region_name} <span>(가상)</span></small>
      </span>
      <span>
        <span className={'badge ' + (grade ? gradeTone[grade] : 'unknown')}>{grade ? gradeLabels[grade] : '–'}</span>
      </span>
      <span className="care-reason">
        {needsReview && <span className="badge medium">혜택 확인 필요</span>}<span>{reason}</span>
      </span>
    </button>
  );
}

function RiskSummary({ data }: { data?: Dashboard }) {
  const counts = data?.risk_grade_counts;
  const total = grades.reduce((sum, grade) => sum + (counts?.[grade] ?? 0), 0);
  let offset = 0;

  return (
    <section className="risk-summary">
      <h2>담당 이웃 위험도</h2>
      <div className="risk-distribution">
        <div className="risk-chart">
          <svg aria-hidden="true" viewBox="0 0 100 100" focusable="false">
            <circle cx="50" cy="50" r="42" className="risk-track" />
            {counts && total > 0 && grades.map(grade => {
              const share = counts[grade] / total * 100;
              if (!share) return null;
              const start = offset;
              offset += share;
              const gap = share === 100 ? 0 : Math.min(0.8, share / 3);

              return (
                <circle
                  key={grade}
                  cx="50" cy="50" r="42"
                  pathLength="100"
                  className={gradeTone[grade]}
                  strokeDasharray={`${share - gap} ${100 - share + gap}`}
                  strokeDashoffset={-start}
                />
              );
            })}
          </svg>
          <div>총 <strong>{data?.assigned_count ?? '–'}<small>명</small></strong></div>
        </div>
        <dl>
          {grades.map(g => (
            <div key={g}>
              <dt><i className={gradeTone[g]} />{gradeLabels[g]}</dt>
              <dd>{counts?.[g] ?? '–'}명</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}

interface ScheduleProps {
  plans: Remote<Plan[]>;
  confirmed: Plan[];
  period: string;
  onClient: Props['onClient'];
  onPlans: Props['onPlans'];
  onRecord: Props['onRecord'];
}

function scheduleTime(plan: Plan) {
  const time = Date.parse(plan.scheduled_at ?? '');
  return Number.isFinite(time) ? time : Infinity;
}

function schedulePreview(plans: Plan[], confirmed: Plan[]) {
  const pending = confirmed.filter(p => p.execution_status === 'NOT_STARTED');
  if (pending.length) return { label: '진행 전 확정 일정', items: pending };
  if (confirmed.length) return { label: '확정 일정', items: confirmed };
  const items = plans.filter(p => p.review_status === 'RECOMMENDED');
  return { label: items.length ? '추천 계획' : '방문·전화 계획', items };
}

function Schedule({ plans, confirmed, period, onClient, onPlans, onRecord }: ScheduleProps) {
  const { label, items } = schedulePreview(plans.value ?? [], confirmed);
  const [first, ...rest] = items.slice(0, 5);

  return (
    <section className="agenda" aria-labelledby="agenda-title">
      <div className="agenda-head">
        <div>
          <h2 id="agenda-title">{period} 돌봄 일정</h2>
          <p>{label}</p>
        </div>
        <button type="button" className="agenda-calendar" aria-label="방문·전화 계획 보기" title="방문·전화 계획 보기" onClick={onPlans}>
          <CalendarDays size={21} />
        </button>
      </div>
      {first ? (
        <button type="button" className="agenda-focus" onClick={() => onClient(first.client_id)}>
          <span className="agenda-person">
            <span className="agenda-avatar" aria-hidden="true">{first.client_name.slice(0, 1)}</span>
            <span><strong>{first.client_name}</strong><small>{first.region_name}</small></span>
          </span>
          <span className="agenda-detail">
            <span><small>연락 방식</small><b>{channelLabels[first.channel]}</b></span>
            <span><small>예정 일시</small><PlanTime plan={first} /></span>
          </span>
        </button>
      ) : (
        <div className="agenda-empty">
          <CalendarDays size={28} strokeWidth={1.5} aria-hidden="true" />
          {plans.error && '일정을 불러오지 못했습니다.'}
          {!plans.value && !plans.error && '일정을 불러오는 중입니다…'}
          {plans.value && '표시할 확정 일정이나 추천 계획이 없습니다.'}
        </div>
      )}
      <button type="button" className="btn primary record-action" onClick={onRecord}>
        <ClipboardPenLine size={17} />현장 기록 작성
      </button>
      {rest.map(plan => (
        <button type="button" key={plan.plan_id} className="agenda-row" onClick={() => onClient(plan.client_id)}>
          <span><strong>{plan.client_name}</strong><small>{plan.region_name}</small></span>
          <span><b>{channelLabels[plan.channel]}</b><PlanTime plan={plan} /></span>
        </button>
      ))}
      <button type="button" className="more-link agenda-all" onClick={onPlans}>전체 계획 보기</button>
    </section>
  );
}

function PlanTime({ plan }: { plan: Plan }) {
  const date = stamp(plan.scheduled_at, '');
  return date && plan.scheduled_at
    ? <time dateTime={plan.scheduled_at}>{date.slice(5).replace('-', '.')}</time>
    : <span>시간 미정</span>;
}

function OverviewCards({ data, period, onClients }: { data?: Dashboard; period: string; onClients: Props['onClients'] }) {
  const complete = data && data.assigned_count - data.unchecked_count;
  return (
    <section className="overview-row" aria-label={period + ' 업무 현황'}>
      <button type="button" className="overview-item pending" onClick={() => onClients('unchecked')}>
        <span className="metric-label">안부 확인</span>
        <span className="check-message"><PendingSummary data={data} period={period} /></span>
        {data && data.assigned_count > 0 && (
          <span className="check-progress">
            <progress value={complete} max={data.assigned_count} aria-label="안부 확인 완료" />
            <small>{complete}명 완료 / 전체 {data.assigned_count}명</small>
          </span>
        )}
        <span className="metric-corner"><Users size={19} aria-hidden="true" /></span>
      </button>
      <button type="button" className="overview-item benefits" onClick={() => onClients('benefit')}>
        <span className="metric-label">혜택 확인 필요</span>
        <strong>{data?.needs_benefit_review_count ?? '–'}<small>명</small></strong>
        <span className="metric-corner"><HandHeart size={20} aria-hidden="true" /></span>
      </button>
      <button type="button" className="overview-item urgent" onClick={() => onClients('HIGH')}>
        <span className="metric-label">우선 확인 필요</span>
        <strong>{data?.risk_grade_counts.HIGH ?? '–'}<small>명</small></strong>
        <span className="metric-corner"><HeartPulse size={20} aria-hidden="true" /></span>
      </button>
    </section>
  );
}

export function CareHome({
  revision, summary, clients, plans, week, workerName, district,
  onWeek, retry, onClients, onPlans, onReports, onRecord, onClient
}: Props) {
  const [channel, setChannel] = useState<Channel>('VISIT');
  const data = summary.value;
  const name = workerName ?? assignedWorker(clients.value)?.name;
  const period = week === monday() ? '이번 주' : '선택한 주';
  const rows = plans.value?.filter(p => p.channel === channel);
  const confirmed = plans.value?.filter(p => p.review_status === 'CONFIRMED')
    .sort((a, b) => scheduleTime(a) - scheduleTime(b));
  const byId = new Map(clients.value?.map(c => [c.id, c]));
  const errors = [...new Set([summary.error, plans.error, clients.error].filter(Boolean))];
  const stats = [
    { label: '담당 대상자', value: data?.assigned_count, unit: '명', action: () => onClients() },
    { label: '안부 확인 완료', value: data && data.assigned_count - data.unchecked_count, unit: '명', action: onReports },
    { label: '확정 계획', value: confirmed?.length, unit: '건', action: onPlans }
  ];

  return (
    <div className="dashboard">
      <section className="care-hero" aria-label="오늘의 돌봄 업무">
        <h1>안녕하세요,<strong>{name ? name + ' 선생님' : '담당자님'}</strong></h1>
        <div className="weekly-overview" role="group" aria-label={period + ' 업무 요약'}>
          {stats.map(({ label, value, unit, action }) => (
            <button type="button" key={label} onClick={action}>
              <span>{label}</span>
              <strong>{value ?? '–'}<small>{unit}</small></strong>
            </button>
          ))}
        </div>
        <label className="range">
          <CalendarDays size={17} />
          {weekLabel(week)}
          <input aria-label="조회 주간" type="date" value={week} onChange={e => e.target.value && onWeek(monday(e.target.value))} />
        </label>
      </section>
      {errors.length > 0 && <Feedback error={errors.join(' ')} retry={retry} />}
      <div className="dashboard-grid">
        <OverviewCards data={data} period={period} onClients={onClients} />
        <Schedule plans={plans} confirmed={confirmed ?? []} period={period} onClient={onClient} onRecord={onRecord} onPlans={onPlans} />
        <section className="priority-section" aria-labelledby="priority-title">
          <div className="priority-heading">
            <h2 id="priority-title">먼저 확인할 이웃</h2>
            <div className="channel-tabs" role="group" aria-label="추천 연락 방식">
              {channels.map(({ code, icon: Icon }) => (
                <button type="button" key={code} aria-pressed={channel === code} onClick={() => setChannel(code)}>
                  <Icon size={16} aria-hidden="true" />
                  {channelLabels[code]}
                  <span>{data?.plan_counts[code] ?? '–'}</span>
                </button>
              ))}
            </div>
          </div>
          <div className="care-list">
            <div className="care-list-head">
              <span>순위</span>
              <span>대상자</span>
              <span>위험도</span>
              <span>추천 근거</span>
            </div>
            {rows?.slice(0, 5).map(plan => (
              <PriorityRow key={plan.plan_id} plan={plan} client={byId.get(plan.client_id)} onClient={onClient} />
            ))}
            {!rows
              ? plans.error
                ? <div className="empty">우선순위를 불러오지 못했습니다.</div>
                : <p className="load-state" role="status">추천 대상자를 불러오는 중입니다…</p>
              : !rows.length && <div className="empty" role="status">{period} {channelLabels[channel]} 추천 대상자가 없습니다.</div>}
          </div>
          <div className="priority-footer">
            <span><MapPin size={15} aria-hidden="true" />{district || assignmentDistrict(clients.value)}</span>
            {data?.queried_at && <time dateTime={data.queried_at}>조회 {stamp(data.queried_at)} (한국 시간)</time>}
          </div>
        </section>
      </div>
      <div className="home-aside">
        <RiskSummary data={data} />
        <section className="area-weather" aria-label="창원시 날씨와 특보">
          <WeatherPanel clients={clients.value} revision={revision} />
        </section>
      </div>
    </div>
  );
}
