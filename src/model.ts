export const API_ORIGIN = 'https://haeyoenupi.tail2927aa.ts.net';

export type Channel = 'VISIT' | 'PHONE' | 'MONITOR';

export type Grade = 'HIGH' | 'MEDIUM' | 'LOW' | 'UNKNOWN';

export interface Worker {
  id: string;
  name: string;
}

export interface Client {
  id: string;
  client_number: string;
  name: string;
  age: number | null;
  household_type: string | null;
  region: { id: string; name: string; district_name: string };
  workers: Worker[];
  risk: {
    grade: string | null;
    score: number | null;
    stale: boolean;
    calculation_status: string;
    completeness: string | null;
    summary: string[];
  };
  last_success_at: string | null;
  last_attempt_at: string | null;
  next_check_date: string | null;
  field_info?: Record<string, FieldInfo>;
  needs_benefit_review: boolean;
}

export interface QueryMeta {
  queried_at?: string;
  data_mode?: string;
}

export interface FieldInfo {
  status: string;
  reason?: string | null;
  checked_at?: string | null;
  source_label?: string | null;
  source_url?: string | null;
}

export interface ClientDetail extends Client {
  organization: Worker;
  address?: string | null;
  phone_masked?: string | null;
  location?: { latitude: number; longitude: number } | null;
  profile: {
    income_band: string | null;
    health_flags: string[] | null;
    vulnerability_flags?: string[] | null;
    fall_history?: boolean | string | null;
    mobility?: string | null;
    cooling_vulnerable?: boolean | null;
    heating_vulnerable?: boolean | null;
  } | null;
  benefits?: {
    benefit_id: string;
    benefit_name: string;
    support_status?: string;
    receipt_status: string;
    receipt_evidence?: string | null;
    receipt_verified_at?: string | null;
    receipt_verified_by?: Worker | null;
  }[];
}

export interface Dashboard extends QueryMeta {
  week_start: string;
  assigned_count: number;
  unchecked_count: number;
  needs_benefit_review_count: number;
  risk_grade_counts: Record<Grade, number>;
  plan_counts: Record<Channel, number>;
  queried_at: string;
}

export interface Plan {
  plan_id: string;
  version: number;
  client_id: string;
  client_number: string;
  client_name: string;
  region_id: string;
  region_name: string;
  rank: number | null;
  score?: number | null;
  channel: Channel;
  recommended_channel: Channel;
  review_status: 'RECOMMENDED' | 'CONFIRMED' | 'DEFERRED';
  execution_status: 'NOT_STARTED' | 'CONFIRMED' | 'CONTACT_FAILED';
  batch_as_of_at?: string | null;
  last_success_at?: string | null;
  needs_benefit_review?: boolean;
  evidence_review?: {
    reviewed: boolean;
    reviewer_id: string | null;
    reviewed_at: string | null;
    recommendation_version: number;
  } | null;
  recommendation_reason?: string | null;
  scheduled_at: string | null;
  defer_reason: string | null;
  channel_change_reason: string | null;
}

export interface Referral {
  referral_id: string;
  version: number;
  client_id: string;
  client_name: string;
  contact_id: string;
  source_organization: Worker;
  target_organization: Worker;
  status: string;
  crisis_recorded_at?: string | null;
  rejected_at?: string | null;
  requested_at: string;
  due_date: string | null;
  accepted_at: string | null;
  completed_at: string | null;
  reason: string;
  requested_action: string;
  demo: boolean;
  result: string | null;
}

export interface Answer {
  question_id: string;
  question_text: string;
  question_code?: string;
  answer_code: string;
  note?: string | null;
}

export interface BenefitState {
  support_status?: string;
  receipt_status?: string;
  receipt_evidence?: string | null;
  receipt_verified_at?: string | null;
}

interface HistoryBase {
  event_id: string;
  occurred_at: string;
  summary: string;
  worker: Worker;
}

