import { useEffect, useState } from 'react';
import type { ChangeEvent } from 'react';
import { book, getAvailability, getConfig } from './api';
import type { Days } from './api';
import { BRAND } from './brand';
import Cancel from './Cancel';
import { dateLabel, dateShort, dur, range } from './format';

const ERRORS: Record<string, string> = {
  code: 'Este enlace no es válido. Pídeme uno nuevo.',
  invalid: 'Revisa los datos e inténtalo de nuevo.',
  unavailable: 'Ese horario acaba de ocuparse. Elige otro.',
  notallowed: 'Correo no autorizado. Revísalo o contacta conmigo.',
  badtext: 'No se admiten enlaces ni símbolos especiales en el nombre, la asignatura o los comentarios.',
  busy: 'Hoy ya se han hecho muchas reservas. Inténtalo mañana o contacta conmigo.',
  paused: 'Las reservas están en pausa temporalmente. Contacta conmigo.',
  server: 'Algo ha fallado. Inténtalo de nuevo en un momento.',
};
const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
type Theme = 'light' | 'dark';
const THEME_KEY = 'reservas-theme';
function initialTheme(): Theme {
  try {
    const t = localStorage.getItem(THEME_KEY);
    if (t === 'light' || t === 'dark') { document.documentElement.dataset.theme = t; return t; }
  } catch { /* sin almacenamiento */ }
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}
const WELCOME_KEY = 'reservas-welcome';
const seenWelcome = () => {
  try { return BRAND.showOnce && localStorage.getItem(WELCOME_KEY) === '1'; } catch { return false; }
};
const FORM_KEY = 'reservas-form';
const cache = new Map<number, { at: number; days: Days }>(); // disponibilidad reciente por duración
type Form = { name: string; email: string; subject: string; notes: string };
const savedForm = (): Form => {
  try { return { name: '', email: '', subject: '', ...JSON.parse(localStorage.getItem(FORM_KEY) ?? '{}'), notes: '' }; }
  catch { return { name: '', email: '', subject: '', notes: '' }; }
};
const msg = (e: string) => ERRORS[e] ?? ERRORS.server;



const Chevron = ({ dir }: { dir: 'l' | 'r' }) => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={dir === 'l' ? 'm15 18-6-6 6-6' : 'm9 18 6-6-6-6'} />
  </svg>
);

const times0 = (days: Days, d: string, am: boolean) => (days[d] ?? []).filter((t) => (t < '14:00') === am);

function Calendar({ days, value, onPick }: { days: Days; value: string; onPick: (d: string) => void }) {
  const keys = Object.keys(days).sort();
  const [ym, setYm] = useState(keys[0]?.slice(0, 7) ?? '');
  if (!keys.length) return <p className="muted">No quedan horarios disponibles para esta duración.</p>;
  const [y, m] = ym.split('-').map(Number);
  const lead = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7; // semana empieza en lunes
  const total = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const shift = (n: number) => setYm(new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7));
  return (
    <div className="cal">
      <div className="cal-head">
        <button className="icon" onClick={() => shift(-1)} disabled={ym <= keys[0].slice(0, 7)} aria-label="Mes anterior"><Chevron dir="l" /></button>
        <strong>{MONTHS[m - 1]} {y}</strong>
        <button className="icon" onClick={() => shift(1)} disabled={ym >= keys[keys.length - 1].slice(0, 7)} aria-label="Mes siguiente"><Chevron dir="r" /></button>
      </div>
      <div className="cal-grid">
        {['L', 'M', 'X', 'J', 'V', 'S', 'D'].map((d) => <span key={d} className="dow">{d}</span>)}
        {Array.from({ length: lead }, (_, i) => <span key={'b' + i} />)}
        {Array.from({ length: total }, (_, i) => {
          const d = `${ym}-${String(i + 1).padStart(2, '0')}`;
          return (
            <button key={d} className={'day' + (d === value ? ' on' : '')} disabled={!days[d]}
              onClick={() => onPick(d)} aria-label={dateLabel(d)}>{i + 1}</button>
          );
        })}
      </div>
    </div>
  );
}

