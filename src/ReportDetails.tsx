import { useState } from 'react';
import { stamp, type Client } from './model';
import { label } from './CaseEvidence';
import { rate, reviewRate, snapshotRate, type ActivitySummary, type Evidence, type Report } from './reporting';

interface ReportProps {
  report: Report;
  period: string;
  clients?: Client[];
}

function hours(value?: number | null) {
  return value == null ? '미측정' : Number(value.toFixed(2)) + '시간';
}

function metric(name: string, value: string) {
  return (
    <div key={name} className="progress-row">
      <span>{name}</span>
      <strong>{value}</strong>
    </div>
  );
}

function PrioritySummary({ report }: { report: Report }) {
  const { totals, top20, review, week_start } = report;
  const confirmationRate = snapshotRate(top20, week_start);
  const reasons = totals.reasons.map(([reason, count]) => reason + ' ' + count + '건').join(' · ');
  const selection = report.unavailableReason === 'NO_ELIGIBLE_MEMBERS'
    ? '주초에 유효한 위험점수가 있는 대상자가 없습니다.'
    : top20
      ? stamp(top20.snapshot_at) + ' 기준 유효 ' + top20.valid + '명, 미산정·만료 ' + top20.excluded + '명'
      : '주초 기준 명단이 제공되지 않았습니다.';

  return (
    <section className="panel">
      <div className="panel-head">
        <h2>우선순위 상위 20% 주간 확인율</h2>
        <span className="badge outline">주초 고정</span>
      </div>
      <div className="panel-body">
        <div className={confirmationRate.includes('%') ? 'report-big' : 'report-unavailable'}>{confirmationRate}</div>
        <p className="muted">{selection}</p>
        <p className="tiny">월요일 0시에 선정한 인원 중 주간 방문·전화 성공자를 한 번씩 셉니다.</p>
        {metric('고유 성공 확인 대상자', totals.confirmed + '명')}
        {metric('연락 실패·거부', totals.failures + '건')}
        {metric('근거 검토 후 확정 비율', reviewRate(review))}
        {review && metric('검토 기록 누락', review.unmeasured + '건')}
        <p className="tiny">최종 유효 확정 중 담당자가 직접 확인한 계획을 셉니다.</p>
        {metric('방문 중 혜택 발굴', totals.visitDiscoveries == null ? '연결 미확인' : totals.visitDiscoveries + '건')}
        {totals.noAction != null && metric('미조치 사유 기록', totals.noAction + '건')}
        {reasons && <p className="tiny">{reasons}</p>}
        {metric('이동시간 20% 단축 목표', '미측정')}
        {metric('보고시간 30% 단축 목표', '미측정')}
      </div>
    </section>
  );
}

function ReferralSummary({ report, monthly = false }: { report: ActivitySummary; monthly?: boolean }) {
  const { totals, handoff } = report;
  const period = monthly ? '월간' : '주간';

  return (
    <section className="panel">
      <div className="panel-head"><h2>연계 진행과 접수 시간</h2></div>
      <div className="panel-body">
        {metric(period + ' 요청 중 완료', rate(totals.completed, totals.requested, '산출 불가', totals.completionPercent))}
        {metric(monthly ? '이번 달 완료 건수' : '이번 주 완료 건수', totals.completedThisWeek + '건')}
        {metric(period + ' 요청 중 미접수', totals.unaccepted + '건')}
        <h3 className="indicator-title">위기 최초 저장 → 부서 첫 접수</h3>
        {metric('72시간 이내 접수', handoff ? rate(handoff.within, handoff.measured, '미측정', handoff.percent) : '미측정')}
        {metric('평균 경과시간', hours(handoff?.average))}
        {handoff
          ? (
            <>
              {metric('미접수', handoff.pending + '건')}
              <div className={handoff.overdue ? 'late' : ''}>{metric('72시간 초과 미접수', handoff.overdue + '건')}</div>
              {metric('접수 전 반려', handoff.rejected + '건')}
              {metric('시각 누락 / 순서 오류', handoff.missing + '건 / ' + handoff.invalid + '건')}
            </>
          )
          : <p className="tiny">위기 최초 저장일 기준의 연계 자료가 없어 주 지표를 측정할 수 없습니다.</p>}
        <h3 className="indicator-title">보조 지표</h3>
        {metric('현장 연락부터 접수까지', hours(handoff?.fieldAverage))}
        {metric('연계 요청부터 접수까지', hours(handoff?.requestAverage))}
        <p className="tiny">
          위기 최초 저장일이 선택 기간에 속한 연계가 기준입니다. 다음 기간에 접수해도 반영하며 주말을 포함합니다.
        </p>
      </div>
    </section>
  );
}

