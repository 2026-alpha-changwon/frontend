import type { Benefit, BenefitStatus, Client } from './model.ts';

export const benefitGuides = {
  pension: { name:'기초연금', type:'급여 안내', source:'국민연금공단·춘천시 공식 신청 안내', url:'https://www.chuncheon.go.kr/new-welfare/life/senior/support/basic-pension/', documents:'신분증, 본인 계좌 사본, 신청서·금융정보 제공동의서. 임대차계약서 등은 해당 시 확인.', proxy:'방문 대리신청 가능. 위임장과 본인·대리인 신분증 등 신청처 확인.', office:'행정복지센터 또는 국민연금공단' },
  care: { name:'노인맞춤돌봄', type:'돌봄 상담', source:'보건복지부 노인맞춤돌봄서비스', url:'https://www.mohw.go.kr/menu.es?mid=a10712010400', documents:'서비스 신청서와 신분 확인 자료. 대리인 구비서류는 접수처 확인.', proxy:'대리 접수 가능 범위와 위임 서류는 주소지 행정복지센터 확인.', office:'주소지 행정복지센터' },
  ltc: { name:'장기요양 인정 상담', type:'건강 상담', source:'국민건강보험공단 장기요양인정 절차', url:'https://www.nhis.or.kr/static/html/wbda/c/wbdac02.html', documents:'장기요양인정신청서, 의사소견서(제출 시점·예외는 공단 확인), 신분 확인 자료.', proxy:'가족·친족·이해관계인 등의 대리신청 가능. 대리인 유형별 증빙 확인.', office:'국민건강보험공단 장기요양 운영센터' },
  transit: { name:'창원 어르신 교통복지', type:'교통 안내', source:'창원시 2025 달라지는 시책', url:'https://www.changwon.go.kr/cwportal/_res/cwportal/data/pdf/2025_new_policy_202501.pdf', documents:'신분·거주 확인 자료와 카드 발급 구비서류를 주소지 행정복지센터에서 확인.', proxy:'대리 발급 가능 여부는 주소지 행정복지센터 확인.', office:'주소지 행정복지센터' },
} as const;
type BenefitId = keyof typeof benefitGuides;
export type Receipt = '수급 중' | '미수급' | '미확인';
export const screeningVersion = 'v2 · 제도별 공식 안내 참조';

export function ageOn(birth: string, date: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(birth)) return null;
  const parsed = new Date(birth+'T00:00:00Z');
  if (!Number.isFinite(parsed.valueOf()) || parsed.toISOString().slice(0,10)!==birth || birth>date) return null;
  return Number(date.slice(0,4))-Number(birth.slice(0,4))-Number(date.slice(5,10)<birth.slice(5,10));
}

const progress: BenefitStatus[]=['확인 필요','안내 완료','서류 준비','신청 지원','신청 완료','기관 확인 수급'];
export function benefitTransitions(status: BenefitStatus, resumeFrom?: BenefitStatus): BenefitStatus[] {
  if(status==='기관 확인 수급') return [status];
  if(status==='보류') return [status,...progress.slice(Math.max(0,progress.indexOf(resumeFrom??'확인 필요')))];
  return [...progress.slice(progress.indexOf(status)), '보류'];
}

export function screenBenefits(client: Client, date: string) {
  const age=ageOn(client.birthDate,date);
  const old=(id:BenefitId)=>client.benefits.find(b=>b.id===id);
  const pension=old('pension');
  const receipt=client.pensionReceipt ?? (pension?.status==='기관 확인 수급'?'수급 중':'미확인');
  const month=age===null?null:new Date(Date.UTC(Number(client.birthDate.slice(0,4))+65,Number(client.birthDate.slice(5,7))-2,1)).toISOString().slice(0,10);
  const soon=month!==null&&month<=date;
  const living=client.household==='독거';
  const incomeUnknown=!client.income||client.income.includes('확인 필요');
  const result:(Benefit & { flag:string; reason:string; timing:string; pending:string; guide:typeof benefitGuides[BenefitId] })[]=[];
  const add=(id:BenefitId,flag:string,reason:string,timing:string,pending:string)=>{
    const guide=benefitGuides[id], previous=old(id);
    result.push({id,name:guide.name,type:guide.type,status:previous?.status??(id==='pension'&&receipt==='수급 중'?'기관 확인 수급':'확인 필요'),note:previous?.note??'',verifiedAt:previous?.verifiedAt,resumeFrom:previous?.resumeFrom,guide,flag,reason,timing,pending});
  };
  const pensionPending=(incomeUnknown?'소득등급 미확인. ':'가상 소득등급은 선정 기준이 아님. ')+(receipt==='미확인'?'현재 수급 여부 미확인. ':'')+'기관에서 소득인정액·국적·거주 등 확인.';
  if(receipt==='수급 중') add('pension','수급 중','가상 기관 확인 수급 이력이 있습니다.','신규 신청 후보 아님. 필요 시 수급 정보 확인.','');
  else if(age===null) add('pension','자료 확인','생년월일을 확인해야 합니다.','생년월일 확인 후 계산',pensionPending);
  else if(soon) add('pension',age<65?'사전 신청 확인':receipt==='미확인'?'수급 여부 확인':'미신청 확인',`만 ${age}세 · ${client.dong} · ${client.household} · ${receipt}`,`${month}부터 접수 가능 연령 구간`,pensionPending);
  else add('pension','신청 시점 전',`만 ${age}세 · 65세 도달 전입니다.`,`${month}부터 사전 접수 가능 연령 구간`,pensionPending);
  if(living || receipt==='수급 중' || incomeUnknown || old('care')?.status!=='확인 필요'&&old('care'))
    add('care','돌봄 필요 확인',`${client.household} · ${client.income||'소득 자료 없음'}`,age===null||age<65?'생년월일 또는 65세 도달 후 상담':'돌봄 필요가 확인되면 상담','수급·차상위 여부, 일상생활 어려움, 유사 서비스 이용 여부 확인.');
  if(client.health.some(h=>/낙상|보행|만성/.test(h))||old('ltc'))
    add('ltc','상담 후보',client.health.join(' · ')||'기존 상담 이력','일상생활 지원 필요 시 상담','공단 인정조사와 등급판정 필요. 연령 미달인 경우 노인성 질병 등 별도 요건 확인.');
  add('transit',age!==null&&age>=75?'교통카드 확인':'연령 요건 확인',`${client.dong} · ${age===null?'나이 미확인':`만 ${age}세`}`,'2025년 창원시 안내 기준 만 75세 이상부터 확인','창원 주민등록·실거주, 카드 발급 여부 및 시행 중인 조건을 기관에서 확인.');
  return result.map(b=>({...b,actionable:!['수급 중','신청 시점 전','연령 요건 확인'].includes(b.flag)&&b.status==='확인 필요'}));
}
