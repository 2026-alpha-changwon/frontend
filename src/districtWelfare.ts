import snapshot from './district-welfare.json' with { type: 'json' };

const sources = {
  single: {
    name: 'KOSIS · 성, 연령 및 거처의 종류별 1인가구',
    url: 'https://kosis.kr/statHtml/statHtml.do?orgId=101&tblId=DT_1PL1509&conn_path=I2'
  },
  households: {
    name: 'KOSIS · 고령자(65세 이상) 가구(일반가구)',
    url: 'https://kosis.kr/statHtml/statHtml.do?orgId=101&tblId=DT_1JC1723&conn_path=I2'
  },
  facilities: {
    name: 'KOSIS · 창원시 노인여가복지시설 검색',
    url: 'https://kosis.kr/search/search.do?query=' + encodeURIComponent('창원시 노인여가복지시설')
  }
};

const number = new Intl.NumberFormat('ko-KR');

export function districtIndicators(district: string) {
  const { householdYear, facilityYear, rows } = snapshot;
  const area = district || '창원시';
  if (!Object.hasOwn(rows, area)) return [];
  const { single65, single75, allOlder, households, centers, halls, classes } = rows[area as keyof typeof rows];

  return [
    {
      name: '65세 이상 1인 가구',
      value: number.format(single65) + '가구',
      note: `${householdYear}년 인구총조사에서 65세 이상인 사람이 혼자 사는 가구를 합산했습니다. 이 중 75세 이상은 ${number.format(single75)}가구입니다.`,
      source: sources.single
    },
    {
      name: '가구원 모두 65세 이상',
      value: number.format(allOlder) + '가구',
      note: `${householdYear}년 일반가구 ${number.format(households)}가구 중 ${(allOlder / households * 100).toFixed(1)}%입니다. 65세 이상 1인 가구도 포함합니다.`,
      source: sources.households
    },
    {
      name: '노인여가복지시설',
      value: number.format(centers + halls + classes) + '곳',
      note: `${facilityYear}년 노인복지관 ${centers}곳, 경로당 ${number.format(halls)}곳, 노인교실 ${classes}곳입니다. 지도와는 집계 시점과 시설 범위가 다릅니다.`,
      source: sources.facilities
    }
  ];
}
