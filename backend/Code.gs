// Backend de reservas de clases particulares (Google Apps Script).
const CONFIG = {
  code: 'cambia-esto',              // mismo código que irá en el enlace (?c=...)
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
    timeMin: from.toISOString(), timeMax: to.toISOString(), items: [{ id: 'primary' }],
  });
  return res.calendars.primary.busy.map(b => [new Date(b.start).getTime(), new Date(b.end).getTime()]);
}

// Devuelve { 'yyyy-MM-dd': ['16:00', '16:15', ...] } con los inicios que permiten
// completar la clase entera, sin solaparse con nada ocupado.
function availability(minutes) {
  const now = new Date();
  const busy = getBusy(now, new Date(now.getTime() + CONFIG.daysAhead * 864e5));
  const earliest = now.getTime() + CONFIG.minNoticeHours * 36e5;
  const todayNoon = Utilities.parseDate(
    Utilities.formatDate(now, CONFIG.tz, 'yyyy-MM-dd') + ' 12:00', CONFIG.tz, 'yyyy-MM-dd HH:mm');
  const days = {};
  for (let i = 0; i < CONFIG.daysAhead; i++) {
    const day = new Date(todayNoon.getTime() + i * 864e5);
    const date = Utilities.formatDate(day, CONFIG.tz, 'yyyy-MM-dd');
    const dow = Number(Utilities.formatDate(day, CONFIG.tz, 'u')) % 7;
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

function doGet(e) {
  try {
    const p = e.parameter;
    if (p.code !== CONFIG.code) return json({ error: 'code' });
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
    if (b.code !== CONFIG.code) return json({ error: 'code' });
    const minutes = Number(b.minutes);
    const name = String(b.name || '').trim().slice(0, 100);
    const email = String(b.email || '').trim().slice(0, 120);
    const subject = String(b.subject || '').trim().slice(0, 200);
    const notes = String(b.notes || '').trim().slice(0, 1000);
    if (!name || !subject || !/^\S+@\S+\.\S+$/.test(email) || durationList().indexOf(minutes) < 0 ||
        !/^\d{4}-\d{2}-\d{2}$/.test(b.date) || !/^\d{2}:\d{2}$/.test(b.time)) {
      return json({ error: 'invalid' });
    }

    // El bloqueo hace que dos reservas simultáneas se procesen una detrás de otra.
    lock.waitLock(15000);
    if ((availability(minutes)[b.date] || []).indexOf(b.time) < 0) return json({ error: 'unavailable' });

    const start = Utilities.parseDate(b.date + ' ' + b.time, CONFIG.tz, 'yyyy-MM-dd HH:mm');
    const end = new Date(start.getTime() + minutes * 60000);
    const created = Calendar.Events.insert({
      summary: 'Clase particular — ' + name,
      description: 'Alumno: ' + name + ' (' + email + ')' +
        (subject ? '\nAsignatura: ' + subject : '') + (notes ? '\nComentarios: ' + notes : ''),
      start: { dateTime: start.toISOString(), timeZone: CONFIG.tz },
      end: { dateTime: end.toISOString(), timeZone: CONFIG.tz },
      attendees: [{ email: email, displayName: name }],
      conferenceData: {
        createRequest: { requestId: Utilities.getUuid(), conferenceSolutionKey: { type: 'hangoutsMeet' } },
      },
    }, 'primary', { conferenceDataVersion: 1, sendUpdates: 'all' });

    notifyTeacher(name, email, subject, notes, start, end, minutes, created);
    return json({ ok: true, date: b.date, time: b.time, minutes: minutes, meetLink: created.hangoutLink || null });
  } catch (err) {
    console.error(err);
    return json({ error: 'server' });
  } finally {
    try { lock.releaseLock(); } catch (x) {}
  }
}

function notifyTeacher(name, email, subject, notes, start, end, minutes, created) {
  const day = DAYS_ES[Number(Utilities.formatDate(start, CONFIG.tz, 'u')) % 7];
  const when = day + ' ' + Utilities.formatDate(start, CONFIG.tz, 'dd/MM/yyyy HH:mm') +
    '–' + Utilities.formatDate(end, CONFIG.tz, 'HH:mm');
  const body = [
    name + ' (' + email + ') ha reservado una clase.',
    'Cuándo: ' + when + ' (' + minutes + ' min, hora de Madrid)',
    subject ? 'Asignatura: ' + subject : '',
    notes ? 'Comentarios: ' + notes : '',
    created.hangoutLink ? 'Google Meet: ' + created.hangoutLink : '',
    created.htmlLink ? 'Evento: ' + created.htmlLink : '',
  ].filter(Boolean).join('\n');
  MailApp.sendEmail(Session.getEffectiveUser().getEmail(), 'Nueva clase: ' + name + ' — ' + when, body);
}