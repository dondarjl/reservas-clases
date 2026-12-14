# Reservas de clases particulares — contexto del proyecto

> **Para quien retome esto en una sesión nueva (Claude o yo mismo):** lee este archivo entero antes de hacer nada. Es la fuente de verdad del proyecto. Al terminar cada sesión, actualiza **Estado**, **Decisiones** y **Registro de sesiones**.

## 1. La idea

Web para que mis alumnos reserven clases particulares sin tener que escribirme ni cuadrar horas a mano. El alumno entra con un enlace, elige duración, día y hora entre mis huecos libres, deja sus datos y confirma. Se crea el evento en mi Google Calendar con enlace de Google Meet, el alumno recibe la invitación por correo y yo recibo el evento y un aviso.

Objetivos: (1) que me sea útil de verdad a mí y a mis alumnos; (2) que sea un proyecto personal a destacar. Prima la funcionalidad sobre la complejidad. Pocos alumnos (3-4). Coste 0 €. No habrá pagos de ningún tipo en la web.

## 2. Experiencia del alumno (en pasos)

1. **Duración:** elige cuánto dura la clase (duraciones definidas en la configuración; por definir, propuesta 60/90/120 min).
2. **Fecha:** calendario mensual; días sin disponibilidad deshabilitados.
3. **Hora:** botones con las horas de inicio posibles según la duración; si no hay, mensaje de que no quedan horarios ese día.
4. **Datos:** nombre y apellidos, correo, asignatura (opcional), comentarios (opcional).
5. **Confirmación:** resumen con fecha, hora y duración; al confirmar se reserva y se envían los correos.

Diseño minimalista tipo Calendly / Microsoft Bookings, responsive (móvil y ordenador). Horas siempre en **Europe/Madrid**, indicándolo en pantalla. Objetivo: reservar en menos de un minuto.

## 3. Reglas de disponibilidad

- Se parte de mi horario habitual y se descuenta todo lo ocupado en mi Google Calendar (clases, bloqueos, vacaciones).
- Los inicios se calculan **cada 30 minutos**, y solo se ofrecen los que permiten acabar la clase entera dentro del horario y sin tocar nada ocupado.
- Nunca dos reservas solapadas. Ejemplo: si hay clase el martes de 16:00 a 17:30, ese día se ofrece disponibilidad desde las 17:30.
- La disponibilidad pública no muestra datos personales ni clases de otros alumnos.
- Se vuelve a comprobar la disponibilidad justo antes de crear el evento.

Horario por defecto (Europe/Madrid): lunes a viernes 16:00–20:00; sábado y domingo 10:00–14:00 y 16:00–18:00; el resto ocupado. Se edita en el archivo de configuración.

## 4. Arquitectura (decidida)

- **Sin panel propio y sin base de datos** (se reconsiderará solo si el volumen de alumnos crece mucho). Mi Google Calendar es el panel: ver, mover, cancelar, bloquear franjas y vacaciones se hace allí, y la app lo respeta automáticamente.
- **Frontend estático en GitHub Pages** (repositorio propio).
- **Backend en Google Apps Script** (web app que se ejecuta en mi propia cuenta): calcula huecos, crea el evento con Meet e invita al alumno, y me envía el aviso por correo. Sin OAuth propio, sin tokens que caduquen, sin dominio.
- Cuotas de Apps Script en cuentas gmail.com: 5.000 eventos creados/día y 100 destinatarios de correo/día, de sobra para este uso.

## 5. Prototipo previo (referencia)

Se construyó y validó en local una versión con Next.js + Google Calendar API + OAuth: muestra huecos, crea el evento con Meet, el alumno recibe la invitación y cancelación, y el profesor recibe aviso por Gmail. Se usa como referencia: la lógica de huecos y la interfaz se portan a la nueva arquitectura. Lección aprendida: una cuenta de Google Calendar con otra zona horaria muestra los eventos en otro día/hora; hay que dejar la zona horaria del calendario en Madrid.

