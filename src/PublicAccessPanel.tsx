import { useId, useState } from 'react';
import { Bus, ExternalLink, MapPin } from 'lucide-react';
import { publicFacilities, publicSources as sources, publicWalkLink } from './publicAccess';
import type { PublicFacility, PublicStop } from './publicAccess';

export function SourceLink({ source }: { source: { url: string; name: string } }) {
  return <a className="source-link" href={source.url} target="_blank" rel="noreferrer">{source.name} ↗</a>;
}

function PointMap({ site, stop }: { site: PublicFacility; stop: PublicStop }) {
  const offsets = site.stops.map(point => ({
    point, x: (point.lng-site.lng)*111195*Math.cos(site.lat*Math.PI/180), y: (site.lat-point.lat)*111195,
  }));
  const scale = Math.min(144/Math.max(1,...offsets.map(p => Math.abs(p.x))), 72/Math.max(1,...offsets.map(p => Math.abs(p.y))));
  const title = useId();
  return <figure className="public-point-map">
    <svg viewBox="0 0 320 180" role="img" aria-labelledby={title}>
      <title id={title}>{site.name}과 주변 정류장 3곳의 공개 좌표 배치. 도로 및 경로 미표시.</title>
      {[32,96,160,224,288].map(x=><line key={x} x1={x} x2={x} y1="0" y2="180"/>)}
      {[30,90,150].map(y=><line key={y} x1="0" x2="320" y1={y} y2={y}/>)}
      <text x="12" y="22" className="point-north">↑ 북</text>
      <circle className="point-facility" cx="160" cy="90" r="7"><title>{site.name}</title></circle>
      {offsets.map(({point,x,y},i)=><g key={point.id} className={point.id===stop.id?'point-stop active':'point-stop'} transform={`translate(${160+x*scale},${90+y*scale})`}><title>{point.name}</title><circle r="10"/><text dominantBaseline="central" textAnchor="middle">{i+1}</text></g>)}
    </svg>
    <figcaption>● 시설 · ①②③ 직선거리순 정류장 · 위쪽은 북쪽</figcaption>
  </figure>;
}

export function PublicAccessPanel({ dong = '', id }: { dong?: string; id?: string }) {
  const sites = publicFacilities(dong);
  const [siteId, setSiteId] = useState('');
  const [stopId, setStopId] = useState('');
  const site = sites.find(row => row.id===siteId) ?? sites[0];
  const stop = site?.stops.find(row => row.id===stopId) ?? site?.stops[0];
  const walk = site && stop ? publicWalkLink(site.id,stop.id) : null;
  const siteSelect = useId();
  return <section className="panel" id={id} aria-label="공개시설과 정류장">
    <div className="panel-head"><div><h2>공개시설과 주변 정류장</h2><p>{dong || '성산구'} · 위치를 확인한 무료급식소·노인교실 {sites.length}곳</p></div></div>
    <div className="panel-body">
      {site && stop ? <>
        <div className="field"><label htmlFor={siteSelect}>공개시설 선택</label>
          <select id={siteSelect} value={site.id} onChange={e=>{setSiteId(e.target.value);setStopId('')}}>
            {sites.map(row=><option key={row.id} value={row.id}>{row.name} · {row.dong}</option>)}
          </select>
        </div>
        <div className="public-access-grid">
          <div>
            <p className="public-place"><MapPin size={16} aria-hidden="true"/> {site.address}</p>
            <p className="tiny">{site.type} · 기준일 {site.date} · <SourceLink source={site.type==='노인교실'?sources.schools:sources.meals}/></p>
            <fieldset className="public-stops"><legend>정류장 선택 · 직선거리순</legend>
              {site.stops.map((row,i)=><label key={row.id} className="public-stop">
                <input type="radio" name={siteSelect} value={row.id} checked={row.id===stop.id} onChange={()=>setStopId(row.id)}/>
                <Bus size={16} aria-hidden="true"/>
                <span><strong>{i+1}. {row.name}</strong><small>정류소 번호 {row.number || row.id}{row.direction ? ' · '+row.direction : ''}</small></span>
                <b>{row.metres.toLocaleString('ko-KR')}m</b>
              </label>)}
            </fieldset>
          </div>
          <PointMap site={site} stop={stop}/>
        </div>
        <div className="actions public-route-actions">
          {walk && <a className="btn soft" href={walk} target="_blank" rel="noreferrer"><ExternalLink size={15}/> 카카오맵에서 도보 길찾기</a>}
          <a className="btn text" href={sources.bis.url} target="_blank" rel="noreferrer">창원버스정보시스템에서 노선·도착 확인 ↗</a>
        </div>
      </> : <p className="notice">이 행정동에서 위치를 검증해 연결한 시설이 없습니다. 시설이 없다는 뜻은 아닙니다.</p>}
      <p className="tiny public-access-note">정류장: <SourceLink source={sources.stops}/> · {sources.stops.date} 파일 기준. 거리는 정류장과 시설 좌표 사이의 직선거리입니다. 실제 도보 경로와 시간은 공식 공개 경로망을 확보하지 못해 화면 안에서 표시하지 않습니다. 외부 길찾기는 공개 정류장과 시설만 전달하며 가상 대상자의 위치와 연결하지 않습니다.</p>
    </div>
  </section>;
}
