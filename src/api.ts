/// <reference types="vite/client" />
import { API_ORIGIN, type QueryMeta } from './model.ts';
import { ApiError, decode, expiredEvent, routes, transport } from './integration.ts';

// 정식 로컬 주소에서는 배포 화면과 같은 서버의 세션 쿠키를 사용한다.
const local = typeof location !== 'undefined' && ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
const defaultBase = local && location.origin !== 'http://127.0.0.1:5173' ? '/api' : API_ORIGIN;
const base = (import.meta.env?.VITE_API_BASE_URL ?? defaultBase).replace(/\/$/, '');

const demoEndpoints = /^\/(dashboard|reports\/(weekly|monthly)|clients(?:\/[^/?]+(?:\/(?:history|benefits|nearby|contacts\/[^/?]+\/recommendations))?)?)(?:\?|$)/;

interface ErrorDetail {
  message?: string;
  code?: string;
  details?: { field: string; message: string }[];
}

function responseError(path: string, status: number, error?: ErrorDetail, signal?: AbortSignal) {
  const expired = status === 401 && path !== routes.login && path !== routes.session;

  if (expired && !signal?.aborted && typeof window !== 'undefined') {
    window.dispatchEvent(new Event(expiredEvent));
  }
  let message = error?.message || '요청에 실패했습니다 (HTTP ' + status + ').';
  if (status === 403) message = '이 자료를 조회하거나 변경할 권한이 없습니다.';
  if (status === 404 && path.startsWith('/clients/')) message = '담당 범위에서 해당 자료를 찾을 수 없습니다.';
  if (status === 415) message = '서버가 요청 형식을 처리할 수 없습니다. JSON 전송 설정을 확인해 주세요.';
  if (status === 422 && Array.isArray(error?.details)) {
    const reasons = error.details
      .filter(item => typeof item?.message === 'string' && item.message)
      .map(item => item.field ? item.field + ' · ' + item.message : item.message);
    if (reasons.length) message += ' ' + reasons.join(' / ');
  }
  return new ApiError(status, message, error?.code);
}

export async function request<T>(path: string, body?: object, signal?: AbortSignal, method = body ? 'POST' : 'GET'): Promise<T> {
  const req = transport(path, method, body);
  let response: Response;

  try {
    response = await fetch(base + req.path, {
      method: req.method,
      signal,
      credentials: req.credentials,
      cache: 'no-store',
      headers: req.headers,
      ...(req.body && { body: JSON.stringify(req.body) })
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new Error('개발 서버에 연결할 수 없습니다. 연결 상태를 확인한 뒤 다시 시도해 주세요.');
  }
  if (response.status === 204 && path === routes.logout && method === 'POST') return {} as T;
  const result = await response.json().catch(() => null);

  if (!response.ok || result?.error) throw responseError(path, response.status, result?.error, signal);
  const data = decode(path, result, method);
  if (data == null) throw new Error('응답에서 업무 데이터를 찾을 수 없습니다.');
  if (method === 'GET' && demoEndpoints.test(path) && (data as QueryMeta).data_mode !== 'DEMO') {
    throw new Error('서버 응답의 가상 사례 범위를 확인할 수 없습니다.');
  }
  return data as T;
}

interface Page<T> extends QueryMeta {
  items: T[];
  total: number;
  page: number;
  page_size: number;
}

export async function readPages<T>(path: string, signal?: AbortSignal): Promise<T[]> {
  return (await readCollection<T>(path, signal)).items;
}

export async function readCollection<T>(path: string, signal?: AbortSignal) {
  let meta: QueryMeta = {};
  const [endpoint, query] = path.split('?');
  const params = new URLSearchParams(query);
  params.set('page_size', '100');
  const rows: T[] = [];
  for (let page = 1; ; page++) {
    params.set('page', String(page));
    const result = await request<Page<T>>(endpoint + '?' + params, undefined, signal);

    if (!Array.isArray(result.items) || result.page !== page || !Number.isInteger(result.total) || result.total < 0) {
      throw new Error('서버 목록의 페이지 정보를 확인할 수 없습니다.');
    }
    if (page === 1) meta = { queried_at: result.queried_at, data_mode: result.data_mode };
    rows.push(...result.items);
    if (rows.length >= result.total) return { ...meta, items: rows };
    if (!result.items.length) throw new Error('서버 목록을 끝까지 읽을 수 없습니다. 다시 조회해 주세요.');
  }
}
