// Backend de reservas de clases particulares (Google Apps Script).
const CONFIG = {
  code: 'cambia-esto',              // mismo código que irá en el enlace (?c=...)
  siteUrl: 'https://dondarjl.github.io/reservas-clases/', // web publicada (para el enlace de cancelación)
  cancelHours: 24,                 // plazo para cancelar desde la web
  maxActivePerStudent: 4,          // reservas futuras simultáneas por alumno
  maxPerDay: 10,                   // reservas nuevas como máximo por día (entre todos)
  // Calendarios que se comprueban. 'primary' es el principal; añade aquí otros (universidad, trabajo...)
  // con su ID (Configuración del calendario > Integrar el calendario > ID del calendario).
  calendars: ['primary'],
  // Un evento de DÍA COMPLETO cuyo título contenga alguna de estas palabras bloquea esos días enteros
  // (sin distinguir mayúsculas ni tildes), aunque Google lo marque como "Libre".
  blockKeywords: ['vacaciones', 'no disponible', 'indisponible', 'bloqueado', 'bloqueo'],
  tz: 'Europe/Madrid',
  durations: { min: 60, max: 180, step: 15 }, // minutos
  startStep: 15,                   // cada cuántos minutos puede empezar una clase
  daysAhead: 60,                   // ventana de reserva
  minNoticeHours: 2,               // antelación mínima
  // 0 = domingo ... 6 = sábado; rangos [desde, hasta] en horas
  schedule: {
    0: [[10, 14], [16, 18]],
    1: [[16, 20]], 2: [[16, 20]], 3: [[16, 20]], 4: [[16, 20]], 5: [[16, 20]],
    6: [[10, 14], [16, 18]],
  },
};
const DAYS_ES = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

// Ejecútala una vez desde el editor si Google pide permisos.
function autorizar() {
  Calendar.CalendarList.list({ maxResults: 1 });
  MailApp.getRemainingDailyQuota();
}

function json(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
const pad = n => (n < 10 ? '0' : '') + n;
const hhmm = min => pad(Math.floor(min / 60)) + ':' + pad(min % 60);

function durationList() {
  const d = CONFIG.durations, out = [];
  for (let m = d.min; m <= d.max; m += d.step) out.push(m);
  return out;
}

function getBusy(from, to) {
  const res = Calendar.Freebusy.query({
    timeMin: from.toISOString(), timeMax: to.toISOString(), items: CONFIG.calendars.map(id => ({ id: id })),
  });
  let busy = [];
  CONFIG.calendars.forEach(id => {
    const c = res.calendars[id];
    // Si un calendario no se puede leer, se falla en lugar de ignorarlo (evitaría dobles reservas sin avisar).
    if (!c || (c.errors && c.errors.length)) throw new Error('No se puede leer el calendario ' + id);
    busy = busy.concat(c.busy || []);
  });
  return busy.map(b => [new Date(b.start).getTime(), new Date(b.end).getTime()]);
}

const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// Días completos bloqueados por eventos de día completo con una palabra clave en el título.
function blockedDates(now) {
  const keys = CONFIG.blockKeywords.map(norm);
  const out = {};
  const horizon = new Date(now.getTime() + CONFIG.daysAhead * 864e5);
  CONFIG.calendars.forEach(id => {
    let token;
    do {
      const page = Calendar.Events.list(id, {
        timeMin: now.toISOString(), timeMax: horizon.toISOString(),
        singleEvents: true, maxResults: 250, pageToken: token,
      });
      (page.items || []).forEach(ev => {
        if (ev.status === 'cancelled' || !ev.start || !ev.start.date) return; // solo eventos de día completo
        const title = norm(ev.summary);
        if (!keys.some(k => title.indexOf(k) >= 0)) return;
        // start.date es inclusivo y end.date exclusivo
        for (let d = new Date(ev.start.date + 'T12:00:00Z'), end = new Date(ev.end.date + 'T12:00:00Z'); d < end; d = new Date(d.getTime() + 864e5)) {
          out[d.toISOString().slice(0, 10)] = true;
        }
      });
      token = page.nextPageToken;
    } while (token);
  });
  return out;
}

// Devuelve { 'yyyy-MM-dd': ['16:00', '16:15', ...] } con los inicios que permiten
// completar la clase entera, sin solaparse con nada ocupado.
function availability(minutes) {
  const now = new Date();
  const busy = getBusy(now, new Date(now.getTime() + CONFIG.daysAhead * 864e5));
  const blocked = blockedDates(now);
  const earliest = now.getTime() + CONFIG.minNoticeHours * 36e5;
  const todayNoon = Utilities.parseDate(
    Utilities.formatDate(now, CONFIG.tz, 'yyyy-MM-dd') + ' 12:00', CONFIG.tz, 'yyyy-MM-dd HH:mm');
  const days = {};
  for (let i = 0; i < CONFIG.daysAhead; i++) {
    const day = new Date(todayNoon.getTime() + i * 864e5);
    const date = Utilities.formatDate(day, CONFIG.tz, 'yyyy-MM-dd');
    const dow = Number(Utilities.formatDate(day, CONFIG.tz, 'u')) % 7;
    if (blocked[date]) continue; // día completo bloqueado
    const times = [];
    (CONFIG.schedule[dow] || []).forEach(([from, to]) => {
      const base = Utilities.parseDate(date + ' ' + pad(from) + ':00', CONFIG.tz, 'yyyy-MM-dd HH:mm').getTime();
      for (let m = 0; from * 60 + m + minutes <= to * 60; m += CONFIG.startStep) {
        const s = base + m * 60000, e = s + minutes * 60000;
        if (s < earliest) continue;
        if (busy.some(([bs, be]) => bs < e && be > s)) continue;
        times.push(hhmm(from * 60 + m));
      }
    });
    if (times.length) days[date] = times;
  }
  return days;
}

// ---- Enlaces de cancelación firmados (HMAC) ----
function secret() {
  const props = PropertiesService.getScriptProperties();
  let s = props.getProperty('CANCEL_SECRET');
  if (!s) { s = Utilities.getUuid() + Utilities.getUuid(); props.setProperty('CANCEL_SECRET', s); }
  return s;
}
function sign(id) {
  return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(id, secret())).replace(/=+$/, '').slice(0, 32);
}
function validToken(id, t) {
  if (!/^[a-v0-9]{5,64}$/.test(String(id)) || typeof t !== 'string') return false;
  const good = sign(id);
  if (t.length !== good.length) return false;
  let diff = 0;
  for (let i = 0; i < good.length; i++) diff |= good.charCodeAt(i) ^ t.charCodeAt(i);
  return diff === 0;
}
const codeOk = c => CONFIG.code !== 'cambia-esto' && c === CONFIG.code; // rechaza el valor de ejemplo

