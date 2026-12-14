import { request, readPages } from './api.ts';
import { routes } from './integration.ts';
import { isMappedPlace, type PublicPlace, type PublicStop } from './publicAccess.ts';

export interface Facility extends PublicPlace {
  district?: string;
  dong: string;
  type: string;
  phone?: string;
  hours?: string;
  date?: string;
  source_label?: string;
  sourceUrl?: string;
  fromServer?: boolean;
  missing?: Record<string, string>;
}

interface Source {
  source: string;
  source_url: string;
  reference_date?: string | null;
  reference_month?: string | null;
}

export interface FacilityRecord {
  facility_id: string;
  name: string;
  type: string;
  district_code: string | null;
  dong_code: string | null;
  road_address: string;
  latitude: number | null;
  longitude: number | null;
  coordinate_status: string;
  phone: string | null;
  opening_hours: string | null;
  missing_reasons: Record<string, string>;
  source: Source;
}

export interface FacilityPage {
  items: FacilityRecord[];
  page: number;
  page_size: number;
  total: number;
  available_types: string[];
  unmapped_count: number;
}

interface StopRecord {
  stop_id: string;
  mobile_code: string | null;
  name: string;
  latitude: number;
  longitude: number;
  distance_m: number | null;
}

interface StopPage {
  items: StopRecord[];
  distance_method: string | null;
  source: Source;
}

interface RouteLink {
  origin_id: string;
  destination_id: string;
  mode: string;
  provider: string;
  url: string;
}

function validPointId(id: string) {
  return typeof id === 'string' && /^[a-z0-9_-]{1,100}$/i.test(id)
    && !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id);
}

function validRecord(row: FacilityRecord) {
  return !!row && validPointId(row.facility_id) && typeof row.name === 'string' && !!row.name.trim()
    && typeof row.type === 'string' && !!row.type && typeof row.source?.source === 'string';
}

export function facilityPath(code: string, kind: string, query: string, page: number, pageSize: number) {
  if (!/^\d{10}$/.test(code)) throw new Error('시설을 조회할 행정기관코드를 확인할 수 없습니다.');
  const params = new URLSearchParams({
    region_code: code,
    page: String(page),
    page_size: String(pageSize)
  });
  if (kind) params.set('facility_type', kind);
  if (query.trim()) params.set('search', query.trim());
  return routes.facilities + '?' + params;
}

export async function fetchFacilities(path: string, signal: AbortSignal): Promise<FacilityPage> {
  const result = await request<FacilityPage>(path, undefined, signal);
  const params = new URLSearchParams(path.split('?')[1]);
  if (!Array.isArray(result.items) || !result.items.every(validRecord) ||
    !Array.isArray(result.available_types) || !result.available_types.every(type => typeof type === 'string') ||
    result.page !== Number(params.get('page')) || result.page_size !== Number(params.get('page_size')) ||
    !Number.isInteger(result.total) || result.total < 0 ||
    result.items.length !== Math.min(result.page_size, Math.max(0, result.total - (result.page - 1) * result.page_size))) {
    throw new Error('시설 목록의 페이지 정보를 확인할 수 없습니다.');
  }
  return result;
}

// 서버 검색은 이름·유형만 검사한다. 주소 검색은 사용자가 선택한 지역의 자료로만 수행한다.
export async function fetchAddressIndex(code: string, signal: AbortSignal) {
  const rows = await readPages<FacilityRecord>(facilityPath(code, '', '', 1, 100), signal);
  if (!rows.every(validRecord)) throw new Error('시설의 주소 검색 자료를 확인할 수 없습니다.');
  return rows;
}

