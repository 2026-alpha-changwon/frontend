import { useState } from 'react';
import { ChevronDown, RefreshCw } from 'lucide-react';
import { clientPath, localTime } from './model';
import { useData } from './serverShared';
import { request } from './workspace';
import { useAction } from './useAction';

interface RiskFactor {
  factor_code: string;
  input_status: string;
  weight: number;
  contribution: number | null;
  normalized_value: number | null;
  evidence_text: string;
  missing_reason: string | null;
  source_label: string;
  source_url: string | null;
  reference_at: string | null;
}

interface RiskSnapshot {
  score: number | null;
  grade: string | null;
  stale: boolean;
  calculated_at: string;
  model_version: string;
  factors: RiskFactor[];
}

interface RiskDetail {
  calculation_status: string;
  calculation_error_code: string | null;
  current_model_version: string | null;
  snapshot: RiskSnapshot | null;
}

const gradeNames: Record<string, string> = { HIGH: '높음', MEDIUM: '중간', LOW: '낮음' };

const riskLabels: Record<string, string> = {
  INCOME: '소득 취약',
  AGE_HOUSEHOLD: '연령·가구',
  HEALTH_FALL: '건강·낙상',
  ENVIRONMENT: '동네 환경',
  WEATHER: '계절 특보',
  CONTACT_GAP: '확인 경과',
  PENDING: '계산 대기',
  RUNNING: '계산 중',
  COMPLETE: '계산 완료',
  INCOMPLETE: '자료 부족',
  FAILED: '계산 실패',
  KNOWN: '확인',
  MISSING: '자료 누락',
  UNCONFIRMED: '미확인',
  UNAVAILABLE: '자료 이용 불가'
};

export function factorWidth(value: number | null) {
  if (value == null || !Number.isFinite(value)) return null;
  return Math.min(100, Math.max(0, value)) + '%';
}

function FactorEvidence({ factor }: { factor: RiskFactor }) {
  const width = factorWidth(factor.normalized_value);
  const source = factor.source_url;

  return (
    <details className="risk-factor">
      <summary>
        <span>
          <b>{riskLabels[factor.factor_code] ?? factor.factor_code}</b>
          <small>{riskLabels[factor.input_status] ?? factor.input_status}</small>
        </span>
        <strong>{factor.contribution === null ? '미산정' : factor.contribution + '점'}</strong>
        <ChevronDown size={15} aria-hidden="true" />
      </summary>
      <div className="factor-evidence">
        {width !== null && (
          <div className="bar-track" aria-hidden="true">
            <div className="bar-fill" style={{ width }} />
          </div>
        )}
        <p>{factor.evidence_text} {factor.missing_reason}</p>
        <p>정규화 값 {factor.normalized_value ?? '미산정'} · 가중치 {factor.weight}</p>
        <p>
          {source && /^https?:\/\//i.test(source)
            ? <a href={source} target="_blank" rel="noreferrer">{factor.source_label}</a>
            : factor.source_label} {factor.reference_at && localTime(new Date(factor.reference_at)).slice(0, 10)}
        </p>
      </div>
    </details>
  );
}

function RiskReading({ snapshot }: { snapshot: RiskSnapshot | null }) {
  const grade = snapshot?.grade ?? '';
  const name = gradeNames[grade];

  return (
    <div className="risk-layout">
      <div className="risk-reading">
        <div className="risk-caption">위험점수 {snapshot?.stale && <span>이전 계산 결과</span>}</div>
        {snapshot
          ? (
            <>
              <div className="risk-value">
                {snapshot.score === null
                  ? <strong className="unscored">미산정</strong>
                  : <strong>{snapshot.score}<small>점</small></strong>}
                <span className={'badge ' + (name ? grade.toLowerCase() : 'unknown')}>{name ? '위험도 ' + name : grade || '등급 미산정'}</span>
              </div>
              <div className="risk-stamp">
                <time>{localTime(new Date(snapshot.calculated_at)).replace('T', ' ')} 계산</time>
                <span>적용 모델 {snapshot.model_version}</span>
              </div>
            </>
          )
          : <p>저장된 계산 결과가 없습니다.</p>}
      </div>
      {snapshot && (
        <div>
          <h3 className="factor-heading">항목별 기여도</h3>
          <div className="factor-grid">
            {snapshot.factors.map(factor => <FactorEvidence key={factor.factor_code} factor={factor} />)}
          </div>
        </div>
      )}
    </div>
  );
}

export function RiskPanel({ id, onSaved }: { id: string; onSaved: () => void }) {
  const path = clientPath(id) + '/risk';
  const [revision, refresh] = useState(0);
  const { value: risk, error: loadError } = useData<RiskDetail>(path, revision);
  const { busy, error: saveError, run: calculate } = useAction(async () => {
    await request<RiskDetail>(path + '/recalculate', undefined, undefined, 'POST');
    onSaved();
  }, '재계산 실패');
  const error = saveError || loadError;

  return (
    <section className="profile-card profile-risk">
      <header className="profile-card-head">
        <h2>위험점수와 추천 근거</h2>
        <button className="btn soft" disabled={busy} onClick={calculate}>
          <RefreshCw size={15} aria-hidden="true" />
          {busy ? '계산 중…' : '위험점수 다시 계산'}
        </button>
      </header>
      {error && <p role="alert">{error}</p>}
      {risk && <RiskReading snapshot={risk.snapshot} />}
      {!risk && !loadError && <p role="status">위험점수를 불러오는 중입니다…</p>}
      <footer className="risk-footer">
        {risk && (
          <span>
            {riskLabels[risk.calculation_status] ?? risk.calculation_status} · 현재 모델 {risk.current_model_version ?? '미게시'} {risk.calculation_error_code}
          </span>
        )}
        <button className="btn text" onClick={() => refresh(n => n + 1)}>결과 다시 조회</button>
      </footer>
    </section>
  );
}
