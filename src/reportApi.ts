import { request } from './api.ts';
import { routes } from './integration.ts';
import { addDays, channelLabels, monday, stamp, type Channel } from './model.ts';
import { average, type ActivitySummary, type Evidence, type Report } from './reporting.ts';

interface ReportContact {
  client_id: string;
  contact_id: string;
  channel: Channel;
  result: 'SUCCESS' | 'FAILED' | 'REFUSED';
  occurred_at: string;
  crisis_detected: boolean | null;
  no_action_reason: string | null;
}

interface ReportBenefit {
  client_id: string;
  action_id: string;
  action: string;
  occurred_at: string;
  contact_link_status: 'LINKED' | 'STANDALONE' | 'UNKNOWN';
  contact_channel: Channel | null;
  contact_occurred_at: string | null;
}

interface ReportReferral {
  client_id: string;
  referral_id: string;
  status: string;
  requested_at: string;
  accepted_at: string | null;
  completed_at: string | null;
  crisis_measurement: 'MEASURED' | 'PENDING' | 'REJECTED_BEFORE_ACCEPTANCE' | 'MISSING_TIME' | 'INVALID_ORDER' | null;
  within_72_hours: boolean | null;
  contact_to_acceptance_hours: number | null;
  request_to_acceptance_hours: number | null;
}

interface Ratio {
  numerator: number;
  denominator: number;
  rate_percent: number | null;
}

interface CrisisAcceptance extends Ratio {
  status: 'AVAILABLE' | 'UNMEASURED';
  average_hours: number | null;
  pending_count: number;
  overdue_pending_count: number;
  rejected_before_acceptance_count: number;
  missing_time_count: number;
  invalid_order_count: number;
}

interface Activity {
  visit_count: number;
  phone_count: number;
  crisis_count: number;
  no_action_count: number;
  discovered_count: number;
  visit_discovered_count: number;
  application_assisted_count: number;
  referral_requested_count: number;
  referral_completed_count: number;
  requested_then_completed_count: number;
  referral_completion_rate_percent: number | null;
  crisis_acceptance: CrisisAcceptance;
  contacts: ReportContact[];
  benefit_actions: ReportBenefit[];
  referrals: ReportReferral[];
}

interface PeriodReport {
  period_start: string;
  period_end: string;
  queried_at: string;
  activity: Activity;
}

interface WeeklyData extends PeriodReport {
  week_start: string;
  baseline_at: string | null;
  eligible_count: number | null;
  excluded_count: number | null;
  numerator: number | null;
  denominator: number | null;
  rate_percent: number | null;
  status: 'AVAILABLE' | 'UNAVAILABLE';
  unavailable_reason: Report['unavailableReason'];
  evidence_review: Ratio & {
    unmeasured_count: number;
    status: 'AVAILABLE' | 'UNAVAILABLE' | 'UNMEASURED';
  };
}

const invalidReport = '선택한 기간의 가상 보고서를 확인할 수 없습니다.';