## 6. Decisiones

- Next.js con OAuth descartado para producción: el hosting estático no ejecuta backend, la app OAuth en modo Testing caduca el token cada 7 días y publicarla exige dominio propio y páginas de privacidad.
- GitHub Pages: sus normas no permiten usarlo como hosting gratuito para negocio online o SaaS comercial. Al no haber pagos en la web el riesgo es bajo, pero no es una garantía. Si hubiera problemas, mover el frontend a otro hosting estático gratuito.
- Reservas siempre en inicios de 30 minutos (aprobado).

- Posible v2: Next.js con base de datos y dominio propio, si el volumen de alumnos crece o se compra un dominio.

## 7. Riesgos anotados

- **Invitaciones a correos arbitrarios:** cualquiera con el enlace puede hacer que mi cuenta envíe una invitación a cualquier correo. Se acepta de momento. La cuota de 100 destinatarios/día limita el daño. Si la app escala o da problemas, cortar de raíz con una lista de correos autorizados.

## 8. Prueba técnica (validada el 2026-12-09)

- [x] Apps Script puede crear un evento con Google Meet e invitar al alumno por correo.
- [x] Una página estática puede llamar a la web app de Apps Script (CORS) y recibir los huecos.
- [x] Apps Script puede leer la disponibilidad (free/busy) de mi calendario y enviarme el aviso por correo.

## 9. Estado

- [x] Planificación, requisitos y reglas de disponibilidad
- [x] Prototipo Next.js + OAuth validado en local (huecos, reserva, Meet, invitación, aviso al profesor)
- [x] Decisión de arquitectura: frontend en GitHub Pages + backend en Apps Script
- [x] Prueba técnica de Apps Script (sección 8): todo funciona
- [x] Backend: huecos con duración variable y reserva con Meet (Apps Script, validado)
- [x] Frontend: pasos de reserva, calendario mensual, diseño responsive (Vite + React + TypeScript)
- [x] Configuración: duraciones y horario editables en `CONFIG` al inicio de `Code.gs`
- [x] Publicado en GitHub Pages (repositorio `reservas-clases`, despliegue automático con GitHub Actions)
- [ ] Probar con un alumno real
- [x] README para el portfolio (en inglés) y manual para alumnos (`MANUAL_ALUMNOS.md`, con marcadores de capturas)
- [X] Limpieza del prototipo Next.js: revocar el acceso de Google y borrar el cliente OAuth y `.env.local`

## 10. Registro de sesiones

- **2026-12-03/04:** planificación, esqueleto Next.js, Google Cloud, OAuth, prueba de reserva real, aviso al profesor por Gmail. Desfase de día resuelto (zona horaria del calendario).
- **2026-12-09:** valoración de la propuesta ampliada. Se descarta panel y base de datos, se aprueba la regla de solapes en pasos de 30 min y se decide migrar a GitHub Pages + Apps Script.
- **2026-12-09 (después):** prueba técnica de Apps Script superada en todos los puntos (evento con Meet, invitación, aviso por correo, lectura de ocupado y llamada desde página estática). Siguiente: construir el backend definitivo y el frontend.
- **2026-12-09 (después):** backend definitivo y frontend validados; mejoras de interfaz (próximos huecos, franjas mañana/tarde, datos recordados, resumen de lo elegido), corregido un error de mayúsculas en la confirmación; revisión con el detector de Impeccable sin hallazgos; web publicada en GitHub Pages y funcionando.
- **2026-12-13:** modo claro/oscuro con interruptor, iconos y estados de carga, `index.html` (idioma, título, noindex, sin parpadeo del tema), favicon propio, LICENSE y capturas del README. Pendiente: limpieza del prototipo antiguo (revocar acceso y cerrar proyecto de Google Cloud), código de acceso en propiedades del script, capturas del manual y lanzamiento con alumnos.