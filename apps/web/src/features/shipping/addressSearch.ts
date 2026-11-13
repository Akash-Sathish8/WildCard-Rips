/**
 * US street-address autocomplete on Apple MapKit JS: the web stand-in for AddressSearch.swift
 * (MKLocalSearchCompleter). Needs VITE_MAPKIT_TOKEN, which is restricted to app.ripwildcard.com;
 * without it there are no suggestions and the form is typed by hand.
 */
import { stateCode } from '../../lib/rules';

const TOKEN: string | undefined = import.meta.env.VITE_MAPKIT_TOKEN || undefined;
const SCRIPT = 'https://cdn.apple-mapkit.com/mk/5.x.x/mapkit.core.js';

export const addressSearchAvailable = TOKEN !== undefined;

export interface Suggestion {
  id: string;
  title: string;
  subtitle: string;
  /** MapKit's own result, handed back to resolve it. */
  raw: MapKitAutocompleteResult;
}

export interface ResolvedAddress {
  line1: string;
  city: string;
  region: string;
  postalCode: string;
}

// ------------------------------------------------------------------ the slice of MapKit JS used here

interface MapKitAutocompleteResult {
  displayLines: string[];
}
interface MapKitPlace {
  countryCode?: string;
  administrativeArea?: string;
  administrativeAreaCode?: string;
  locality?: string;
  postCode?: string;
  subThoroughfare?: string;
  thoroughfare?: string;
}
interface MapKitSearch {
  autocomplete(query: string, cb: (error: unknown, data: { results?: MapKitAutocompleteResult[] }) => void, options?: object): number;
  search(query: MapKitAutocompleteResult, cb: (error: unknown, data: { places?: MapKitPlace[] }) => void, options?: object): number;
  cancel(id: number): boolean;
}
interface MapKit {
  init(options: { authorizationCallback: (done: (token: string) => void) => void }): void;
  Search: new (options: object) => MapKitSearch;
  CoordinateRegion: new (center: unknown, span: unknown) => unknown;
  Coordinate: new (lat: number, lng: number) => unknown;
  CoordinateSpan: new (lat: number, lng: number) => unknown;
}

declare global {
  interface Window {
    mapkit?: MapKit;
    __ripMapKitReady?: () => void;
  }
}

let ready: Promise<MapKitSearch> | null = null;

/** Loads MapKit JS once and makes one US address search. Rejects when there's no token or it fails to load. */
function search(): Promise<MapKitSearch> {
  if (!TOKEN) return Promise.reject(new Error('No MapKit token'));
  ready ??= new Promise<MapKitSearch>((resolve, reject) => {
    const make = () => {
      const mk = window.mapkit;
      if (!mk) return reject(new Error('MapKit failed to load'));
      mk.init({ authorizationCallback: (done) => done(TOKEN) });
      resolve(
        new mk.Search({
          includeAddresses: true,
          includePointsOfInterest: false,
          includeQueries: false,
          includePhysicalFeatures: false,
          limitToCountries: 'US',
          // Contiguous US, so suggestions lean American (as on iOS).
          region: new mk.CoordinateRegion(new mk.Coordinate(39.5, -98.35), new mk.CoordinateSpan(30, 60)),
        }),
      );
    };
    if (window.mapkit) return make();
    window.__ripMapKitReady = make;
    const s = document.createElement('script');
    s.src = SCRIPT;
    s.crossOrigin = 'anonymous';
    s.async = true;
    s.dataset.callback = '__ripMapKitReady';
    s.dataset.libraries = 'services';
    s.onerror = () => {
      ready = null;
      reject(new Error('MapKit failed to load'));
    };
    document.head.appendChild(s);
  });
  return ready;
}

let seq = 0;

/** Up to five US address suggestions for a query (3+ characters), as iOS shows them. */
export async function suggest(query: string): Promise<Suggestion[]> {
  const s = await search();
  return new Promise((resolve, reject) => {
    s.autocomplete(
      query,
      (error, data) => {
        if (error) return reject(error instanceof Error ? error : new Error('Search failed'));
        resolve(
          (data.results ?? [])
            .map((r) => ({ title: r.displayLines[0] ?? '', subtitle: r.displayLines[1] ?? '', raw: r }))
            .filter((r) => r.title && (r.subtitle === '' || r.subtitle.includes('United States') || /, [A-Z]{2}\b/.test(r.subtitle)))
            .slice(0, 5)
            .map((r) => ({ ...r, id: `s${++seq}`, subtitle: r.subtitle.replace(', United States', '') })),
        );
      },
      { limitToCountries: 'US' },
    );
  });
}

/** The full address behind a suggestion; null when MapKit can't place it in a US state. */
export async function resolve(suggestion: Suggestion): Promise<ResolvedAddress | null> {
  const s = await search().catch(() => null);
  if (!s) return null;
  const place = await new Promise<MapKitPlace | null>((done) => {
    s.search(suggestion.raw, (error, data) => done(error ? null : (data.places?.[0] ?? null)), { limitToCountries: 'US' });
  });
  if (!place || place.countryCode !== 'US') return null;
  const region = stateCode(place.administrativeAreaCode ?? '') ?? stateCode(place.administrativeArea ?? '');
  if (!region) return null;
  const street = [place.subThoroughfare, place.thoroughfare].filter(Boolean).join(' ');
  return {
    line1: street || suggestion.title,
    city: place.locality ?? '',
    region,
    postalCode: place.postCode ?? '',
  };
}