function Booking() {
  const [durations, setDurations] = useState<number[]>([]);
  const [step, setStep] = useState(1);
  const [minutes, setMinutes] = useState(0);
  const [days, setDays] = useState<Days>({});
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [form, setForm] = useState(savedForm);
  const [meet, setMeet] = useState<string | null>(null);
  const [cancelHours, setCancelHours] = useState(24);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const [theme, setTheme] = useState<Theme>(initialTheme);
  const [welcome, setWelcome] = useState(() => !seenWelcome());
  const start = () => {
    try { localStorage.setItem(WELCOME_KEY, '1'); } catch { /* sin almacenamiento */ }
    setWelcome(false);
  };
  const toggleTheme = () => {
    const t: Theme = theme === 'dark' ? 'light' : 'dark';
    setTheme(t);
    document.documentElement.dataset.theme = t;
    try { localStorage.setItem(THEME_KEY, t); } catch { /* sin almacenamiento */ }
  };

  const loadConfig = () => {
    getConfig()
      .then((r) => ('error' in r ? setError(msg(r.error)) : setDurations(r.durations)))
      .catch(() => setError(msg('server')));
  };
  useEffect(loadConfig, []);
  useEffect(() => { document.querySelector<HTMLElement>('main h2')?.focus({ preventScroll: true }); }, [step, done]);

  async function loadDays(m: number) {
    const hit = cache.get(m);
    if (hit && Date.now() - hit.at < 60_000) { setDays(hit.days); setError(''); return true; }
    setBusy(true); setError('');
    try {
      const r = await getAvailability(m);
      if ('error' in r) { setError(msg(r.error)); return false; }
      cache.set(m, { at: Date.now(), days: r.days });
      setDays(r.days);
      return true;
    } catch { setError(msg('server')); return false; }
    finally { setBusy(false); }
  }

  async function pickDuration(m: number) {
    setMinutes(m); setDate(''); setTime('');
    if (await loadDays(m)) setStep(2);
  }

  async function confirm() {
    setBusy(true); setError('');
    try {
      const r = await book({ minutes, date, time, ...form });
      if (!('error' in r)) {
        setMeet(r.meetLink); setCancelHours(r.cancelHours); setDone(true);
        try { localStorage.setItem(FORM_KEY, JSON.stringify({ name: form.name, email: form.email, subject: form.subject })); } catch { /* sin almacenamiento */ }
        cache.clear();
        return;
      }
      if (r.error === 'unavailable') { cache.delete(minutes); await loadDays(minutes); setTime(''); setStep(3); }
      else if (['notallowed', 'badtext', 'invalid'].includes(r.error)) setStep(4); // para corregir los datos
      setError(r.error === 'limit'
        ? `Ya tienes ${r.max ?? 4} clases reservadas, que es el máximo. Cancela una con el enlace de su invitación o contacta conmigo.`
        : msg(r.error));
    } catch { setError(msg('server')); }
    finally { setBusy(false); }
  }

  const again = () => { setDone(false); setStep(1); setDate(''); setTime(''); setMeet(null); setError(''); setForm(savedForm()); };
  const next = Object.keys(days).sort().slice(0, 3).map((d) => ({ d, t: days[d][0] }));
  const parts = [['Mañana', times0(days, date, true)], ['Tarde', times0(days, date, false)]] as const;
  const set = (k: keyof typeof form) => (e: ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: e.target.value });
  const valid = form.name.trim().length > 1 && form.subject.trim().length > 0 && /^\S+@\S+\.\S+$/.test(form.email);
  const times = days[date] ?? [];

  return (
    <main className="card">
      <button className="theme" onClick={toggleTheme}
        aria-label={theme === 'dark' ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          {theme === 'dark'
            ? <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" /></>
            : <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />}
        </svg>
      </button>
      {welcome ? (
        <section className="welcome">
          {BRAND.logo
            ? <img src={BRAND.logo} alt="" width="64" height="64" />
            : (
              <svg width="64" height="64" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="3" y="4.5" width="18" height="16" rx="3" /><path d="M3 9.5h18M8 2.5v4M16 2.5v4M9 15l2.2 2.2L15.5 13" />
              </svg>
            )}
          <h1>{BRAND.name}</h1>
          <p className="muted">{BRAND.tagline}</p>
          <ul>{BRAND.points.map((p) => <li key={p}>{p}</li>)}</ul>
          <button className="primary" onClick={start}>{BRAND.button}</button>
        </section>
      ) : (
        <>
      <header>
        <h1>Reserva tu clase</h1>
        <p className="muted">Horas en horario de España</p>
        {!done && <div className="bar" aria-hidden="true"><i style={{ width: `${step * 20}%` }} /></div>}
      </header>
      {!done && step > 1 && (
        <p className="muted crumbs">{[dur(minutes), date && dateShort(date), time && range(time, minutes)].filter(Boolean).join(' · ')}</p>
      )}
      {error && <p role="alert" className="error">{error}</p>}

      {done ? (
        <section>
          <svg className="ok" width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10" /><path d="m8 12 3 3 5-6" /></svg>
          <h2 tabIndex={-1}>¡Clase reservada!</h2>
          <p>{dateLabel(date)}, {range(time, minutes)} ({dur(minutes)}).</p>
          <p className="muted">Te hemos enviado la invitación con el enlace de Google Meet a {form.email}.</p>
          <p className="muted">Puedes cancelar tu clase hasta {cancelHours} h antes desde el enlace de la invitación.</p>
          {meet && <a className="primary" href={meet} target="_blank" rel="noreferrer">Abrir Google Meet</a>}
          <button className="secondary" onClick={again}>Reservar otra clase</button>
        </section>
      ) : (
        <>
          {step > 1 && <button className="link" onClick={() => setStep(step - 1)}><Chevron dir="l" /> Atrás</button>}

          {step === 1 && (
            <section>
              <h2 tabIndex={-1}>¿Cuánto tiempo debe durar la clase?</h2>
              {!durations.length && !error && (
                <div className="chips" aria-busy="true">{Array.from({ length: 9 }, (_, i) => <span key={i} className="chip skeleton" />)}</div>
              )}
              <div className="chips">
                {durations.map((m) => (
                  <button key={m} className="chip" disabled={busy} onClick={() => pickDuration(m)}>{dur(m)}</button>
                ))}
              </div>
              {busy && <p className="muted">Buscando horarios…</p>}
              {!durations.length && error && <button className="secondary" onClick={() => { setError(''); loadConfig(); }}>Reintentar</button>}
            </section>
          )}

          {step === 2 && (
            <section>
              <h2 tabIndex={-1}>Elige un día</h2>
              {next.length > 0 && (
                <>
                  <p className="muted">Próximos huecos</p>
                  <div className="chips quick">
                    {next.map(({ d, t }) => (
                      <button key={d} className="chip" onClick={() => { setDate(d); setTime(t); setStep(4); }}>{dateShort(d)} · {t}</button>
                    ))}
                  </div>
                  <p className="muted">O elige otro día:</p>
                </>
              )}
              <Calendar days={days} value={date} onPick={(d) => { setDate(d); setTime(''); setStep(3); }} />
            </section>
          )}

          {step === 3 && (
            <section>
              <h2 tabIndex={-1}>Elige la hora de inicio</h2>
              <p className="muted">{dateLabel(date)} · {dur(minutes)}</p>
              {times.length === 0 && <p className="muted">No quedan horarios para ese día. Vuelve atrás y elige otro.</p>}
              {parts.map(([label, list]) => list.length > 0 && (
                <div key={label}>
                  <h3>{label}</h3>
                  <div className="times">
                    {list.map((t) => (
                      <button key={t} className="chip" onClick={() => { setTime(t); setStep(4); }}>{t}</button>
                    ))}
                  </div>
                </div>
              ))}
            </section>
          )}

          {step === 4 && (
            <section>
              <h2 tabIndex={-1}>Tus datos</h2>
              <label>Nombre<input maxLength={60} value={form.name} onChange={set('name')} autoComplete="name" /></label>
              <label>Correo electrónico<input type="email" value={form.email} onChange={set('email')} autoComplete="email" /></label>
              <label>Asignatura<input maxLength={80} value={form.subject} onChange={set('subject')} /></label>
              <label>Comentarios (opcional)<input maxLength={300} value={form.notes} onChange={set('notes')} /></label>
              <button className="primary" disabled={!valid} onClick={() => setStep(5)}>Continuar</button>
            </section>
          )}

          {step === 5 && (
            <section>
              <h2 tabIndex={-1}>Confirma tu reserva</h2>
              <dl className="summary">
                <dt>Día</dt><dd>{dateLabel(date)}</dd>
                <dt>Hora</dt><dd>{range(time, minutes)}</dd>
                <dt>Duración</dt><dd>{dur(minutes)}</dd>
                <dt>Alumno</dt><dd>{form.name} ({form.email})</dd>
                <dt>Asignatura</dt><dd>{form.subject}</dd>
                {form.notes && (<><dt>Comentarios</dt><dd>{form.notes}</dd></>)}
              </dl>
              <button className="primary" disabled={busy} onClick={confirm}>{busy ? 'Reservando…' : 'Confirmar reserva'}</button>
            </section>
          )}
        </>
      )}
        </>
      )}
    </main>
  );
}

const params = new URLSearchParams(window.location.search);
// Formatos: ?cancel=ID.FIRMA (actual) y ?cancel=ID&t=FIRMA (anterior, también si el correo escapó el & como &amp;)
const cancelParam = params.get('cancel');
const [cancelId, cancelSig] = cancelParam ? cancelParam.split('.') : [null, null];
const cancelToken = cancelSig ?? params.get('t') ?? params.get('amp;t') ?? '';

export default function App() {
  return cancelId ? <Cancel id={cancelId} t={cancelToken} /> : <Booking />;
}