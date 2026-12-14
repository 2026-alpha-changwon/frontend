import { publicSources, type PublicStop } from './publicAccess.ts';

export const facilitySources = {
  halls: {
    name: '창원시 마을회관 및 경로당',
    date: '2026-01-02',
    url: 'https://www.data.go.kr/data/15114136/standard.do'
  },
  shade: {
    name: '창원시 그늘막쉼터',
    date: '2025-01-01',
    url: 'https://www.data.go.kr/data/15129447/standard.do'
  },
  health: {
    name: '창원시 건강증진센터',
    date: '2025-05-28',
    url: 'https://www.data.go.kr/data/15021137/standard.do'
  },
  stops: publicSources.stops,
  boundary: {
    name: '국가데이터처 SGIS 읍면동 경계',
    date: '2025-06-30',
    url: 'https://sgis.mods.go.kr/'
  }
};

const sourcesByType = {
  경로당: facilitySources.halls,
  마을회관: facilitySources.halls,
  그늘막쉼터: facilitySources.shade,
  건강증진센터: facilitySources.health
};

export interface CityFacility {
  id: string;
  district: string;
  dong: string;
  name: string;
  type: keyof typeof sourcesByType;
  address: string;
  lat: number;
  lng: number;
  date: string;
  source_label: string;
  verified: true;
  stops: PublicStop[];
}

type StopPoint = Omit<PublicStop, 'metres' | 'within500m'>;
type StopDistance = Pick<PublicStop, 'id' | 'metres' | 'within500m'>;
type Site = Omit<CityFacility, 'stops' | 'source_label' | 'verified'> & { stops: StopDistance[] };

interface Snapshot {
  facilities: Site[];
  stops: StopPoint[];
}

function validPoint(point: Site | StopPoint) {
  if (!point) return false;
  const { id, name, lat, lng } = point;
  return typeof id === 'string' && id.length > 0 && typeof name === 'string' && name.trim().length > 0
    && Number.isFinite(lat) && lat > 35 && lat < 35.5
    && Number.isFinite(lng) && lng > 128.3 && lng < 129;
}

function decode(snapshot: Snapshot): CityFacility[] {
  const invalid = new Error('창원시 시설 자료의 위치 또는 정류장 연결 정보를 확인할 수 없습니다.');
  if (!Array.isArray(snapshot?.facilities) || !Array.isArray(snapshot.stops)) throw invalid;

  const points = new Map<string, StopPoint>();
  for (const stop of snapshot.stops) {
    if (!validPoint(stop) || points.has(stop.id)
      || typeof stop.number !== 'string' || typeof stop.direction !== 'string') throw invalid;
    points.set(stop.id, stop);
  }

  const ids = new Set<string>();
  return snapshot.facilities.map(site => {
    if (!validPoint(site) || ids.has(site.id) || !Object.hasOwn(sourcesByType, site.type)
      || !site.district?.trim() || !site.dong?.trim() || !site.address?.includes(site.district)
      || !Array.isArray(site.stops) || site.stops.length !== 3) throw invalid;

    const source = sourcesByType[site.type];
    if (site.date !== source.date) throw invalid;
    ids.add(site.id);

    const stops: PublicStop[] = [];
    for (const link of site.stops) {
      const stop = points.get(link?.id);
      if (!stop || stops.some(item => item.id === link.id)) throw invalid;
      const { metres, within500m } = link;
      if (!Number.isInteger(metres) || metres < (stops.at(-1)?.metres ?? 0)
        || typeof within500m !== 'boolean') throw invalid;
      stops.push({ ...stop, metres, within500m });
    }
    return { ...site, source_label: source.name, verified: true, stops };
  });
}

export async function loadCityFacilities(signal: AbortSignal): Promise<CityFacility[]> {
  const base = import.meta.env?.BASE_URL ?? '/';
  const response = await fetch(base + 'changwon-facilities.json', { signal });
  if (!response.ok) throw new Error('창원시 공개 시설을 불러오지 못했습니다.');
  return decode(await response.json());
}
