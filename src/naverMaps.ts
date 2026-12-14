export interface Coordinates {
  lat: number;
  lng: number;
}

interface MapView {
  fitBounds(points: object[], margins: Record<string, number>): void;
  setSize(size: object): void;
  destroy(): void;
}

interface MapMarker {
  setMap(map: MapView | null): void;
}

interface NaverMaps {
  Map: new (element: HTMLElement, options: Record<string, unknown>) => MapView;
  Marker: new (options: Record<string, unknown>) => MapMarker;
  LatLng: new (latitude: number, longitude: number) => object;
  Point: new (x: number, y: number) => object;
  Size: new (width: number, height: number) => object;
  Event: {
    addListener(target: MapMarker, event: 'click', handler: () => void): object;
    removeListener(listener: object): void;
  };
}

declare global {
  interface Window {
    naver?: { maps?: NaverMaps };
    navermap_authFailure?: () => void;
    changwonMapsReady?: () => void;
  }
}

export const mapClientId = import.meta.env?.VITE_NAVER_MAP_CLIENT_ID?.trim();
const scriptId = 'naver-maps-sdk';
let loading: Promise<NaverMaps> | undefined;

export function loadNaverMaps(): Promise<NaverMaps> {
  if (loading) return loading;
  if (!mapClientId) return Promise.reject(new Error('네이버 지도 인증 설정이 필요합니다.'));

  loading = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    const query = new URLSearchParams({ ncpKeyId: mapClientId, callback: 'changwonMapsReady' });
    const timeout = window.setTimeout(failed, 15000);

    function done() {
      window.clearTimeout(timeout);
      delete window.changwonMapsReady;
      script.onerror = null;
    }

    function failed() {
      done();
      script.remove();
      loading = undefined;
      reject(new Error('네이버 지도를 불러오지 못했습니다.'));
    }

    window.navermap_authFailure = () => {
      failed();
      window.dispatchEvent(new Event('naver-map-auth-error'));
    };
    window.changwonMapsReady = () => {
      const sdk = window.naver?.maps;
      if (!sdk?.Map || !sdk.Marker) return failed();
      done();
      resolve(sdk);
    };
    script.id = scriptId;
    script.async = true;
    script.referrerPolicy = 'strict-origin-when-cross-origin';
    script.src = 'https://oapi.map.naver.com/openapi/v3/maps.js?' + query;
    script.onerror = failed;
    document.head.appendChild(script);
  });
  return loading;
}

export interface MapPin extends Coordinates {
  name: string;
  id: string;
}

export function createFacilityMap(sdk: NaverMaps, container: HTMLElement, center: Coordinates) {
  const position = ({ lat, lng }: Coordinates) => new sdk.LatLng(lat, lng);
  const map = new sdk.Map(container, {
    center: position(center),
    zoom: 16,
    zoomControl: true,
    scrollWheel: false
  });
  const markers: MapMarker[] = [];
  const listeners: object[] = [];
  let bounds: object[] = [];

  function fit() {
    if (!bounds.length) return;
    map.fitBounds(bounds, { top: 54, right: 50, bottom: 46, left: 50, maxZoom: 17 });
  }

  function clear() {
    listeners.forEach(listener => sdk.Event.removeListener(listener));
    markers.forEach(marker => marker.setMap(null));
    listeners.length = markers.length = 0;
  }

  function show(site: MapPin, stops: MapPin[], activeId: string, select: (id: string) => void) {
    clear();
    const pins = [site, ...stops];
    bounds = pins.map(position);
    pins.forEach((pin, index) => {
      const active = index > 0 && pin.id === activeId;
      const tone = index === 0 ? 'site' : active ? 'current' : 'stop';
      const marker = new sdk.Marker({
        map,
        position: bounds[index],
        title: pin.name,
        zIndex: active ? 30 : index ? 10 : 20,
        icon: {
          content: `<span class="naver-pin ${tone}">${index || '시설'}</span>`,
          anchor: new sdk.Point(19, 19)
        }
      });
      markers.push(marker);
      if (index) listeners.push(sdk.Event.addListener(marker, 'click', () => select(pin.id)));
    });
    fit();
  }

  return {
    show,
    resize() {
      map.setSize(new sdk.Size(container.clientWidth, container.clientHeight));
      fit();
    },
    destroy() {
      clear();
      map.destroy();
    }
  };
}
