import { useState } from 'react';
import { Printer } from 'lucide-react';
import { addDays, assignmentDistrict, channelLabels, monday, stamp, type Client, type Worker } from './model';
import { canLeave, Feedback, request, useResource, type Remote } from './serverShared';
import { readBenefitMonth, readWeek } from './workspace';
import { label, linkLabel } from './CaseEvidence';
import { features, routes } from './integration';
import { verifyReport, type Evidence, type Report } from './reporting';
import { ReportDetails } from './ReportDetails';

export { ReportDetails };

interface Props {
  clients: Remote<Client[]>;
  week: string;
  revision: number;
  retry: () => void;
  onWeek: (week: string) => void;
  district?: string;
  scopes?: Worker[];
}

interface Scope {
  id: string;
  name: string;
}

function assignedRegions(clients: Client[]): Scope[] {
  const regions = new Map<string, Scope>();
  for (const { region } of clients) {
    regions.set(region.id, { id: region.id, name: region.district_name + ' ' + region.name });
  }
  return [...regions.values()];
}

type WeeklyActivity = Awaited<ReturnType<typeof readWeek>>;

function activityEvidence({ contacts, benefits, referralRows }: WeeklyActivity): Evidence[] {
  return [
    ...contacts.map(({ event_id, clientName, occurred_at, detail }) => {
      const outcome = detail.result === 'SUCCESS' ? '확인 완료' : detail.result === 'REFUSED' ? '거부' : '연락 실패';

      return {
        id: event_id,
        client: clientName,
        at: occurred_at,
        kind: channelLabels[detail.channel],
        result: outcome + (detail.crisis_detected ? ' · 위기 발견' : ''),
        reason: detail.no_action_reason
      };
    }),
    ...benefits.map(({ event_id, clientName, occurred_at, detail }) => ({
      id: event_id,
      client: clientName,
      at: occurred_at,
      kind: '혜택',
      result: (detail.benefit_name ?? detail.benefit_id) + ' · ' + label(detail.action),
      reason: [detail.reason, linkLabel(detail.contact_id, detail.contact_link_status)].filter(Boolean).join(' · ')
    })),
    ...referralRows.map(referral => ({
      id: referral.referral_id,
      client: referral.client_name,
      at: referral.requested_at,
      kind: '연계',
      result: referral.target_organization.name + ' · ' + label(referral.status),
      reason: [referral.reason, referral.requested_action, referral.result].filter(Boolean).join(' · '),
      contact_id: referral.contact_id
    }))
  ];
}

async function readActivityReport(clients: Client[], week: string, scope: string, signal: AbortSignal): Promise<Report> {
  const totals = await readWeek(clients, week, signal);

  return {
    data_mode: 'DEMO',
    week_start: week,
    scope_label: scope,
    source: '서버 연락·혜택 이력과 연계 목록',
    as_of_at: '',
    totals,
    evidence: activityEvidence(totals)
  };
}

async function readIntegratedReport(week: string, month: string, scopeId: string, signal: AbortSignal): Promise<Report> {
  const report = await request<Report>(routes.weekly(week, month, scopeId), undefined, signal);
  return verifyReport(report, week, scopeId, month);
}

interface OverviewProps {
  report: Report;
  period: string;
  completed: string;
}

function Overview({ report, period, completed }: OverviewProps) {
  const { totals } = report;
  const metrics = [
    ['방문 확인', totals.visits, '성공 확인 기록'],
    ['전화 확인', totals.calls, '성공 확인 기록'],
    ['위기 발견', totals.crises, '위기 표시 기록'],
    ['혜택 발굴', totals.discoveries, '고유 대상자·혜택 조합'],
    ['신청지원', totals.assists, '고유 대상자·혜택 조합'],
    ['연계 요청', totals.requested, '주간 생성 요청']
  ] as const;

  return (
    <>
      <header className="report-source">
        <div className="report-scope">
          <strong>{period}</strong>
          <strong>{report.scope_label}</strong>
          <span className="badge outline">가상 사례 (DEMO)</span>
        </div>
        <p>
          <span>{report.source} (한국 시간)</span>
          <span>서버 통합 기준 <span className="report-stamp">{stamp(report.as_of_at)}</span></span>
          <span>브라우저 {features.weekly ? '조회' : '집계'} 완료 <span className="report-stamp">{stamp(completed)}</span></span>
        </p>
      </header>
      <dl className="report-metrics">
        {metrics.map(([name, count, note]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>
              <strong>{count}<small>건</small></strong>
              <p>{note}</p>
            </dd>
          </div>
        ))}
      </dl>
    </>
  );
}

interface MonthlySummaryProps {
  totals: Report['monthly'];
  requested: boolean;
  error?: string;
  retry: () => void;
}

