import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Bus, ExternalLink, MapPin } from 'lucide-react';
import { Feedback, useResource } from './serverShared';
import { getFacilityDetail, getFacilityStops, getWalkLink } from './facilityApi';
import { useSearchTerm } from './useSearchTerm';
import { createFacilityMap, loadNaverMaps, mapClientId } from './naverMaps';
import { naverPlaceLink, publicSources, publicWalkLink, type MappedPlace, type PublicStop } from './publicAccess';

function CoordinatePlot({ site, stop }: { site: MappedPlace; stop?: PublicStop }) {
  const offsets = (site.stops ?? []).map(point => ({
    point,
    x: (point.lng - site.lng) * 111195 * Math.cos(site.lat * Math.PI / 180),
    y: (site.lat - point.lat) * 111195
  }));
  const scale = Math.min(144 / Math.max(1, ...offsets.map(p => Math.abs(p.x))), 72 / Math.max(1, ...offsets.map(p => Math.abs(p.y))));
  const title = useId();
  const markers = offsets.map(({ point, x, y }) => ({ point, x: x * scale, y: y * scale }));

  return (
    <figure className="public-point-map">
      <svg viewBox="0 0 320 180" role="img" aria-labelledby={title}>
        <title id={title}>{site.name + ' 주변 공개 좌표 배치도'}</title>
        {[32, 96, 160, 224, 288].map(x => <line key={x} x1={x} x2={x} y1="0" y2="180" />)}
        {[30, 90, 150].map(y => <line key={y} x1="0" x2="320" y1={y} y2={y} />)}
        <text x="12" y="22" className="point-north">↑ 북</text>
        <circle className="point-facility" cx="160" cy="90" r="7">
          <title>{site.name}</title>
        </circle>
        {markers.map(({ point, x, y }, i) => {
          // 가까운 정류장은 실제 좌표를 점으로 남기고 번호만 양쪽으로 분리한다.
          const neighbor = markers.find((other, j) => j !== i && Math.hypot(x - other.x, y - other.y) < 24);
          const offset = neighbor ? (x < neighbor.x ? -20 : 20) : 0;
          return (
            <g key={point.id} className={point.id === stop?.id ? 'point-stop active' : 'point-stop'}
              transform={`translate(${160 + x},${90 + y})`}>
              <title>{point.name}</title>
              {neighbor && (
                <>
                  <line x1="0" x2={offset} />
                  <circle r="3" />
                </>
              )}
              <circle cx={offset} r="11" />
              <text x={offset} dominantBaseline="central" textAnchor="middle">{i + 1}</text>
            </g>
          );
        })}
      </svg>
      <figcaption>
        <span className="facility-key">시설</span>
        {stop && <span>번호는 가까운 정류장 순서</span>}
        <span>위쪽은 북쪽</span>
      </figcaption>
    </figure>
  );
}

interface MapProps {
  site: MappedPlace;
  stop?: PublicStop;
  selectStop: (id: string) => void;
}

function NaverMap({ site, stop, selectStop }: MapProps) {
  const host = useRef<HTMLDivElement>(null);
  const [attempt, setAttempt] = useState(0);
  const [failure, setFailure] = useState('');
  const [map, setMap] = useState<ReturnType<typeof createFacilityMap>>();
  const [initial] = useState(site);

  useEffect(() => {
    const element = host.current;
    if (!mapClientId || !element) return;
    let active = true;
    let view: ReturnType<typeof createFacilityMap> | undefined;
    const observer = new ResizeObserver(() => {
      if (element.clientWidth && element.clientHeight) view?.resize();
    });

    function authError() {
      if (active) setFailure('네이버 지도 인증에 실패했습니다. 등록된 사이트 주소를 확인하세요.');
    }

    window.addEventListener('naver-map-auth-error', authError);
    loadNaverMaps().then(sdk => {
      if (!active) return;
      view = createFacilityMap(sdk, element, initial);
      observer.observe(element);
      setMap(view);
    }).catch(() => {
      if (active) setFailure(message => message || '네이버 지도에 연결할 수 없습니다.');
    });

    return () => {
      active = false;
      observer.disconnect();
      window.removeEventListener('naver-map-auth-error', authError);
      view?.destroy();
    };
  }, [attempt, initial]);

  useEffect(() => {
    if (!failure) map?.show(site, site.stops ?? [], stop?.id ?? '', selectStop);
  }, [site, stop, map, selectStop, failure]);

  function retry() {
    setMap(undefined);
    setFailure('');
    setAttempt(n => n + 1);
  }

  return (
    <div className="map-frame">
      {mapClientId && (
        <div className="naver-canvas" ref={host} hidden={!!failure} role="region" aria-label={site.name + ' 네이버 지도'} />
      )}
      {mapClientId && !failure && !map && <p role="status" className="map-loading">지도를 불러오는 중입니다…</p>}
      {(!mapClientId || failure) && (
        <>
          <CoordinatePlot site={site} stop={stop} />
          <div className="map-status">
            <p className="tiny" role="status">
              {failure || '네이버 지도 연결 전입니다.'} 공개 좌표의 상대 위치만 표시합니다.
            </p>
            {failure && <button type="button" className="btn text" onClick={retry}>다시 연결</button>}
          </div>
        </>
      )}
    </div>
  );
}

