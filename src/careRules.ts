import { factorNames, score, weights } from './model.ts';
import type { Channel, Client, Contact } from './model.ts';
import { screenBenefits } from './screening.ts';

export function recommendation(client: Client, date: string): {channel:Channel; reason:string} {
  const n=score(client);
  const flag=screenBenefits(client,date).find(b=>b.actionable);
  const dominant=client.factors.map((f,i)=>({name:factorNames[i],value:(f??0)*weights[i]})).sort((a,b)=>b.value-a.value)[0];
  if(n===null)return {channel:'전화',reason:'점수 자료 미확인 · 누락 항목 우선 확인'};
  if(n>=70)return {channel:'방문',reason:`상대 우선순위 높음 · ${dominant?.name??'위험요인'}${flag?' · '+flag.name+' 확인':''}`};
  if(n>=45||flag)return {channel:'전화',reason:flag?`${flag.name} · ${flag.flag}`:'대상자 안부와 확인 필요 항목 점검'};
  return {channel:'모니터링',reason:'시연 우선순위 기준 낮음 · 변동 여부 추적'};
}

export function nextReview(at:string, client:Client, crisis:boolean) {
  const n=score(client);
  const days=crisis?1:n===null||n>=70?3:n>=45?7:14;
  const date=new Date(at.slice(0,10)+'T00:00:00Z');
  date.setUTCDate(date.getUTCDate()+days);
  return date.toISOString().slice(0,10);
}

export function referralSuggestions(contact?:Contact) {
  if(contact?.result!=='확인 완료')return [];
  return [
    {condition:'낙상 위험',department:'가상 보건소 방문건강팀',reason:'낙상 위험 발견',action:'낙상 예방 및 방문 건강 상담'},
    {condition:'보행 불편',department:'가상 교통·도로 지원팀',reason:'보행 불편 발견',action:'보행환경·이동지원 확인'},
    {condition:'냉방 지원 필요',department:'가상 행정복지센터 복지팀',reason:'냉방 지원 필요',action:'쉼터 이용 및 냉방 지원 상담'},
    {condition:'난방 지원 필요',department:'가상 주거환경 지원팀',reason:'난방 지원 필요',action:'주거환경 및 난방 지원 상담'},
    {condition:'연락망 부족',department:'가상 복지관 돌봄지원팀',reason:'연락망 부족',action:'안부 확인망과 돌봄서비스 상담'},
  ].filter(item=>contact.answers[item.condition]==='위험 발견');
}
