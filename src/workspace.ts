import { accounts, enrichDemoCases, inWeek, KEY, NOW, scoped, seed, TODAY, WEEK } from './model.ts';
import { benefitTransitions, screenBenefits } from './screening.ts';
import { nextReview, recommendation } from './careRules.ts';
import type { BenefitStatus, Contact, Queue, Referral, ReferralStatus, Store } from './model.ts';

export type ContactInput = Omit<Contact, 'id' | 'clientId' | 'workerId'>;
type PlanInput = Pick<Queue, 'channel' | 'review' | 'schedule' | 'reason' | 'basisReviewed'>;
type ReferralInput = Pick<Referral, 'contactId' | 'department' | 'reason' | 'action' | 'due'>;
export type Command =
  | { kind: 'account'; id: string | null }
  | { kind: 'alert'; mode: Store['alertMode'] }
  | { kind: 'reset' }
  | { kind: 'plan'; clientId: string; values: PlanInput }
  | { kind: 'contact'; clientId: string; id: string; values: ContactInput }
  | { kind: 'benefit'; clientId: string; benefitId: string; status: BenefitStatus; note?: string }
  | { kind: 'referral'; clientId: string; values: ReferralInput }
  | { kind: 'process'; id: string; status: ReferralStatus; note: string };

export interface WorkspaceGateway {
  read(): Promise<Store>;
  execute(command: Command): Promise<Store>;
}

function applyRecommendations(state: Store) {
  for(const q of state.queue) {
    const c=state.clients.find(c=>c.id===q.clientId);
    if(!c||q.week!==WEEK)continue;
    const rec=recommendation(c,TODAY);
    q.recommendedReason=rec.reason;
    if(q.review==='추천'&&q.execution!=='확인 완료')q.channel=rec.channel;
  }
  return state;
}

export function applyCommand(current: Store, command: Command): Store {
  if (command.kind === 'reset') return applyRecommendations(seed());
  const state = structuredClone(current);
  if (command.kind === 'account') {
    if (command.id !== null && !accounts.some(a => a.id === command.id)) throw new Error('계정을 찾을 수 없습니다.');
    state.account = command.id;
    return state;
  }
  const account = accounts.find(a => a.id === state.account);
  if (!account) throw new Error('로그인 후 다시 시도해 주세요.');
  if (command.kind === 'alert') {
    state.alertMode = command.mode;
    if(command.mode!=='수집 실패') for(const c of state.clients) c.factors[4]=command.mode==='없음'?0:c.household==='독거'?.8:.5;
    return applyRecommendations(state);
  }
  if (command.kind === 'process') {
    const referral = state.referrals.find(r => r.id === command.id);
    const allowed = referral?.status === '요청' ? ['진행', '반려'] : referral?.status === '진행' ? ['완료', '반려'] : [];
    if (account.role !== '관리자' || !referral || !allowed.includes(command.status)) throw new Error('이 요청의 상태를 변경할 수 없습니다.');
    referral.status = command.status;
    referral.note = command.note;
    if (command.status === '진행') referral.acceptedAt = NOW;
    if (command.status === '완료') referral.completedAt = NOW;
    referral.history.push({ at: NOW, status: command.status, note: command.note });
    return state;
  }
  const client = scoped(state, account).find(c => c.id === command.clientId);
  if (account.role !== '담당자' || !client) throw new Error('배정된 대상자만 수정할 수 있습니다.');
  const queue = state.queue.find(q => q.clientId === client.id && q.week === WEEK);
  switch (command.kind) {
    case 'plan':
      if (!queue || queue.execution === '확인 완료') throw new Error('완료된 계획은 변경할 수 없습니다.');
      Object.assign(queue, command.values);
      break;
    case 'contact': {
      if (state.contacts.some(c => c.id === command.id)) break;
      const v = command.values;
      const success = v.result === '확인 완료';
      const answers = success ? v.answers : Object.fromEntries(Object.keys(v.answers).map(key => [key, '미확인' as const]));
      state.contacts.unshift({ ...v, answers, benefitAction:success?v.benefitAction:undefined, crisis: success && v.crisis, id: command.id, clientId: client.id, workerId: account.id });
      if (queue && inWeek(v.at, WEEK) && (success || queue.execution !== '확인 완료')) queue.execution = success ? '확인 완료' : '연락 실패';
      if (success) {
        if (v.answers['낙상 위험'] === '위험 발견') client.factors[2] = Math.max(client.factors[2] ?? 0, .9);
        if (!client.lastConfirmed || v.at >= client.lastConfirmed) {
          client.lastConfirmed = v.at;
          client.nextCheck = v.nextCheck;
          client.factors[5] = Math.min(1, Math.max(0, (Date.parse(NOW) - Date.parse(v.at)) / 86400000) / 30);
          client.recommendedNextCheck = nextReview(v.at,client,v.crisis);
        }
        if(v.benefitAction) {
          const candidate=screenBenefits(client,TODAY).find(b=>b.id===v.benefitAction?.id);
          if(candidate&&benefitTransitions(candidate.status,candidate.resumeFrom).includes(v.benefitAction.action)&&candidate.status!==v.benefitAction.action) {
            return applyCommand(state,{kind:'benefit',clientId:client.id,benefitId:candidate.id,status:v.benefitAction.action});
          }
        }
      }
      break;
    }
    case 'benefit': {
      const candidate = screenBenefits(client,TODAY).find(b=>b.id===command.benefitId);
      if(!candidate) throw new Error('현재 스크리닝 결과에서 확인할 수 없는 제도입니다.');
      let benefit = client.benefits.find(b => b.id === command.benefitId);
      if(!benefit) {
        benefit={id:candidate.id,name:candidate.name,type:candidate.type,status:candidate.status,note:''};
        client.benefits.push(benefit);
      }
      if (!benefit) throw new Error('혜택을 찾을 수 없습니다.');
      if (benefit.status === command.status) break;
      if(!benefitTransitions(benefit.status,benefit.resumeFrom).includes(command.status)) throw new Error('이미 확인한 단계를 이전 단계로 되돌릴 수 없습니다.');
      if((command.status==='보류'||command.status==='기관 확인 수급')&&!command.note?.trim()) throw new Error('사유 또는 기관 확인 근거가 필요합니다.');
      if(command.status==='보류') benefit.resumeFrom=benefit.status;
      benefit.status = command.status;
      if (command.note) benefit.note = command.note;
      benefit.verifiedAt = command.status === '기관 확인 수급' ? NOW.slice(0, 10) : undefined;
      if(command.benefitId==='pension'&&command.status==='기관 확인 수급') client.pensionReceipt='수급 중';
      state.benefitEvents.push({ clientId: client.id, benefitId: benefit.id, status: benefit.status, at: NOW });
      break;
    }
    case 'referral':
      if (!state.contacts.some(c => c.id === command.values.contactId && c.clientId === client.id)) throw new Error('대상자의 현장 기록을 선택해 주세요.');
      state.referrals.unshift({ ...command.values, id: 'RF-' + crypto.randomUUID(), clientId: client.id, status: '요청', requestedAt: NOW, note: '', history: [{ at: NOW, status: '요청', note: command.values.reason }] });
      break;
  }
  return applyRecommendations(state);
}

