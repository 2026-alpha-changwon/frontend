import { householdLabel, stamp, type Client } from './model';

export interface RiskFactor {
  factor_code: string;
  input_status: string;
  raw_input?: {
    values?: Record<string, unknown>;
    statuses?: Record<string, string>;
  };
  weight: number;
  contribution: number | null;
  normalized_value: number | null;
  evidence_text: string;
  missing_reason: string | null;
  source_label: string;
  source_url: string | null;
  reference_at: string | null;
}

const inputLabels: Record<string, string> = {
  income_band: '소득 구간',
  birth_date: '생년월일',
  household_type: '가구 유형',
  fall_history: '낙상 이력',
  mobility: '이동 상태',
  health_flags: '건강 정보',
  nearest_distance_m: '사고다발지역 거리',
  weather_alerts: '기상특보',
  cooling_vulnerable: '냉방 여건',
  heating_vulnerable: '난방 여건',
  last_success_at: '최근 성공 확인일'
};

function cleanEvidence(text: string) {
  return text
    .replace(/확인된\s*입력으로\s*\d+(?:\.\d+)?\s*점을\s*계산했습니다[.。]?/g, '')
    .replace(/\b([a-z_]+):\s*/g, (match, key) => inputLabels[key] ? inputLabels[key] + ' · ' : match)
    .replace(/\s+/g, ' ').trim();
}

function ageAt(birth: unknown, at: string) {
  const day = stamp(at, '').slice(0, 10);
  if (typeof birth !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(birth) || birth > day) return;
  const date = new Date(birth);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== birth) return;
  const years = Number(day.slice(0, 4)) - date.getUTCFullYear();
  const beforeBirthday = day.slice(5) < birth.slice(5);
  return '만 ' + (beforeBirthday ? years - 1 : years) + '세';
}

function contactGap(last: unknown, at: string) {
  if (last === null) return '성공한 안부 확인 이력 없음';
  if (typeof last !== 'string') return;
  const days = Math.floor((Date.parse(at) - Date.parse(last)) / 86_400_000);
  if (!Number.isFinite(days) || days < 0) return;
  return days === 0 ? '마지막 안부 확인 후 24시간 미만' : '마지막 안부 확인 후 ' + days + '일 경과';
}

function alertReasons(alerts: unknown) {
  if (!Array.isArray(alerts)) return [];
  if (!alerts.length) return ['발효 중인 폭염·한파 특보 없음'];
  return alerts.map(alert => {
    const kind = alert?.kind === 'HEAT' ? '폭염' : alert?.kind === 'COLD' ? '한파' : '';
    const level = alert?.severity === 'ADVISORY' ? '주의보' : alert?.severity === 'WARNING' ? '경보' : '';
    return kind && level ? kind + level : '';
  });
}

// 계산 시점의 입력만 사용한다. 현재 프로필은 표시 권한을 확인할 때만 참조한다.
function inputReasons(factor: RiskFactor, asOf: string, fields: Client['field_info']) {
  const { values, statuses } = factor.raw_input ?? {};
  if (!values) return [];

  function read(key: string) {
    if (statuses ? statuses[key] !== 'KNOWN' : factor.input_status !== 'KNOWN') return;
    const field = key === 'birth_date' ? 'age' : key === 'nearest_distance_m' ? 'location' : key;
    const info = fields?.['profile.' + field] ?? fields?.[field];
    if (info && info.status !== 'AVAILABLE') return;
    if (fields?.profile && fields.profile.status !== 'AVAILABLE'
      && !['age', 'location', 'weather_alerts', 'last_success_at'].includes(field)) return;
    return values?.[key];
  }

  switch (factor.factor_code) {
    case 'INCOME': {
      const band = read('income_band');
      return [band === 'LOW_INCOME' ? '저소득 구간' : band === 'GENERAL' ? '일반 소득 구간' : ''];
    }
    case 'AGE_HOUSEHOLD': {
      const type = read('household_type');
      const household = typeof type === 'string' ? householdLabel(type) : '';
      return [ageAt(read('birth_date'), asOf), household !== type ? household : ''];
    }
    case 'HEALTH_FALL': {
      const fall = read('fall_history');
      const mobility = read('mobility');
      const flags = read('health_flags');
      return [
        typeof fall === 'boolean' && (fall ? '낙상 이력 있음' : '낙상 이력 없음'),
        mobility === 'INDEPENDENT' && '독립 보행',
        mobility === 'WALKING_AID' && '보행기구 사용',
        mobility === 'NEEDS_ASSISTANCE' && '이동 도움 필요',
        Array.isArray(flags) && (flags.length ? '건강 관련 기록 ' + flags.length + '건' : '등록된 건강 항목 없음')
      ];
    }
    case 'ENVIRONMENT': {
      const value = read('nearest_distance_m');
      if (value === null) return ['조사 범위 내 보행노인 사고다발지점 없음'];
      if (typeof value !== 'number' && !(typeof value === 'string' && value.trim())) return [];
      const meters = Number(value);
      if (!Number.isFinite(meters) || meters < 0) return [];
      return ['보행노인 사고다발지점까지 직선거리 ' + meters.toLocaleString('ko-KR', { maximumFractionDigits: 1 }) + 'm'];
    }
    case 'WEATHER': {
      const cooling = read('cooling_vulnerable');
      const heating = read('heating_vulnerable');
      return [
        ...alertReasons(read('weather_alerts')),
        typeof cooling === 'boolean' && (cooling ? '냉방 취약' : '냉방 취약 해당 없음'),
        typeof heating === 'boolean' && (heating ? '난방 취약' : '난방 취약 해당 없음')
      ];
    }
    case 'CONTACT_GAP':
      return [contactGap(read('last_success_at'), asOf)];
    default:
      return [];
  }
}

export function factorEvidence(factor: RiskFactor, asOf: string, fields?: Client['field_info']) {
  // 서버가 누락 사유를 근거 문장 끝에도 덧붙이는 경우가 있다.
  const missing = cleanEvidence(factor.missing_reason ?? '');
  const evidence = cleanEvidence(factor.evidence_text ?? '').replace(missing, '').trim();
  const inputs = [...new Set(inputReasons(factor, asOf, fields).filter(Boolean))].join(' · ');
  const reason = missing || inputs || evidence;
  const detail = [inputs, evidence].filter(text => text && text !== reason);
  return { reason, detail: [...new Set(detail)].join(' · ') };
}