export type HistoryEvent = HistoryBase & ({
  event_type: 'CONTACT';
  detail: {
    channel: 'VISIT' | 'PHONE';
    result: 'SUCCESS' | 'FAILED' | 'REFUSED';
    version_code?: string;
    answers?: Answer[];
    crisis_recorded_at?: string | null;
    memo: string | null;
    crisis_detected: boolean | null;
    next_check_date: string;
    no_action_reason: string | null;
  };
} | {
  event_type: 'BENEFIT';
  detail: {
    benefit_id: string;
    benefit_name?: string;
    action: string;
    contact_id?: string | null;
    contact_link_status?: string;
    before_state?: BenefitState | null;
    after_state?: BenefitState | null;
    reason?: string | null;
    first_discovered_at?: string | null;
  };
} | {
  event_type: 'REFERRAL_REQUEST' | 'REFERRAL_STATUS_CHANGE';
  detail: {
    referral_id: string;
    contact_id?: string;
    target_organization?: Worker;
    request_reason?: string;
    requested_action?: string;
    current_status?: string;
    current_result?: string | null;
    due_date?: string | null;
    accepted_at?: string | null;
    completed_at?: string | null;
    rejected_at?: string | null;
    from_status?: string;
    to_status?: string;
    change_reason?: string;
    change_result?: string;
  };
});

export const channelLabels: Record<Channel, string> = { VISIT: '방문', PHONE: '전화', MONITOR: '모니터링' };

// 개발용 시나리오 설명은 대상자별 추천 근거에 포함하지 않는다.
export function recommendationReason(plan: Plan) {
  const reason = plan.recommendation_reason?.trim();
  if (!reason || /^(?:R\d+\s*)?개발\s*예시\s*(?:[:：]|$)/i.test(reason)) return '추천 사유 미제공';
  return reason;
}

export const gradeLabels: Record<Grade, string> = { HIGH: '높음', MEDIUM: '보통', LOW: '낮음', UNKNOWN: '자료 미확인' };

export const gradeTone: Record<Grade, string> = { HIGH: 'high', MEDIUM: 'medium', LOW: 'low', UNKNOWN: 'unknown' };

const householdLabels: Record<string, string> = { SINGLE: '1인 가구', ELDERLY_COUPLE: '노인 부부', WITH_FAMILY: '가족 동거' };

export function householdLabel(code: string | null) {
  return code ? householdLabels[code] ?? code : '가구 유형 미확인';
}

export function assignmentDistrict(clients?: Client[]) {
  const names = [...new Set(clients?.map(c => c.region.district_name))];
  return ['창원시', ...names].join(' ');
}

export function assignedWorker(clients?: Client[]) {
  const worker = clients?.[0]?.workers[0];

  return worker && clients?.every(c => c.workers.length === 1 && c.workers[0].id === worker.id)
    ? worker
    : undefined;
}

export function currentGrade(risk: Client['risk']): Grade {
  if (risk.stale || risk.calculation_status !== 'COMPLETE' || risk.completeness !== 'COMPLETE' || risk.score === null) return 'UNKNOWN';

  return risk.grade === 'HIGH' || risk.grade === 'MEDIUM' || risk.grade === 'LOW' ? risk.grade : 'UNKNOWN';
}

export const localTime = (date: Date) => new Date(date.getTime() + 9 * 3600000).toISOString().slice(0, 16);

export function addDays(day: string, days: number) {
  const date = new Date(day + 'T00:00:00Z');
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function monday(day = localTime(new Date()).slice(0, 10)) {
  return addDays(day, -((new Date(day + 'T00:00:00Z').getUTCDay() + 6) % 7));
}

export function weekLabel(week: string) {
  const short = (s: string) => s.slice(5).replace('-', '.');
  return short(week) + ' – ' + short(addDays(week, 6));
}

export function stamp(at?: string | null, missing = '미제공') {
  if (!at || !Number.isFinite(Date.parse(at))) return missing;
  return at.length === 10 ? at : localTime(new Date(at)).replace('T', ' ');
}

export const clientPath = (id: string) => '/clients/' + encodeURIComponent(id);
