import { useRef, useState, type ReactNode } from 'react';
import { ExternalLink } from 'lucide-react';
import { Feedback, Pages, PAGE_SIZE, useResource } from './serverShared';
import { FacilityMap } from './FacilityMap';
import { combinePage, facilityPath, fetchAddressIndex, fetchFacilities, toFacility, type Facility } from './facilityApi';
import { useSearchTerm } from './useSearchTerm';
import { isMappedPlace, naverPlaceLink } from './publicAccess';

export type { Facility } from './facilityApi';

const columns = ['읍면동 / 유형', '시설명', '도로명주소', '운영시간 / 전화', '위치와 경로'];

export function filterFacilities(rows: Facility[], kind: string, query: string) {
  const normalize = (value: string) => value.replace(/\s/g, '').toLocaleLowerCase();
  const search = normalize(query);

  return rows.filter(({ name, type, district, dong, address }) => {
    if (kind && kind !== type) return false;

    return [name, type, district, dong, address].some(field => field && normalize(field).includes(search));
  });
}

interface RowProps {
  facility: Facility;
  selected: boolean;
  select: (id: string) => void;
}

function FacilityRow({ facility, selected, select }: RowProps) {
  const { name } = facility;
  const hours = facility.hours?.trim();
  const phone = facility.phone?.trim();
  const link = naverPlaceLink(facility);
  const sourceLink = facility.sourceUrl && /^https:\/\//i.test(facility.sourceUrl) ? facility.sourceUrl : null;

  return (
    <tr className={selected ? 'selected-facility' : undefined}>
      <td data-label={columns[0]}>
        <span>{[facility.district, facility.dong].filter(Boolean).join(' ') || '행정동 미확인'}</span>
        <small className="score">{facility.type}</small>
      </td>
      <td data-label={columns[1]}>
        <span>{name}</span>
        <small className="score">
          {sourceLink
            ? <a href={sourceLink} className="source-link" target="_blank" rel="noreferrer">{facility.source_label}</a>
            : facility.source_label}
          {' '}<time>{facility.date}</time>
        </small>
      </td>
      <td data-label={columns[2]}><span>{facility.address || '미제공'}</span></td>
      <td data-label={columns[3]}>
        <span>{hours || phone || '미제공'}</span>
        {hours && phone && <small className="score">{phone}</small>}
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
        ) : facility.missing?.coordinates || '좌표 미확인'}
      </td>
    </tr>
  );
}

interface ServerDirectory {
  regionCode: string;
  names: ReadonlyMap<string, string>;
  revision: number;
}

interface DirectoryProps {
  rows: Facility[] | null;
  title: string;
  sources?: ReactNode;
  server?: ServerDirectory;
}

export function FacilityDirectory({ rows, title, sources, server }: DirectoryProps) {
  const mapSection = useRef<HTMLDivElement>(null);
  const [siteId, setSiteId] = useState('');
  const [kind, setKind] = useState('');
  const [query, setQuery] = useState('');
  const [addressSearch, setAddressSearch] = useState(false);
  const [page, setPage] = useState(1);
  const [attempt, setAttempt] = useState(0);
  const term = useSearchTerm(query);
  const refresh = [server?.revision, attempt];
  const pending = server && !addressSearch && query.trim() !== term;
  const path = server && !addressSearch && !pending
    ? facilityPath(server.regionCode, kind, term, page, PAGE_SIZE)
    : null;
  const response = useResource(path && JSON.stringify([path, ...refresh]), signal => fetchFacilities(path!, signal));
  const index = useResource(server && addressSearch ? JSON.stringify([server.regionCode, ...refresh]) : null,
    signal => fetchAddressIndex(server!.regionCode, signal));

  if (!rows) return <section className="panel panel-body">해당 지역의 시설 자료가 제공되지 않았습니다.</section>;
  const indexed = server && index.value ? index.value.map(row => toFacility(row, server.names)) : [];
  const types = new Set(response.value?.available_types ?? indexed.map(row => row.type));
  const extra = index.value ? rows.filter(row => !types.has(row.type)) : rows;
  const filtered = filterFacilities([...indexed, ...extra], kind, query);
  const directory = server && response.value ? combinePage(response.value, filtered, server.names) : null;
  const loading = server && !response.value && !index.value;
  const total = directory?.total ?? filtered.length;
  const currentPage = Math.min(page, Math.ceil(total / PAGE_SIZE) || 1);
  const pageRows = directory?.items ?? filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
  const available = [...new Set([...types, ...extra.map(row => row.type), kind])].filter(Boolean);
  const mapped = pageRows.filter(facility => isMappedPlace(facility));
  const site = mapped.find(row => row.id === siteId) ?? mapped[0];

  function resetPage() {
    setPage(1);
    setSiteId('');
  }

  function select(id: string) {
    setSiteId(id);
    mapSection.current?.focus({ preventScroll: true });
    mapSection.current?.scrollIntoView({ block: 'start' });
  }

  return (
    <section className="panel facility-directory">
      <div className="panel-head">
        <div>
          <h2>{title}</h2>
          {!loading && (
            <p>
              공개 시설 {total.toLocaleString('ko-KR')}건
              {response.value && <> · 시설 명부 {response.value.total.toLocaleString('ko-KR')}건 · 추가 자료 {(total - response.value.total).toLocaleString('ko-KR')}건</>}
              {response.value && response.value.unmapped_count > 0 && <> · 좌표 미확인 {response.value.unmapped_count.toLocaleString('ko-KR')}건 포함</>}
            </p>
          )}
        </div>
      </div>
      <div className="toolbar facility-filters">
        <div className="facility-search">
          <input
            className="input"
            aria-label={addressSearch ? '주소 또는 읍면동 검색' : '시설명 또는 유형 검색'}
            placeholder={addressSearch ? '주소 또는 읍면동' : '시설명 또는 유형'}
            type="search"
            maxLength={100}
            value={query}
            onChange={event => {
              setQuery(event.target.value);
              resetPage();
            }}
          />
          {server && (
            <label>
              <input type="checkbox" checked={addressSearch} onChange={event => {
                setAddressSearch(event.target.checked);
                resetPage();
              }} />
              주소 포함
            </label>
          )}
        </div>
        <select
          aria-label="시설 유형"
          value={kind}
          onChange={event => {
            setKind(event.target.value);
            resetPage();
          }}
        >
          <option value="">전체 유형</option>
          {available.map(type => <option key={type}>{type}</option>)}
        </select>
        {!loading && site && (
          <select aria-label="현재 페이지의 지도 표시 시설" value={site.id}
            onChange={event => setSiteId(event.target.value)}>
            {mapped.map(item => <option value={item.id} key={item.id}>{item.name}{item.dong && ' · ' + item.dong}</option>)}
          </select>
        )}
      </div>
      {!loading && site && (
        <div ref={mapSection} tabIndex={-1} className="selected-place">
          <FacilityMap site={site} revision={server?.revision} />
        </div>
      )}
      {loading ? (
        <div className="panel-body">
          <Feedback error={response.error || index.error} retry={() => setAttempt(n => n + 1)} />
        </div>
      ) : (
        <>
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
            {!total && <div className="empty">조건에 맞는 공개 시설이 없습니다.</div>}
          </div>
          {total > PAGE_SIZE && (
            <div className="table-footer">
              <Pages page={currentPage} total={total} set={next => {
                setPage(next);
                setSiteId('');
                mapSection.current?.scrollIntoView({ block: 'start' });
              }} />
            </div>
          )}
        </>
      )}
    </section>
  );
}
