export type Units = 'km' | 'mi';

export function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mm = h > 0 ? String(m).padStart(2, '0') : String(m);
  return `${h > 0 ? h + ':' : ''}${mm}:${String(sec).padStart(2, '0')}`;
}

export function formatDistance(meters: number | null, units: Units): string {
  if (meters == null) return '--';
  const v = units === 'km' ? meters / 1000 : meters / 1609.344;
  return v.toFixed(2);
}

export function formatPace(meters: number | null, seconds: number, units: Units): string {
  if (meters == null || meters < 30 || seconds <= 0) return '--';
  const unit = units === 'km' ? 1000 : 1609.344;
  const secPer = seconds / (meters / unit);
  if (!isFinite(secPer) || secPer > 60 * 60) return '--';
  const m = Math.floor(secPer / 60);
  const s = Math.round(secPer % 60);
  return `${m}:${String(s === 60 ? 59 : s).padStart(2, '0')}`;
}

export function formatDate(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
}

export function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}

export function haversine(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }): number {
  const R = 6371000;
  const toRad = (x: number) => (x * Math.PI) / 180;
  const dLat = toRad(b.latitude - a.latitude);
  const dLon = toRad(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.latitude)) * Math.cos(toRad(b.latitude)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export function makeId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}