export function toFacility(row: FacilityRecord, names: ReadonlyMap<string, string>): Facility {
  const source = row.source;
  return {
    id: row.facility_id,
    fromServer: true,
    name: row.name,
    type: row.type,
    district: names.get(row.district_code ?? ''),
    dong: names.get(row.dong_code ?? '') ?? '',
    address: row.road_address,
    phone: row.phone ?? undefined,
    hours: row.opening_hours ?? undefined,
    source_label: source.source,
    sourceUrl: source.source_url,
    date: source.reference_date ?? source.reference_month ?? undefined,
    missing: row.missing_reasons,
    verified: row.coordinate_status === 'MATCHED',
    lat: row.latitude ?? undefined,
    lng: row.longitude ?? undefined
  };
}

// 서버 명부가 우선이며 추가 공개자료는 아직 서버에 없는 유형만 목록 뒤에 붙인다.
export function combinePage(page: FacilityPage, extras: Facility[], names: ReadonlyMap<string, string>) {
  const supplemental = extras.filter(row => !page.available_types.includes(row.type));
  const offset = Math.max(0, (page.page - 1) * page.page_size - page.total);
  const remaining = page.page_size - page.items.length;
  return {
    total: page.total + supplemental.length,
    items: [
      ...page.items.map(row => toFacility(row, names)),
      ...supplemental.slice(offset, offset + remaining)
    ]
  };
}

export async function getFacilityDetail(id: string, signal: AbortSignal) {
  const detail = await request<FacilityRecord>(routes.facility(id), undefined, signal);
  if (!validRecord(detail) || detail.facility_id !== id) throw new Error('선택한 시설과 상세 정보가 일치하지 않습니다.');
  const facility = toFacility(detail, new Map());
  if (!isMappedPlace(facility)) throw new Error(detail.missing_reasons?.coordinates || '시설 좌표를 확인할 수 없습니다.');
  return facility;
}

export async function getFacilityStops(id: string, search: string, signal: AbortSignal) {
  const params = new URLSearchParams({ facility_id: id, page_size: '3' });
  if (search.trim()) params.set('search', search.trim());
  const page = await request<StopPage>(routes.stops + '?' + params, undefined, signal);
  if (page.distance_method !== 'STRAIGHT_LINE' || !Array.isArray(page.items)) {
    throw new Error('정류장 거리 기준을 확인할 수 없습니다.');
  }

  const seen = new Set<string>();
  const stops: PublicStop[] = page.items.map(row => {
    const { stop_id, latitude, longitude, distance_m } = row;
    if (!validPointId(stop_id) || !row.name || seen.has(stop_id) || distance_m == null || !Number.isFinite(distance_m) ||
      distance_m < 0 || !Number.isFinite(latitude) || !Number.isFinite(longitude) ||
      latitude < 33 || latitude > 39 || longitude < 124 || longitude > 132) {
      throw new Error('정류장의 위치나 거리를 확인할 수 없습니다.');
    }
    seen.add(stop_id);
    return {
      id: stop_id, number: row.mobile_code ?? '', name: row.name, direction: '',
      lat: latitude, lng: longitude, metres: distance_m, within500m: distance_m <= 500
    };
  });
  return { stops: stops.sort((a, b) => a.metres - b.metres), source: page.source };
}

export async function getWalkLink(originId: string, destinationId: string, signal: AbortSignal) {
  if (!validPointId(originId) || !validPointId(destinationId) || originId === destinationId) {
    throw new Error('공개 정류장과 시설만 길찾기에 사용할 수 있습니다.');
  }
  const params = new URLSearchParams({ origin_id: originId, destination_id: destinationId, mode: 'walk' });
  const result = await request<RouteLink>(routes.routeLink + '?' + params, undefined, signal);
  if (result.provider !== 'KAKAO_MAP' || result.mode !== 'walk' ||
    result.origin_id !== originId || result.destination_id !== destinationId ||
    !/^https:\/\/map\.kakao\.com\/link\/by\/walk\//.test(result.url)) {
    throw new Error('선택한 정류장과 시설의 길찾기 링크를 확인할 수 없습니다.');
  }
  return result.url;
}
