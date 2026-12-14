/// <reference types="vite/client" />
import { clientPath } from './model.ts';

const enabled = new Set((import.meta.env?.VITE_API_FEATURES ?? '').split(',').map((s: string) => s.trim()));

export const features = {
  auth: enabled.has('auth'),
  weather: enabled.has('weather'),
  regions: enabled.has('regions'),
  weekly: enabled.has('weekly'),
  benefitContact: enabled.has('benefitContact'),
  successReason: enabled.has('successReason'),
  basisReview: enabled.has('basisReview'),
  nextCheck: enabled.has('nextCheck')
};

export const routes = {
  session: '/auth/session',
  login: '/auth/login',
  logout: '/auth/logout',
  assignments: '/users/assignments',
  weather: (regionId: string) => '/weather/alerts?region_id=' + encodeURIComponent(regionId),
  regions: '/regions/overview',
  weekly: (week: string, month: string, scope: string) => '/reports/weekly?' + new URLSearchParams({
    week_start: week,
    month,
    ...(scope ? { scope_id: scope } : {})
  }),
  nextCheck: (id: string) => clientPath(id) + '/next-check'
};

export const expiredEvent = 'care-session-expired';

export function benefitLink(values: FormData) {
  return features.benefitContact ? { contact_id: values.get('contact_id') || null } : {};
}

export function reviewFields(values: FormData, action: string, version?: string) {
  if (!features.basisReview || action === 'DEFER') return {};

  return {
    basis_reviewed: values.has('basis_reviewed'),
    ...(version && { recommendation_version: version })
  };
}

interface Transport {
  path: string;
  method: string;
  body?: object;
  credentials: RequestCredentials;
  headers: Record<string, string>;
}

export function transport(path: string, method: string, body?: object): Transport {
  return {
    path,
    method,
    body,
    credentials: features.auth ? 'include' : 'omit',
    headers: body ? { 'Content-Type': 'application/json' } : {}
  };
}

type Payload = Record<string, unknown>;

function hasIndicators(area: Payload) {
  return !!area && Array.isArray(area.indicators);
}

function validDistrict(district: Payload) {
  return hasIndicators(district) && Array.isArray(district.dongs) && district.dongs.every(hasIndicators);
}

function validWeather(data: Payload) {
  const status = data.collection_status;
  if (!['OK', 'DELAYED', 'FAILED'].includes(String(status))) return false;
  return Array.isArray(data.alerts) || status !== 'OK' && data.alerts == null;
}

function validRecommendation(data: Payload) {
  const date = data.recommended_check_date;

  return typeof data.status === 'string'
    && typeof data.contact_id === 'string'
    && Number.isInteger(data.client_version)
    && (date == null || /^\d{4}-\d{2}-\d{2}$/.test(String(date)));
}

function validResponse(path: string, data: Payload) {
  if (path === routes.assignments) return Array.isArray(data.items);
  if (path === routes.regions) return Array.isArray(data.districts) && data.districts.every(validDistrict);
  if (path.startsWith(routes.weather(''))) return validWeather(data);
  if (path.endsWith('/next-check')) return validRecommendation(data);
  return true;
}

export function decode(path: string, envelope: unknown, method: string) {
  const data = (envelope as { data?: unknown } | null)?.data;
  if ((path === routes.logout || path === routes.login) && data == null) return {};
  if (method === 'GET' && data != null && !validResponse(path, data as Payload)) {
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
