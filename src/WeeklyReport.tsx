import { useState } from 'react';
import { Printer } from 'lucide-react';
import { addDays, monday, stamp, type Client } from './model';
import { canLeave, Feedback, useResource, type Remote } from './serverShared';
import { readMonthlyReport, readWeeklyReport } from './reportApi';
import type { ActivitySummary, Report } from './reporting';
import { MonthlyDetails, ReportDetails } from './ReportDetails';

export { ReportDetails };

interface Props {
  clients: Remote<Client[]>;
  week: string;
  revision: number;
  retry: () => void;
  onWeek: (week: string) => void;
  district?: string;
}

interface OverviewProps {
  report: Report;
  period: string;
  district?: string;
}

function Overview({ report, period, district }: OverviewProps) {
  const { totals } = report;
  const metrics = [
    ['방문 확인', totals.visits, '성공 확인 기록'],
    ['전화 확인', totals.calls, '성공 확인 기록'],
    ['위기 발견', totals.crises, '위기 표시 기록'],
    ['혜택 발굴', totals.discoveries, '대상자·혜택별 첫 발굴'],
    ['신청지원', totals.assists, '고유 대상자·혜택 조합'],
    ['연계 요청', totals.requested, '주간 생성 요청']
  ] as const;

  return (
    <>
      <header className="report-source">
        <div className="report-scope">
          <strong>{period}</strong>
          <strong>{district || '담당자 배정 범위'}</strong>
          <span className="badge outline">가상 사례 (DEMO)</span>
        </div>
        <p>
          <span>담당자 업무 집계 (한국 시간)</span>
          <span>서버 조회 기준 <span className="report-stamp">{stamp(report.as_of_at)}</span></span>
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
  month: string;
  data: ActivitySummary;
  clients?: Client[];
}

function MonthlySummary({ month, data, clients }: MonthlySummaryProps) {
  const { totals } = data;
  return (
    <>
      <div className="report-month">
        <strong>{month}</strong>
        <span>발굴 {totals.discoveries}건</span>
        <span>방문 중 발굴 {totals.visitDiscoveries}건</span>
        <span>신청지원 {totals.assists}건</span>
        <small>첫 발굴은 한 번, 신청지원은 대상자와 혜택 조합별로 한 달에 한 번 집계합니다.</small>
      </div>
      <MonthlyDetails data={data} clients={clients} />
    </>
  );
}

export function WeeklyReport({ clients, week, revision, retry, onWeek, district }: Props) {
  const [selectedMonth, setSelectedMonth] = useState('');
  const [monthRevision, setMonthRevision] = useState(0);
  const month = selectedMonth || week.slice(0, 7);
  const period = week + ' ~ ' + addDays(week, 6);

  // 월을 바꿔도 주간 자료와 편집 중인 보고 초안은 유지한다.
  const reportKey = JSON.stringify([week, revision]);
  const monthKey = JSON.stringify([month, revision, monthRevision]);
  const weekly = useResource(reportKey, signal => readWeeklyReport(week, signal));
  const monthly = useResource(monthKey, signal => readMonthlyReport(month, signal));
  const report = weekly.value;

  function changeWeek(date: string) {
    if (!date || !canLeave()) return;
    onWeek(monday(date));
    setSelectedMonth('');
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
          </div>
        </div>
        <div className="panel-body">
          {report
            ? <Overview report={report} period={period} district={district} />
            : <Feedback error={weekly.error} retry={() => canLeave() && retry()} />}
        </div>
      </section>
      <section className="panel report-period">
        <div className="panel-head">
          <h2>월간 혜택 지원</h2>
          <div className="actions no-print">
            <label className="field">
              집계 월
              <input type="month" value={month} onChange={event => setSelectedMonth(event.target.value)} />
            </label>
          </div>
        </div>
        <div className="panel-body">
          {monthly.value
            ? <MonthlySummary month={month} data={monthly.value} clients={clients.value} />
            : <Feedback error={monthly.error} retry={() => setMonthRevision(value => value + 1)} />}
        </div>
      </section>
      {report && <ReportDetails key={reportKey} report={report} period={period} clients={clients.value} />}
    </>
  );
}
