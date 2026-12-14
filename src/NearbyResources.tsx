import { useState } from 'react';
import { routes } from './integration';
import { Feedback, useData } from './serverShared';

interface NearbyPoint {
  name: string;
  distance_m?: number | null;
}

export interface NearbyResult {
  location_status: 'AVAILABLE' | 'UNAVAILABLE';
  facilities: (NearbyPoint & { facility_id: string })[];
  stops: (NearbyPoint & { stop_id: string })[];
  coverage: string;
}

function distance(meters?: number | null) {
  if (meters == null || !Number.isFinite(meters) || meters < 0) return '거리 미제공';
  return meters >= 1000 ? (meters / 1000).toFixed(1) + ' km' : Math.round(meters) + ' m';
}

export function NearbyList({ data }: { data: NearbyResult }) {
  if (data.location_status === 'UNAVAILABLE') {
    return <p>확인 가능한 위치 정보가 없어 주변 시설과 정류장을 조회할 수 없습니다.</p>;
  }
  return (
    <>
      <p className="tiny">대상자 위치에서 잰 직선거리입니다. 실제 이동 거리와 다를 수 있습니다.</p>
      <div className="nearby-groups">
        <section>
          <h3>가까운 시설</h3>
          {data.facilities.length
            ? <ul>{data.facilities.map(place => (
              <li key={place.facility_id}><span>{place.name}</span><strong>{distance(place.distance_m)}</strong></li>
            ))}</ul>
            : <p>조회 범위에 시설이 없습니다.</p>}
        </section>
        <section>
          <h3>버스 정류장</h3>
          {data.stops.length
            ? <ul>{data.stops.map(stop => (
              <li key={stop.stop_id}><span>{stop.name}</span><strong>{distance(stop.distance_m)}</strong></li>
            ))}</ul>
            : <p>조회 범위에 정류장이 없습니다.</p>}
        </section>
      </div>
      {data.coverage && <p className="tiny">{data.coverage}</p>}
    </>
  );
}

export function NearbyResources({ clientId, revision }: { clientId: string; revision: number }) {
  const [opened, setOpened] = useState(false);
  const [retry, setRetry] = useState(0);
  const { value, error } = useData<NearbyResult>(opened ? routes.nearby(clientId) : null, revision + retry);
  return (
    <details className="profile-card nearby" onToggle={event => setOpened(event.currentTarget.open)}>
      <summary>주변 시설과 정류장</summary>
      {opened && (value
        ? <NearbyList data={value} />
        : <Feedback error={error} retry={() => setRetry(n => n + 1)} />)}
    </details>
  );
}