function MonthlySummary({ totals, requested, error, retry }: MonthlySummaryProps) {
  if (totals) {
    return (
      <div className="report-month">
        <strong>{totals.month}</strong>
        <span>발굴 {totals.discoveries}건</span>
        <span>신청지원 {totals.assists}건</span>
        <small>대상자와 혜택 조합별 월 1회</small>
      </div>
    );
  }
  if (features.weekly) return <p>월간 자료 미제공</p>;
  if (requested) return <Feedback error={error} retry={retry} />;
  return <p className="tiny">월 전체에 걸쳐 같은 대상자의 같은 혜택은 한 번만 집계합니다.</p>;
}

export function WeeklyReport({ clients, week, revision, retry, onWeek, district, scopes }: Props) {
  const [scopeId, setScopeId] = useState('');
  const [selectedMonth, setSelectedMonth] = useState('');
  const [monthRequested, setMonthRequested] = useState(false);
  const [monthRevision, setMonthRevision] = useState(0);
  const integrated = features.weekly;
  const month = selectedMonth || week.slice(0, 7);
  const period = week + ' ~ ' + addDays(week, 6);
  const options = integrated ? scopes ?? [] : assignedRegions(clients.value ?? []);
  const area = options.find(option => option.id === scopeId);
  const roster = clients.value?.filter(client => !area || client.region.id === area.id);
  const range = area?.name || district || assignmentDistrict(clients.value);

  // 통합 보고는 월 자료도 한 요청에 포함하므로 월 변경 시 초안까지 다시 불러온다.
  const reportKey = JSON.stringify(['report', revision, week, area?.id, integrated ? month : null]);
  const weekly = useResource(integrated || roster ? reportKey : null, async signal => {
    const data = integrated
      ? await readIntegratedReport(week, month, area?.id ?? '', signal)
      : await readActivityReport(roster ?? [], week, range, signal);
    return { data, completed: new Date().toISOString() };
  });
  const monthKey = !integrated && roster && monthRequested ? JSON.stringify([reportKey, month, monthRevision]) : null;
  const monthly = useResource(monthKey, signal => readBenefitMonth(roster ?? [], month, signal));
  const report = weekly.value?.data;
  const error = weekly.error || (!integrated ? clients.error : undefined);

  function changeWeek(date: string) {
    if (!date || !canLeave()) return;
    onWeek(monday(date));
    setSelectedMonth('');
  }

  function changeMonth(value: string) {
    if (!value || integrated && !canLeave()) return;
    setSelectedMonth(value);
    setMonthRequested(true);
  }

  return (
    <>
      <div className="page-title no-print">
        <div>
          <h1>주간 보고</h1>
          <p className="subtitle">확인·지원·연계 현황과 산출 근거를 확인하세요.</p>
        </div>
        <button className="btn primary" type="button" disabled={!report} onClick={() => window.print()}>
          <Printer size={17} aria-hidden="true" />
          보고서 인쇄
        </button>
      </div>
      <section className="panel report-period">
        <div className="panel-head">
          <h2>주간 업무 보고</h2>
          <div className="actions no-print">
            <label className="field">
              보고 주간
              <input type="date" value={week} onChange={event => changeWeek(event.target.value)} />
            </label>
            <label className="field">
              보고 범위
              <select
                value={area?.id || ''}
                onChange={event => {
                  if (canLeave()) setScopeId(event.target.value);
                }}
              >
                <option value="">전체 배정 범위</option>
                {options.map(option => <option value={option.id} key={option.id}>{option.name}</option>)}
              </select>
            </label>
          </div>
        </div>
        <div className="panel-body">
          {weekly.value && report?.totals
            ? <Overview report={report} period={period} completed={weekly.value.completed} />
            : <Feedback error={error} retry={() => canLeave() && retry()} />}
        </div>
      </section>
      {report && (
        <>
          <section className="panel report-period">
            <div className="panel-head">
              <h2>월간 혜택 지원</h2>
              <div className="actions no-print">
                <label className="field">
                  집계 월
                  <input type="month" value={month} onChange={event => changeMonth(event.target.value)} />
                </label>
                {!integrated && !monthRequested && <button className="btn" type="button" onClick={() => setMonthRequested(true)}>월 전체 집계</button>}
              </div>
            </div>
            <div className="panel-body">
              <MonthlySummary
                totals={integrated ? report.monthly : monthly.value}
                requested={monthRequested}
                error={monthly.error}
                retry={() => setMonthRevision(value => value + 1)}
              />
            </div>
          </section>
          <ReportDetails key={reportKey} report={report} period={period} />
        </>
      )}
    </>
  );
}