function findBooking(id) {
  let ev;
  try { ev = Calendar.Events.get('primary', id); } catch (err) { return null; }
  if (!ev || ev.status === 'cancelled' || !ev.start || !ev.start.dateTime) return null;
  const start = new Date(ev.start.dateTime), end = new Date(ev.end.dateTime);
  return { ev: ev, start: start, end: end, minutes: Math.round((end - start) / 60000),
           cancellable: start.getTime() - Date.now() >= CONFIG.cancelHours * 36e5 };
}
function whenText(start, end) {
  const day = DAYS_ES[Number(Utilities.formatDate(start, CONFIG.tz, 'u')) % 7];
  return day + ' ' + Utilities.formatDate(start, CONFIG.tz, 'dd/MM/yyyy HH:mm') + '–' + Utilities.formatDate(end, CONFIG.tz, 'HH:mm');
}

// ---- Seguridad: lista de alumnos, texto libre, límites y pausa ----
// Propiedades del script (Configuración del proyecto > Propiedades de la secuencia de comandos):
//   ALLOWED_EMAILS   correos de los alumnos, separados por comas (sin ellos nadie puede reservar)
//   BOOKINGS_PAUSED  'true' para pausar las reservas al instante (las cancelaciones siguen funcionando)
const prop = k => PropertiesService.getScriptProperties().getProperty(k);
const paused = () => prop('BOOKINGS_PAUSED') === 'true';
function allowedEmails() {
  return String(prop('ALLOWED_EMAILS') || '').split(/[\s,;]+/).map(s => s.trim().toLowerCase()).filter(Boolean);
}

