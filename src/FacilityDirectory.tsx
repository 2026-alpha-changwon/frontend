import { useRef, useState, type ReactNode } from 'react';
import { ExternalLink } from 'lucide-react';
import { Pages, PAGE_SIZE } from './serverShared';
import { FacilityMap } from './FacilityMap';
import { isMappedPlace, naverPlaceLink, type PublicPlace } from './publicAccess';

export interface Facility extends PublicPlace {
  district?: string;
  dong: string;
  type: string;
  phone?: string;
  hours?: string;
  date?: string;
  source_label?: string;
  routes?: { stop_name: string; title: string; url: string; verified: boolean }[];
}

const columns = ['읍면동 / 유형', '시설명', '도로명주소', '운영시간 / 전화', '위치와 경로'];

export function filterFacilities(rows: Facility[], kind: string, query: string) {
  const search = query.trim().toLocaleLowerCase();

  return rows.filter(({ name, type, district, dong, address }) => {
    if (kind && kind !== type) return false;

    return [name, type, district, dong, address].some(field => field?.toLocaleLowerCase().includes(search));
  });
}

interface RowProps {
  facility: Facility;
  selected: boolean;
  select: (id: string) => void;
}

function FacilityRow({ facility, selected, select }: RowProps) {
  const { name } = facility;
  const link = naverPlaceLink(facility);
  const routes = facility.routes?.filter(route => route.verified && /^https:\/\//i.test(route.url));

  return (
    <tr className={selected ? 'selected-facility' : undefined}>
      <td data-label={columns[0]}>
        <span>{facility.district} {facility.dong}</span>
        <small className="score">{facility.type}</small>
      </td>
      <td data-label={columns[1]}>
        <span>{name}</span>
        <small className="score">{facility.source_label} <time>{facility.date}</time></small>
      </td>
      <td data-label={columns[2]}><span>{facility.address || '미제공'}</span></td>
      <td data-label={columns[3]}>
        <span>{facility.hours || '미제공'}</span>
        <small className="score">{facility.phone || '미제공'}</small>
      </td>
      <td data-label={columns[4]}>
        {link ? (
          <div className="facility-actions">
            <button className="btn text" type="button" aria-pressed={selected} onClick={() => select(facility.id)}>
              {selected ? '선택한 위치' : '지도에 표시'}
            </button>
            <a target="_blank" rel="noreferrer" className="source-link" href={link}>
              네이버 지도 <ExternalLink size={14} aria-hidden="true" />
            </a>
          </div>
        ) : '좌표 미확인'}
        {routes?.map(route => (
          <p key={route.url}>
            <a className="source-link" href={route.url} target="_blank" rel="noreferrer">
              {route.stop_name} {route.title} <ExternalLink size={14} aria-hidden="true" />
            </a>
          </p>
        ))}
      </td>
    </tr>
  );
}

interface DirectoryProps {
  rows: Facility[] | null;
  title: string;
  sources?: ReactNode;
}

export function FacilityDirectory({ rows, title, sources }: DirectoryProps) {
  const mapSection = useRef<HTMLDivElement>(null);
  const [siteId, setSiteId] = useState('');
  const [kind, setKind] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);

  if (!rows) return <section className="panel panel-body">해당 지역의 시설 자료가 제공되지 않았습니다.</section>;
  const types = [...new Set(rows.map(facility => facility.type))];
  const filtered = filterFacilities(rows, kind, query);
  const currentPage = Math.min(page, Math.ceil(filtered.length / PAGE_SIZE) || 1);
  const pageRows = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  const mapped = pageRows.filter(facility => isMappedPlace(facility));
  const site = mapped.find(row => row.id === siteId) ?? mapped[0];

  function select(id: string) {
    setSiteId(id);
    mapSection.current?.focus({ preventScroll: true });
    mapSection.current?.scrollIntoView({ block: 'start' });
  }

  return (
    <section className="panel facility-directory">
      <div className="panel-head">
        <div><h2>{title}</h2><p>공개 시설 {filtered.length.toLocaleString('ko-KR')}건</p></div>
      </div>
      <div className="toolbar facility-filters">
        <input
          className="input"
          aria-label="시설명, 유형 또는 주소 검색"
          placeholder="시설명, 유형 또는 주소"
          type="search"
          value={query}
          onChange={event => {
            setQuery(event.target.value);
            setPage(1);
            setSiteId('');
          }}
        />
        <select
          aria-label="시설 유형"
          value={kind}
          onChange={event => {
            setKind(event.target.value);
            setPage(1);
            setSiteId('');
          }}
        >
          <option value="">전체 유형</option>
          {types.map(type => <option key={type}>{type}</option>)}
        </select>
        {site && (
          <select aria-label="현재 페이지의 지도 표시 시설" value={site.id}
            onChange={event => setSiteId(event.target.value)}>
            {mapped.map(item => <option value={item.id} key={item.id}>{item.name} · {item.dong}</option>)}
          </select>
        )}
      </div>
      {site && (
        <div ref={mapSection} tabIndex={-1} className="selected-place">
          <FacilityMap site={site} />
        </div>
      )}
      {sources}
      <div className="table-wrap responsive-records">
        <table aria-label={title}>
          <thead>
            <tr>{columns.map(name => <th scope="col" key={name}>{name}</th>)}</tr>
          </thead>
          <tbody>
            {pageRows.map(facility => <FacilityRow key={facility.id} facility={facility} selected={site?.id === facility.id} select={select} />)}
          </tbody>
        </table>
        {!filtered.length && <div className="empty">조건에 맞는 공개 시설이 없습니다.</div>}
      </div>
      {filtered.length > PAGE_SIZE && (
        <div className="table-footer">
          <Pages page={currentPage} total={filtered.length} set={next => {
            setPage(next);
            setSiteId('');
            mapSection.current?.scrollIntoView({ block: 'start' });
          }} />
        </div>
      )}
    </section>
  );
}
