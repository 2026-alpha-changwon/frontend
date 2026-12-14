import { request } from './api.ts';
import { routes } from './integration.ts';

export const changwonCode = '4812000000';

export interface Region {
  code: string;
  name: string;
  level: 'CITY' | 'DISTRICT' | 'EUP_MYEON_DONG';
  parent_code: string | null;
  region_id: string | null;
  pilot: boolean;
}

export interface RegionList {
  items: Region[];
}

export interface Indicator {
  metric: string;
  label: string;
  value: number | null;
  unit: string;
  numerator?: number | null;
  denominator?: number | null;
  definition: string;
  missing_reason?: string | null;
  rank?: number | null;
  ranked_regions?: number | null;
  source?: {
    source: string;
    source_url: string;
    reference_date?: string | null;
    reference_month?: string | null;
  } | null;
}

export interface RegionIndicators {
  region: Region;
  reference_month: string;
  public_indicators: Indicator[];
  assignment: {
    data_mode: 'DEMO';
    scope: 'CURRENT_ASSIGNMENT';
    queried_at: string;
    assigned_count: number;
    high_risk_count: number;
    unknown_risk_count: number;
    ambiguous_count: number;
  };
}

export function hasValue(item?: Pick<Indicator, 'value' | 'denominator'>) {
  return item?.value != null && Number.isFinite(item.value) && item.denominator !== 0;
}

export function populationOf(area: RegionIndicators) {
  function value(metric: string) {
    const item = area.public_indicators.find(row => row.metric === metric);
    return item && hasValue(item) ? item.value : null;
  }
  return { total: value('population_total'), older: value('age65_plus'), ratio: value('age65_percent') };
}

// 화면을 벗어나거나 새로고침하면 담당자별 배정 정보도 함께 폐기한다.
export function createIndicatorReader() {
  const cache = new Map<string, RegionIndicators>();

  async function read(code: string, signal: AbortSignal) {
    if (!/^\d{10}$/.test(code)) throw new Error('행정기관코드를 확인할 수 없습니다.');
    const previous = cache.get(code);
    if (previous) return previous;
    const data = await request<RegionIndicators>(routes.indicators(code), undefined, signal);
    if (data.region?.code !== code || data.assignment?.data_mode !== 'DEMO'
      || data.assignment.scope !== 'CURRENT_ASSIGNMENT' || !Array.isArray(data.public_indicators)) {
      throw new Error('선택한 지역과 배정 자료의 조회 범위를 확인할 수 없습니다.');
    }
    if (!signal.aborted) cache.set(code, data);
    return data;
  }

  // 비교표를 펼친 경우에만 해당 구의 읍면동(시 전체면 5개 구)을 두 곳씩 조회한다.
  async function compare(regions: Region[], signal: AbortSignal) {
    const rows: RegionIndicators[] = [];
    for (let i = 0; i < regions.length; i += 2) {
      signal.throwIfAborted();
      rows.push(...await Promise.all(regions.slice(i, i + 2).map(region => read(region.code, signal))));
    }
    return rows;
  }

  return { read, compare };
}
