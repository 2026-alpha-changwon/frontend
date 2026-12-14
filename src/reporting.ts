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
  percent?: number | null;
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
  clientId: string;
  kind: string;
  at: string;
  result: string;
  reason?: string | null;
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
  completionPercent: number | null;
  unaccepted: number;
  noAction: number;
  reasons: [string, number][];
  visitDiscoveries: number | null;
}

interface PrioritySnapshot {
  snapshot_at: string;
  valid: number;
  selected: number;
  confirmed: number;
  excluded: number;
  percent?: number | null;
}

interface ReviewSummary {
  confirmed: number;
  reviewed: number;
  unmeasured: number;
  percent?: number | null;
}

export interface ActivitySummary {
  as_of_at: string;
  totals: Totals;
  evidence: Evidence[];
  handoff: Times;
}

export interface Report extends ActivitySummary {
  week_start: string;
  unavailableReason: 'NO_BASELINE' | 'NO_ELIGIBLE_MEMBERS' | null;
  top20: PrioritySnapshot | null;
  review: ReviewSummary;
}

export function rate(count: number, total: number, empty = '산출 불가', percent?: number | null): string {
  if (!Number.isInteger(count) || !Number.isInteger(total) || total <= 0 || count < 0 || count > total || percent === null) {
    return empty;
  }
  const percentage = percent ?? Number((100 * count / total).toFixed(2));
  if (!Number.isFinite(percentage) || percentage < 0 || percentage > 100) return empty;
  return count + ' / ' + total + ' · ' + percentage + '%';
}

export function snapshotRate(snapshot: Report['top20'], week: string): string {
  if (!snapshot?.snapshot_at) return '산출 불가';
  const weekStart = Date.parse(week + 'T00:00:00+09:00');

  if (Date.parse(snapshot.snapshot_at) !== weekStart || snapshot.selected !== Math.ceil(snapshot.valid / 5)) {
    return '산출 불가';
  }
  return rate(snapshot.confirmed, snapshot.selected, '산출 불가', snapshot.percent);
}

export function reviewRate(review: Report['review']): string {
  if (!review || review.unmeasured !== 0) return '미측정';
  return rate(review.reviewed, review.confirmed, '산출 불가', review.percent);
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
