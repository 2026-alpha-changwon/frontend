export type Channel = '방문' | '전화' | '모니터링';
export type Review = '추천' | '확정' | '보류';
export type Result = '확인 완료' | '연락 실패' | '거부';
export type BenefitStatus = '확인 필요' | '안내 완료' | '서류 준비' | '신청 지원' | '신청 완료' | '기관 확인 수급' | '보류';
export type ReferralStatus = '요청' | '진행' | '완료' | '반려';
export type Answer = '위험 없음' | '위험 발견' | '미확인' | '해당 없음';
export interface Account { id: string; name: string; role: '담당자' | '관리자'; area: string; }
import type { Receipt } from './screening.ts';
export interface Benefit { id: string; name: string; type: string; status: BenefitStatus; note: string; verifiedAt?: string; resumeFrom?: BenefitStatus; }
export interface Client { id: string; name: string; age: number; birthDate: string; dong: string; workerId: string; household: string; income: string; health: string[]; lastConfirmed: string | null; nextCheck: string; factors: (number | null)[]; benefits: Benefit[]; x: number; y: number; pensionReceipt?: Receipt; recommendedNextCheck?: string; }
export interface Queue { id: string; clientId: string; week: string; channel: Channel; review: Review; schedule: string; reason: string; execution: string; recommendedReason?: string; basisReviewed?: boolean; }
export interface Contact { id: string; clientId: string; workerId: string; channel: '방문' | '전화'; at: string; result: Result; answers: Record<string, Answer>; crisis: boolean; notes: string; nextCheck: string; noAction: string; benefitAction?: {id:string; action:'안내 완료'|'신청 지원'}; }
export interface Referral { id: string; clientId: string; contactId: string; department: string; reason: string; action: string; due: string; status: ReferralStatus; requestedAt: string; acceptedAt?: string; completedAt?: string; note: string; history: { at: string; status: string; note: string }[]; }
export interface BenefitEvent { clientId: string; benefitId: string; status: BenefitStatus; at: string; }
export interface Store { version: number; account: string | null; clients: Client[]; queue: Queue[]; contacts: Contact[]; referrals: Referral[]; benefitEvents: BenefitEvent[]; snapshots: Record<string, string[]>; alertMode: '발효' | '없음' | '수집 실패'; }
export const NOW = '2026-10-24T09:00';
export const TODAY = '2026-10-24';
export const WEEK = '2026-10-19';
export const WEEKS = ['2026-10-19', '2026-10-12', '2026-10-05'];
export const KEY = 'changwon-react-demo-v1';
export const weights = [.25,.2,.2,.15,.1,.1];
export const factorNames = ['소득취약', '연령·독거', '건강·낙상', '동네환경', '계절특보', '확인경과'];
export const checks = ['낙상 위험', '냉방 지원 필요', '난방 지원 필요', '조명 불편', '보행 불편', '식사 어려움', '연락망 부족'];
export const statuses: BenefitStatus[] = ['확인 필요','안내 완료','서류 준비','신청 지원','신청 완료','기관 확인 수급','보류'];
export const accounts: Account[] = [{id:'w1',name:'윤서연',role:'담당자',area:'성산구 방문돌봄 1팀'},{id:'w2',name:'박지호',role:'담당자',area:'성산구 방문돌봄 2팀'},{id:'m1',name:'이수민',role:'관리자',area:'성산구 통합돌봄팀'}];
export const departments = ['가상 보건소 방문건강팀','가상 복지관 돌봄지원팀','가상 행정복지센터 복지팀','가상 주거환경 지원팀','가상 교통·도로 지원팀'];
export const dongs = ['반송동','중앙동','사파동'];
export const resources = [
 {id:'r1',name:'가상 반송 어울림쉼터',dong:'반송동',type:'쉼터',address:'반송동 가상 생활권 A',hours:'09:00–18:00 (시연 정보)',x:22,y:28},
 {id:'r2',name:'가상 중앙 온기복지관',dong:'중앙동',type:'복지시설',address:'중앙동 가상 생활권 B',hours:'09:00–18:00 (시연 정보)',x:51,y:58},
 {id:'r3',name:'가상 사파 햇살경로당',dong:'사파동',type:'경로당',address:'사파동 가상 생활권 C',hours:'10:00–17:00 (시연 정보)',x:76,y:33},
 {id:'r4',name:'가상 사파 건강지원센터',dong:'사파동',type:'보건시설',address:'사파동 가상 생활권 C',hours:'09:00–18:00 (시연 정보)',x:78,y:33},
 {id:'r5',name:'가상 반송 이웃돌봄센터',dong:'반송동',type:'복지시설',address:'반송동 가상 생활권 D',hours:'운영 정보 미확인',x:32,y:68},
];
export const escDate = (s: string | null) => s ? s.slice(0,10).replaceAll('-','.') : '확인 이력 없음';
export const score = (c: Client) => c.factors.some(f=>f===null) ? null : Math.round(c.factors.reduce<number>((sum,f,i)=>sum+(f ?? 0)*weights[i]*100,0)*10)/10;
export const level = (c: Client) => {const n=score(c);return n===null?'자료 미확인':n>=70?'높음':n>=45?'보통':'낮음';};
export const sortClients = (list: Client[]) => [...list].sort((a,b)=>(score(b)??-1)-(score(a)??-1)||a.id.localeCompare(b.id));
export const inWeek = (at: string, week: string) => at.slice(0,10)>=week && at.slice(0,10)<new Date(Date.parse(week+'T00:00:00+09:00')+7*86400000).toLocaleDateString('sv-SE',{timeZone:'Asia/Seoul'});
export const weekEnd = (week: string) => new Date(Date.parse(week+'T00:00:00+09:00')+6*86400000).toLocaleDateString('sv-SE',{timeZone:'Asia/Seoul'});
export const scoped = (s: Store, a: Account) => a.role==='관리자' ? s.clients : s.clients.filter(c=>c.workerId===a.id);
export function enrichDemoCases(state: Store): Store {
 for (const c of state.clients) {
  if (c.pensionReceipt !== undefined) continue;
  const existing=c.benefits.find(b=>b.id==='pension');
  c.pensionReceipt=existing?.status==='기관 확인 수급'?'수급 중':c.id==='CW-003'?'미확인':'미수급';
  if(c.id==='CW-002' && c.pensionReceipt!=='수급 중') { c.birthDate='1961-11-15'; c.age=64; c.household='독거'; c.income='소득등급 미확인'; c.factors[1]=.7; }
  if(c.id==='CW-003') { c.birthDate=''; c.income='소득등급 미확인'; c.factors[1]=null; }
 }
 return state;
}
export function seed(): Store {
 const names=['김정순','이영수','박옥자','최명희','정영자','강성호','조순자','윤복희','장기수','임정희','한영숙','오춘자','서정호','신영희','권미자','황명수','안순덕','송영자','전기철','홍숙자','유순희','고영수','문명자','양정희','손기호','배영순','백정자','허동수','남순자','심영희'];
 const clients: Client[]=names.map((name,i)=>({id:'CW-'+String(i+1).padStart(3,'0'),name,age:65+(i*7)%29,birthDate:`${1961-(i*7)%29}-03-15`,dong:dongs[i%3],workerId:i<20?'w1':'w2',household:i%4===0?'고령 부부':'독거',income:i%3===0?'소득취약 확인 필요':'가상 소득등급 '+(i%4+1),health:i%3===0?['낙상 이력','보행 불편']:i%2===0?['만성질환 상담 필요']:['건강 상태 확인 필요'],lastConfirmed:i===11?null:`2026-10-${String(i<5?2+i:10+i%10).padStart(2,'0')}T10:00`,nextCheck:'2026-10-'+String(24+i%5).padStart(2,'0'),factors:[Math.max(.1,1-i*.028),i%4===0?.6:.95,i===11?null:Math.max(.15,.95-i*.025),.4+(i%4)*.12,.5,Math.max(.1,.95-i*.027)],benefits:[{id:'pension',name:'기초연금 확인',type:'급여 안내',status:i%7===0?'기관 확인 수급':'확인 필요',note:i%7===0?'가상 기관 확인 기록':'소득·재산 등 기관 확인 필요',verifiedAt:i%7===0?'2026-10-01':undefined},{id:'care',name:'노인맞춤돌봄 확인',type:'돌봄 상담',status:i%5===0?'안내 완료':'확인 필요',note:'돌봄 필요도·중복 서비스 확인 필요'},{id:'fall',name:'낙상 예방 상담',type:'건강 상담',status:'확인 필요',note:'보건 담당자의 상담 필요 여부 확인'}],x:12+(i*17)%76,y:20+(i*13)%58}));
 const contacts: Contact[]=clients.slice(5,13).map((c,i)=>({id:'CT-SEED-'+i,clientId:c.id,workerId:c.workerId,channel:i%2?'전화':'방문',at:`2026-10-${20+i%4}T10:00`,result:i===3?'연락 실패':'확인 완료',answers:Object.fromEntries(checks.map(k=>[k,'미확인'])),crisis:i===2,notes:'가상 시연 기록: 안부 확인 및 생활 불편 상담.',nextCheck:'2026-10-28',noAction:i===3?'연락 불가':''}));
 contacts.forEach(c=>{if(c.result==='확인 완료')clients.find(x=>x.id===c.clientId)!.lastConfirmed=c.at;});
 const queue: Queue[]=clients.map((c,i)=>({id:'Q-'+c.id,clientId:c.id,week:WEEK,channel:i%3===2?'모니터링':i%3===1?'전화':'방문',review:i%5===0?'확정':'추천',schedule:i%5===0?TODAY+'T10:00':'',reason:i%5===0?'주간 계획 확정':'',execution:contacts.find(x=>x.clientId===c.id)?.result==='확인 완료'?'확인 완료':'미진행'}));
 const snapshots: Record<string,string[]>={};
 for(const w of WEEKS) for(const account of accounts){const list=sortClients(account.role==='관리자'?clients:clients.filter(c=>c.workerId===account.id)).filter(c=>score(c)!==null);snapshots[`${account.id}:${w}`]=list.slice(0,Math.ceil(list.length*.2)).map(c=>c.id);}
 const referrals: Referral[]=[{id:'RF-001',clientId:'CW-008',contactId:'CT-SEED-2',department:departments[0],reason:'가상 사례: 낙상 위험 상담 필요',action:'방문 건강 상담',due:'2026-10-27',status:'진행',requestedAt:'2026-10-22T11:00',acceptedAt:'2026-10-23T10:00',note:'가상 담당 부서 접수',history:[{at:'2026-10-22T11:00',status:'요청',note:'낙상 위험 상담 필요'},{at:'2026-10-23T10:00',status:'진행',note:'가상 담당 부서 접수'}]}];
 return enrichDemoCases({version:1,account:'w1',clients,queue,contacts,referrals,benefitEvents:[{clientId:'CW-006',benefitId:'care',status:'안내 완료',at:'2026-10-21T10:00'}],snapshots,alertMode:'발효'});
}
export function load(): Store {try{const raw=localStorage.getItem(KEY);if(raw){const value=JSON.parse(raw) as Store;if(value.version===1&&Array.isArray(value.clients)&&Array.isArray(value.queue))return value;}}catch{}return seed();}