function draftText(report: Report, period: string): string {
  const { totals, review, top20, week_start } = report;

  return [
    period + ' 주간 업무 보고',
    '방문 확인 ' + totals.visits + '건, 전화 확인 ' + totals.calls + '건, 연락 실패·거부 ' + totals.failures + '건.',
    '위기 발견 ' + totals.crises + '건, 혜택 신청지원 ' + totals.assists + '건, 부서 연계 요청 ' + totals.requested + '건.',
    '상위 20% 확인율 ' + snapshotRate(top20, week_start) + ', 근거 검토율 ' + reviewRate(review) + '.',
    '추가 조치와 미조치 사유를 검토해 주세요.'
  ].join('\n');
}

function Draft({ report, period }: ReportProps) {
  const [draft, setDraft] = useState(() => draftText(report, period));

  return (
    <section className="panel">
      <div className="panel-head"><h2>주간 보고 초안</h2></div>
      <div className="panel-body">
        <textarea
          className="no-print report-draft"
          aria-label="편집 가능한 주간 보고 초안"
          rows={6}
          value={draft}
          onChange={event => {
            event.target.dataset.dirty = 'true';
            setDraft(event.target.value);
          }}
        />
        <p className="print-only report-copy">{draft}</p>
        <p className="tiny no-print">편집 내용은 이 화면에만 유지되며 인쇄물에 반영됩니다.</p>
      </div>
    </section>
  );
}

interface EvidenceProps {
  entries: Evidence[];
  clients?: Client[];
  monthly?: boolean;
}

function EvidenceTable({ entries, clients, monthly }: EvidenceProps) {
  const names = new Map(clients?.map(client => [client.id, client.name]));
  const period = monthly ? '월간' : '주간';
  const columns = ['기록 번호', '대상자', '유형', '일시', '결과', '사유와 연결 기록'];

  return (
    <section className="panel report-evidence">
      <div className="panel-head">
        <h2>근거 기록</h2>
        <span className="tiny">{entries ? entries.length + '건' : '집계 전용'}</span>
      </div>
      {entries && (
        <div className="table-wrap responsive-records">
          <table aria-label={period + ' 보고 근거 기록'}>
            <thead>
              <tr>
                {columns.map(title => <th scope="col" key={title}>{title}</th>)}
              </tr>
            </thead>
            <tbody>
              {entries.map(entry => (
                <tr key={entry.kind + entry.id}>
                  <td data-label={columns[0]} className="tiny">{entry.kind === '연계' ? '–' : entry.id}</td>
                  <td data-label={columns[1]}>{names.get(entry.clientId) || '비공개'}</td>
                  <td data-label={columns[2]}>{entry.kind}</td>
                  <td data-label={columns[3]}>{stamp(entry.at)}</td>
                  <td data-label={columns[4]}>{label(entry.result)}</td>
                  <td data-label={columns[5]}>{entry.reason || '–'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!entries.length && <p className="empty">선택 기간에 근거 기록이 없습니다.</p>}
        </div>
      )}
    </section>
  );
}

export function MonthlyDetails({ data, clients }: { data: ActivitySummary; clients?: Client[] }) {
  const { totals } = data;
  return (
    <details className="monthly-details">
      <summary>월간 활동·위기 접수 통계와 근거 기록</summary>
      <div className="columns report-details">
        <section className="panel">
          <div className="panel-head"><h2>월간 활동</h2></div>
          <div className="panel-body">
            {metric('방문 확인', totals.visits + '건')}
            {metric('전화 확인', totals.calls + '건')}
            {metric('고유 성공 확인 대상자', totals.confirmed + '명')}
            {metric('연락 실패·거부', totals.failures + '건')}
            {metric('위기 발견', totals.crises + '건')}
            {metric('미조치 사유 기록', totals.noAction + '건')}
            {metric('연계 요청', totals.requested + '건')}
            <p className="tiny">서버 조회 기준 {stamp(data.as_of_at)} (한국 시간)</p>
          </div>
        </section>
        <ReferralSummary report={data} monthly />
      </div>
      <EvidenceTable entries={data.evidence} clients={clients} monthly />
    </details>
  );
}

export function ReportDetails({ report, period, clients }: ReportProps) {
  return (
    <>
      <div className="columns report-details">
        <PrioritySummary report={report} />
        <ReferralSummary report={report} />
      </div>
      <Draft report={report} period={period} />
      <EvidenceTable entries={report.evidence} clients={clients} />
    </>
  );
}
