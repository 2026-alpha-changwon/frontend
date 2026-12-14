import { clientPath } from './model.ts';

export const routes = {
  session: '/auth/me',
  login: '/auth/login',
  logout: '/auth/logout',
  assignments: '/admin/assignments',
  regions: '/regions',
  pilotRegions: '/regions?pilot_only=true',
  indicators: (code: string) => '/regions/' + encodeURIComponent(code) + '/indicators',
  weather: (code: string) => '/regions/' + encodeURIComponent(code) + '/weather',
  facilities: '/facilities',
  facility: (id: string) => '/facilities/' + encodeURIComponent(id),
  stops: '/bus-stops',
  routeLink: '/routes/link',
  nearby: (id: string) => clientPath(id) + '/nearby?limit=3',
  weekly: (week: string) => '/reports/weekly?week_start=' + encodeURIComponent(week),
  monthly: (month: string) => '/reports/monthly?month=' + encodeURIComponent(month),
  recommendations: (clientId: string, contactId: string) =>
    clientPath(clientId) + '/contacts/' + encodeURIComponent(contactId) + '/recommendations'
};

export const expiredEvent = 'care-session-expired';

export function benefitLink(values: FormData) {
  const id = values.get('contact_id');
  return typeof id === 'string' && id ? { contact_id: id } : {};
}

export function reviewFields(values: FormData, action: string) {
  return action === 'CONFIRM' ? { evidence_reviewed: values.has('evidence_reviewed') } : {};
}

export function transport(path: string, method: string, body?: object) {
  return {
    path,
    method,
    body,
    credentials: 'include' as const,
    headers: body ? { 'Content-Type': 'application/json' } : undefined
  };
}

type Payload = Record<string, unknown>;

function validWeather(data: Payload) {
  if (!['SUCCESS', 'DELAYED', 'FAILED', 'UNAVAILABLE'].includes(String(data.fetch_status))) return false;
  if (data.fetch_status !== 'SUCCESS') return data.alert_status === 'UNKNOWN';
  return Array.isArray(data.active_alerts)
    && data.alert_status === (data.active_alerts.length ? 'ACTIVE' : 'NONE');
}

function validRecommendation(id: string, data: Payload) {
  const advice = data.next_check as Payload | undefined;
  return typeof data.contact_id === 'string' && encodeURIComponent(data.contact_id) === id
    && Array.isArray(data.referrals) && Array.isArray(data.manual_question_codes)
    && !!advice && ['RECOMMENDED', 'PENDING', 'CHECK_REQUIRED', 'NOT_APPLICABLE'].includes(String(advice.status))
    && (advice.status !== 'RECOMMENDED' || /^\d{4}-\d{2}-\d{2}$/.test(String(advice.recommended_next_check_date)));
}

function validResponse(endpoint: string, data: Payload) {
  if (endpoint === routes.assignments || endpoint === routes.regions) return Array.isArray(data.items);
  if (endpoint.startsWith('/regions/') && endpoint.endsWith('/indicators')) {
    return !!data.region && Array.isArray(data.public_indicators) && !!data.assignment;
  }
  if (endpoint.startsWith('/regions/') && endpoint.endsWith('/weather')) return validWeather(data);
  if (endpoint.endsWith('/nearby')) {
    return ['AVAILABLE', 'UNAVAILABLE'].includes(String(data.location_status))
      && Array.isArray(data.facilities) && Array.isArray(data.stops);
  }
  const contact = endpoint.match(/^\/clients\/[^/]+\/contacts\/([^/]+)\/recommendations$/);
  if (contact) return validRecommendation(contact[1], data);
  return true;
}

export function decode(path: string, envelope: unknown, method: string) {
  const data = (envelope as { data?: unknown } | null)?.data;
  if (method === 'GET' && data != null && !validResponse(path.split('?')[0], data as Payload)) {
    throw new Error('조회한 자료의 응답 형식을 확인할 수 없습니다.');
  }
  return data;
}

export class ApiError extends Error {
  status: number;
  code?: string;
  constructor(status: number, message: string, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
  get conflict() {
    return this.status === 409 || this.status === 412 || !!this.code?.includes('VERSION');
  }
}
