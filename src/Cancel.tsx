import { useEffect, useState } from 'react';
import { cancelBooking, getBooking } from './api';
import type { BookingInfo } from './api';
import { dateLabel, dur, range } from './format';

const MSG: Record<string, string> = {
  invalid: 'Este enlace no es válido.',
  notfound: 'No encontramos esta reserva. Puede que ya esté cancelada o que el enlace no sea válido.',
  toolate: 'Ya no se puede cancelar desde aquí. Escríbeme y lo vemos.',
  server: 'Algo ha fallado. Inténtalo de nuevo en un momento.',
};
const msg = (e: string) => MSG[e] ?? MSG.server;

export default function Cancel({ id, t }: { id: string; t: string }) {
  const [info, setInfo] = useState<BookingInfo | null>(null);
  const [hours, setHours] = useState(24);
  const [step, setStep] = useState<'view' | 'confirm' | 'done'>('view');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);

  useEffect(() => {
    getBooking(id, t)
      .then((r) => { if ('error' in r) setError(msg(r.error)); else { setInfo(r.booking); setHours(r.cancelHours); } })
      .catch(() => setError(msg('server')))
      .finally(() => setBusy(false));
  }, [id, t]);

  async function cancel() {
    setBusy(true); setError('');
    try {
      const r = await cancelBooking(id, t);
      if (!('error' in r)) { setStep('done'); return; }
      setError(msg(r.error)); setStep('view');
      if (r.error === 'toolate') setInfo((i) => (i ? { ...i, cancellable: false } : i));
    } catch { setError(msg('server')); }
    finally { setBusy(false); }
  }

  return (
    <main className="card">
      <header><h1>Tu clase</h1></header>
      {error && <p role="alert" className="error">{error}</p>}
      {busy && !info && !error && <p className="muted">Cargando tu reserva…</p>}
      {step === 'done' ? (
        <section>
          <svg className="ok" width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10" /><path d="m8 12 3 3 5-6" /></svg>
          <h2>Clase cancelada</h2>
          <p>Hemos liberado el hueco y recibirás la confirmación por correo.</p>
          <p className="muted">Si quieres otra hora, reserva una nueva con tu enlace personal.</p>
        </section>
      ) : info && (
        <section>
          <dl className="summary">
            <dt>Día</dt><dd>{dateLabel(info.date)}</dd>
            <dt>Hora</dt><dd>{range(info.time, info.minutes)}</dd>
            <dt>Duración</dt><dd>{dur(info.minutes)}</dd>
          </dl>
          {!info.cancellable && (
            <p className="muted">Faltan menos de {hours} horas para la clase, así que ya no se puede cancelar desde aquí. Escríbeme y lo vemos.</p>
          )}
          {info.cancellable && step === 'view' && (
            <>
              <p className="muted">Puedes cancelarla hasta {hours} horas antes de la clase. Para cambiar la hora, cancélala y reserva otra con tu enlace personal.</p>
              <button className="secondary danger" onClick={() => setStep('confirm')}>Cancelar clase</button>
            </>
          )}
          {info.cancellable && step === 'confirm' && (
            <>
              <p>¿Seguro que quieres cancelar esta clase?</p>
              <button className="primary danger" disabled={busy} onClick={cancel}>{busy ? 'Cancelando…' : 'Sí, cancelar clase'}</button>
              <button className="secondary" disabled={busy} onClick={() => setStep('view')}>No, mantenerla</button>
            </>
          )}
        </section>
      )}
    </main>
  );
}