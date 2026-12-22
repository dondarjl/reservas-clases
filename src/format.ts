export const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
export const dur = (m: number) => {
  const h = Math.floor(m / 60), r = m % 60;
  return (h ? `${h} h` : '') + (h && r ? ' ' : '') + (r ? `${r} min` : '');
};
const day = (d: string, o: Intl.DateTimeFormatOptions) =>
  cap(new Intl.DateTimeFormat('es-ES', { ...o, timeZone: 'UTC' }).format(new Date(d + 'T12:00:00Z')));
export const dateLabel = (d: string) => day(d, { weekday: 'long', day: 'numeric', month: 'long' });
export const dateShort = (d: string) => day(d, { weekday: 'short', day: 'numeric', month: 'short' });
export const endTime = (t: string, m: number) => {
  const [h, mi] = t.split(':').map(Number);
  const e = h * 60 + mi + m;
  return `${String(Math.floor(e / 60)).padStart(2, '0')}:${String(e % 60).padStart(2, '0')}`;
};
export const range = (t: string, m: number) => `${t}-${endTime(t, m)}`;