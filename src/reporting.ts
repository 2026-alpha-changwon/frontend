import { addDays, localTime, type HistoryEvent } from './model.ts';

export type ClientEvent = HistoryEvent & { clientId: string; clientName: string };

export interface Timing {
  referral_id: string;
  crisis_recorded_at?: string | null;
  accepted_at: string | null;
  requested_at?: string | null;
  occurred_at?: string | null;
  status: string;
}

export interface Times {
  measured: number;
  within: number;
  average: number | null;
  pending: number;
  overdue: number;
  rejected: number;
  missing: number;
  invalid: number;
  fieldAverage: number | null;
  requestAverage: number | null;
}

export interface Evidence {
  id: string;
  client?: string;
  kind: string;
  at: string;
  result: string;
  reason?: string | null;
  contact_id?: string | null;
}

export interface Totals {
  visits: number;
  calls: number;
  crises: number;
  failures: number;
  confirmed: number;
  discoveries: number;
  assists: number;
  requested: number;
  completed: number;
  completedThisWeek: number;
  unaccepted: number;
  reasons: [string, number][];
  visitDiscoveries: number | null;
}

interface ActivityTotals extends Totals {
  handoffs: number[];
  requestHours: number[];
}

interface PrioritySnapshot {
  snapshot_at: string;
  valid: number;
  selected: number;
  confirmed: number;
  excluded: number;
}

interface ReviewSummary {
  confirmed: number;
  reviewed: number;
  unmeasured: number;
}

export interface Report {
  data_mode: 'DEMO';
  week_start: string;
  scope_id?: string;
  scope_label: string;
  as_of_at: string;
  source: string;
  totals: Totals | ActivityTotals;
  evidence?: Evidence[];
  top20?: PrioritySnapshot | null;
  review?: ReviewSummary | null;
  handoff?: Times;
  crisis_referrals?: Timing[];
  monthly?: { month: string; discoveries: number; assists: number };
}

export function rate(count: number, total: number, empty = '산출 불가'): string {
  if (!Number.isInteger(count) || !Number.isInteger(total) || total <= 0 || count < 0 || count > total) {
    return empty;
  }
  const percentage = Number((100 * count / total).toFixed(1));
  return count + ' / ' + total + ' · ' + percentage + '%';
}

export function snapshotRate(snapshot: Report['top20'], week: string): string {
  if (!snapshot?.snapshot_at) return '산출 불가';
  const weekStart = Date.parse(week + 'T00:00:00+09:00');

  if (Date.parse(snapshot.snapshot_at) !== weekStart || snapshot.selected !== Math.ceil(snapshot.valid / 5)) {
    return '산출 불가';
  }
  return rate(snapshot.confirmed, snapshot.selected);
}

export function reviewRate(review: Report['review']): string {
  if (!review || review.unmeasured !== 0) return '미측정';
  return rate(review.reviewed, review.confirmed);
}

export function inDates(at: string | undefined | null, start: string, end: string): boolean {
  if (!at || !Number.isFinite(Date.parse(at))) return false;
  const day = localTime(new Date(at)).slice(0, 10);
  return day >= start && day <= end;
}

export function average(values: number[]): number | null {
  if (!values.length) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

const HANDOFF_TARGET_HOURS = 72;

function elapsedHours(from?: string | null, to?: string | null): number {
  return (Date.parse(to ?? '') - Date.parse(from ?? '')) / 3_600_000;
}

export function handoffStats(rows: Timing[], week: string, asOf: string): Times {
  const acceptedHours: number[] = [];
  const fieldHours: number[] = [];
  const requestHours: number[] = [];
  const seen = new Set<string>();
  const counts = { pending: 0, overdue: 0, rejected: 0, missing: 0, invalid: 0 };
  for (const row of rows) {
    if (!row.referral_id || seen.has(row.referral_id)) continue;
    seen.add(row.referral_id);
    const { crisis_recorded_at: start, accepted_at: end } = row;
    const hasStart = !!start && Number.isFinite(Date.parse(start));
    if (hasStart && !inDates(start, week, addDays(week, 6))) continue;

    // 최초 저장 시각이 누락돼도 연락·요청 시각에 근거한 보조 지표는 계산할 수 있다.
    const sinceContact = elapsedHours(row.occurred_at, end);
    const sinceRequest = elapsedHours(row.requested_at, end);
    if (sinceContact >= 0) fieldHours.push(sinceContact);
    if (sinceRequest >= 0) requestHours.push(sinceRequest);
    if (!hasStart) {
      counts.missing++;
      continue;
    }
    if (!end && row.status === 'REJECTED') {
      counts.rejected++;
      continue;
    }
    const pending = !end && row.status === 'REQUESTED';
    const hours = elapsedHours(start, pending ? asOf : end);

    if (!Number.isFinite(hours)) {
      counts.missing++;
    } else if (hours < 0) {
      counts.invalid++;
    } else if (pending) {
      counts.pending++;
      if (hours > HANDOFF_TARGET_HOURS) counts.overdue++;
    } else {
      acceptedHours.push(hours);
    }
  }

  return {
    measured: acceptedHours.length,
    within: acceptedHours.filter(hours => hours <= HANDOFF_TARGET_HOURS).length,
    average: average(acceptedHours),
    ...counts,
    fieldAverage: average(fieldHours),
    requestAverage: average(requestHours)
  };
}

function clientRecordKey(clientId: string, recordId: string): string {
  return JSON.stringify([clientId, recordId]);
}

export function benefitTotals(events: ClientEvent[], from: string, to: string) {
  const visits = new Set<string>();
  for (const event of events) {
    if (event.event_type !== 'CONTACT') continue;
    if (event.detail.result === 'SUCCESS' && event.detail.channel === 'VISIT') {
      visits.add(clientRecordKey(event.clientId, event.event_id));
    }
  }
  const discovered = new Set<string>();
  const assisted = new Set<string>();
  const onsite = new Set<string>();
  let hasLinkInfo = false;
  for (const event of events) {
    if (event.event_type !== 'BENEFIT' || !inDates(event.occurred_at, from, to)) continue;
    const { detail, clientId } = event;
    const key = clientRecordKey(clientId, detail.benefit_id);
    if (detail.action === 'APPLICATION_ASSISTED') assisted.add(key);
    if (detail.action !== 'DISCOVERED') continue;
    if (detail.first_discovered_at && !inDates(detail.first_discovered_at, from, to)) continue;
    discovered.add(key);
    if (detail.contact_id || detail.contact_link_status === 'SEPARATE') hasLinkInfo = true;
    if (detail.contact_id && visits.has(clientRecordKey(clientId, detail.contact_id))) onsite.add(key);
  }

  return {
    discoveries: discovered.size,
    assists: assisted.size,
    visitDiscoveries: hasLinkInfo ? onsite.size : null
  };
}

export function verifyReport(report: Report, week: string, scope: string, month: string): Report {
  const matchesSelection = report.week_start === week && (!scope || report.scope_id === scope) && (!report.monthly || report.monthly.month === month);
  const validSummary = report.scope_label && Number.isFinite(Date.parse(report.as_of_at)) && Array.isArray(report.totals?.reasons);

  if (report.data_mode !== 'DEMO' || !matchesSelection || !validSummary) {
    throw new Error('선택한 기간과 배정 범위의 가상 보고서를 확인할 수 없습니다.');
  }
  const handoff = report.crisis_referrals
    ? handoffStats(report.crisis_referrals, week, report.as_of_at)
    : report.handoff;
  return { ...report, handoff };
}
