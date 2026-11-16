import { useState } from 'react';
import region from './public-regions.json';
import type { Client } from './model';
import { dongs as pilotDongs, level } from './model';
import { PublicAccessPanel, SourceLink } from './PublicAccessPanel';
import { crossingCounts, facilityCoverage, publicSources as sources, seniorDistrict } from './publicAccess';

const fmt = new Intl.NumberFormat('ko-KR');
const percent = (a:number,b:number)=>b?(a/b*100).toFixed(1)+'%':'자료 없음';
const all = region.dongs.reduce((a,d)=>({total:a.total+d.total,older:a.older+d.older}),{total:0,older:0});
const ranked = [...region.dongs].sort((a,b)=>b.older/b.total-a.older/a.total);
export function RegionView({ clients }: { clients: Client[] }) {
  const [dong,setDong]=useState('');
  const selected=region.dongs.find(d=>d.name===dong);
  const stat=selected??all;
  const rows=region.facilities.filter(f=>!dong||f.dong===dong);
  const assigned=clients.filter(c=>!dong||c.dong===dong);
  const workers=new Set(assigned.map(c=>c.workerId)).size;
  const crossings=crossingCounts(dong);
  const access=facilityCoverage(dong);
  const { households, assistance, basicPension, fatalAccidents }=seniorDistrict;
  const indicators = [
    ['총인구',fmt.format(stat.total)+'명','연령별 인구 합계',region.populationSource],
    ['65세 이상',fmt.format(stat.older)+'명',`만 65세 이상 / 전체: ${fmt.format(stat.older)} / ${fmt.format(stat.total)}명`,region.populationSource],
    ['고령비율',percent(stat.older,stat.total),'65세 이상 ÷ 전체 인구',region.populationSource],
    ['65세 이상 1인 가구',dong?'자료 없음':fmt.format(households.one)+'가구',
      dong?'성산구 집계만 확인 · 행정동 가구 수 및 분모 미확보':`${households.year}년 · 성산구 고령가구 ${fmt.format(households.older)}가구 중 ${percent(households.one,households.older)} · 가구주 만 65세 이상`, sources.seniors],
    ['노인 부부 가구','자료 없음','부부 모두 만 65세 이상인 가구의 구·동 집계 미확보 · 고령 2인 가구로 대체하지 않음',sources.seniors],
    ['고령자 국민기초생활보장 수급률',dong?'자료 없음':assistance.publishedPercent.toFixed(1)+'%',
      dong?'성산구 집계만 확인 · 동별 고령 수급자 수와 같은 시점의 고령 주민등록인구 필요':`${assistance.year}년 말 · 수급자 ${fmt.format(assistance.recipients)}명 · 만 65세 이상 주민등록인구 대비 공표율 (분모 수 미공표)`,sources.seniors],
    ['고령자 기초연금 수급률',dong?'자료 없음':basicPension.publishedPercent.toFixed(1)+'%',
      dong?'동별 공표값 미확보':`${basicPension.year}년 말 · 기초연금 수급자 ÷ 만 65세 이상 주민등록인구 (보고서 공표율)`,sources.seniors],
    ['고령자 사고사망률',dong?'자료 없음':fatalAccidents.per100k.toFixed(1)+'명 / 10만 명',
      dong?'동별 공표값 미확보':`${fatalAccidents.year}년 · 사고사망자 ÷ 고령 주민등록 연앙인구 × 10만 · 운수사고·추락 등 합계`,sources.seniors],
    ['횡단보도 턱 낮춤',crossings?.curbKnown?`${crossings.lowered} / ${crossings.curbKnown}건`:'자료 없음',
      crossings?`${sources.crosswalks.date} · 공개 ${crossings.rows}행 중 존재 ‘유’ ${crossings.present}건 · 턱 상태가 확인된 행만 분모`:`${sources.crosswalks.date} · 이 동과 일치하는 행 미확보`,sources.crosswalks],
    ['119 출동·고령자 낙상','자료 없음','성산구·동별 고령자 낙상 출동 집계와 전체 출동 범위를 확인할 공개자료 미확보',sources.ems],
    ['야간 보행 조명','자료 없음','성산구 모든 동에 동일하게 적용할 최신 설치·점등 자료 미검증',sources.lights],
    ['경로당',rows.length+'행',new Set(rows.map(f=>f.locationKey)).size+'개 정규화 주소 · 좌표 미제공',region.facilitySource],
    ['정류장 직선 500m 이내 시설',access?`${access.near} / ${access.total}곳`:'자료 없음',
      access?'위치를 확인한 무료급식소·노인교실만 집계 · 주민 도보 접근률이 아닌 참고값':'이 동에서 위치를 검증해 연결한 시설 없음 · 0곳 또는 0%로 집계하지 않음',sources.stops],
  ] as const;
  return <>
    <section className="panel" aria-label="구 및 행정동 공개 통계">
      <div className="panel-head"><div><h2>{selected?region.district+' '+selected.name:region.district+' 전체'}</h2><p>실제 공개 통계 · 인구 {region.populationSource.date} · 시설 {region.facilitySource.date}</p></div>
        <select aria-label="구·동 선택" value={dong} onChange={e=>setDong(e.target.value)}><option value="">성산구 전체 (8개 동)</option>{region.dongs.map(d=><option key={d.name}>{d.name}</option>)}</select>
      </div>
      <div className="panel-body"><div className="metrics-grid">{indicators.map(([title,value,note,source])=><div className="metric-block" key={title}><label>{title}</label><strong>{value}</strong><p>{note}</p><p className="tiny"><SourceLink source={source}/></p></div>)}</div>
        <p className="subtitle">‘자료 없음’은 미확보 또는 산출 불가를 뜻합니다. 기준일이 다른 수치를 서로 나누거나, 구 수치를 행정동에 배분하지 않습니다. 횡단보도 기록은 과거 공개분이며 전체 설치 수나 현장 안전 등급을 뜻하지 않습니다.</p></div>
    </section>
    <div className="region-layout"><section className="panel"><div className="panel-head"><div><h2>성산구 행정동 고령비율 순위</h2><p>동 이름을 선택하면 지표와 경로당 목록이 바뀝니다.</p></div></div><div className="table-wrap"><table><thead><tr><th>순위</th><th>행정동</th><th>총인구</th><th>65세 이상</th><th>고령비율</th></tr></thead><tbody>{ranked.map((d,i)=><tr key={d.name}><td>{i+1}</td><td><button className={'btn '+(dong===d.name?'soft':'text')} onClick={()=>setDong(d.name)}>{d.name}</button>{pilotDongs.includes(d.name)&&<span className="tiny"> · 가상 사례 시범동</span>}</td><td>{fmt.format(d.total)}</td><td>{fmt.format(d.older)}</td><td>{percent(d.older,d.total)}</td></tr>)}</tbody></table></div></section>
    <section className="panel"><div className="panel-head"><div><h2>담당자 배정 현황</h2><p>가상 데이터 · 공개 주민 통계와 별도</p></div></div><div className="panel-body"><div className="progress-row"><span>배정 대상자</span><strong>{assigned.length}명</strong></div><div className="progress-row"><span>위험등급 높음</span><strong>{assigned.filter(c=>level(c)==='높음').length}명</strong></div><div className="progress-row"><span>담당자 1인당 배정</span><strong>{workers?(assigned.length/workers).toFixed(1)+'명':'배정 없음'}</strong></div><p className="subtitle">가상 개인 사례는 반송동·중앙동·사파동에서만 제공합니다.</p><a className="btn text" href="#clients">담당 대상자 화면 열기 →</a></div></section></div>
    <PublicAccessPanel key={dong} dong={dong}/>
    <section className="panel"><div className="panel-head"><div><h2>{dong||region.district} 경로당 목록</h2><p>{rows.length}행 · 실제 공개 도로명주소 · 운영시간/좌표는 원본 미제공</p></div></div><div className="table-wrap"><table><thead><tr><th>행정동</th><th>시설명</th><th>도로명주소</th></tr></thead><tbody>{rows.map(f=><tr key={f.id}><td>{f.dong}</td><td>{f.name}</td><td>{f.address}</td></tr>)}</tbody></table></div></section>
  </>;
}