function validCount(value: unknown) {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

function validPercent(value: number | null) {
  return value === null || Number.isFinite(value) && value >= 0 && value <= 100;
}

function checkPeriod(data: PeriodReport, start: string, end: string) {
  const activity = data.activity;
  const crisis = activity?.crisis_acceptance;
  if (!Number.isFinite(Date.parse(data.queried_at))
      || Date.parse(data.period_start) !== Date.parse(start + 'T00:00:00+09:00')
      || Date.parse(data.period_end) !== Date.parse(end + 'T00:00:00+09:00')
      || !Array.isArray(activity?.contacts) || !Array.isArray(activity.benefit_actions) || !Array.isArray(activity.referrals)
      || !crisis || !validPercent(crisis.rate_percent) || !validPercent(activity.referral_completion_rate_percent)
      || crisis.average_hours !== null && (!Number.isFinite(crisis.average_hours) || crisis.average_hours < 0)
      || ![
        activity.visit_count, activity.phone_count, activity.crisis_count, activity.no_action_count,
        activity.discovered_count, activity.visit_discovered_count, activity.application_assisted_count,
        activity.referral_requested_count, activity.referral_completed_count, activity.requested_then_completed_count,
        crisis.numerator, crisis.denominator, crisis.pending_count, crisis.overdue_pending_count,
        crisis.rejected_before_acceptance_count, crisis.missing_time_count, crisis.invalid_order_count
      ].every(validCount)) {
    throw new Error(invalidReport);
  }
}

function benefitContext(action: ReportBenefit) {
  if (action.contact_link_status === 'STANDALONE') return '별도 상담';
  if (action.contact_link_status !== 'LINKED') return '연결 미확인';
  const channel = action.contact_channel && channelLabels[action.contact_channel];
  return [channel || '현장 기록', stamp(action.contact_occurred_at, '')].filter(Boolean).join(' · ');
}

function referralContext(referral: ReportReferral) {
  const measurement = referral.crisis_measurement;
  const notes = {
    MEASURED: referral.within_72_hours === null ? '' : referral.within_72_hours ? '72시간 이내 접수' : '72시간 초과 접수',
    PENDING: '미접수',
    REJECTED_BEFORE_ACCEPTANCE: '접수 전 반려',
    MISSING_TIME: '시각 누락',
    INVALID_ORDER: '시각 순서 오류'
  };
  return [
    measurement && notes[measurement],
    referral.accepted_at && '접수 ' + stamp(referral.accepted_at),
    referral.completed_at && '완료 ' + stamp(referral.completed_at)
  ].filter(Boolean).join(' · ');
}

function evidenceRows({ contacts, benefit_actions, referrals }: Activity): Evidence[] {
  const outcomes = { SUCCESS: '확인 완료', FAILED: '연락 실패', REFUSED: '거부' };
  return [
    ...contacts.map(contact => ({
      id: contact.contact_id,
      clientId: contact.client_id,
      at: contact.occurred_at,
      kind: channelLabels[contact.channel],
      result: outcomes[contact.result] + (contact.crisis_detected ? ' · 위기 발견' : ''),
      reason: contact.no_action_reason
    })),
    ...benefit_actions.map(action => ({
      id: action.action_id,
      clientId: action.client_id,
      at: action.occurred_at,
      kind: '혜택',
      result: action.action,
      reason: benefitContext(action)
    })),
    ...referrals.map(referral => ({
      id: referral.referral_id,
      clientId: referral.client_id,
      at: referral.requested_at,
      kind: '연계',
      result: referral.status,
      reason: referralContext(referral)
    }))
  ].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

function activitySummary(data: PeriodReport): ActivitySummary {
  const { activity } = data;
  const { contacts, referrals, crisis_acceptance: crisis } = activity;
  const successful = new Set<string>();
  const reasons = new Map<string, number>();
  let failures = 0;
  for (const contact of contacts) {
    if (contact.result === 'SUCCESS') successful.add(contact.client_id);
    else failures++;
    const reason = contact.no_action_reason;
    if (reason) reasons.set(reason, (reasons.get(reason) ?? 0) + 1);
  }

  // 완료일 또는 위기 저장일 때문에 지난 기간에 요청한 연계도 근거 목록에 포함된다.
  const start = Date.parse(data.period_start);
  const end = Date.parse(data.period_end);
  const unaccepted = referrals.filter(row => {
    const at = Date.parse(row.requested_at);
    return start <= at && at < end && row.status === 'REQUESTED' && !row.accepted_at;
  });
  const crisisRows = referrals.filter(row => row.crisis_measurement !== null);
  const elapsed = (hours: number | null): hours is number => hours !== null && Number.isFinite(hours) && hours >= 0;
  return {
    as_of_at: data.queried_at,
    totals: {
      visits: activity.visit_count,
      calls: activity.phone_count,
      crises: activity.crisis_count,
      noAction: activity.no_action_count,
      discoveries: activity.discovered_count,
      visitDiscoveries: activity.visit_discovered_count,
      assists: activity.application_assisted_count,
      requested: activity.referral_requested_count,
      completed: activity.requested_then_completed_count,
      completionPercent: activity.referral_completion_rate_percent,
      completedThisWeek: activity.referral_completed_count,
      unaccepted: unaccepted.length,
      confirmed: successful.size,
      failures,
      reasons: [...reasons]
    },
    handoff: {
      measured: crisis.denominator,
      within: crisis.numerator,
      percent: crisis.status === 'AVAILABLE' ? crisis.rate_percent : null,
      average: crisis.status === 'AVAILABLE' ? crisis.average_hours : null,
      pending: crisis.pending_count,
      overdue: crisis.overdue_pending_count,
      rejected: crisis.rejected_before_acceptance_count,
      missing: crisis.missing_time_count,
      invalid: crisis.invalid_order_count,
      fieldAverage: average(crisisRows.map(row => row.contact_to_acceptance_hours).filter(elapsed)),
      requestAverage: average(crisisRows.map(row => row.request_to_acceptance_hours).filter(elapsed))
    },
    evidence: evidenceRows(activity)
  };
}

export async function readWeeklyReport(week: string, signal: AbortSignal): Promise<Report> {
  if (monday(week) !== week) throw new Error('보고 주간의 월요일을 선택해 주세요.');
  const data = await request<WeeklyData>(routes.weekly(week), undefined, signal);
  checkPeriod(data, week, addDays(week, 7));
  const review = data.evidence_review;
  if (data.week_start !== week || !review || !validPercent(data.rate_percent) || !validPercent(review.rate_percent)
      || ![review.numerator, review.denominator, review.unmeasured_count].every(validCount)) {
    throw new Error(invalidReport);
  }

  return {
    ...activitySummary(data),
    week_start: week,
    unavailableReason: data.unavailable_reason,
    top20: data.baseline_at && data.eligible_count !== null && data.excluded_count !== null
      && data.numerator !== null && data.denominator !== null
      ? {
          snapshot_at: data.baseline_at,
          valid: data.eligible_count,
          excluded: data.excluded_count,
          selected: data.denominator,
          confirmed: data.numerator,
          percent: data.status === 'AVAILABLE' ? data.rate_percent : null
        }
      : null,
    review: {
      confirmed: review.denominator,
      reviewed: review.numerator,
      unmeasured: review.unmeasured_count,
      percent: review.status === 'AVAILABLE' ? review.rate_percent : null
    }
  };
}

export async function readMonthlyReport(month: string, signal: AbortSignal): Promise<ActivitySummary> {
  const data = await request<PeriodReport & { month: string }>(routes.monthly(month), undefined, signal);
  const next = new Date(month + '-01T00:00:00Z');
  next.setUTCMonth(next.getUTCMonth() + 1);
  checkPeriod(data, month + '-01', next.toISOString().slice(0, 10));
  if (data.month !== month) throw new Error(invalidReport);
  return activitySummary(data);
}