const cleanText = s => String(s || '').replace(/[\u0000-\u001F\u007F]+/g, ' ').replace(/\s+/g, ' ').trim();
const esc = s => s.replace(/&/g, '&amp;'); // la descripción del evento admite HTML; < y > ya están excluidos
// Detecta enlaces, dominios y direcciones escritos como texto (Calendar convierte en enlace las URL en texto plano).
function linkLike(s) {
  const t = s.replace(/(\d)\.([ªº])/g, '$1$2'); // «1.º Bachillerato» es válido
  return /(https?|ftp|file)\s*:|\/\/|www|@|\p{L}\.[\p{L}\d]|\d\.\p{L}/iu.test(t);
}
function textsOk(name, subject, notes) {
  return name.length > 0 && name.length <= 60 && /^\p{L}[\p{L}\p{M} .'’-]*$/u.test(name) &&
    subject.length > 0 && subject.length <= 80 && /^[\p{L}\p{N} .,;:()+\/&'’ªº¿?¡!-]+$/u.test(subject) &&
    notes.length <= 300 && /^[\p{L}\p{N} .,;:()+\/&'’ªº¿?¡!"“”%€#=*_-]*$/u.test(notes) &&
    !linkLike(name) && !linkLike(subject) && !linkLike(notes);
}

function alertTeacher(kind, detail) { // como máximo un aviso por hora y tipo, sin texto del atacante
  try {
    const props = PropertiesService.getScriptProperties(), key = 'ALERT_' + kind;
    if (Date.now() - Number(props.getProperty(key) || 0) < 36e5) return;
    props.setProperty(key, String(Date.now()));
    notifyTeacher('Aviso de seguridad: ' + kind, [detail, 'Si no esperabas esto, pausa las reservas con BOOKINGS_PAUSED=true y cambia el código de acceso.']);
  } catch (err) { console.error('Aviso', err); }
}

function activeBookings(email) { // reservas futuras de ese alumno
  const now = new Date(), horizon = new Date(now.getTime() + CONFIG.daysAhead * 864e5);
  let n = 0, token;
  do {
    const page = Calendar.Events.list('primary', { q: email, timeMin: now.toISOString(), timeMax: horizon.toISOString(),
      singleEvents: true, maxResults: 250, pageToken: token });
    (page.items || []).forEach(ev => {
      if (ev.status === 'cancelled' || String(ev.summary || '').indexOf('Clase particular') !== 0) return;
      if ((ev.attendees || []).some(a => String(a.email || '').toLowerCase() === email)) n++;
    });
    token = page.nextPageToken;
  } while (token);
  return n;
}
function dailyCount() {
  const today = Utilities.formatDate(new Date(), CONFIG.tz, 'yyyy-MM-dd'), p = String(prop('DAILY') || '').split('|');
  return { today: today, n: p[0] === today ? Number(p[1]) : 0 };
}
function bumpDaily() {
  const c = dailyCount();
  PropertiesService.getScriptProperties().setProperty('DAILY', c.today + '|' + (c.n + 1));
}

// Ejecútala desde el editor para ver el estado de la configuración (aparece en el registro de ejecución).
function comprobarConfiguracion() {
  console.log('Código de acceso: ' + (CONFIG.code === 'cambia-esto' ? 'SIN CAMBIAR (el backend rechaza todo)' : 'configurado'));
  console.log('Alumnos autorizados: ' + allowedEmails().length + (allowedEmails().length ? '' : ' (nadie podrá reservar)'));
  console.log('Reservas en pausa: ' + (paused() ? 'SÍ' : 'no'));
  console.log('Calendarios: ' + CONFIG.calendars.join(', ') + ' | Web: ' + CONFIG.siteUrl);
}

function doGet(e) {
  try {
    const p = e.parameter;
    if (p.action === 'booking') { // se autentica con la firma del enlace, no con el código de acceso
      if (!validToken(p.id, p.t)) return json({ error: 'invalid' });
      const b = findBooking(p.id);
      if (!b) return json({ error: 'notfound' });
      return json({ ok: true, cancelHours: CONFIG.cancelHours, booking: {
        date: Utilities.formatDate(b.start, CONFIG.tz, 'yyyy-MM-dd'),
        time: Utilities.formatDate(b.start, CONFIG.tz, 'HH:mm'),
        minutes: b.minutes, cancellable: b.cancellable } });
    }
    if (!codeOk(p.code)) return json({ error: 'code' });
    if (paused()) return json({ error: 'paused' });
    if (p.action === 'config') {
      return json({ ok: true, tz: CONFIG.tz, durations: durationList(), daysAhead: CONFIG.daysAhead });
    }
    if (p.action === 'availability') {
      const minutes = Number(p.minutes);
      if (durationList().indexOf(minutes) < 0) return json({ error: 'invalid' });
      return json({ ok: true, tz: CONFIG.tz, minutes: minutes, days: availability(minutes) });
    }
    return json({ error: 'invalid' });
  } catch (err) {
    console.error(err);
    return json({ error: 'server' });
  }
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    const b = JSON.parse(e.postData.contents);
    if (b.action === 'cancel') return cancelBooking(b, lock);
    if (!codeOk(b.code)) return json({ error: 'code' });
    if (paused()) return json({ error: 'paused' });
    const minutes = Number(b.minutes);
    const name = cleanText(b.name), email = String(b.email || '').trim().toLowerCase();
    const subject = cleanText(b.subject), notes = cleanText(b.notes);
    if (!name || !subject || !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email) || email.length > 120 || durationList().indexOf(minutes) < 0 ||
        !/^\d{4}-\d{2}-\d{2}$/.test(b.date) || !/^\d{2}:\d{2}$/.test(b.time)) {
      return json({ error: 'invalid' });
    }
    if (allowedEmails().indexOf(email) < 0) {
      alertTeacher('correo no autorizado', 'Se rechazó una reserva con un correo que no está en la lista de alumnos (ALLOWED_EMAILS).');
      return json({ error: 'notallowed' });
    }
    if (!textsOk(name, subject, notes)) {
      alertTeacher('texto rechazado', 'Se rechazó una reserva porque el nombre, la asignatura o los comentarios parecían contener enlaces o símbolos no permitidos.');
      return json({ error: 'badtext' });
    }

    // El bloqueo hace que dos reservas simultáneas se procesen una detrás de otra.
    lock.waitLock(15000);
    if (activeBookings(email) >= CONFIG.maxActivePerStudent) {
      alertTeacher('límite de reservas', 'Un alumno ha intentado superar el máximo de ' + CONFIG.maxActivePerStudent + ' reservas activas.');
      return json({ error: 'limit', max: CONFIG.maxActivePerStudent });
    }
    if (dailyCount().n >= CONFIG.maxPerDay) {
      alertTeacher('tope diario', 'Se ha alcanzado el máximo de ' + CONFIG.maxPerDay + ' reservas nuevas en un día.');
      return json({ error: 'busy' });
    }
    if ((availability(minutes)[b.date] || []).indexOf(b.time) < 0) return json({ error: 'unavailable' });

    const start = Utilities.parseDate(b.date + ' ' + b.time, CONFIG.tz, 'yyyy-MM-dd HH:mm');
    const end = new Date(start.getTime() + minutes * 60000);
    const id = Utilities.getUuid().replace(/-/g, ''); // id propio (a-v, 0-9) para poder firmar el enlace antes de crear el evento
    const link = CONFIG.siteUrl + '?cancel=' + id + '.' + sign(id); // un solo parámetro: no depende del &
    const created = Calendar.Events.insert({
      id: id,
      summary: 'Clase particular — ' + name,
      description: 'Alumno: ' + esc(name) + ' (' + email + ')\nAsignatura: ' + esc(subject) + (notes ? '\nComentarios: ' + esc(notes) : '') +
        '\n\nCancelar tu clase (hasta ' + CONFIG.cancelHours + ' h antes): ' + link,
      start: { dateTime: start.toISOString(), timeZone: CONFIG.tz },
      end: { dateTime: end.toISOString(), timeZone: CONFIG.tz },
      attendees: [{ email: email, displayName: name }],
      conferenceData: {
        createRequest: { requestId: Utilities.getUuid(), conferenceSolutionKey: { type: 'hangoutsMeet' } },
      },
    }, 'primary', { conferenceDataVersion: 1, sendUpdates: 'all' });

    bumpDaily();
    try { // un fallo del aviso no debe presentarse como fallo de la reserva
      notifyTeacher('Nueva clase: ' + name, [name + ' (' + email + ') ha reservado una clase.',
        'Cuándo: ' + whenText(start, end) + ' (' + minutes + ' min, hora de Madrid)', 'Asignatura: ' + subject,
        notes ? 'Comentarios: ' + notes : '', created.hangoutLink ? 'Google Meet: ' + created.hangoutLink : '',
        created.htmlLink ? 'Evento: ' + created.htmlLink : '']);
    } catch (err) { console.error('Aviso al profesor', err); }
    return json({ ok: true, date: b.date, time: b.time, minutes: minutes, cancelHours: CONFIG.cancelHours, meetLink: created.hangoutLink || null });
  } catch (err) {
    console.error(err);
    return json({ error: 'server' });
  } finally {
    try { lock.releaseLock(); } catch (x) {}
  }
}

function cancelBooking(b, lock) {
  if (!validToken(b.id, b.t)) return json({ error: 'invalid' });
  lock.waitLock(15000);
  const bk = findBooking(b.id);
  if (!bk) return json({ error: 'notfound' });
  if (!bk.cancellable) return json({ error: 'toolate', cancelHours: CONFIG.cancelHours });
  Calendar.Events.remove('primary', b.id, { sendUpdates: 'all' }); // Google avisa al alumno
  try {
    notifyTeacher('Clase cancelada: ' + bk.ev.summary, ['El alumno ha cancelado su clase desde el enlace.',
      bk.ev.summary, 'Era: ' + whenText(bk.start, bk.end), 'El hueco ya está libre.']);
  } catch (err) { console.error('Aviso de cancelación', err); }
  return json({ ok: true });
}

function notifyTeacher(subject, lines) {
  MailApp.sendEmail(Session.getEffectiveUser().getEmail(), subject, lines.filter(Boolean).join('\n'));
}