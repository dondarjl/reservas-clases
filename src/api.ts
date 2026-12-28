import { API_URL } from './config';

// El código viaja en el enlace que compartes: https://.../?c=TU_CODIGO
export const code = new URLSearchParams(window.location.search).get('c') ?? '';

export type Days = Record<string, string[]>;
export type Booking = {
  minutes: number; date: string; time: string;
  name: string; email: string; subject: string; notes: string;
};
type Res<T> = ({ ok: true } & T) | { error: string; max?: number };

const get = <T>(extra: string) =>
  fetch(`${API_URL}?code=${encodeURIComponent(code)}${extra}`).then((r) => r.json() as Promise<Res<T>>);

export const getConfig = () => get<{ durations: number[] }>('&action=config');
export const getAvailability = (m: number) => get<{ days: Days }>(`&action=availability&minutes=${m}`);
export const book = (b: Booking) =>
  fetch(API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' }, // evita la petición previa (CORS)
    body: JSON.stringify({ code, ...b }),
  }).then((r) => r.json() as Promise<Res<{ meetLink: string | null; cancelHours: number }>>);

export type BookingInfo = { date: string; time: string; minutes: number; cancellable: boolean };
// Enlace de cancelación: se autentica con la firma (t), no con el código de acceso.
export const getBooking = (id: string, t: string) =>
  fetch(`${API_URL}?action=booking&id=${encodeURIComponent(id)}&t=${encodeURIComponent(t)}`)
    .then((r) => r.json() as Promise<Res<{ booking: BookingInfo; cancelHours: number }>>);
export const cancelBooking = (id: string, t: string) =>
  fetch(API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ action: 'cancel', id, t }),
  }).then((r) => r.json() as Promise<Res<object>>);