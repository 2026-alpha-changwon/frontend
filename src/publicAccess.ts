import snapshot from './public-access.json' with { type: 'json' };

export const publicSources = {
  seniors: {
    url: 'https://mods.go.kr/boardDownload.es?bid=5174&list_no=429716&seq=1',
    name: '동남지방데이터청 · 2023년 창원시 고령자통계'
  },
  census: {
    url: 'https://kosis.kr/statHtml/statHtml.do?orgId=101&tblId=DT_1YL12701&conn_path=I2',
    name: 'KOSIS · 독거노인가구비율'
  },
  crosswalks: {
    url: 'https://www.data.go.kr/data/15106905/fileData.do',
    name: '창원시 횡단보도 현황',
    date: '2021-12-31'
  },
  stops: {
    url: 'https://www.data.go.kr/data/15037805/fileData.do',
    name: '창원시 시내버스 정류장 현황',
    date: '2025-12-31'
  },
  schools: {
    url: 'https://www.data.go.kr/data/15143568/fileData.do',
    name: '창원시 노인교실'
  },
  meals: {
    url: 'https://www.data.go.kr/data/15013107/standard.do',
    name: '전국무료급식소표준데이터'
  },
  bis: {
    url: 'https://bus.changwon.go.kr/main.do',
    name: '창원버스정보시스템'
  },
  ems: {
    url: 'https://www.changwon.go.kr/cwportal/119/14649/14650.web?amode=view&cpage=30&gcode=1448&idx=860435',
    name: '창원소방본부 · 일일종합상황보고'
  },
  lights: {
    url: 'https://www.data.go.kr/data/15017320/standard.do',
    name: '전국보안등정보표준데이터'
  },
  tago: {
    url: 'https://www.data.go.kr/data/15098534/openapi.do',
    name: '국토교통부 TAGO · 버스정류소정보'
  }
};

export const seniorDistrict = {
  households: { one: 4881, older: 15559, year: 2022 },
  assistance: { recipients: 1548, publishedPercent: 5.9, year: 2022 },
  basicPension: { publishedPercent: 57.1, year: 2022 },
  fatalAccidents: { per100k: 43.9, year: 2021 }
};

export type PublicFacility = (typeof snapshot.sites)[number];

export type PublicStop = PublicFacility['stops'][number];

type CrossingCounts = { rows: number; present: number; curbKnown: number; lowered: number };

const byDong: Record<string, CrossingCounts> = snapshot.crossings;

const districtCrossings = Object.values(byDong).reduce<CrossingCounts>((a, b) => ({
  rows: a.rows + b.rows,
  present: a.present + b.present,
  curbKnown: a.curbKnown + b.curbKnown,
  lowered: a.lowered + b.lowered
}), { rows: 0, present: 0, curbKnown: 0, lowered: 0 });

export const crossingCounts = (dong: string) => dong ? byDong[dong] ?? null : districtCrossings;

export const publicFacilities = (dong: string) => snapshot.sites.filter(site => !dong || site.dong === dong);

export function facilityCoverage(dong: string) {
  const sites = publicFacilities(dong);

  return sites.length
    ? {
      total: sites.length,
      near: sites.filter(site => site.stops[0]?.within500m).length
    }
    : null;
}

export interface PublicPlace {
  id: string;
  name: string;
  address: string;
  verified?: boolean;
  lat?: number;
  lng?: number;
  stops?: PublicStop[];
}

export type MappedPlace = PublicPlace & { lat: number; lng: number; verified: true };

export function isMappedPlace(place: PublicPlace): place is MappedPlace {
  return place.verified === true && validPoint(place);
}

function validPoint(point: { lat?: number; lng?: number }) {
  const { lat, lng } = point;
  return typeof lat === 'number' && lat >= 33 && lat <= 39 &&
    typeof lng === 'number' && lng >= 124 && lng <= 132;
}

export function naverPlaceLink(place: PublicPlace) {
  if (!isMappedPlace(place)) return null;
  const query = place.address?.trim() || '창원시 ' + place.name;
  return 'https://map.naver.com/p/search/' + encodeURIComponent(query);
}

// 네이버 지도 웹의 경로 링크는 경위도를 Web Mercator 미터 좌표로 받는다.
function walkEndpoint(point: { name: string; lat: number; lng: number }) {
  const radius = 6378137;
  const radians = Math.PI / 180;
  const x = radius * point.lng * radians;
  const y = radius * Math.log(Math.tan(Math.PI / 4 + point.lat * radians / 2));
  const name = encodeURIComponent(point.name.replace(/[\/,]/g, ' '));
  return [x.toFixed(3), y.toFixed(3), name, '', ''].join(',');
}

export function publicWalkLink(site: PublicPlace, stopId: string) {
  if (!isMappedPlace(site)) return null;
  const stop = site.stops?.find(row => row.id === stopId);
  if (!stop || !validPoint(stop)) return null;
  return 'https://map.naver.com/p/directions/' + walkEndpoint(stop) + '/' + walkEndpoint(site) + '/-/walk';
}