export function createMockGateway(storage: Pick<Storage, 'getItem' | 'setItem'>, delay = 180) {
  let failNext = false;
  let tail: Promise<unknown> = Promise.resolve();
  function readState(): Store {
    const raw = storage.getItem(KEY);
    if (!raw) return applyRecommendations(seed());
    try {
      const state = JSON.parse(raw) as Store;
      if (state.version === 1 && Array.isArray(state.clients) && Array.isArray(state.contacts) && Array.isArray(state.queue) && Array.isArray(state.referrals) && Array.isArray(state.benefitEvents) && state.snapshots) return applyRecommendations(enrichDemoCases(state));
    } catch { /* Invalid drafts from previous demo versions use the seed. */ }
    return applyRecommendations(seed());
  }
  return {
    async read() { await tail; return readState(); },
    failNextRecord() { failNext = true; },
    execute(command: Command) {
      const write = tail.then(async () => {
        if (delay) await new Promise(resolve => setTimeout(resolve, delay));
        if (command.kind === 'contact' && failNext) {
          failNext = false;
          throw new Error('가상 저장 실패입니다. 입력을 그대로 두었으니 다시 저장해 주세요.');
        }
        const state = applyCommand(readState(), command);
        storage.setItem(KEY, JSON.stringify(state));
        return state;
      });
      tail = write.catch(() => undefined);
      return write;
    },
  } satisfies WorkspaceGateway & { failNextRecord(): void };
}

export const workspace = createMockGateway({
  getItem: key => localStorage.getItem(key),
  setItem: (key, value) => localStorage.setItem(key, value),
});

export function weeklyContacts(contacts: Contact[], ids: Set<string>, week: string) {
  const records = contacts.filter(c => ids.has(c.clientId) && inWeek(c.at, week));
  const successful = records.filter(c => c.result === '확인 완료');
  return {
    records, confirmed: new Set(successful.map(c => c.clientId)),
    visits: successful.filter(c => c.channel === '방문').length,
    calls: successful.filter(c => c.channel === '전화').length,
    crises: successful.filter(c => c.crisis).length,
    failures: records.length - successful.length,
  };
}