interface FacilityMapProps {
  site: MappedPlace & { fromServer?: boolean };
  revision?: number;
}

export function FacilityMap({ site, revision = 0 }: FacilityMapProps) {
  return site.fromServer
    ? <ServerMap key={site.id} id={site.id} revision={revision} />
    : <MapContent site={site} />;
}

function ServerMap({ id, revision }: { id: string; revision: number }) {
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState('');
  const term = useSearchTerm(query);
  const detail = useResource(JSON.stringify(['facility', id, revision, attempt]), signal => getFacilityDetail(id, signal));
  const stopKey = query.trim() === term ? JSON.stringify(['stops', id, term, revision, attempt]) : null;
  const nearby = useResource(stopKey, signal => getFacilityStops(id, term, signal));
  const retry = () => setAttempt(n => n + 1);
  if (!detail.value) return <div className="panel-body"><Feedback error={detail.error} retry={retry} /></div>;

  const source = nearby.value?.source;
  const stopFilter = (
    <>
      <input
        type="search"
        className="input"
        aria-label="정류장 이름 검색"
        placeholder="정류장 이름 검색"
        maxLength={100}
        value={query}
        onChange={event => setQuery(event.target.value)}
      />
      {!nearby.value && <Feedback error={nearby.error} retry={retry} />}
      {nearby.value && !nearby.value.stops.length && <p className="tiny">조건에 맞는 정류장이 없습니다.</p>}
      {source && (
        <small>
          {/^https:\/\//i.test(source.source_url)
            ? <a className="source-link" href={source.source_url} target="_blank" rel="noreferrer">{source.source}</a>
            : source.source}
          {' · '}{source.reference_date || source.reference_month || '기준일 미제공'}
        </small>
      )}
    </>
  );
  return <MapContent site={{ ...detail.value, stops: nearby.value?.stops }} stopFilter={stopFilter} />;
}

function ServerWalkLink({ originId, destinationId }: { originId: string; destinationId: string }) {
  const [attempt, setAttempt] = useState(0);
  const { value: url, error } = useResource(JSON.stringify([originId, destinationId, attempt]),
    signal => getWalkLink(originId, destinationId, signal));
  if (error) return <button type="button" className="btn text" onClick={() => setAttempt(n => n + 1)}>카카오맵 경로 다시 조회</button>;
  if (!url) return <span className="tiny" role="status">도보 경로 링크를 확인 중입니다…</span>;
  return (
    <a className="btn text" href={url} target="_blank" rel="noreferrer">
      카카오맵 도보 길찾기 <ExternalLink size={15} aria-hidden="true" />
    </a>
  );
}

function MapContent({ site, stopFilter }: FacilityMapProps & { stopFilter?: ReactNode }) {
  const group = useId();
  const [selection, setSelection] = useState({ site: '', stop: '' });
  const selectedId = selection.site === site.id ? selection.stop : '';
  const stop = site.stops?.find(item => item.id === selectedId) ?? site.stops?.[0];
  const selectStop = useCallback((id: string) => setSelection({ site: site.id, stop: id }), [site.id]);
  const walk = stop && publicWalkLink(site, stop.id);
  const place = naverPlaceLink(site);

  return (
    <div className="panel-body facility-map" role="region" aria-label="시설과 주변 정류장">
      <div className="public-access-grid">
        <div className="facility-location">
          <h3 aria-live="polite">{site.name}</h3>
          <p className="public-place"><MapPin size={16} aria-hidden="true" />{site.address || '주소 미제공'}</p>
          {stopFilter && <div className="stop-filter">{stopFilter}</div>}
        </div>
        <NaverMap site={site} stop={stop} selectStop={selectStop} />
        {stop && (
          <fieldset className="public-stops">
            <legend>가까운 정류장 · 직선거리순</legend>
            {site.stops?.map((row, index) => (
              <label key={row.id} className="public-stop">
                <input
                  type="radio"
                  name={group}
                  value={row.id}
                  checked={row.id === stop.id}
                  onChange={() => selectStop(row.id)}
                />
                <Bus size={16} aria-hidden="true" />
                <span>
                  <strong>{index + 1}. {row.name}</strong>
                  <small><span>정류소 {row.number || row.id}</span>{row.direction && <span>{row.direction}</span>}</small>
                </span>
                <b>{row.metres.toLocaleString('ko-KR')}m</b>
              </label>
            ))}
          </fieldset>
        )}
      </div>
      <div className="actions public-route-actions">
        {walk && (
          <a className="btn soft" href={walk} target="_blank" rel="noreferrer">
            <ExternalLink size={15} /> 네이버 지도 도보 길찾기
          </a>
        )}
        {site.fromServer && stop && <ServerWalkLink originId={stop.id} destinationId={site.id} />}
        {place && <a className="btn" href={place} target="_blank" rel="noreferrer">네이버 지도에서 위치 확인</a>}
        {stop && (
          <a className="btn text" href={publicSources.bis.url} target="_blank" rel="noreferrer">
            창원버스 노선·도착 확인 <ExternalLink size={15} aria-hidden="true" />
          </a>
        )}
      </div>
      {stop && (
        <p className="tiny public-access-note">
          정류장과 시설 사이의 직선거리입니다. 실제 보행 경로는 지도에서 확인하세요.
        </p>
      )}
    </div>
  );
}
