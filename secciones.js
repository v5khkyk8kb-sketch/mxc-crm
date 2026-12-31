'use strict';
/* Secciones del menú lateral: Claudio (avisos y ramas), Bandeja (WhatsApp·Instagram·Facebook·TikTok), Mails, Meta Ads, Instagram.
   Usa las funciones de app.js (h, S, EMP, POR_ID, nota, cambiar, tareaFila, ...). Se carga DESPUÉS de app.js.
   Qué es real hoy: todo lo que sale del historial migrado y de lo que cargues en el CRM.
   Qué todavía NO está conectado en vivo: recibir/mandar mensajes solos, Meta Ads, TikTok, Facebook (Fase 2/3/5). */

const CANALES = { mercadolibre: ['Mercado Libre', 'cart'], whatsapp: ['WhatsApp', 'message'], instagram: ['Instagram', 'instagram'], facebook: ['Facebook', 'facebook'], tiktok: ['TikTok', 'tiktok'], mail: ['Mail', 'mail'], telefono: ['Llamada', 'phone'], nota: ['Nota', 'sliders'] };
const icCanal = k => h('span', { class: 'canal-ic canal-' + k }, ico((CANALES[k] || [0, 'message'])[1], 16));
const EN_VIVO = {}; // ningún canal está conectado en vivo todavía
const CL = () => (S.claudio = S.claudio || { nombre: 'Claudio', res: {}, prio: {} });
const todosMsgs = () => (seed.mensajes || []).concat(S.mensajes || []);
const ENTRANTE = /respondi|pidi[óo]|dijo|contest|^["“']|me pas|lo pas[óo] a|escribi[óo]/i;
const NUESTRO = /^(Mandado:|\[)/;   // "Mandado: …" (registrado desde el CRM) y "[PDF…]" son textos nuestros aunque digan "me pasás" o "contestá"
const dirEf = m => m.direccion === 'in' ? 'in' : m.direccion === 'interno' ? 'int' : !m.externo_id && !/^n\d/.test(String(m.id)) && !NUESTRO.test(m.resumen || '') && ENTRANTE.test(m.resumen || '') ? 'in' : 'out';   // lo enviado por el CRM/sync (con externo_id) es texto real nuestro: no se infiere
// "pidió catálogo -> catálogo enviado": ya se le respondió, no cuenta como pendiente (salvo que diga PENDIENTE)
const atendido = m => /->.*(enviad|ofrec[ií]|pregunt[eé]|ped[ií]|dije|recontactar)/i.test(m.resumen || '') && !/PENDIENTE/.test(m.resumen || '');
const infer = m => m.direccion === 'out' && dirEf(m) === 'in';
const textoSinRaya = t => t.replace(/\n?---\n?/g, '\n\n');
const soloDigitos = t => String(t || '').replace(/\D/g, '');

/* ---------- hilos (una conversación por empresa, todos los canales) ---------- */
let HILOS_CACHE = null, RES_VER = 0;   // hilos() se pedía ~6 veces por pantalla: se reusa mientras no cambie nada
function hilos() {
  const firma = (seed.mensajes || []).length + ':' + (S.mensajes || []).length + ':' + POR_ID.size + ':' + RES_VER + ':' + ((S.mensajes || []).slice(-1)[0] || {}).id;
  if (HILOS_CACHE && HILOS_CACHE.firma === firma) return HILOS_CACHE.l;
  const l = hilosCalc(); HILOS_CACHE = { firma, l }; return l;
}
const minuto = m => String(m.fecha || '').slice(0, 16), ordenId = m => typeof m.id === 'number' ? m.id : Number.MAX_SAFE_INTEGER;
function hilosCalc() {
  const por = new Map();
  for (const m of todosMsgs()) { let l = por.get(m.empresa_id); if (!l) por.set(m.empresa_id, l = []); l.push(m); }
  return [...por].map(([id, l]) => {
    const e = POR_ID.get(id); if (!e) return null;
    // las fechas llegan al minuto: en el mismo minuto manda el orden en que se guardaron (30/12)
    l.sort((a, b) => minuto(b).localeCompare(minuto(a)) || ordenId(b) - ordenId(a));
    const reales = l.filter(m => m.canal !== 'nota'), u = reales[0] || l[0];
    const res = CL().res[claveHilo(id, u)];   // "Resuelto" en la Bandeja: vale hasta que el cliente escriba de nuevo
    return { e, msgs: l, ult: u, ultDir: (dirEf(u) === 'in' && atendido(u)) || (res && res.est === 'hecho') || u.historico ? 'out' : dirEf(u), canales: [...new Set(reales.map(m => m.canal))] };
  }).filter(Boolean).sort((a, b) => (b.ult.fecha || '').localeCompare(a.ult.fecha || ''));
}
const claveHilo = (id, u) => 'hilo:' + id + ':' + String((u && u.fecha) || '').slice(0, 16);
// Bandeja → "Resuelto": no necesita respuesta (un "gracias", un ok). Si vuelve a escribir, reaparece como sin responder.
function resolverHilo(id, siguiente) {
  const hl = hilos().find(x => x.e.id === id); if (!hl) return;
  if (hl.ultDir !== 'in') return toast('Esta conversación no espera respuesta');
  const l = listaHilos.actual || [], i = l.findIndex(x => x.e.id === id), prox = siguiente && (l.slice(i + 1).find(x => x.ultDir === 'in') || null);
  resolver(claveHilo(id, hl.ult), 'hecho');
  avisos().filter(a => a.emp === id && a.key.startsWith('resp:')).forEach(a => resolver(a.key, 'hecho'));   // y su aviso de "respondió" en Claudio (nunca el de Falta pago ni un seguimiento)
  toast('Marcada como resuelta');
  location.hash = prox ? '#/hilo/' + prox.e.id : '#/bandeja';
  if (!prox) ruta();
}
const atendible = e => e && !e.no_contactar;

/* ---------- Claudio: avisos con prioridad ---------- */
const P0 = /(?<![a-záéíóúüñ])(reclam|rot[oa]s?(?![a-záéíóúüñ])|quemad|denunci|estaf|defectuos|peligro|enojad|devoluci|devolv|reembols|garant[ií]a|mal estado|lastim)/i;   // con límite de palabra: "rotación" o "derrota" no son reclamo
const P3 = /bot|gracias|lo tendremos presente|RESPONDI[ÓO] NO|no tienen lugar|no interesad|sin acci[óo]n|audio/i;
const COMPRA_RE = '(?<![a-záéíóúüñ])(compr(a|á|ar|o|ó|é|e|as|amos|aría|aria|arlo|arla|aremos)(?![a-záéíóúüñ])|cotizaci|presupuesto|comprobante|transfer|pagar|reserv(a|ar|o|é|amos|arlo|arla)(?![a-záéíóúüñ])|pidi[óo]|pas[aá]me|mand[aá]me)';   // "comprendo" / "reservado" no cuentan
const P1 = new RegExp(COMPRA_RE + '|PENDIENTE', 'i');
const FUERTE = new RegExp(COMPRA_RE + '|PENDIENTE', 'i');
function prioDe(texto) {
  if (P0.test(texto)) return 0; if (/audio/i.test(texto)) return 2;
  if (P1.test(texto)) return /gracias/i.test(texto) && !FUERTE.test(texto) ? 3 : 1;
  return P3.test(texto) ? 3 : 2;
}
const RAZON = {
  0: t => `Tiene palabras de reclamo o problema ("${(t || '').slice(0, 60)}"). Atendelo vos, no el bot.`,
  1: t => /PENDIENTE/.test(t || '') ? 'Quedó algo prometido sin mandar (PENDIENTE). Cumplirlo primero.' : 'Pidió algo o muestra intención de compra: conviene responder rápido.',
  2: () => 'Consulta o respuesta que espera una contestación tuya.',
  3: () => 'Respuesta automática, agradecimiento o "no": baja urgencia.' };

function avisos() {
  const c = CL(), t = hoy(), out = [];
  for (const hl of hilos()) {
    const e = hl.e; if (!atendible(e)) continue;
    const u = hl.ult, txt = u.resumen || '', pend = /PENDIENTE/.test(txt);
    if (hl.ultDir === 'in' || pend) {
      const p = prioDe(txt), ml = u.canal === 'mercadolibre', compra = ml && /^Compra\b/.test(txt);   // una compra de ML no es "respondió": es una venta nueva
      // ventana de 24 h de WhatsApp / Instagram / Facebook: pasado ese tiempo solo se puede mandar una plantilla
      let pv = p, ventana = '';
      if (hl.ultDir === 'in' && ['whatsapp', 'instagram', 'facebook'].includes(u.canal) && u.fecha) {
        const h = (Date.now() - Date.parse(String(u.fecha).replace(' ', 'T') + (String(u.fecha).length <= 16 ? ':00' : '') + '-03:00')) / 36e5;
        if (h >= 18 && h < 24) { pv = h >= 20 ? 0 : Math.min(p, 1); ventana = `⏳ Quedan ${Math.max(1, Math.round(24 - h))} h para contestarle libre por ${(CANALES[u.canal] || [u.canal])[0]}. `; }
        else if (h >= 24 && u.canal === 'whatsapp') ventana = 'La ventana de 24 h se cerró: por WhatsApp solo se puede mandar una plantilla. ';
      }
      out.push({ key: 'resp:' + e.id + ':' + (u.fecha || u.id), emp: e.id, p: pv, ventana: !!ventana, tipo: compra ? 'Compra' : pend && hl.ultDir !== 'in' ? 'Pendiente' : ml && /^Mensaje\b/.test(txt) ? 'Escribió' : ml && /^Pregunta\b/.test(txt) ? 'Pregunta' : 'Respondió', canal: u.canal, fecha: u.fecha, texto: txt,
        razon: compra ? 'Compró en Mercado Libre. Confirmá que está todo bien y avisale del envío.' : ventana + RAZON[p](txt) });
    }
  }
  for (const x of S.tareas) {
    if (x.hecha || !x.vence || x.vence >= t) continue;
    const e = POR_ID.get(x.empresa_id); if (e && !atendible(e)) continue;
    out.push({ key: 'tarea:' + x.id, emp: x.empresa_id, tarea: x, p: 2, tipo: 'Tarea vencida', canal: x.canal, fecha: x.vence, texto: x.titulo, razon: `Vencida hace ${dias(x.vence)} días: ${x.titulo}` });
  }
  const conMsgIn = new Set(out.filter(a => a.tipo !== 'Tarea vencida').map(a => a.emp));
  // Seguimiento en secuencia: cuenta los mensajes que le mandamos desde su última respuesta (el 1º es el catálogo u oferta).
  // 1 enviado → toque 1 a los 3 días · 2 → toque 2 a los 7 · 3 → último toque a los 14 · 4 o más → proponer cerrar a los 7.
  const segs = infoSeguimientos();
  for (const e of EMP) {
    if (!SEG_ETAPAS.includes(e.etapa) || !atendible(e) || conMsgIn.has(e.id)) continue;
    const s = segs.get(e.id);
    if (!s) {   // sin mensajes registrados: se usa la fecha de último contacto, como antes
      if (!e.ultimo_contacto || dias(e.ultimo_contacto) < 3) continue;
      out.push({ key: 'seg:' + e.id + ':t1:' + e.ultimo_contacto.slice(0, 10), emp: e.id, p: 2, tipo: 'Seguimiento', toque: 1, canal: null, fecha: e.ultimo_contacto, texto: e.etapa, razon: `${e.etapa} hace ${dias(e.ultimo_contacto)} días y no contestó: toque 1 de 3.` });
      continue;
    }
    const d = dias(s.ult), toque = Math.min(s.n, 4), espera = [0, 3, 7, 14, 7][toque];
    if (d < espera) continue;
    // lo que ya marcaste "Resuelto" o "Mañana" con el aviso viejo (antes de la secuencia) se respeta
    const viejo = Object.entries(c.res).some(([k, r]) => k.startsWith('seg:' + e.id + ':' + e.etapa + ':') && (r.est === 'hecho' || (r.est === 'pospuesto' && r.hasta > t)) && String(r.fecha || '') >= s.ult.slice(0, 10));
    if (viejo) continue;
    const base = { emp: e.id, canal: s.canal, fecha: s.ult, texto: e.etapa, toque };
    if (toque >= 4) out.push({ ...base, key: 'seg:' + e.id + ':cierre:' + s.ult.slice(0, 10), p: 3, tipo: 'Cerrar', razon: `${s.n - 1} seguimientos sin respuesta (el último hace ${d} días). Pasalo a Perdido o pausalo 60 días para no insistir de más.` });
    else out.push({ ...base, key: 'seg:' + e.id + ':t' + toque + ':' + s.ult.slice(0, 10), p: 2, tipo: 'Seguimiento',
      razon: toque === 3 ? `Último toque: ${s.n - 1} seguimientos sin respuesta (el último hace ${d} días). Mensaje corto de cierre.` : `${e.etapa}: toque ${toque} de 3. Hace ${d} días que no contesta${toque === 2 ? ' al primer seguimiento' : ''}.` });
  }
  // Perdido "por ahora" (precio, no es momento, compró a otro, sin respuesta): vuelve a Claudio en la fecha de reactivación
  for (const e of EMP) {
    const ra = e.etapa === 'Perdido' && !e.no_contactar && e.campos && e.campos.reactivar_en;
    if (ra && ra <= t && atendible(e)) out.push({ key: 'reactivar:' + e.id + ':' + ra, emp: e.id, p: 2, tipo: 'Reactivar', canal: null, fecha: ra, texto: (e.campos.perdido || {}).motivo || '',
      razon: `Lo diste por perdido (${(e.campos.perdido || {}).motivo || 'sin motivo'}) el ${fmtF((e.campos.perdido || {}).fecha || '')}. Es buen momento para volver a escribirle.` });
  }
  // recompra: entre 30 y 60 días después de entregado (y sin otra compra después), recordarle que tiene 10% en la próxima
  for (const v of S.ventas || []) if (v.estado === 'Entregado' && v.entregado_en && v.pago !== 'Mercado Libre') {
    const d = Math.round((Date.parse(t + 'T12:00') - Date.parse(String(v.entregado_en).slice(0, 10) + 'T12:00')) / 864e5), e = POR_ID.get(v.empresa_id);
    const otraDespues = (S.ventas || []).some(x => x.empresa_id === v.empresa_id && x.id !== v.id && x.estado !== 'Cancelado' && String(x.fecha || '') > String(v.fecha || ''));
    if (d >= 30 && d <= 60 && !otraDespues && e && atendible(e) && !esRevendedor(e)) out.push({ key: 'recompra:' + v.id, emp: v.empresa_id, p: 2, tipo: 'Recompra', canal: null, fecha: String(v.entregado_en).slice(0, 10), texto: resumenItems(v.items),
      razon: `Compró ${resumenItems(v.items)} hace ${d} días: preguntale qué tal le fue; si responde bien, contale que tiene ${PRECIO.recompra}% en su próxima compra.` });
  }
  // posventa: después de entregado, siempre (regla de MXC: "te llegó bien?" + reseña). No Mercado Libre, que maneja sus calificaciones
  for (const v of S.ventas || []) if (v.estado === 'Entregado' && v.entregado_en && v.pago !== 'Mercado Libre') {
    const d = Math.round((Date.parse(t + 'T12:00') - Date.parse(String(v.entregado_en).slice(0, 10) + 'T12:00')) / 864e5), e = POR_ID.get(v.empresa_id);
    if (d >= 1 && d <= 30 && e && atendible(e)) out.push({ key: 'posventa:' + v.id, emp: v.empresa_id, p: 2, tipo: 'Posventa', canal: null, fecha: String(v.entregado_en).slice(0, 10), texto: resumenItems(v.items), razon: `Le entregaste ${resumenItems(v.items) || 'su pedido'} hace ${d} ${d === 1 ? 'día' : 'días'}: preguntale si le llegó bien y, si le gustó, pedile una reseña en Google Maps.` });
  }
  for (const v of S.ventas || []) if (v.estado === 'Falta pago') out.push({ key: 'pago:' + v.id, emp: v.empresa_id, p: 1, tipo: 'Pago', canal: null, fecha: v.fecha, texto: 'Falta pago ' + v.cliente, razon: `Venta de ${v.cliente} esperando el pago (${pesos(v.total)}).` });
  return out.filter(a => {
    const r = c.res[a.key]; if (r && (r.est === 'hecho' || (r.est === 'pospuesto' && r.hasta > t))) return false; return true;
  }).map(a => ({ ...a, p: c.prio[a.key] ?? a.p, corregida: c.prio[a.key] != null })).sort((a, b) => a.p - b.p || (b.fecha || '').localeCompare(a.fecha || ''));
}
const SEG_ETAPAS = ['Consultó precio', 'Armando el pedido', 'Precios enviados'];
let SEG_CACHE = null;
function infoSeguimientos() {   // empresa → { n: mensajes nuestros desde su última respuesta, ult: fecha del último, canal: por dónde fue }
  const ms = todosMsgs(), firma = ms.length + ':' + (S.mensajes || []).length;
  if (SEG_CACHE && SEG_CACHE.firma === firma) return SEG_CACHE.mapa;
  const porEmp = new Map();
  for (const m of ms) { if (m.empresa_id == null || !m.fecha || m.canal === 'nota') continue; let l = porEmp.get(m.empresa_id); if (!l) porEmp.set(m.empresa_id, l = []); l.push(m); }
  const mapa = new Map();
  for (const [id, l] of porEmp) {
    l.sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)));
    let n = 0, ult = null, canal = null;
    for (const m of l) { const d = dirEf(m); if (d === 'in') { n = 0; ult = null; canal = null; } else if (d === 'out') { n++; ult = String(m.fecha); canal = m.canal; } }
    if (n) mapa.set(id, { n, ult, canal });
  }
  SEG_CACHE = { firma, mapa };
  return mapa;
}
function claudioGuardar(key) {
  guardar();
  if (!db || !CL().enBase) return;
  const c = CL(), r = c.res[key], p = c.prio[key];
  db.from('claudio_estado').upsert({ clave: key, estado: r ? r.est : null, hasta: r && r.hasta ? r.hasta : null, prio: p === undefined ? null : p, actualizado: new Date().toISOString() })
    .then(({ error }) => error && toast('No se guardó en la base: ' + error.message));
}
// al mandar un mensaje desde un aviso: el de cobro vuelve en 3 días si no pagó; el de tarea vencida cierra la tarea
function cerrarAvisoTrasEnviar(e, key) {
  if (/^pago:/.test(key)) resolver(key, 'pospuesto', { hasta: sumar(hoy(), 3) });
  else { resolver(key, 'hecho'); if (/^tarea:/.test(key)) { const t = S.tareas.find(x => 'tarea:' + x.id === key); if (t && !t.hecha) { t.hecha = true; guardar(); } } }
  trasEnviar(e, key);
}
function resolver(key, est, extra) { RES_VER++; CL().res[key] = { est, fecha: ahora(), ...extra }; claudioGuardar(key); }

/* ---------- borradores de Claudio: solo datos confirmados, sin precios ni descuentos en el primer contacto ---------- */
function borrador(a) {
  const e = POR_ID.get(a.emp) || {}, rev = esRevendedor(e);
  const nom = (typeof nomCorto === 'function' ? nomCorto(e) : '').split(' ')[0], perf = a.texto ? a.texto.replace(/^\d+× /, '').split(',')[0].replace(/^MXC /, '') : 'perfume';
  if (a.tipo === 'Compra') return 'Gracias por tu compra! 💙 Cualquier duda con tu pedido me escribís por acá.';
  if (a.tipo === 'Pregunta' || a.tipo === 'Escribió') return 'Buenas! 😊 Qué fragancia te interesaba?';   // /hola (aprobada): una sola pregunta, sin precios si no los pidió
  if (a.tipo === 'Pendiente') return 'Buenas! Te mando ahora lo que quedó pendiente 🙌';
  if (a.tipo === 'Reactivar') return rev ? 'Hola! Cómo va? Hace un tiempo hablamos de los precios por mayor. Siguen interesados? 🙌' : 'Buenas! Te quedaste con ganas del perfume? 😊';
  if (a.tipo === 'Recompra') return 'Buenas' + (nom ? ' ' + nom : '') + '! Qué tal te fue con el ' + perf + '? 💙';   // aprobado: primero preguntar; el 10% recién si responde bien
  if (a.tipo === 'Posventa') return 'Buenas' + (nom ? ' ' + nom : '') + '! Te llegó bien el perfume? 😊';   // aprobado: después, si le gustó, pedir la reseña en Google Maps
  if (a.tipo === 'Pago') return '¡Hola! 😊 ¿Pudiste hacer la transferencia? Apenas nos mandes el comprobante, pasamos tu pedido a logística 🚚 ' + (llegaHoy() ? 'Si lo confirmás antes de las 13 h, ¡sale hoy mismo!' : 'Si lo confirmás hoy, sale ' + proxRepartoTxt() + '.');   // bot/mensaje-transferencia.md
  if (a.tipo === 'Seguimiento' || a.tipo === 'Cerrar') {
    const n = typeof nomCorto === 'function' ? nomCorto(e) : '', hola = 'Hola' + (n && n !== 'ustedes' ? ' ' + n : '') + '!';
    const cosa = e.etapa === 'Precios enviados' ? 'los precios por mayor' : e.etapa === 'Armando el pedido' ? 'el pedido' : 'lo que te pasé';
    if (a.tipo === 'Cerrar' || a.toque >= 3) return hola + ' Último mensaje para no molestar 🙌 Si más adelante te interesa, me escribís por acá.';
    if (!rev && a.toque === 1) return 'Buenas! Te quedaste con alguna duda del perfume? 😊';   // /seguimiento (aprobada)
    if (a.toque === 2) return hola + ' Te escribo de nuevo por ' + cosa + '. Te quedó alguna duda?';
    return hola + ' Pudieron ver ' + cosa + '? Cualquier duda me escriben 🙌';
  }
  if (a.tipo === 'Tarea vencida') return 'Buenas! Cómo va? Te escribo para retomar lo que hablamos 🙌';
  // si escribió algo concreto, el borrador contesta eso con una respuesta guardada aprobada (nunca en un reclamo, que lo ve una persona)
  if (a.tipo === 'Respondió' && a.p !== 0) { const r = respuestaPara(a.texto, rev); if (r) return r; }
  if (a.p === 3) return 'Gracias! Cualquier cosa me escribís 🙌';
  if (rev) return 'Por mayor salen ' + pesos(PRECIO.mayorista) + ' cada uno desde ' + PRECIO.mayoristaDesde + ', mezclando las fragancias que quieras 📦 Para revender o para regalos?';   // /mayor (aprobada)
  return 'Buenas! 😊 Qué fragancia te interesaba?';
}
/* Qué respuesta guardada le corresponde a lo que escribió el cliente (11/12). Solo textos aprobados (PLANTILLAS, de
   ventas/respuestas-guardadas.md): no se inventa precio ni plazo. Es un borrador: se manda solo si vos lo tocás. */
function respuestaPara(t, rev) {
  t = String(t || ''); if (!t) return null;
  if (/(me lleg[oó]|me llegaron|ya lleg[oó]|lleg[oó] (bien|perfecto|todo))/i.test(t)) return PLANTILLAS['Gracias'];   // le llegó: gracias + reseña en Google Maps
  if (rev || /(por mayor|mayorista|revend|para (mi|el|nuestro) local)/i.test(t)) return PLANTILLAS['Por mayor'];
  if (/(original|imitaci|r[eé]plica|truch)/i.test(t)) return PLANTILLAS['Originales?'];
  if (/(cu[aá]nto dura|duraci[oó]n|dura (mucho|bastante|todo))/i.test(t)) return PLANTILLAS['Duración'];
  if (/garant[ií]a/i.test(t)) return PLANTILLAS['Garantía'];
  if (/(retir|tienen local|d[oó]nde (est[aá]n|quedan))/i.test(t)) return PLANTILLAS['Retiro'];
  if (/(c[oó]mo (pago|se paga|te pago)|formas? de pago|aceptan|tarjeta|mercado ?pago|abitab|redpagos)/i.test(t)) return PLANTILLAS['Pago'];
  if (/(precio|cu[aá]nto (sale|salen|cuesta|cuestan|est[aá]|vale)|valor|\$)/i.test(t)) return PLANTILLAS['Precio'];
  if (/(env[ií]o|env[ií]an|me llega|llegan a|delivery)/i.test(t))
    return /(interior|salto|paysand|rivera|colonia|tacuaremb|durazno|florida|minas|treinta y tres|rocha|artigas|melo|mercedes|fray bentos|san jos[eé]|young|carmelo)/i.test(t) ? PLANTILLAS['Interior'] : PLANTILLAS['Envío'];
  if (/(lo quiero|los quiero|me lo llevo|me los llevo|quiero (uno|dos|el|la|los|1|2))/i.test(t)) return PLANTILLAS['Cerrar'];
  return null;
}
/* De qué perfume habla el cliente y cuánto stock hay (11/12): el stock es el de la planilla, que se lee cada 30 min */
const PERF_RX = [['MXC-INV', /invictus/i], ['MXC-PHA', /phantom/i], ['MXC-SAU', /sauvage/i], ['MXC-POL', /polo\s*blue/i], ['MXC-ADG', /(\ba(cq|q|g)ua\s*di\s*gi[oòó]|\b(di|de)\s+gi[oòó])(?!ia|r)/i], ['MXC-OLY', /olymp[eé]a/i],
  ['MXC-MYW', /my\s*way/i], ['MXC-LVB', /vie\s*est\s*belle/i], ['MXC-212', /212\s*(vip|ros[eé])|\b(el|del|un|uno)\s+212\b/i]];
const perfumesDe = msgs => { const s = new Set(); for (const m of msgs) for (const [c, rx] of PERF_RX) if (rx.test(m.resumen || '')) s.add(c); return [...s]; };
const nomPerf = c => (PROD[c] ? PROD[c].n : c).replace(/^MXC /, '');
function stockChat(hl) {
  const cods = hl ? perfumesDe(hl.msgs.filter(m => dirEf(m) === 'in' && Date.now() - rtT(m.fecha) <= 14 * 864e5)).slice(0, 3) : [];
  if (!cods.length) return null;
  const caja = h('small', { class: 'stock-chat' });
  const pintar = () => caja.replaceChildren('Pregunta por ', ...cods.flatMap((c, i) => {
    const st = typeof STOCK !== 'undefined' && STOCK ? STOCK[c] : null, n = st && st.stock != null ? +st.stock : null;
    return [i ? ' · ' : '', h('b', { class: n == null ? '' : n <= 0 ? 'sin' : n <= (+st.stock_min || 0) ? 'poco' : '' }, nomPerf(c) + (n == null ? '' : n <= 0 ? ': sin stock' : ': quedan ' + n))];
  }));
  pintar();
  if (typeof STOCK !== 'undefined' && !STOCK && typeof cargarStock === 'function') cargarStock().then(pintar).catch(() => {});
  return caja;
}
// Hoy: si en la semana preguntaron por perfumes que no hay, avisarlo (para reponer o sacar el anuncio de ese perfume)
function avisoSinStock(app) {
  const desde = Date.now() - 7 * 864e5, por = new Map();
  for (const m of todosMsgs()) if (m.empresa_id && dirEf(m) === 'in' && rtT(m.fecha) >= desde)
    for (const [c, rx] of PERF_RX) if (rx.test(m.resumen || '')) { if (!por.has(c)) por.set(c, new Set()); por.get(c).add(m.empresa_id); }
  if (!por.size) return;
  const caja = h('div'); app.append(caja);
  const pintar = () => {
    const l = [...por].map(([c, s]) => ({ c, n: s.size, st: STOCK && STOCK[c] ? STOCK[c].stock : null })).filter(x => x.st != null && +x.st <= 0).sort((a, b) => b.n - a.n);
    caja.replaceChildren(l.length ? h('div', { class: 'banner bad' }, ico('ban', 20), h('div', {}, h('b', {}, 'Preguntan por perfumes sin stock'),
      h('div', {}, l.map(x => nomPerf(x.c) + ': ' + x.n + (x.n === 1 ? ' persona' : ' personas')).join(' · ') + ' en los últimos 7 días. Reponer, o pasar la plata de ese anuncio a uno que haya.'))) : '');
  };
  if (typeof STOCK === 'undefined' || typeof cargarStock !== 'function') return;
  if (STOCK) pintar(); else cargarStock().then(pintar).catch(() => {});
}
function canalPara(e, pref) {
  if (pref && ['whatsapp', 'instagram', 'mail', 'mercadolibre', 'facebook'].includes(pref)) return pref;
  if (e.telefono && e.telefono_tipo === 'movil' && !e.sin_whatsapp) return 'whatsapp';
  if (e.instagram) return 'instagram'; if (e.email) return 'mail'; return e.telefono ? 'whatsapp' : 'instagram';
}
/* Sin envío directo posible: NO se abre ninguna app ni pestaña (decisión 7/12: todo dentro del CRM).
   Se explica por qué, se copia el texto y se puede registrar si lo mandaste por tu cuenta. */
// MXC (camino A): el sistema de Recover es el único que lee y responde en Mercado Libre. Mientras sea así, el CRM de MXC no
// manda directo por ML: copia el texto. Pasar a true cuando el reenvío de Recover permita responder desde acá.
const ML_DIRECTO = false;
function motivoNoDirecto(e, canal) {
  if (canal === 'whatsapp') return e.sin_whatsapp ? 'Este número no tiene WhatsApp.' : 'No tiene teléfono cargado: agregalo en la ficha y se manda directo desde acá.';
  if (canal === 'mail') return !e.email ? 'No tiene mail cargado: agregalo en la ficha y se manda directo desde acá.' : e.mail_invalido ? 'Su mail rebotó (marcado como inválido).' : 'El envío de mails no está disponible ahora (sin conexión a la base).';
  if (canal === 'mercadolibre') return !ML_DIRECTO ? 'La cuenta de Mercado Libre es la misma que la de Recover y por ahora se responde desde el sistema de Recover o desde la app de Mercado Libre.' : 'Mercado Libre solo deja responder una pregunta o un mensaje de compra, y este cliente no tiene ninguno para responder.';
  const red = canal === 'instagram' ? 'Instagram' : 'Facebook';
  return red + ' no deja que una empresa le escriba primero a alguien desde un sistema: solo se puede contestar a quien te escribió (hasta 24 h después). Cuando te escriba, se responde directo desde acá.';
}
function panelNoDirecto(e, canal, texto, alRegistrar) {
  const t = textoSinRaya(texto || '');
  navigator.clipboard && navigator.clipboard.writeText(t).catch(() => {});
  return h('div', { class: 'banner info confirmar', role: 'status' },
    h('div', {}, h('b', {}, 'No se puede mandar directo por ' + (CANALES[canal] || [canal])[0] + '. '), motivoNoDirecto(e, canal), ' Te copié el texto.'),
    h('div', { class: 'row' },
      h('button', { class: 'sec', type: 'button', onclick: () => { navigator.clipboard && navigator.clipboard.writeText(t).then(() => toast('Texto copiado'), () => toast('No pude copiar')); } }, 'Copiar de nuevo'),
      h('button', { class: 'ok', type: 'button', onclick: alRegistrar }, [ico('check', 18), ' Ya lo mandé por mi cuenta'])));
}
/* después de mandar el toque 2 de la cola de contactados (con los precios por mayor), el prospecto pasa a "Precios enviados" (ahí sigue la secuencia) */
function trasEnviar(e, key) {
  if (!e || !/^cont:\d+:t2:/.test(key || '')) return;
  if (['Prospecto', 'Contactado', 'Respondió'].includes(e.etapa)) { cambiar(e.id, { etapa: 'Precios enviados' }); nota(e.id, 'nota', 'interno', 'Etapa: Precios enviados (toque 2 de la cola de contactados)'); }
}
/* contactados que no respondieron: toque 1 a los 4 días del primer mensaje. Por mail hay un solo seguimiento (regla aprobada de MXC);
   por Instagram, toque 2 con los precios por mayor 4 días después. Solo los que tienen mensajes en el CRM. */
function colaContactados() {
  const segs = infoSeguimientos(), c = CL(), t = hoy(), out = [];
  for (const e of EMP) {
    if (e.etapa !== 'Contactado' || !atendible(e)) continue;
    if (/no entregad|no acepta mensajes|no recibe mensajes|bloque[oó]/i.test((e.nombre || '') + ' ' + (e.notas || ''))) continue;   // el mensaje no le llega: no tiene sentido insistir por ahí
    const s = segs.get(e.id); if (!s || s.n > 2 || (s.canal === 'mail' && s.n > 1)) continue;
    const d = dias(s.ult); if (d < 4) continue;
    const key = 'cont:' + e.id + ':t' + s.n + ':' + s.ult.slice(0, 10), r = c.res[key];
    if (r && (r.est === 'hecho' || (r.est === 'pospuesto' && r.hasta > t))) continue;
    out.push({ e, key, toque: s.n, dias: d, canal: s.canal });
  }
  return out.sort((a, b) => a.dias - b.dias);   // primero los contactados más recientes: todavía se acuerdan del primer mensaje
}
function borradorContacto(x) {
  const t = TXT_RUBRO[x.e.rubro] || TXT_LOCAL;
  if (x.canal === 'mail') return t.segMail();   // seguimiento aprobado del día 4 (ventas/mails-prospeccion.md)
  // auditor 22/12: el precio por mayor ya va en el primer mensaje (22/12): el toque 1 propone arrancar chico y el toque 2 da la prueba
  // social (93 opiniones). Empresas siguen con el texto de antes.
  if (t === TXT_LOCAL) return x.toque === 1 ? waLocal2() : waLocal3();
  return x.toque === 1
    ? 'Hola! Cómo va? Les escribí hace unos días por los perfumes por mayor, les interesaría que les pase info?'
    : 'Por mayor salen ' + pesos(PRECIO.mayorista) + ' cada uno desde ' + PRECIO.mayoristaDesde + ', mezclando las fragancias que quieras 📦 Para revender o para regalos?';
}
function registrarEnvio(e, canal, texto, key) {
  if (bloqueada(e)) return toast('Está en No contactar');
  nota(e.id, canal, 'out', 'Mandado: ' + textoSinRaya(texto).replace(/\n+/g, ' ').slice(0, 160));
  cambiar(e.id, { ultimo_contacto: ahora() });
  if (key) cerrarAvisoTrasEnviar(e, key);
  toast('Registrado en el historial');
}

/* ---------- vistas ---------- */
const COLOR_P = ['bad', 'warn', 'pri', 'mut'], NOM_P = ['P0 Crítico', 'P1 Alto', 'P2 Medio', 'P3 Bajo'];
const chipP = p => h('span', { class: 'chip p' + p }, NOM_P[p]);
const hace = f => { if (!f) return ''; const d = dias(f); return d <= 0 ? 'hoy' : d === 1 ? 'ayer' : 'hace ' + d + ' d'; };
// la hora de cada mensaje (11/12, pedido de Joaquín): hoy "14:32", ayer "ayer 14:32", antes "09/12 14:32".
// Los mensajes ya vienen en hora de Uruguay (el webhook los guarda así) y se leen tal cual. Si una fecha trae zona horaria
// (por ejemplo, la de un mail sin asignar), primero se pasa a la hora local.
const fechaMsgLocal = f => {
  const s = String(f || ''); if (!/(Z|[+-]\d{2}:?\d{2})$/.test(s)) return s.replace('T', ' ');
  const d = new Date(s); if (isNaN(d)) return s;
  const p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
};
const cuando = (f, conHoy) => {
  const s = fechaMsgLocal(f); if (!s) return '';
  const d = dias(s), m = s.match(/ (\d{2}):(\d{2})/), hh = m ? m[1] + ':' + m[2] : '';
  const dia = d <= 0 ? (conHoy || !hh ? 'hoy' : '') : d === 1 ? 'ayer' : s.slice(8, 10) + '/' + s.slice(5, 7) + (s.slice(0, 4) === hoy().slice(0, 4) ? '' : '/' + s.slice(2, 4));
  return [dia, hh].filter(Boolean).join(' ');
};
const horaDe = f => (fechaMsgLocal(f).match(/ (\d{2}:\d{2})/) || [])[1] || '';
// copiar con un toque (teléfono, @usuario): se copia el texto, no se abre ninguna app
const copiarTexto = (t, msg) => {
  const ok = () => toast(msg || 'Copiado');
  const aMano = () => {   // plan B (Safari viejo o sin permiso de portapapeles): copiar desde un campo invisible
    const ta = document.createElement('textarea'); ta.value = t; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
    document.body.append(ta); ta.select(); ta.setSelectionRange(0, t.length);
    let bien = false; try { bien = document.execCommand('copy'); } catch (_) {}
    ta.remove(); bien ? ok() : toast('No pude copiar: ' + t);
  };
  if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(t).then(ok, aMano); else aMano();
};
/* Detalles de la Bandeja y la conversación (11/12, pedido de Joaquín: "agregá todo ese tipo de detalles") */
const DIAS_SEM = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
// separador de la conversación: "Hoy", "Ayer", "Martes 9/12" (esta semana) o "28/11"
const etiquetaDia = k => {
  const d = dias(k), dm = +k.slice(8, 10) + '/' + +k.slice(5, 7);
  if (d <= 0) return 'Hoy'; if (d === 1) return 'Ayer';
  return d < 7 ? DIAS_SEM[new Date(k + 'T12:00:00').getDay()].replace(/^./, c => c.toUpperCase()) + ' ' + dm : dm + (k.slice(0, 4) === hoy().slice(0, 4) ? '' : '/' + k.slice(0, 4));
};
// horas que quedan para contestarle libre desde el CRM (ventana de 24 h de WhatsApp, Instagram y Facebook). null: no aplica
const horasVentana = hl => {
  const u = hl && hl.ult; if (!u || hl.ultDir !== 'in' || !['whatsapp', 'instagram', 'facebook'].includes(u.canal) || !u.fecha) return null;
  return 24 - (Date.now() - Date.parse(String(u.fecha).replace(' ', 'T') + (String(u.fecha).length <= 16 ? ':00' : '') + '-03:00')) / 36e5;   // igual que en avisos()
};
// mensajes seguidos del cliente que todavía no tienen respuesta (el número verde de WhatsApp)
const sinLeer = hl => { let n = 0; for (const m of hl.msgs) { if (m.canal === 'nota' || dirEf(m) === 'int') continue; if (dirEf(m) !== 'in') break; n++; } return n; };
// último mensaje de un contacto, sin recorrer todos los mensajes por cada tarjeta
let ULT_CACHE = null;
const ultimoHilo = id => { const l = hilos(); if (!ULT_CACHE || ULT_CACHE.l !== l) ULT_CACHE = { l, m: new Map(l.map(x => [x.e.id, x])) }; return ULT_CACHE.m.get(id) || null; };


/* ---------- esfera de Claudio: núcleo flotando con hilos de luz hacia cada cliente que espera ---------- */
const COLOR_HILO = ['#ff4d6d', '#ffb703', '#38bdf8', '#94a3b8'];
function esfera(lista, nombre) {
  const cv = h('canvas', { class: 'esfera' }), tip = h('div', { class: 'hero-tip' });
  const caja = h('div', { class: 'hero' }, cv, tip,
    h('div', { class: 'hero-leyenda' }, [0, 1, 2, 3].map(p => h('span', {}, h('i', { style: 'background:' + COLOR_HILO[p] }), NOM_P[p] + ' ' + lista.filter(a => a.p === p).length))),
    h('div', { class: 'hero-ayuda' }, lista.length ? 'Tocá un hilo para ir a ese cliente · arrastrá para girar' : 'Sin clientes esperando'));
  const n = lista.length, nodos = lista.map((a, i) => { const y = n === 1 ? 0 : 1 - (i + .5) / n * 2, r = Math.sqrt(1 - y * y), th = i * 2.399963; return { a, x: Math.cos(th) * r, y, z: Math.sin(th) * r, fase: i * 1.7 }; });
  const quieto = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  let W = 0, H = 0, rotY = 0, rotX = .35, drag = null, mov = 0, hover = null, vis = [];
  const g = cv.getContext('2d');
  function medir() { const dpr = Math.min(2, window.devicePixelRatio || 1), w = cv.clientWidth, hh = cv.clientHeight; if (w !== W || hh !== H) { W = w; H = hh; cv.width = w * dpr; cv.height = hh * dpr; g.setTransform(dpr, 0, 0, dpr, 0, 0); } }
  function proy(x, y, z, R) {
    const cy = Math.cos(rotY), sy = Math.sin(rotY), cx = Math.cos(rotX), sx = Math.sin(rotX);
    const X = x * cy + z * sy; let Z = -x * sy + z * cy; const Y = y * cx - Z * sx; Z = y * sx + Z * cx;
    const k = 1 / (1.5 - Z * .45); return { px: W / 2 + X * R * 1.25 * k, py: H / 2 + Y * R * k, z: Z, k };
  }
  function cuadro(t) {
    if (!cv.isConnected) return; medir();
    const R = Math.min(W * .42, H * .5), cx0 = W / 2, cy0 = H / 2 + Math.sin(t * .0012) * 5, rc = Math.min(W, H) * .13;
    if (!quieto && !drag) rotY += .0028;
    g.clearRect(0, 0, W, H); g.globalCompositeOperation = 'source-over';
    // estrellitas de fondo
    for (let i = 0; i < 40; i++) { const sx = (i * 97.3 % 1) * W, sy = ((i * 53.7) % 1) * H; g.fillStyle = 'rgba(160,200,255,' + (.12 + .1 * Math.sin(t * .002 + i)) + ')'; g.fillRect((Math.sin(i * 12.9898) * 43758.5453 % 1 + 1) % 1 * W, (Math.sin(i * 78.233) * 43758.5453 % 1 + 1) % 1 * H, 1.3, 1.3); }
    vis = nodos.map(nd => ({ nd, ...proy(nd.x, nd.y, nd.z, R) })).sort((a, b) => a.z - b.z);
    const hilo = v => {
      const c = COLOR_HILO[v.nd.a.p], prof = (v.z + 1) / 2, alfa = .25 + .6 * prof, curva = Math.sin(t * .0014 + v.nd.fase) * 18;
      const mx = (cx0 + v.px) / 2 - (v.py - cy0) * .18 + curva, my = (cy0 + v.py) / 2 + (v.px - cx0) * .18;
      g.globalCompositeOperation = 'lighter';
      const gr = g.createLinearGradient(cx0, cy0, v.px, v.py); gr.addColorStop(0, 'rgba(120,200,255,0)'); gr.addColorStop(1, c);
      g.globalAlpha = alfa * .35; g.lineWidth = 4 * v.k; g.strokeStyle = gr; g.beginPath(); g.moveTo(cx0, cy0); g.quadraticCurveTo(mx, my, v.px, v.py); g.stroke();
      g.globalAlpha = alfa; g.lineWidth = 1.1 * v.k; g.stroke();
      // pulso de luz viajando por el hilo
      const u = (t * .00025 * (1 + v.nd.a.p * -.15) + v.nd.fase) % 1, bx = (1 - u) * (1 - u) * cx0 + 2 * (1 - u) * u * mx + u * u * v.px, by = (1 - u) * (1 - u) * cy0 + 2 * (1 - u) * u * my + u * u * v.py;
      g.globalAlpha = alfa; g.fillStyle = '#fff'; g.beginPath(); g.arc(bx, by, 1.6 * v.k, 0, 7); g.fill();
      g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
    };
    const punto = v => {
      const c = COLOR_HILO[v.nd.a.p], r = (v.nd.a.p === 0 ? 7 : v.nd.a.p === 1 ? 6 : 4.5) * v.k * (hover === v.nd ? 1.5 : 1);
      g.globalCompositeOperation = 'lighter'; const gl = g.createRadialGradient(v.px, v.py, 0, v.px, v.py, r * 3.2); gl.addColorStop(0, c); gl.addColorStop(1, 'rgba(0,0,0,0)');
      g.globalAlpha = .55 + .4 * (v.z + 1) / 2; g.fillStyle = gl; g.beginPath(); g.arc(v.px, v.py, r * 3.2, 0, 7); g.fill();
      g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; g.fillStyle = '#fff'; g.beginPath(); g.arc(v.px, v.py, r * .45, 0, 7); g.fill();
    };
    vis.filter(v => v.z < 0).forEach(v => { hilo(v); punto(v); });
    // núcleo: la esfera de Claudio
    g.globalCompositeOperation = 'lighter';
    const halo = g.createRadialGradient(cx0, cy0, rc * .6, cx0, cy0, rc * 3.4); halo.addColorStop(0, 'rgba(80,170,255,.55)'); halo.addColorStop(.5, 'rgba(120,90,255,.18)'); halo.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = halo; g.beginPath(); g.arc(cx0, cy0, rc * 3.4, 0, 7); g.fill();
    g.globalCompositeOperation = 'source-over';
    const cuerpo = g.createRadialGradient(cx0 - rc * .35, cy0 - rc * .4, rc * .1, cx0, cy0, rc); cuerpo.addColorStop(0, '#d9f1ff'); cuerpo.addColorStop(.45, '#4aa8e0'); cuerpo.addColorStop(1, '#14265a');
    g.fillStyle = cuerpo; g.beginPath(); g.arc(cx0, cy0, rc, 0, 7); g.fill();
    g.strokeStyle = 'rgba(200,235,255,.45)'; g.lineWidth = 1;
    for (let i = 0; i < 5; i++) { const a = rotY * 1.3 + i * Math.PI / 5; g.beginPath(); g.ellipse(cx0, cy0, Math.abs(Math.cos(a)) * rc, rc, 0, 0, 7); g.stroke(); }
    for (let i = -2; i <= 2; i++) { const yy = i * rc * .34, rr = Math.sqrt(Math.max(0, rc * rc - yy * yy)); g.beginPath(); g.ellipse(cx0, cy0 + yy, rr, rr * .22, 0, 0, 7); g.stroke(); }
    g.fillStyle = 'rgba(220,240,255,.9)'; g.font = '600 ' + Math.round(rc * .36) + 'px system-ui,sans-serif'; g.textAlign = 'center'; g.fillText(nombre, cx0, cy0 + rc * 1.65);
    vis.filter(v => v.z >= 0).forEach(v => { hilo(v); punto(v); });
    if (!quieto || !cv.dataset.listo) { cv.dataset.listo = 1; requestAnimationFrame(cuadro); }
  }
  const cerca = ev => { const r = cv.getBoundingClientRect(), x = ev.clientX - r.left, y = ev.clientY - r.top; let mejor = null, d2 = 20 * 20; for (const v of vis) { const d = (v.px - x) ** 2 + (v.py - y) ** 2; if (d < d2) { d2 = d; mejor = v; } } return mejor && { v: mejor, x, y }; };
  cv.addEventListener('pointerdown', ev => { drag = { x: ev.clientX, y: ev.clientY }; mov = 0; cv.setPointerCapture(ev.pointerId); });
  cv.addEventListener('pointermove', ev => {
    if (drag) { const dx = ev.clientX - drag.x, dy = ev.clientY - drag.y; mov += Math.abs(dx) + Math.abs(dy); rotY += dx * .006; rotX = Math.max(-1, Math.min(1, rotX + dy * .004)); drag = { x: ev.clientX, y: ev.clientY }; }
    const c = cerca(ev); hover = c ? c.v.nd : null; cv.style.cursor = c ? 'pointer' : 'grab';
    if (c) { const e = POR_ID.get(c.v.nd.a.emp); tip.textContent = (e ? e.nombre : c.v.nd.a.texto) + ' · ' + NOM_P[c.v.nd.a.p]; tip.style.left = Math.min(c.x + 12, W - 180) + 'px'; tip.style.top = (c.y + 12) + 'px'; tip.classList.add('on'); } else tip.classList.remove('on');
  });
  cv.addEventListener('pointerup', ev => { const fue = mov < 6; drag = null; if (!fue) return; const c = cerca(ev); if (!c) return;
    const el = document.getElementById(idAviso(c.v.nd.a)); if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); el.classList.add('destacado'); setTimeout(() => el.classList.remove('destacado'), 1800); } });
  cv.addEventListener('pointerleave', () => { hover = null; tip.classList.remove('on'); });
  // celular: si el dedo termina haciendo scroll, el navegador cancela el gesto. Sin esto la esfera quedaba "agarrada" y frenada (11/12)
  cv.addEventListener('pointercancel', () => { drag = null; hover = null; tip.classList.remove('on'); });
  cv.addEventListener('contextmenu', ev => ev.preventDefault());   // apretar fijo no abre el menú de "guardar imagen"
  requestAnimationFrame(cuadro);
  return caja;
}

function vClaudio(app) {
  const c = CL(), av = avisos(), n = p => av.filter(a => a.p === p).length;
  app.append(h('div', { class: 'card row' }, h('div', { class: 'avatar' }, c.nombre[0]), h('div', { class: 'sp' }, h('b', { style: 'font-size:18px' }, c.nombre), h('small', {}, 'Mira todos tus canales, ordena lo urgente y te deja el borrador. Vos aprobás.'))));
  const f0 = location.hash.split('/')[2], l0 = f0 != null && f0 !== '' ? av.filter(a => a.p === +f0) : av;
  app.append(esfera(l0.slice(0, 40), c.nombre));
  app.append(h('div', { class: 'banner info' }, `${c.nombre} funciona hoy como asistente: arma avisos y borradores con lo que hay en el CRM. Todavía no recibe ni manda mensajes solo (eso es la Fase 3, con WhatsApp API). Nada sale sin que lo toques vos.`));
  app.append(h('div', { class: 'kpis' }, [0, 1, 2, 3].map(p => h('a', { class: 'kpi', href: '#/claudio/' + p }, h('b', {}, n(p)), h('small', {}, NOM_P[p])))));
  app.append(h('details', { class: 'card' }, h('summary', {}, 'Qué nunca resuelve solo'), h('small', {}, 'Reembolsos, garantías y cambios, temas médicos o contraindicaciones, temas legales y descuentos mayores al 20%: siempre te los deriva. Precios, stock y plazos solo los dice si están confirmados.')));
  const filtro = location.hash.split('/')[2], lista = filtro != null && filtro !== '' ? av.filter(a => a.p === +filtro) : av;
  app.append(h('div', { class: 'row' }, h('h2', { class: 'sp' }, 'Para resolver' + (filtro ? ' · ' + NOM_P[+filtro] : '')), filtro ? h('a', { class: 'btn sec', href: '#/claudio' }, 'Ver todos') : null));
  if (!lista.length) app.append(vacio('Nada pendiente: todo al día.', 'check', irA('#/bandeja', 'Ir a la Bandeja')));
  lista.slice(0, 40).forEach(a => app.append(tarjetaAviso(a)));
  if (lista.length > 40) app.append(h('p', { class: 'vacio' }, `Mostrando 40 de ${lista.length}. Resolvé los de arriba y aparecen los siguientes.`));
}
/* Claudio con IA: pide un borrador a la función de Supabase (solo cuando apretás el botón; nada se manda solo) */
function botonIA(e, ta) {
  if (!db || !CFG.url) return { boton: null, info: h('div') };
  const info = h('div', { 'aria-live': 'polite' });
  const boton = h('button', { class: 'sec', type: 'button', onclick: async () => {
    boton.disabled = true; boton.replaceChildren(ico('sparkles', 18), ' Redactando…'); info.replaceChildren();
    try {
      const tokenSes = await tokenSesion();
      const r = await fetch(CFG.url + '/functions/v1/claudio-borrador', { method: 'POST', headers: { 'content-type': 'application/json', Authorization: 'Bearer ' + tokenSes, apikey: CFG.key }, body: JSON.stringify({ empresa_id: e.id }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'Error ' + r.status);
      if (j.borrador) { ta.value = conHorarioRetiro(j.borrador); ta._ajustar && ta._ajustar(); }
      info.replaceChildren(...[
        j.derivar ? h('div', { class: 'banner warn', role: 'alert' }, ico('bell', 18), h('div', {}, CL().nombre + ' sugiere que lo resuelvas vos: ' + (j.motivo || 'tema sensible') + '. El borrador es solo de contención.')) : null,
        j.razon ? h('small', {}, 'Por qué: ' + j.razon + (j.restantes != null ? ' · quedan ' + j.restantes + ' borradores hoy' : '')) : null].filter(Boolean));
    } catch (err) { info.replaceChildren(h('div', { class: 'banner bad', role: 'alert' }, ico('ban', 18), h('div', {}, err.message))); }
    boton.disabled = false; boton.replaceChildren(ico('sparkles', 18), ' Redactar con IA');
  } }, ico('sparkles', 18), ' Redactar con IA');
  return { boton, info };
}
/* Bloque de respuesta: texto, redactar con IA, canal + un solo botón "Enviar".
   "Enviar" abre el canal con el texto ya cargado y pregunta ahí mismo si lo mandaste (recién ahí queda registrado en el historial).
   Mandar sin salir del CRM depende de conectar cada canal (WhatsApp API, Meta, Mercado Libre con permiso de escritura). */
/* Mercado Libre: la última pregunta o compra que espera respuesta (con su id de ML) */
function mlObjetivo(e) {
  const ms = todosMsgs().filter(m => m.empresa_id === e.id && m.canal === 'mercadolibre');
  const respondidas = new Set(ms.filter(m => /^a:\d+$/.test(m.externo_id || '')).map(m => m.externo_id.slice(2)));
  return ms.filter(m => /^(?:[qo]:\d+|m:\d+:[\w-]+)$/.test(m.externo_id || '') && dirEf(m) === 'in' && !(m.externo_id[0] === 'q' && respondidas.has(m.externo_id.slice(2))))
    .sort((a, b) => (b.fecha || '').localeCompare(a.fecha || ''))[0] || null;
}
/* Manda la respuesta por Mercado Libre sin salir del CRM (vía el Apps Script, que exige tu sesión). Pide confirmación antes. */
async function enviarML(e, ta, key, boton) {
  const obj = mlObjetivo(e), texto = textoSinRaya(ta.value).trim();
  if (!obj) return toast('No encuentro una pregunta o compra de Mercado Libre para responder');
  if (!texto) return (ta.focus(), toast('Escribí la respuesta primero'));
  boton.disabled = true;
  try {
    const tokenSes = await tokenSesion();
    const r = await fetch(CFG.mlUrl, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ token: tokenSes, externo_id: obj.externo_id, texto }) });
    const j = await r.json();
    if (!j.ok) throw new Error(j.error || 'Mercado Libre no aceptó el mensaje');
    const fila = { empresa_id: e.id, canal: 'mercadolibre', direccion: 'out', fecha: ahora(), resumen: ('Respuesta: ' + texto).slice(0, 300), cuerpo: texto, origen: 'crm', externo_id: j.respuesta_externo_id, historico: false };
    if (obj.externo_id[0] === 'q') {   // pregunta: se guarda con el mismo id que usa la sincronización (a:ID), así no se duplica
      const ins = await db.from('mensajes').insert(fila).select('id').single();
      if (ins.error && ins.error.code !== '23505') toast('Se envió, pero no pude anotarlo: ' + ins.error.message);
      if (!ins.data || !S.mensajes.some(m => String(m.id) === String(ins.data.id))) {
        const loc = { id: ins.data ? ins.data.id : 'n' + Date.now(), empresa_id: e.id, canal: 'mercadolibre', direccion: 'out', fecha: fila.fecha, resumen: fila.resumen, externo_id: fila.externo_id };
        if (!ins.data) VISTO.mensajes.set(String(loc.id), JSON.stringify(aFila('mensajes', loc)));   // ya estaba en la base (o no se pudo anotar): no subir otra copia
        S.mensajes.push(loc);
      }
    } else {   // chat de una compra: la sincronización (cada 30 min) trae el mensaje real con su id; acá solo se marca resuelto para no duplicarlo en la base
      const loc = { id: 'n' + Date.now(), empresa_id: e.id, canal: 'mercadolibre', direccion: 'out', fecha: fila.fecha, resumen: fila.resumen, externo_id: null };
      VISTO.mensajes.set(String(loc.id), JSON.stringify(aFila('mensajes', loc)));   // se marca como ya visto: NO se sube a la base (lo trae la sincronización)
      S.mensajes.push(loc);
    }
    cambiar(e.id, { ultimo_contacto: ahora() }); if (key) cerrarAvisoTrasEnviar(e, key);
    ta._despues && ta._despues();
    toast('Enviado por Mercado Libre'); ruta();
  } catch (err) {
    boton.disabled = false;
    const m = String(err.message || '');
    const explic = /blocked_by_conversation_initiated_by_seller/.test(m) ? 'Mercado Libre no deja que el vendedor abra la conversación con este comprador (límite de mensajes iniciados por el vendedor). Solo se puede escribir cuando el comprador escribe primero, o con los mensajes que ofrece Mercado Libre dentro de la compra, en la web o la app de Mercado Libre.'
      : /blocked_by_/.test(m) ? 'Mercado Libre bloqueó este mensaje (' + m.replace(/^.*?:\s*/, '') + '). Probá desde la web o la app de Mercado Libre.'
      : /not_found|404/i.test(m) ? 'Mercado Libre no encuentra esa pregunta o compra (puede estar vencida o ya respondida).' : '';
    alert('No se envió a Mercado Libre:\n' + (explic ? explic + '\n\n(detalle: ' + m + ')' : m));
  }
}
/* WhatsApp (Cloud API): manda directo desde el CRM por la Edge Function whatsapp-enviar (exige tu sesión). Pide confirmación antes.
   Texto libre solo dentro de las 24 h desde el último mensaje del cliente; fuera de la ventana (o si nunca escribió) solo plantillas aprobadas por Meta:
   en ese caso se abre el selector de plantillas. */
const hayWA = e => !!(e.telefono || (e.campos && e.campos.meta_whatsapp_id));
let PLANT_WA = null;
async function llamarWA(cuerpo) {
  const tokenSes = await tokenSesion();
  const r = await fetch(CFG.waUrl, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tokenSes, apikey: CFG.key }, body: JSON.stringify(cuerpo) });
  return r.json();
}
async function plantillasWA() {
  if (PLANT_WA) return PLANT_WA;
  const j = await llamarWA({ accion: 'plantillas' });
  if (!j.ok) throw new Error(j.error || 'No pude traer las plantillas');
  return (PLANT_WA = j.plantillas.filter(p => p.soportada && p.nombre !== 'hello_world'));   // hello_world de Meta no sirve en el número real
}
/* Ventana para elegir una plantilla y completar sus variables. Devuelve {nombre, idioma, variables, texto} o null si cancelás. */
function dialogoPlantillaWA(e) {
  return new Promise(async resolver => {
    const fondo = h('div', { class: 'modal-wa', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Elegir plantilla de WhatsApp' });
    const previo = document.activeElement;
    const teclaEsc = ev => { if (ev.key === 'Escape') { ev.preventDefault(); cerrar(null); } };
    const cerrar = v => { document.removeEventListener('keydown', teclaEsc, true); fondo.remove(); previo && previo.focus && previo.focus(); resolver(v); };
    const caja = h('div', { class: 'modal-wa-caja', tabindex: '-1' }, esqueleto(3));
    fondo.append(caja); document.body.append(fondo); document.addEventListener('keydown', teclaEsc, true); caja.focus();
    let lista;
    try { lista = await plantillasWA(); } catch (err) { caja.replaceChildren(h('div', { class: 'banner bad' }, err.message), h('button', { class: 'sec', type: 'button', onclick: () => cerrar(null) }, 'Cerrar')); return; }
    if (!lista.length) { caja.replaceChildren(h('p', {}, 'No hay plantillas aprobadas todavía. Creá una en el Administrador de WhatsApp de Meta (Plantillas → Administrar plantillas); suele aprobarse en minutos u horas.'), h('button', { class: 'sec', type: 'button', onclick: () => cerrar(null) }, 'Cerrar')); return; }
    const sel = h('select', { 'aria-label': 'Plantilla' }, lista.map((p, i) => h('option', { value: i }, p.nombre + ' (' + p.idioma + ')')));
    const campos = h('div'), vista = h('p', { class: 'cita' }), ir = h('button', { class: 'enviar', type: 'button' }, 'Enviar plantilla');
    const nombre1 = (e.nombre || '').replace(/^[A-Z]{2,3}\s·\s/, '').split(/\s+/)[0] || '';
    const pintar = () => {
      const p = lista[+sel.value], ins = [];
      for (let k = 1; k <= p.variables; k++) ins.push(h('input', { type: 'text', 'aria-label': 'Variable ' + k, placeholder: 'Variable {{' + k + '}}', value: k === 1 ? nombre1 : '', oninput: ver }));
      campos.replaceChildren(...ins); ver();
    };
    const vals = () => [...campos.querySelectorAll('input')].map(i => i.value.trim());
    const armar = () => { const p = lista[+sel.value], v = vals(); return p.texto.replace(/\{\{(\d+)\}\}/g, (_, n) => v[n - 1] || '{{' + n + '}}'); };
    function ver() { vista.textContent = armar(); }
    sel.addEventListener('change', pintar);
    ir.onclick = () => { const p = lista[+sel.value], v = vals(); if (v.some(x => !x)) return toast('Completá todas las variables'); cerrar({ nombre: p.nombre, idioma: p.idioma, variables: v, texto: armar() }); };
    caja.replaceChildren(h('h3', {}, 'Mandar una plantilla de WhatsApp'), h('p', {}, 'Pasaron más de 24 h desde el último mensaje de ' + e.nombre + ' (o nunca escribió): WhatsApp solo deja mandar una plantilla aprobada.'),
      sel, campos, h('small', {}, 'Así lo va a ver:'), vista, h('div', { class: 'row' }, ir, h('button', { class: 'sec', type: 'button', onclick: () => cerrar(null) }, 'Cancelar')));
    pintar();
  });
}
async function enviarWA(e, ta, key, boton, plantilla) {
  const texto = textoSinRaya(ta.value).trim();
  if (!plantilla && !texto) return (ta.focus(), toast('Escribí la respuesta primero'));
  const que = plantilla ? 'la plantilla "' + plantilla.nombre + '":\n\n' + plantilla.texto : ':\n\n' + texto;
  boton.disabled = true;
  try {
    const j = await llamarWA(plantilla ? { empresa_id: e.id, plantilla: { nombre: plantilla.nombre, idioma: plantilla.idioma, variables: plantilla.variables, texto: plantilla.texto } } : { empresa_id: e.id, texto });
    if (!j.ok) {
      if (j.codigo === 'fuera_de_ventana') {   // texto libre no permitido: ofrece plantilla
        boton.disabled = false;
        const p = await dialogoPlantillaWA(e);
        if (p) return enviarWA(e, ta, key, boton, p);
        return;
      }
      throw new Error(j.error || 'WhatsApp no aceptó el mensaje');
    }
    const f = j.fila || {};
    if (!f.id || !S.mensajes.some(m => String(m.id) === String(f.id)))
      agregarEnviado({ id: f.id || 'n' + Date.now(), empresa_id: e.id, canal: 'whatsapp', direccion: 'out', fecha: f.fecha || ahora(), resumen: f.resumen || (plantilla ? plantilla.texto : texto).slice(0, 300), externo_id: f.externo_id || null }, j.aviso);
    cambiar(e.id, { ultimo_contacto: ahora() }); if (key) cerrarAvisoTrasEnviar(e, key);
    ta._despues && ta._despues();
    toast('Enviado por WhatsApp' + (j.aviso ? ' (' + j.aviso + ')' : '')); ruta();
  } catch (err) { boton.disabled = false; alert('No se envió por WhatsApp:\n' + err.message); }
}
/* Facebook Messenger / Instagram: responde directo desde el CRM por la Edge Function meta-enviar (exige tu sesión). Pide confirmación.
   Solo se puede responder a quien escribió primero y dentro de las 24 h desde su último mensaje. */
const hayMeta = (e, canal) => !!(e.campos && e.campos['meta_' + canal + '_id']);
async function enviarMeta(e, canal, ta, key, boton) {
  const texto = textoSinRaya(ta.value).trim(), nom = CANALES[canal][0];
  if (!texto) return (ta.focus(), toast('Escribí la respuesta primero'));
  boton.disabled = true;
  try {
    const tokenSes = await tokenSesion();
    const r = await fetch(CFG.metaUrl, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tokenSes, apikey: CFG.key }, body: JSON.stringify({ empresa_id: e.id, canal, texto }) });
    const j = await r.json();
    if (!j.ok) throw new Error(j.error || nom + ' no aceptó el mensaje');
    const f = j.fila || {};
    if (!f.id || !S.mensajes.some(m => String(m.id) === String(f.id)))
      agregarEnviado({ id: f.id || 'n' + Date.now(), empresa_id: e.id, canal, direccion: 'out', fecha: f.fecha || ahora(), resumen: f.resumen || texto.slice(0, 300), externo_id: f.externo_id || null }, j.aviso);
    cambiar(e.id, { ultimo_contacto: ahora() }); if (key) cerrarAvisoTrasEnviar(e, key);
    ta._despues && ta._despues();
    toast('Enviado por ' + nom + (j.aviso ? ' (' + j.aviso + ')' : '')); ruta();
  } catch (err) { boton.disabled = false; alert('No se envió por ' + nom + ':\n' + err.message); }
}
/* Mail: sale de ventas.mxcperfumeria@gmail.com por el Apps Script de MXC (exige tu sesión). Sin abrir tu programa de correo. */
const hayMail = e => !!(e.email && !e.mail_invalido && db && CFG.mlUrl);
async function mandarMail(e, asunto, texto) {
  texto = String(texto).split(ADJ).join('').trim();   // la nota para vos nunca le llega al cliente
  const para = String(e.email || '').split(/[?&\s,;]/)[0];
  const r = await fetch(CFG.mlUrl, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ token: await tokenSesion(), accion: 'mail', para, asunto, texto }) });
  const j = await r.json().catch(() => ({ ok: false, error: 'El servidor de mail no respondió' }));
  if (!j.ok) throw new Error(j.error || 'No se pudo mandar el mail');
  const fila = { empresa_id: e.id, canal: 'mail', direccion: 'out', fecha: ahora(), resumen: ('Asunto: ' + (j.asunto || asunto) + ' · ' + texto).replace(/\s+/g, ' ').slice(0, 300), cuerpo: texto.slice(0, 4000), origen: 'crm-mail', externo_id: j.externo_id || null, historico: false };
  const ins = await db.from('mensajes').insert(fila).select('id').single();
  if (ins.error && ins.error.code !== '23505') toast('El mail salió, pero no pude anotarlo: ' + ins.error.message + ' (se reintenta)');
  const loc = { id: ins.data ? ins.data.id : 'n' + Date.now(), empresa_id: e.id, canal: 'mail', direccion: 'out', fecha: fila.fecha, resumen: fila.resumen, externo_id: fila.externo_id };
  if (!ins.data && ins.error && ins.error.code === '23505') VISTO.mensajes.set(String(loc.id), JSON.stringify(aFila('mensajes', loc)));   // ya estaba en la base: no subir copia (si falló por otra cosa, la sincronización lo reintenta)
  if (!S.mensajes.some(m => String(m.id) === String(loc.id))) S.mensajes.push(loc);   // la sincronización en vivo pudo traerlo antes
  cambiar(e.id, { ultimo_contacto: ahora() });
}
async function enviarMail(e, ta, key, boton) {
  const texto = textoSinRaya(ta.value).trim(); if (!texto) return (ta.focus(), toast('Escribí el mail primero'));
  boton.disabled = true;
  try {
    await mandarMail(e, (ta._asunto && ta._asunto()) || 'MXC Perfumería', texto);
    if (key) cerrarAvisoTrasEnviar(e, key);
    ta._despues && ta._despues();
    toast('Mail enviado a ' + e.email); ruta();
  } catch (err) { boton.disabled = false; alert('No se envió el mail:\n' + err.message); }
}
/* Envío al instante en el chat (30/12, Joaquín: "que no tarde 4 segundos en mandarse cada mensaje, que sea instantáneo"): el mensaje aparece
   apenas tocás y sale por atrás, en orden. Si falla queda ahí, marcado, con Reintentar. ENVIOS no entra en S.mensajes hasta que el servidor
   confirma: si entrara antes, la sincronización lo subiría y quedaría repetido. */
let ENVIOS = [], nEnvio = 0; const COLA_ENVIO = new Map(), FOTOS_LISTAS = new Map();   // contacto → fotos elegidas, sin mandar
// dibujados: ids de los mensajes que el chat ya muestra (para no repetir el que confirmó el servidor)
const enviosDe = (id, dibujados) => ENVIOS.filter(x => x.e.id === id && !(x.est === 'ok' && dibujados.has(String(x.id)))
  && !(x.est === 'enviando' && S.mensajes.some(m => typeof m.id === 'number' && m.id > x.desde && dibujados.has(String(m.id)) && m.empresa_id === id && dirEf(m) === 'out' && m.canal === x.canal && m.resumen === x.resumen)));
function ponerEnvio(e, canal, texto, key, foto) {
  const x = { k: 'env' + (++nEnvio), e, canal, texto, key, foto, fecha: ahora(), est: 'enviando', resumen: (foto ? '[image]' + (texto ? ' ' + texto : '') : texto).slice(0, 300),
    desde: S.mensajes.reduce((a, m) => typeof m.id === 'number' && m.id > a ? m.id : a, 0) };
  if (foto) FOTO_URL.set(x.k, { url: foto.url, vence: Infinity });
  ENVIOS.push(x); encolarEnvio(x);
}
function encolarEnvio(x) { x.est = 'enviando'; x.error = ''; COLA_ENVIO.set(x.e.id, (COLA_ENVIO.get(x.e.id) || Promise.resolve()).then(() => mandarEnvio(x))); pintarEnvios(x.e.id); }
async function mandarEnvio(x) {
  const e = POR_ID.get(x.e.id) || x.e, wa = x.canal === 'whatsapp', p = x.plantilla;
  try {
    const cuerpo = p ? { empresa_id: e.id, plantilla: p } : { empresa_id: e.id, texto: x.texto, ...(wa ? {} : { canal: x.canal }), ...(x.foto ? { foto: x.foto.b64 } : {}) };
    const datos = JSON.stringify(cuerpo), tok = await tokenSesion();
    const r = await fetch(wa ? CFG.waUrl : CFG.metaUrl, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok, apikey: CFG.key }, body: datos,
      keepalive: datos.length < 50000, signal: AbortSignal.timeout(45000) });   // keepalive: si cerrás la app justo después, el mensaje sale igual
    const j = await r.json();
    if (!j.ok) { x.est = 'error'; x.fuera = wa && j.codigo === 'fuera_de_ventana'; x.error = x.fuera ? 'Pasaron más de 24 h: WhatsApp solo deja mandar una plantilla.' : j.error || 'No se pudo mandar'; return pintarEnvios(e.id); }
    const f = j.fila || {}; x.id = f.id || 'n' + Date.now();
    if (x.foto && f.adjunto) FOTO_URL.set(f.adjunto, FOTO_URL.get(x.k));
    if (!S.mensajes.some(m => String(m.id) === String(x.id)))
      agregarEnviado({ id: x.id, empresa_id: e.id, canal: x.canal, direccion: 'out', fecha: f.fecha || ahora(), resumen: f.resumen || x.resumen, externo_id: f.externo_id || null, ...(f.adjunto ? { adjunto: f.adjunto } : {}) }, j.aviso);
    x.est = 'ok'; cambiar(e.id, { ultimo_contacto: ahora() }); if (x.key) cerrarAvisoTrasEnviar(e, x.key);
    pintarEnvios(e.id, true);
  } catch (err) { x.est = 'error'; x.error = /TypeError|Timeout|Abort/.test(err.name) ? 'Se cortó la conexión. Fijate si llegó antes de reintentar.' : err.message; pintarEnvios(e.id); }
}
function burbujaEnvio(x) {
  const b = burbuja({ canal: x.canal, direccion: 'out', fecha: x.fecha, resumen: x.resumen, ...(x.foto ? { adjunto: x.k } : {}) }, true);
  const tilde = b.querySelector('.meta svg'); if (x.est !== 'ok' && tilde) tilde.replaceWith(ico(x.est === 'error' ? 'x' : 'clock', 14));
  if (x.est !== 'error') return b;
  b.classList.add('fallo');
  const sacar = () => { ENVIOS = ENVIOS.filter(y => y !== x); pintarEnvios(x.e.id); };
  return h('div', { class: 'envio-fallo', role: 'alert' }, b, h('small', {}, 'No se mandó. ' + x.error), h('div', { class: 'row' },
    x.fuera ? h('button', { type: 'button', class: 'sec', onclick: async () => { const p = await dialogoPlantillaWA(x.e); if (p) { x.plantilla = p; x.foto = null; x.texto = p.texto; x.resumen = p.texto.slice(0, 300); x.fuera = false; encolarEnvio(x); } } }, 'Elegir plantilla')
      : h('button', { type: 'button', class: 'sec', onclick: () => encolarEnvio(x) }, 'Reintentar'),
    x.texto && !x.plantilla ? h('button', { type: 'button', class: 'sec', onclick: () => { const ta = $('.caja-resp textarea'); if (!ta) return; ta.value = [x.texto, ta.value].filter(Boolean).join('\n'); ta.dataset.editado = '1'; ta._ajustar && ta._ajustar(); ta.focus(); sacar(); } }, 'Editar') : null,
    h('button', { type: 'button', class: 'sec', onclick: sacar }, 'Borrar')));
}
// pinta solo lo que se está mandando: no redibuja el chat, así no se cierra el teclado ni se corta un audio
function pintarEnvios(id, quieto) {
  const c = document.querySelector('.chat-env[data-emp="' + id + '"]');
  if (!c) { const x = ENVIOS.find(y => y.e.id === id && y.est === 'error' && !y.avisado); if (x) { x.avisado = true; toast('No se mandó un mensaje a ' + x.e.nombre + ': abrí el chat'); } return; }
  c.replaceChildren(...enviosDe(id, c._dibujados).map(burbujaEnvio));
  if (quieto) return;
  const caja = c.closest('.chat'); caja.scrollTop = caja.scrollHeight; if (matchMedia('(max-width: 899px)').matches) requestAnimationFrame(alFinalDelChat);
}
/* La foto se achica en el celular (1600 px, JPG) para que salga rápido; también convierte las del iPhone. */
function prepararFoto(archivo) {
  return new Promise((ok, mal) => {
    const url = URL.createObjectURL(archivo), img = new Image();
    img.onerror = () => { URL.revokeObjectURL(url); mal(new Error('No pude abrir esa foto')); };
    img.onload = () => {
      const k = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight)), c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
      const u = c.toDataURL('image/jpeg', .85); ok({ url: u, b64: u.split(',')[1] });
    };
    img.src = url;
  });
}
// op.chat (la conversación, 15/12): armado como WhatsApp. Arriba una tira que se desliza (canal, Redactar con IA, respuestas rápidas)
// y abajo la caja que crece sola mientras escribís, con el botón redondo de mandar al lado.
function bloqueEnvio(e, ta, canalPref, key, ia, extras = [], op = {}) {
  ta.dataset.clave = e.id + '|' + String(key || 'hilo').split(':')[0];   // estable aunque llegue un mensaje nuevo (la clave del aviso cambia con la fecha)   // para conservar lo escrito si se actualiza la pantalla
  const canal = h('select', { 'aria-label': 'Canal de envío' }, ['whatsapp', 'instagram', 'facebook', 'mercadolibre', 'mail'].map(k => h('option', { value: k, selected: k === canalPara(e, canalPref) }, CANALES[k][0])));
  const conf = h('div', { 'aria-live': 'polite' });
  const directoML = () => ML_DIRECTO && canal.value === 'mercadolibre' && !!db && !!CFG.mlUrl && !!mlObjetivo(e);   // MXC: por ahora no (camino A), ver ML_DIRECTO
  const directoWA = () => canal.value === 'whatsapp' && !!db && !!CFG.waUrl && hayWA(e);
  const directoMeta = () => (canal.value === 'facebook' || canal.value === 'instagram') && !!db && !!CFG.metaUrl && hayMeta(e, canal.value);
  const directoMail = () => canal.value === 'mail' && hayMail(e);
  const asuntoI = h('input', { type: 'text', 'aria-label': 'Asunto del mail', placeholder: 'Asunto', value: ta._asuntoInicial || 'MXC Perfumería' });
  ta._asunto = () => asuntoI.value.trim() || 'MXC Perfumería';
  const aviso = h('small', { class: 'directo' });
  const pintar = () => { const [t1, t2] = directoML() ? ['Enviar', ' por Mercado Libre'] : directoWA() ? ['Enviar', ' por WhatsApp'] : directoMeta() ? ['Enviar', ' por ' + CANALES[canal.value][0]] : directoMail() ? ['Enviar mail', ''] : ['Copiar texto', ''];   // en el celular "por X" se oculta: el canal ya se ve al lado
    enviar.replaceChildren(ico('next', 18), ' ' + t1, t2 ? h('span', { class: 'env-por' }, t2) : null); asuntoI.hidden = canal.value !== 'mail'; enviar.setAttribute('aria-label', t1 + t2); enviar.classList.toggle('con-texto', !directo()); aviso.classList.toggle('importante', !directo()); aviso.textContent = directoMail() ? 'Se manda directo desde el Gmail de MXC (ventas.mxcperfumeria) a ' + e.email + ', sin abrir tu correo.' : (canal.value === 'instagram' && !directoMeta()) ? 'Instagram no deja mandar el primer mensaje desde afuera de su app: se prepara el texto acá para que lo copies (no se abre ninguna app). Cuando te responda, ya podés contestarle desde acá.' : directoMeta() ? 'Se manda directo por ' + CANALES[canal.value][0] + ', sin salir del CRM. Solo se puede responder dentro de las 24 h desde el último mensaje del cliente.' : directoML() ?'Se manda directo a Mercado Libre, sin salir del CRM.' : directoWA() ? 'Se manda directo por WhatsApp, sin salir del CRM. Dentro de las 24 h desde que el cliente escribió va texto libre; fuera de esa ventana te ofrece plantillas.' : ''; };
  let espera = null;                    // envío directo en cuenta regresiva (se puede deshacer)
  const cancelarEspera = msg => { if (!espera) return; clearInterval(espera.t); espera = null; ta.disabled = false; canal.disabled = false; conf.replaceChildren(); pintar(); if (msg) toast(msg); };
  const directo = () => directoML() ? () => enviarML(e, ta, key, enviar) : directoWA() ? () => enviarWA(e, ta, key, enviar) : directoMeta() ? () => enviarMeta(e, canal.value, ta, key, enviar) : directoMail() ? () => enviarMail(e, ta, key, enviar) : null;
  const fotos = () => FOTOS_LISTAS.get(e.id) || [], tira = h('div', { class: 'fotos-listas' });
  const pintarFotos = () => { tira.replaceChildren(...fotos().map(f => h('div', {}, h('img', { src: f.url, alt: 'Foto lista para mandar' }),
    h('button', { type: 'button', 'aria-label': 'Sacar la foto', onclick: () => { FOTOS_LISTAS.set(e.id, fotos().filter(x => x !== f)); pintarFotos(); } }, ico('x', 16))))); };
  const alInstante = () => {
    const texto = textoSinRaya(ta.value).trim(), fs = fotos(), k = canal.value;
    if (!texto && !fs.length) return (ta.focus(), toast('Escribí la respuesta primero'));
    if (bloqueada(e)) return toast('Está en No contactar: no se envía nada');
    const pie = k === 'whatsapp' && fs.length && texto.length <= 1024;   // en Instagram y Facebook el texto va aparte
    fs.forEach((f, i) => ponerEnvio(e, k, pie && i === 0 ? texto : '', key, f)); if (texto && !pie) ponerEnvio(e, k, texto, key);
    FOTOS_LISTAS.delete(e.id); pintarFotos(); ta.value = ''; delete ta.dataset.editado; ta._ajustar && ta._ajustar(); ta.focus();
    const av = document.querySelector('.der>.card.aviso'); if (av) av.remove();
  };
  const enviar = h('button', { class: 'enviar', type: 'button', onmousedown: ev => op.chat && ev.preventDefault(), onclick: () => {
    if (op.chat && (directoWA() || directoMeta())) return alInstante();
    if (fotos().length) return toast('Las fotos salen por WhatsApp, Instagram o Facebook. Cambiá el canal.');
    const fn = directo();
    if (fn) {
      if (espera) { const go = espera.fn; cancelarEspera(); return go(); }          // segundo toque: mandar ya
      if (!ta.value.trim()) return (ta.focus(), toast('Escribí la respuesta primero'));
      const nombreCanal = directoML() ? 'Mercado Libre' : directoMail() ? 'mail (' + e.email + ')' : CANALES[canal.value][0];
      let s = 5; const cuenta = h('b', {}, String(s));
      espera = { fn, t: setInterval(() => {
        if (!document.body.contains(enviar)) return cancelarEspera('Envío cancelado: cambiaste de pantalla');
        s--; cuenta.textContent = String(s); if (s <= 0) { const go = espera.fn; cancelarEspera(); go(); } }, 1000) };
      ta.disabled = true; canal.disabled = true;
      enviar.replaceChildren(ico('next', 18), ' Mandar ya'); enviar.classList.add('con-texto');
      conf.replaceChildren(h('div', { class: 'banner info confirmar', role: 'status', 'data-esperando': '1' },
        h('div', {}, 'Se manda a ', h('b', {}, e.nombre), ' por ' + nombreCanal + ' en ', cuenta, ' s.'),
        h('div', { class: 'row' }, h('button', { class: 'sec', type: 'button', onclick: () => cancelarEspera('Envío cancelado: el texto sigue acá') }, 'Deshacer'))));
      return;
    }
    if (!ta.value.trim()) return (ta.focus(), toast('Escribí la respuesta primero'));
    if (bloqueada(e)) return toast('Está en No contactar: no se envía nada');
    conf.replaceChildren(panelNoDirecto(e, canal.value, ta.value, () => { registrarEnvio(e, canal.value, ta.value, key); ta._despues && ta._despues(); ruta(); }));
  } }, [ico('next', 18), ' Enviar']);
  canal.addEventListener('change', pintar); pintar();
  ta.addEventListener('keydown', ev => { if (ev.key === 'Enter' && (ev.metaKey || ev.ctrlKey) && !ev.isComposing) { ev.preventDefault(); enviar.click(); } });
  const herr = [ia.boton, ...extras].filter(Boolean);
  const rapidas = typeof chipsRapidas === 'function' ? chipsRapidas(e, ta) : null;
  if (op.chat) {
    // la caja crece con el texto (de 1 a ~6 renglones), como en WhatsApp. _ajustar lo usan los que cargan texto sin teclear (borradores)
    ta._ajustar = () => { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight + 2, 168) + 'px'; };
    ta.addEventListener('input', ta._ajustar); ta.addEventListener('focus', ta._ajustar); setTimeout(ta._ajustar, 0);
    aviso.addEventListener('click', () => aviso.classList.toggle('abierta'));   // en el celu la explicación va en 2 renglones; un toque la abre
    const elegir = h('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true, onchange: async ev => {
      const l = [...ev.target.files]; ev.target.value = '';
      for (const a of l.slice(0, 10 - fotos().length)) try { FOTOS_LISTAS.set(e.id, [...fotos(), await prepararFoto(a)]); pintarFotos(); } catch (err) { toast(err.message); }
      if (l.length > 10) toast('Hasta 10 fotos por vez');
    } });
    const foto = h('button', { type: 'button', class: 'sec btn-foto', 'aria-label': 'Mandar una foto', onclick: () => elegir.click() }, ico('image', 22)); pintarFotos();
    return h('div', { class: 'envio envio-chat' }, asuntoI, conf, tira, h('div', { class: 'chat-herr' }, canal, ...herr, rapidas), ia.info,
      h('div', { class: 'chat-escribir' }, ...(CON_ARCHIVOS ? [elegir, foto] : []), ta, enviar), aviso);
  }
  return h('div', { class: 'envio' }, asuntoI, ta._etiqueta ? h('label', { class: 'envio-etq' }, ta._etiqueta) : null, ta, rapidas, ia.info, herr.length ? h('div', { class: 'ia-fila' }, herr) : null, h('div', { class: 'envio-fila' }, canal, enviar), aviso, conf);
}
const idAviso = a => 'av-' + a.key.replace(/[^a-z0-9]/gi, '_');
function tarjetaAviso(a) {
  const e = POR_ID.get(a.emp), blq = e && bloqueada(e);
  const ta = h('textarea', { rows: 3 }, borrador(a));
  const ia = e ? botonIA(e, ta) : { boton: null, info: h('div') };
  const prio = h('select', { onchange: ev => { CL().prio[a.key] = +ev.target.value; claudioGuardar(a.key); toast('Prioridad corregida'); ruta(); } }, NOM_P.map((x, i) => h('option', { value: i, selected: i === a.p }, 'Prioridad: ' + x)));
  return h('div', { class: 'card aviso p' + a.p, id: idAviso(a) },
    h('div', { class: 'row' }, chipP(a.p), a.corregida && h('span', { class: 'chip' }, 'corregida'), h('small', { class: 'sp' }, `${a.tipo}${a.canal && CANALES[a.canal] ? ' · ' + CANALES[a.canal][0] : ''} · ${cuando(a.fecha, true)}`)),
    e ? h('a', { class: 'item', href: '#/hilo/' + e.id }, h('b', {}, e.nombre)) : h('b', {}, a.texto), e && h('small', {}, [e.etapa, e.rubro, lugar(e)].filter(Boolean).join(' · ')),
    h('p', { class: 'razon' }, ico('sparkles', 18), h('span', {}, a.razon)), a.texto && a.tipo !== 'Seguimiento' && a.tipo !== 'Cerrar' && !(a.razon || '').includes(a.texto.slice(0, 60)) && h('small', { class: 'cita' }, '“' + a.texto.slice(0, 160) + '”'),
    e && !blq && (ta._etiqueta = 'Borrador de ' + CL().nombre + ' (editalo):', bloqueEnvio(e, ta, a.canal, a.key, ia)),
    blq && h('div', { class: 'banner bad', role: 'alert' }, ico('ban', 20), h('div', {}, 'No contactar: ' + (e.no_contactar_motivo || ''))),
    h('div', { class: 'mas-fila' }, h('button', { class: 'sec', onclick: () => { resolver(a.key, 'hecho'); if (a.tarea) { a.tarea.hecha = true; guardar(); } ruta(); } }, 'Resuelto'),
      h('button', { class: 'sec', onclick: () => { resolver(a.key, 'pospuesto', { hasta: sumar(hoy(), 1) }); toast('Vuelve mañana'); ruta(); } }, 'Mañana'), prio,
      a.tipo === 'Cerrar' && e && h('button', { class: 'sec', onclick: () => { resolver(a.key, 'pospuesto', { hasta: sumar(hoy(), 60) }); nota(e.id, 'nota', 'interno', 'Seguimiento pausado 60 días (sin respuesta).'); toast('Pausado 60 días'); ruta(); } }, 'Pausar 60 días'),
      a.tipo === 'Cerrar' && e && h('button', { class: 'sec', onclick: () => { moverEtapa(e, 'Perdido'); if ((POR_ID.get(e.id) || e).etapa === 'Perdido') { resolver(a.key, 'hecho'); ruta(); } } }, 'Pasar a Perdido'),
      e && h('a', { class: 'btn sec', href: '#/rama/' + e.id }, 'Rama')));
}

/* rama: recorrido de un contacto en su embudo, con lo que sigue según responda */
function vRama(app, id) {
  const e = POR_ID.get(+id); if (!e) return app.append(vacio('No encontré el cliente.', 'search', irA('#/claudio', 'Volver a Claudio', false)));
  const rev = esRevendedor(e), ORDEN = [...EMBUDOS[embudoDe(e)].etapas, 'Ganado'];
  const hl = hilos().find(x => x.e.id === e.id), idx = ORDEN.indexOf(e.etapa), perdido = e.etapa === 'Perdido';
  app.append(volver('#/hilo/' + e.id, 'Conversación'), h('h2', {}, 'Rama de ' + e.nombre), h('div', {}, chips(e)));
  const paso = (nombre, est, detalle) => h('div', { class: 'paso ' + est }, h('b', {}, est === 'hecho' ? ico('check', 16) : null, est === 'hecho' ? ' ' : '', nombre), detalle && h('small', {}, detalle));
  const arbol = h('div', { class: 'rama' });
  ORDEN.forEach((et, i) => {
    const est = perdido ? (i <= 1 ? 'hecho' : 'futuro') : i < idx ? 'hecho' : i === idx ? 'actual' : 'futuro', r = REGLAS[et];
    arbol.append(paso(et, est, est === 'actual' && r ? `Siguiente: ${r[1]} (en ${r[0]} d)` : null));
    if (rev && et === 'Contactado') arbol.append(h('div', { class: 'sub' }, paso('Si no responde en ' + REGLAS['Contactado'][0] + ' días', 'futuro', 'Seguimiento corto; si sigue sin respuesta, otro canal (nunca dos veces por el mismo día)')));
    if (rev && et === 'Respondió') arbol.append(h('div', { class: 'sub' }, paso('Si dice que no', 'futuro', 'Se marca Perdido con motivo y queda bloqueado para envíos'), paso('Si pasa con otra persona', 'futuro', 'Se anota el nuevo contacto y se sigue por ahí')));
    if (rev && et === 'Precios enviados') arbol.append(h('div', { class: 'sub' }, paso('Si pide condiciones especiales', 'futuro', 'Lo decidís vos: el CRM no inventa precios ni descuentos')));
    if (!rev && et === 'Consultó precio') arbol.append(h('div', { class: 'sub' }, paso('Si no contesta en ' + REGLAS['Consultó precio'][0] + ' días', 'futuro', 'Un seguimiento corto; si sigue sin contestar, no insistir de más')));
    if (!rev && et === 'Falta pago') arbol.append(h('div', { class: 'sub' }, paso('Cuando paga', 'futuro', 'Marcás la venta como cobrada y pasa sola a Ganado')));
  });
  if (perdido) arbol.append(paso('Perdido', 'actual', e.no_contactar_motivo));
  app.append(arbol);
  if (hl) { app.append(h('h3', {}, 'Últimos movimientos')); hl.msgs.slice(0, 6).forEach(m => app.append(burbuja(m, false, { multi: true }))); }
}

/* bandeja unificada */
let bandCanal = 'todos', bandQ = '', bandSolo = false, bandPag = 1;
const POR_PAG = 50, CANALES_BANDEJA = ['todos', 'whatsapp', 'instagram', 'facebook', 'mercadolibre', 'tiktok', 'mail', 'telefono'];
function listaHilos(sel) {
  const todos = hilos(), cuenta = k => todos.filter(x => k === 'todos' || x.canales.includes(k)).length;
  const caja = h('div', { class: 'izq' }), lista = h('div'), info = h('small', { class: 'sp' });
  caja.append(h('div', { class: 'row filtrocanal' }, CANALES_BANDEJA.map(k =>
    h('button', { class: k === bandCanal ? '' : 'sec', onclick: ev => { bandCanal = k; bandPag = 1; if (k === 'tiktok' || $('.dos textarea[data-editado]') === null) return ruta(); caja.querySelectorAll('.filtrocanal button').forEach(x => x.className = x === ev.currentTarget ? '' : 'sec'); pintar(); } }, k === 'todos' ? null : icCanal(k), (k === 'todos' ? 'Todos' : CANALES[k][0]) + ' ' + cuenta(k)))));
  if (bandCanal === 'tiktok') caja.append(h('div', { class: 'banner info' }, 'TikTok no tiene API abierta para mensajes directos: se atiende desde la app de TikTok y se anota acá. Comentarios y leads de anuncios sí se pueden integrar.'));
  const q = h('input', { type: 'search', placeholder: 'Buscar cliente, @instagram o texto', value: bandQ, oninput: ev => { bandQ = ev.target.value; bandPag = 1; pintar(); } });
  const solo = h('input', { type: 'checkbox', style: 'width:auto', checked: bandSolo, onchange: ev => { bandSolo = ev.target.checked; bandPag = 1; pintar(); } });
  caja.append(q, h('div', { class: 'row' }, h('label', { class: 'row' }, solo, 'Solo sin responder'), info), lista);
  function pintar() {
    const qq = bandQ.trim().toLowerCase().replace(/^@/, '');
    const l = todos.filter(x => (bandCanal === 'todos' || x.canales.includes(bandCanal)) && (!bandSolo || (x.ultDir === 'in' && atendible(x.e)))
      && (!qq || (x.e.nombre + ' ' + (x.e.instagram || '') + ' ' + (x.ult.resumen || '')).toLowerCase().includes(qq)));
    info.textContent = l.length + ' conversaciones';
    listaHilos.actual = l;
    lista.replaceChildren();
    if (!l.length) lista.append(vacio(bandQ || bandSolo || bandCanal !== 'todos' ? 'Sin conversaciones con este filtro.' : 'Todavía no hay conversaciones.', 'inbox', (bandQ || bandSolo || bandCanal !== 'todos') && h('button', { class: 'sec', onclick: () => { bandCanal = 'todos'; bandQ = ''; bandSolo = false; bandPag = 1; ruta(); } }, 'Ver todas')));
    const iSel = l.findIndex(x => x.e.id === sel); if (iSel >= bandPag * POR_PAG) bandPag = Math.ceil((iSel + 1) / POR_PAG);   // la abierta siempre visible (j/k)
    l.slice(0, bandPag * POR_PAG).forEach(x => {
      // "Vos:" si lo último lo mandaste vos · cuántos mensajes seguidos esperan respuesta · aviso cuando se termina el plazo de 24 h
      const espera = x.ultDir === 'in' && atendible(x.e), n = espera ? sinLeer(x) : 0, hv = espera ? horasVentana(x) : null;
      const fila = h('a', { class: 'card item hilo' + (sel === x.e.id ? ' sel' : ''), href: '#/hilo/' + x.e.id },
        h('div', { class: 'row' }, h('b', { class: 'sp' }, x.e.nombre),
          typeof chipVentaChat === 'function' ? chipVentaChat(x.e.id) : null,   // "Vendido" / "Falta pago" (13/12)
          h('small', { class: 'hora-msg' }, cuando(x.ult.fecha)),
          espera && (n > 1 ? h('span', { class: 'punto num', role: 'img', 'aria-label': n + ' mensajes sin responder' }, n > 9 ? '9+' : String(n)) : h('span', { class: 'punto', role: 'img', 'aria-label': 'Sin responder' }))),
        h('small', {}, x.canales.map(icCanal), ' ',
          hv != null && hv > 0 && hv <= 6 && h('span', { class: 'chip warn', title: 'Pasadas las 24 h ya no se le puede contestar desde el CRM' }, 'quedan ' + Math.max(1, Math.round(hv)) + ' h'), hv != null && hv > 0 && hv <= 6 ? ' ' : null,
          dirEf(x.ult) === 'out' ? h('span', { class: 'de-vos' }, 'Vos: ') : null, textoMsg(x.ult.resumen).slice(0, 70)));
      lista.append(typeof gestosVenta === 'function' ? gestosVenta(fila, x.e) : fila);   // mantener apretado o deslizar: opciones de venta (13/12)
    });
    if (l.length > bandPag * POR_PAG) lista.append(h('button', { class: 'sec', style: 'width:100%', onclick: () => { bandPag++; pintar(); } }, `Ver más (${l.length - bandPag * POR_PAG} restantes)`));
  }
  pintar();
  return caja;
}
function vBandeja(app) {
  const sinR = hilos().filter(x => x.ultDir === 'in' && atendible(x.e)).length;
  const ultIn = hilos().find(x => dirEf(x.ult) === 'in');   // cuándo entró el último mensaje: se ve que está al día
  app.append(h('div', { class: 'row' }, h('h2', { class: 'sp' }, 'Bandeja'), h('small', {}, sinR + ' esperan respuesta' + (ultIn ? ' · último ' + cuando(ultIn.ult.fecha) : ''))));
  app.append(h('small', { class: 'directo intro' }, 'En vivo: los mensajes nuevos de WhatsApp, Instagram y Facebook aparecen solos. TikTok se anota a mano. Para marcar un pedido o un pago, mantené apretado un chat o deslizalo hacia la izquierda.'));
  app.append(listaHilos());
}
/* Fotos y adjuntos del chat (11/12, "que se puedan ver las fotos que me mandan"). La foto se guarda privada en el bucket
   "chat" (conexión 35) y se ve con un link firmado que dura 1 h. Tocarla la agranda dentro del CRM: no abre otra app ni pestaña. */
const SOLO_ADJ = /^\[[a-z_]+\]$/;
const NOMBRE_ADJ = { image: 'Foto', photo: 'Foto', animated_image: 'GIF', video: 'Video', audio: 'Audio', file: 'Archivo', share: 'Publicación compartida', ig_post: 'Publicación compartida', ig_story: 'Historia compartida', ephemeral: 'Foto que se ve una sola vez', ig_reel: 'Reel', reel: 'Reel',
  story_mention: 'Te mencionó en una historia', story_reply: 'Respondió tu historia', template: 'Plantilla', sticker: 'Sticker', like_heart: 'Me gusta', fallback: 'Adjunto', adjunto: 'Adjunto',
  document: 'Archivo', voice: 'Audio', location: 'Ubicación', contacts: 'Contacto', interactive: 'Respuesta', unsupported: 'Adjunto' };   // los de WhatsApp
// "[image] este mismo" (foto de WhatsApp con texto) → "Foto: este mismo"; con la foto a la vista (sinNombre) → solo "este mismo"
const CON_PIE = /^\[([a-z_]+)\]\s+([\s\S]+)$/;
const textoMsg = (t, sinNombre) => {
  const s = String(t || '').trim(), m = SOLO_ADJ.exec(s);
  if (m) return NOMBRE_ADJ[m[0].slice(1, -1)] || 'Adjunto';
  const p = CON_PIE.exec(s);
  return p && NOMBRE_ADJ[p[1]] ? (sinNombre ? p[2] : NOMBRE_ADJ[p[1]] + ': ' + p[2]) : (t || '');
};
const FOTO_URL = new Map();   // camino → { url, vence }
function fotoChat(camino) {
  const img = h('img', { alt: 'Foto que mandaron por el chat', loading: 'lazy', decoding: 'async' });
  const caja = h('button', { type: 'button', class: 'foto-chat', 'aria-label': 'Ver la foto en grande', onclick: () => img.src && verFoto(img.src) }, img);
  // celular: la foto tarda en llegar y empuja el chat para arriba; si estabas al final, se vuelve a bajar al último mensaje
  img.addEventListener('load', () => { if (document.body.dataset.vista === 'hilo' && matchMedia('(max-width: 899px)').matches && innerHeight + scrollY >= document.documentElement.scrollHeight - 450) alFinalDelChat(); });
  const c = FOTO_URL.get(camino);
  if (c && c.vence > Date.now()) img.src = c.url;
  else if (db) db.storage.from('chat').createSignedUrl(camino, 3600).then(({ data, error }) => {
    if (error || !data) { caja.replaceChildren(h('small', {}, 'Foto (no se pudo cargar)')); return; }
    FOTO_URL.set(camino, { url: data.signedUrl, vence: Date.now() + 50 * 6e4 }); img.src = data.signedUrl;
  }, () => caja.replaceChildren(h('small', {}, 'Foto (no se pudo cargar)')));
  return caja;
}
/* Audios (28/12, Joaquín: "que se puedan escuchar audios desde el CRM"): un toque lo trae (whatsapp-enviar, acción "audio") y suena acá. */
const CON_ARCHIVOS = !!CFG.archivos;   // fotos para mandar y audios: necesitan la conexión 66 y las funciones nuevas (config.js)
const ES_AUDIO = /^\[(audio|voice)\]/, ARCHIVO_AUDIO = /\.(ogg|m4a|mp3|aac|amr|wav|webm)$/i;
function audioChat(m) {
  const caja = h('div', { class: 'audio-chat' });
  const link = async camino => {
    const c = FOTO_URL.get(camino); if (c && c.vence > Date.now()) return c.url;
    const { data, error } = await db.storage.from('chat').createSignedUrl(camino, 3600); if (error || !data) throw new Error('No se pudo abrir el audio');
    FOTO_URL.set(camino, { url: data.signedUrl, vence: Date.now() + 50 * 6e4 }); return data.signedUrl;
  };
  const falla = t => caja.replaceChildren(boton('Reintentar'), h('small', { role: 'alert' }, t));
  const abrir = async () => {
    const b = caja.querySelector('button'); b.disabled = true; b.lastChild.textContent = ' Trayendo…';
    try {
      if (!db) throw new Error('Necesita la base conectada');
      if (!m.adjunto) {
        const r = await fetch(CFG.waUrl, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + await tokenSesion(), apikey: CFG.key }, body: JSON.stringify({ accion: 'audio', mensaje_id: m.id }) });
        const j = await r.json().catch(() => ({})); if (!j.ok) throw new Error(j.error || 'No se pudo traer el audio');
        m.adjunto = j.camino;
      }
      const a = h('audio', { controls: true, preload: 'metadata', 'aria-label': 'Audio del chat' });
      a.addEventListener('play', () => document.querySelectorAll('.audio-chat audio').forEach(x => x !== a && x.pause()));   // uno a la vez
      const alParar = () => setTimeout(() => { if (hayNuevoSinPintar && !escribiendo()) actualizarConBorradores(); }, 300);   // lo que llegó mientras sonaba
      a.addEventListener('ended', alParar);
      a.addEventListener('error', () => falla('Este celular no puede reproducirlo. Probá actualizarlo.'), { once: true });
      a.src = await link(m.adjunto); caja.replaceChildren(a);
      a.play().catch(() => {});   // el iPhone a veces pide un segundo toque: quedan los controles a la vista
    } catch (e) { falla(e instanceof TypeError ? 'Sin conexión. Probá de nuevo.' : e.message); }
  };
  const boton = t => h('button', { type: 'button', class: 'sec', onclick: abrir }, ico('play', 16), ' ' + t);
  caja.append(boton('Escuchar audio')); return caja;
}
function verFoto(url) {
  const cerrar = () => { capa.remove(); document.removeEventListener('keydown', esc); };
  const esc = ev => { if (ev.key === 'Escape') cerrar(); };
  const capa = h('div', { class: 'visor-foto', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Foto en grande', onclick: cerrar },
    h('img', { src: url, alt: 'Foto que mandaron por el chat' }),
    h('button', { type: 'button', class: 'visor-cerrar', 'aria-label': 'Cerrar la foto', onclick: cerrar }, ico('x', 24)));
  document.body.append(capa); document.addEventListener('keydown', esc); capa.querySelector('.visor-cerrar').focus();
}
// Burbuja de chat (15/12, Joaquín: "que se vea como un chat como instagram o whatsapp, no tan robotico"): primero el texto, y la hora
// chiquita abajo a la derecha, adentro de la burbuja (con ✓ si lo mandaste vos). "recibido/enviado" ya lo dice el lado y el color.
// soloHora: dentro de la conversación el día ya lo dice el separador ("Hoy", "Ayer"), así que cada mensaje lleva solo la hora.
// op.multi: la conversación usa más de un canal → cada mensaje dice por cuál (WA, IG…). op.g: lugar en una tanda de mensajes seguidos
// del mismo lado (g-ini, g-med, g-fin), para pegarlos como en Instagram.
const CANAL_CORTO = { whatsapp: 'WA', instagram: 'IG', facebook: 'FB', mercadolibre: 'ML', mail: 'Mail', tiktok: 'TikTok', telefono: 'Llamada' };
const burbuja = (m, soloHora, op = {}) => {
  const d = dirEf(m), inf = infer(m), canalN = (CANALES[m.canal] || [m.canal])[0];
  const hora = soloHora === true ? horaDe(m.fecha) : cuando(m.fecha, true);
  const meta = [op.multi && d !== 'int' ? CANAL_CORTO[m.canal] || canalN : '', hora].filter(Boolean).join(' · ');
  const quien = inf ? 'recibido (inferido)' : d === 'in' ? 'recibido' : d === 'int' ? 'nota' : 'enviado';
  const esAudio = CON_ARCHIVOS && ES_AUDIO.test((m.resumen || '').trim()) || ARCHIVO_AUDIO.test(m.adjunto || ''), soloAudio = esAudio && SOLO_ADJ.test((m.resumen || '').trim());
  const soloFoto = !!m.adjunto && !esAudio && /^\[(image|photo|sticker|animated_image)\]$/.test((m.resumen || '').trim());   // en lo compartido se ve la imagen y abajo qué es
  // --meta-w: lugar que se le deja a la hora al final del último renglón, para que el texto no le pase por encima (como en WhatsApp)
  return h('div', { class: ['burbuja', d, inf && 'inferido', op.g, soloFoto && 'solo-foto'].filter(Boolean).join(' '), title: [cuando(m.fecha, true), canalN, quien].join(' · '),
      style: '--meta-w:' + Math.round(meta.length * 6.4 + (d === 'out' ? 24 : 10)) + 'px' },
    h('span', { class: 'sr' }, [hora, canalN, quien].join(' · ') + ': '),
    d === 'int' ? h('b', { class: 'nota-etq' }, ico('receipt', 13), ' Nota interna') : null,
    esAudio ? audioChat(m) : m.adjunto ? fotoChat(m.adjunto) : null,
    soloFoto ? null : h('div', { class: 'txt' }, soloAudio ? '' : textoMsg(m.resumen, esAudio || !!m.adjunto)),
    h('span', { class: 'meta', 'aria-hidden': 'true' }, meta, d === 'out' ? ico('check', 14) : null));
};
// respuestas rápidas fijas: las guardadas de Instagram que aprobó Joaquín (ventas/respuestas-guardadas.md, 7/12/2026). Cortas a propósito.
const PLANTILLAS = {
  'Hola': 'Buenas! 😊 Qué fragancia te interesaba?',
  // se arman al usarlas: después de las 13 o un día sin reparto no dicen "te llega hoy"
  get 'Precio'() { return enPromo() ? '$790 cada uno, en promo hasta el 31/1 (antes $990) 🔥 ' + (llegaHoy() ? 'Si sos de Montevideo, Costa o Las Piedras y pedís antes de las 13, te llega hoy' : 'En Montevideo, Costa y Las Piedras, si lo pedís hoy, te llega ' + proxRepartoTxt()) + ' 🚚 Y llevando 2, el envío ahí es gratis pagando por transferencia o Mercado Pago. ¿Cuál te gustó?'
    : 'Salen ' + pesos(PRECIO.lista) + ' cada uno 🔥 Llevando 2 o más, el envío es gratis en Montevideo, Costa y Las Piedras pagando por transferencia o Mercado Pago. Cuál te gustó?'; },
  get 'Envío'() { return 'Sí! En Montevideo, Ciudad de la Costa y Las Piedras el envío es $200 con 1 perfume, y gratis desde 2 pagando por transferencia o Mercado Pago. ' + (llegaHoy() ? 'Si pedís antes de las 13 te llega hoy' : 'Si lo pedís hoy, te llega ' + proxRepartoTxt()) + ' 🚚 De qué zona sos?'; },   // Bruno 21/12: aclarar lunes a sábado
  'Interior': 'Al interior enviamos por DAC, sale entre $220 y $250 y se paga en la agencia 📦 De qué ciudad sos?',
  get 'Retiro'() { return conHorarioRetiro('También podés retirar en Animal Club El Pinar, Av. Giannattasio 5288 (lun a vie de 8 a 20, sáb de 8 a 14) 📍'); },
  'Originales?': 'Son inspiraciones exactas de las fragancias originales: Eau de Parfum de 100 ml, duran más de 8 h en la piel 💙 Cuál te gusta?',
  'Duración': 'Duran más de 8 h en la piel y más de 12 h en la ropa ✨',
  'Garantía': 'Vienen nuevos, sellados, con estuche y 6 meses de garantía 💙',
  'Pago': 'Podés pagar por transferencia, Abitab, RedPagos o Mercado Pago (con recargo), y con POS al recibir en la zona del cadete (con POS el envío sale $200) 💳',
  'Cerrar': 'Perfecto! Pasame nombre, dirección y un teléfono y te lo agendo 🙌',
  'Seguimiento': 'Buenas! Te quedaste con alguna duda del perfume? 😊',
  'Por mayor': 'Por mayor salen $550 cada uno desde 8, mezclando las fragancias que quieras 📦 Para revender o para regalos?',
  'Gracias': 'Gracias por tu compra! 💙 Si después nos dejás una reseña en Google Maps nos re ayuda 🫶🏽' };
// la conversación con separadores por día ("Hoy", "Ayer", "Martes 9/12"), como WhatsApp
// Mensajes seguidos del mismo lado, el mismo día y con menos de 10 min entre uno y otro van pegados (una "tanda").
const conDias = (msgs, op = {}) => {
  const out = [], dia = m => fechaMsgLocal(m.fecha).slice(0, 10), ms = m => Date.parse(fechaMsgLocal(m.fecha).replace(' ', 'T')) || 0;
  const junto = (a, b) => !!a && !!b && dirEf(a) === dirEf(b) && dirEf(a) !== 'int' && dia(a) === dia(b) && Math.abs(ms(b) - ms(a)) <= 10 * 6e4;
  let prev = '';
  msgs.forEach((m, i) => {
    const k = dia(m);
    if (/^\d{4}-\d{2}-\d{2}$/.test(k) && k !== prev) { out.push(h('div', { class: 'dia-sep', role: 'separator', 'aria-label': etiquetaDia(k) }, etiquetaDia(k))); prev = k; }
    const a = junto(msgs[i - 1], m), b = junto(m, msgs[i + 1]);
    out.push(burbuja(m, true, { multi: op.multi, g: a && b ? 'g-med' : a ? 'g-fin' : b ? 'g-ini' : '' }));
  });
  return out;
};
// debajo del nombre: @usuario, teléfono, zona, si ya compró y desde cuándo escribe; y cuánto queda para contestarle desde acá
function datosHilo(e, hl) {
  const vs = (S.ventas || []).filter(v => v.empresa_id === e.id && v.estado !== 'Cancelado').sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)));
  const prim = hl ? hl.msgs.filter(m => m.canal !== 'nota').slice(-1)[0] : null;   // msgs va del más nuevo al más viejo
  // @usuario y teléfono: un toque los copia (no se abre ninguna app)
  const copiable = (t, msg) => h('button', { type: 'button', class: 'copiable', title: 'Copiar', 'aria-label': 'Copiar ' + t, onclick: () => copiarTexto(t, msg) }, t);
  const partes = [e.instagram && copiable('@' + String(e.instagram).replace(/^@/, ''), 'Usuario copiado'), e.telefono && copiable(e.telefono, 'Teléfono copiado'), lugar(e),
    vs.length ? 'compró ' + (vs.length === 1 ? '1 vez' : vs.length + ' veces') + ' (última: ' + pesos(vs[0].total) + ', ' + fmtF(vs[0].fecha).slice(0, 5) + ')' : null,
    prim ? 'primer mensaje ' + cuando(prim.fecha, true) : null].filter(Boolean);
  const hv = horasVentana(hl), canal = hl && hl.ult ? (CANALES[hl.ult.canal] || [hl.ult.canal])[0] : '';
  const ventana = hv == null ? null : hv > 0
    ? h('small', { class: 'ventana' + (hv <= 6 ? ' warn' : '') }, 'Quedan ' + Math.max(1, Math.round(hv)) + ' h para contestarle desde acá por ' + canal)
    : h('small', { class: 'ventana warn' }, hl.ult.canal === 'whatsapp' ? 'Pasaron 24 h: por WhatsApp solo se le puede mandar una plantilla' : 'Pasaron 24 h: desde acá ya no se le puede escribir por ' + canal);
  const stock = stockChat(hl);   // de qué perfume habla y cuánto hay
  return partes.length || ventana || stock ? h('div', { class: 'hilo-datos' }, partes.length ? h('small', {}, partes.flatMap((p, i) => i ? [' · ', p] : [p])) : null, stock, ventana) : null;
}
/* Celular (15/12, "que se vea como un chat como instagram o whatsapp"): arriba una barra fija con la flecha para volver, la cara
   (iniciales y el canal) y el nombre; tocando el nombre se abren o cierran los datos (teléfono, zona, compras, stock, Ficha, Rama,
   Cotizar, Resuelto). A la derecha, la venta: muestra si pagó o el pedido y un toque abre Pedido / Pagado (la misma hoja de la Bandeja).
   En la compu la barra no se ve: queda todo como antes. */
let INFO_HILO = null;   // de qué conversación quedó abierto el panel de datos (así no se cierra cuando la pantalla se actualiza)
function cabeceraHilo(e, hl, info, blq) {
  const canal = hl && hl.ult && CANALES[hl.ult.canal] ? hl.ult.canal : '';
  const hv = horasVentana(hl);
  const sub = hv == null ? e.etapa : hv > 0 ? Math.min(24, Math.max(1, Math.round(hv))) + ' h para responder' : 'Pasaron las 24 h';
  const ini = String(e.nombre || '').replace(/[^\p{L}\p{N}\s]/gu, ' ').trim().split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?';
  const quien = h('button', { type: 'button', class: 'cab-quien', 'aria-controls': 'chat-info', 'aria-expanded': String(INFO_HILO === e.id),
      'aria-label': e.nombre + ': ver o esconder sus datos', onclick: ev => {
        const abrir = INFO_HILO !== e.id; INFO_HILO = abrir ? e.id : null;
        info.classList.toggle('abierta', abrir); ev.currentTarget.setAttribute('aria-expanded', String(abrir));
      } },
    h('span', { class: 'cab-avatar', style: '--tono:' + ((e.id * 47) % 360), 'aria-hidden': 'true' }, ini, canal ? h('i', { class: 'cab-canal c-' + canal }) : null),
    h('span', { class: 'cab-txt' }, h('b', {}, e.nombre), h('small', { class: hv != null && hv <= 6 ? 'warn' : '' }, sub)),
    h('span', { class: 'cab-flecha', 'aria-hidden': 'true' }, ico('next', 16)));
  let venta = null;
  if (!blq && typeof hojaVenta === 'function') {
    const v = ventaDelChat(e.id), p = pedidoDe(e), pagada = ventaPagada(v);
    const [cls, icono, txt] = p ? [p.para <= hoy() ? 'warn' : 'ped', 'calendar', 'Pedido ' + pedidoCuando(p)] : v ? (pagada ? ['ok', 'check', 'Pagó'] : ['warn', 'clock', 'Falta pago']) : ['', 'cash', 'Venta'];
    venta = h('button', { type: 'button', class: 'cab-venta ' + cls, 'aria-label': txt + ': marcar pedido o pago', onclick: () => hojaVenta(e) }, ico(icono, 16), h('span', {}, txt));
  }
  return h('div', { class: 'chat-cab' }, h('a', { class: 'cab-volver', href: '#/bandeja', 'aria-label': 'Volver a la Bandeja' }, ico('back', 22)), quien, venta);
}
function vHilo(app, id) {
  const e = POR_ID.get(+id); if (!e) return app.append(vacio('No encontré la conversación.', 'message', irA('#/bandeja', 'Volver a la Bandeja', false)));
  const wrap = h('div', { class: 'dos' }), der = h('div', { class: 'der' });
  wrap.append(listaHilos(e.id), der); app.append(wrap);
  const hl = hilos().find(x => x.e.id === e.id), msgs = hl ? [...hl.msgs].reverse() : [], blq = bloqueada(e);
  // las 4 acciones en una sola fila (en el celular se desliza de costado en vez de ocupar dos renglones)
  const acciones = h('div', { class: 'row acciones-hilo' }, h('a', { class: 'btn sec', href: '#/empresa/' + e.id }, 'Ficha'), h('a', { class: 'btn sec', href: '#/rama/' + e.id }, 'Rama'), h('a', { class: 'btn sec', href: '#/cotizar/' + e.id }, 'Cotizar'));
  // "Vendido / Pagado" (13/12): bien a la vista arriba del chat, fuera de la fila que se desliza. Si el CRM ya detectó la venta
  // en el chat, aparece su aviso con "Cargar" y no se repite el botón (ventas-chat.js → estadoVentaChat). En el celu va en la barra de arriba.
  const avisoV = !blq && typeof avisoVentaChat === 'function' ? avisoVentaChat(e) : null;
  const estadoV = !blq && typeof estadoVentaChat === 'function' ? estadoVentaChat(e, !!avisoV) : null;
  const info = h('div', { class: 'chat-info' + (INFO_HILO === e.id ? ' abierta' : ''), id: 'chat-info' }, datosHilo(e, hl), h('div', {}, chips(e)), acciones);
  der.append(volver('#/bandeja', 'Bandeja'), h('h2', {}, e.nombre), cabeceraHilo(e, hl, info, blq), info, estadoV, avisoV);
  $('#tit').textContent = e.nombre;   // arriba se ve con quién hablás aunque bajes hasta la respuesta
  if (blq) der.append(h('div', { class: 'banner bad', role: 'alert' }, ico('ban', 20), h('div', {}, 'No contactar: ' + (e.no_contactar_motivo || '') + '. No se puede enviar.')));
  if (hl && hl.ultDir === 'in' && !blq) acciones.append(h('button', { class: 'sec', title: 'Atajo: e', onclick: () => resolverHilo(e.id, true) }, ico('check', 18), h('span', {}, 'Resuelto', h('span', { class: 'no-celu' }, ' (no necesita respuesta)'))));   // todo en un span: el botón separa sus partes con un hueco de 8 px y el paréntesis quedaba lejos
  requestAnimationFrame(() => { const s = $('.izq .hilo.sel'); s && s.scrollIntoView({ block: 'nearest' }); });
  const avs = avisos().filter(a => a.emp === e.id && a.tipo !== 'Tarea vencida' && a.tipo !== 'Pago'), av = avs.find(a => a.key.startsWith('resp:')) || avs[0];   // el cobro se resuelve en Claudio/Ventas, no al contestar
  if (av && !blq) der.append(h('div', { class: 'card aviso p' + av.p }, chipP(av.p), h('p', { class: 'razon' }, ico('sparkles', 18), h('span', {}, av.razon)),
    h('button', { class: 'sec', onclick: () => { ta.value = borrador(av); ta._ajustar && ta._ajustar(); ta.focus(); } }, 'Usar borrador de ' + CL().nombre)));
  const caja = h('div', { class: 'chat' }, msgs.length ? conDias(msgs, { multi: !!hl && hl.canales.filter(c => c !== 'nota').length > 1 }) : vacio('Sin mensajes todavía. Escribí el primero abajo.', 'message'));
  ENVIOS = ENVIOS.filter(x => !(x.est === 'ok' && x.e.id === e.id));   // los confirmados ya están entre los mensajes
  const env = h('div', { class: 'chat-env', 'data-emp': e.id }); env._dibujados = new Set(msgs.map(m => String(m.id))); env.append(...enviosDe(e.id, env._dibujados).map(burbujaEnvio));
  if (env.children.length && !msgs.length) caja.replaceChildren(); caja.append(env);
  der.append(caja); requestAnimationFrame(() => { caja.scrollTop = caja.scrollHeight; });   // lo último que dijo el cliente, a la vista
  const ta = h('textarea', { rows: 1, placeholder: blq ? 'Bloqueado' : 'Escribí un mensaje', 'aria-label': 'Mensaje para ' + e.nombre, disabled: blq });
  const plant = h('select', { disabled: blq, 'aria-label': 'Respuestas rápidas', onchange: ev => { if (ev.target.value) { ta.value = PLANTILLAS[ev.target.value]; ta._ajustar && ta._ajustar(); } ev.target.value = ''; } }, h('option', { value: '' }, 'Respuestas rápidas…'), Object.keys(PLANTILLAS).map(k => h('option', { value: k }, k)));
  const iaH = blq ? { boton: null, info: h('div') } : botonIA(e, ta);
  if (blq) der.append(h('div', { class: 'card caja-resp' }, ta));
  else der.append(h('div', { class: 'card caja-resp' }, bloqueEnvio(e, ta, hl && hl.ult.canal, av && av.key, iaH, [plant], { chat: true }),
    h('small', { class: 'ayuda-envio' }, (ML_DIRECTO ? 'WhatsApp, Instagram, Facebook y Mercado Libre se mandan' : 'WhatsApp, Instagram y Facebook se mandan') + ' directo desde acá, al instante (Cmd+Enter o Ctrl+Enter en la compu). El mail también sale directo.' + (ML_DIRECTO ? '' : ' Mercado Libre por ahora se responde desde el sistema de Recover: te copia el texto.') + ' Si un canal no deja mandar desde acá, te explica por qué, copia el texto y podés registrar que lo mandaste.')));
  // celular: al abrir la conversación baja directo al último mensaje (como WhatsApp); la caja de respuesta queda fija abajo.
  // Solo al abrirla: si la pantalla se actualiza mientras leés (mensaje nuevo, tocaste un botón), no te mueve.
  // y después de mandar un mensaje, baja hasta el que acabás de mandar (como WhatsApp)
  ta._despues = () => { BAJAR_CHAT = true; };
  if ((!ruta.misma || BAJAR_CHAT) && matchMedia('(max-width: 899px)').matches) requestAnimationFrame(alFinalDelChat);
  BAJAR_CHAT = false;
}
let BAJAR_CHAT = false;
const alFinalDelChat = () => window.scrollTo(0, document.documentElement.scrollHeight);

/* mails */
/* mails de gente que todavía no está cargada como empresa */
function vSinAsignar(app) {
  const filas = (S.sinAsignar || []).slice().sort((a, b) => (b.fecha || '').localeCompare(a.fecha || ''));
  if (!filas.length) return app.append(vacio('No hay mails sin asignar', 'check'));
  app.append(h('small', {}, 'Mails de personas que no están cargadas. Asignalos a un contacto (queda guardado ese mail para que la próxima vez entre solo) o descartalos.'));
  filas.slice(0, 40).forEach(f => {
    const q = h('input', { placeholder: 'Buscar contacto para asignar…', 'aria-label': 'Buscar contacto' }), res = h('div');
    q.addEventListener('input', () => {
      const t = q.value.trim().toLowerCase(); res.replaceChildren(); if (t.length < 2) return;
      EMP.filter(e => (e.nombre + ' ' + (e.instagram || '') + ' ' + (e.email || '')).toLowerCase().includes(t)).slice(0, 5)
        .forEach(e => res.append(h('button', { class: 'sec', style: 'width:100%;justify-content:flex-start;margin-top:6px', onclick: async ev => { const b = ev.currentTarget; if (b.disabled) return; b.disabled = true; try { await asignarMail(f, e); } finally { b.disabled = false; } } }, e.nombre + ' · ' + e.etapa)));
    });
    app.append(h('div', { class: 'card' }, h('div', { class: 'row' }, h('b', { class: 'sp' }, f.contraparte), h('small', {}, (f.direccion === 'in' ? 'recibido' : 'enviado') + ' · ' + cuando(f.fecha, true))),
      h('small', {}, (f.asunto || '') + (f.resumen ? ' — ' + f.resumen.slice(0, 120) : '')), q, res,
      h('button', { class: 'bad', style: 'margin-top:8px', onclick: () => descartarMail(f) }, 'Descartar')));
  });
  if (filas.length > 40) app.append(h('p', { class: 'vacio' }, `Mostrando 40 de ${filas.length}`));
}
async function asignarMail(f, e) {
  if (!db) return toast('Solo disponible conectado a la base');
  const dir = f.direccion === 'in' ? 'in' : 'out', resumen = ((f.asunto || '') + (f.resumen ? ' — ' + f.resumen : '')).slice(0, 300);
  const ins = await db.from('mensajes').insert({ empresa_id: e.id, canal: 'mail', direccion: dir, fecha: f.fecha, resumen, cuerpo: f.cuerpo, origen: 'gmail-sync', externo_id: f.externo_id, historico: false }).select('id').single();
  if (ins.error) return toast('No se pudo asignar: ' + ins.error.message);
  const del = await db.from('mensajes_sin_asignar').delete().eq('id', f.id);
  if (del.error) toast('Se asignó, pero no pude limpiar la lista: ' + del.error.message);
  const extra = [...(e.emails_extra || [])]; if (e.email !== f.contraparte && !extra.includes(f.contraparte)) extra.push(f.contraparte);
  cambiar(e.id, { emails_extra: extra }, ['emails_extra']);
  S.mensajes.push({ id: ins.data.id, empresa_id: e.id, canal: 'mail', direccion: dir, fecha: fechaCorta(f.fecha), resumen });
  S.sinAsignar = S.sinAsignar.filter(x => x.id !== f.id);
  toast('Asignado a ' + e.nombre); ruta();
}
async function descartarMail(f) {
  if (!db || !confirm('¿Descartar este mail? Deja de aparecer acá.')) return;
  // se marca, no se borra: Gmail se sincroniza mirando los últimos días y, si se borrara, el mail volvería a aparecer
  const { error } = await db.from('mensajes_sin_asignar').update({ descartado: true }).eq('id', f.id);
  if (error) return toast('No se pudo descartar: ' + error.message);
  S.sinAsignar = S.sinAsignar.filter(x => x.id !== f.id); toast('Descartado'); ruta();
}

function vMails(app, arg) {
  const tab = arg || 'enviados', ms = todosMsgs().filter(m => m.canal === 'mail' && POR_ID.has(m.empresa_id));
  const enviados = ms.filter(m => dirEf(m) === 'out'), recib = ms.filter(m => dirEf(m) === 'in');
  const hace24 = new Date(Date.now() - 864e5), ult24 = enviados.filter(m => m.fecha && new Date(m.fecha.replace(' ', 'T')) > hace24).length;
  const respondieron = new Set(recib.map(m => m.empresa_id)), empEnv = new Set(enviados.map(m => m.empresa_id));
  const sinResp = [...empEnv].filter(i => !respondieron.has(i) && atendible(POR_ID.get(i)));
  const rebotados = EMP.filter(e => e.mail_invalido).length;
  app.append(h('h2', {}, 'Mails'), h('div', { class: 'kpis' }, kpi(enviados.length, 'mails enviados'), kpi(respondieron.size, 'contactos que respondieron'), kpi(ult24 + ' / ~95', 'enviados en 24 h (cupo Gmail)'), kpi(rebotados, 'mails que rebotaron')));
  const hayBuzon = Array.isArray(S.sinAsignar), nSin = hayBuzon ? S.sinAsignar.length : 0;
  app.append(h('div', { class: 'row' }, [['enviados', 'Enviados'], ['respuestas', 'Respuestas'], ['sinrespuesta', 'Sin respuesta']].concat(hayBuzon ? [['sinasignar', 'Sin asignar' + (nSin ? ' (' + nSin + ')' : '')]] : []).map(([k, n]) => h('a', { class: 'btn ' + (tab === k ? '' : 'sec'), href: '#/mails/' + k }, n))));
  if (tab === 'sinasignar' && hayBuzon) return vSinAsignar(app);
  const fila = (m, nota) => { const e = POR_ID.get(m.empresa_id); return h('a', { class: 'card item', href: '#/hilo/' + e.id }, h('b', {}, e.nombre), h('small', {}, [cuando(m.fecha, true), e.email, nota || m.resumen].filter(Boolean).join(' · '))); };
  const lista = tab === 'respuestas' ? recib.sort((a, b) => (b.fecha || '').localeCompare(a.fecha || '')).map(m => fila(m))
    : tab === 'sinrespuesta' ? sinResp.map(i => { const m = enviados.filter(x => x.empresa_id === i).sort((a, b) => (b.fecha || '').localeCompare(a.fecha || ''))[0]; return fila(m, 'sin respuesta ' + hace(m.fecha)); })
    : enviados.sort((a, b) => (b.fecha || '').localeCompare(a.fecha || '')).map(m => fila(m));
  if (!lista.length) app.append(vacio('No hay mails acá todavía.', 'mail'));
  lista.slice(0, 60).forEach(x => app.append(x));
  if (lista.length > 60) app.append(h('p', { class: 'vacio' }, `Mostrando 60 de ${lista.length}`));
  app.append(h('small', {}, 'Los mails de ventas.mxcperfumeria@gmail.com entran por el Apps Script de MXC: cada hora se sincronizan con el CRM y se asignan por mail exacto.'));
}

/* instagram: lo real es el control de DMs por día */
function vInstagram(app) {
  const dm = todosMsgs().filter(m => m.canal === 'instagram' && dirEf(m) === 'out' && m.fecha), por = {};
  dm.forEach(m => { const d = m.fecha.slice(0, 10); por[d] = (por[d] || 0) + 1; });
  const dias14 = [...Array(14)].map((_, i) => sumar(hoy(), -13 + i)), max = Math.max(25, ...dias14.map(d => por[d] || 0)), LIM = 15, ALTO = 20;
  const resp = hilos().filter(x => x.canales.includes('instagram') && x.ultDir === 'in' && atendible(x.e));
  app.append(h('h2', {}, 'Instagram · @mxc.perfumes'), h('div', { class: 'kpis' }, kpi(por[hoy()] || 0, 'DMs enviados hoy (límite ' + LIM + ')'), kpi(dias14.reduce((a, d) => a + (por[d] || 0), 0), 'DMs en 14 días'),
    kpi(dias14.filter(d => (por[d] || 0) > ALTO).length, 'días que pasaron de ' + ALTO + ' (riesgo)'), kpi(resp.length, 'esperan respuesta')));
  app.append(h('h3', {}, 'DMs por día (últimos 14)'), h('div', { class: 'card' }, dias14.map(d => { const n = por[d] || 0; return h('div', { class: 'barra' }, h('small', {}, fmtF(d).slice(0, 5)), h('div', { class: 'tira' }, h('i', { class: n > ALTO ? 'mal' : n > LIM ? 'ojo' : '', style: 'width:' + Math.round(n / max * 100) + '%' })), h('small', {}, n)); }),
    h('small', {}, 'Instagram limita los DMs en frío: más de ~15 a 20 por día arriesga la cuenta. Rojo = te pasaste.')));
  app.append(h('h3', {}, 'Respondieron por Instagram'), ...(resp.length ? resp.slice(0, 10).map(x => h('a', { class: 'card item', href: '#/hilo/' + x.e.id }, h('b', {}, x.e.nombre), h('small', {}, (x.ult.resumen || '').slice(0, 90)))) : [h('p', { class: 'vacio' }, 'Nadie esperando')]));
  const zona = h('div', { 'aria-live': 'polite' }, esqueleto(6, 'grilla'));
  app.append(h('h3', {}, 'Publicaciones y métricas'), zona);
  cargarMetricasIG(zona);
}
/* Fase 4: publicaciones y métricas de Instagram desde la Edge Function instagram-metricas (solo lectura). */
async function cargarMetricasIG(zona) {
  const falla = t => zona.replaceChildren(h('div', { class: 'banner bad', role: 'alert' }, ico('ban', 18), h('div', {}, t)), h('button', { class: 'sec', type: 'button', onclick: () => { zona.replaceChildren(esqueleto(6, 'grilla')); cargarMetricasIG(zona); } }, 'Reintentar'));
  if (!db || !CFG.igUrl) return falla(!db ? 'Las métricas necesitan la base conectada.' : 'Las métricas de Instagram todavía no están conectadas (se suman en una fase siguiente).');
  try {
    const tokenSes = await tokenSesion();
    const r = await fetch(CFG.igUrl, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tokenSes, apikey: CFG.key }, body: '{}' });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.ok) return falla(r.status === 404 ? 'Todavía no está desplegada la función instagram-metricas.' : (j.error || 'Error ' + r.status));
    const n = x => x == null ? '–' : Number(x).toLocaleString('es-UY');
    const ps = j.posts || [], conIns = j.insights;
    const prom = k => { const v = ps.map(p => p[k]).filter(x => typeof x === 'number'); return v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : null; };
    const mejor = ps.slice().sort((a, b) => ((b.likes || 0) + (b.comentarios || 0) * 3 + (b.guardados || 0) * 2) - ((a.likes || 0) + (a.comentarios || 0) * 3 + (a.guardados || 0) * 2))[0];
    const segura = u => /^https:\/\//i.test(u || '') ? u : null;
    const tarjeta = p => h('div', { class: 'card item ig-post' },
      segura(p.imagen) ? h('img', { src: p.imagen, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' }) : h('div', { class: 'ig-sin' }, ico('instagram', 24)),
      h('div', { class: 'ig-dato' }, h('small', {}, [p.tipo === 'REEL' ? 'Reel' : p.tipo === 'VIDEO' ? 'Video' : p.tipo === 'CAROUSEL_ALBUM' ? 'Carrusel' : 'Foto', p.fecha ? fmtF(p.fecha.slice(0, 10)) : ''].filter(Boolean).join(' · ')),
        h('b', {}, (p.texto || '(sin texto)').slice(0, 90)),
        h('small', {}, '♥ ' + n(p.likes) + ' · 💬 ' + n(p.comentarios) + (conIns ? ' · alcance ' + n(p.alcance) + ' · guardados ' + n(p.guardados) : ''))));
    zona.replaceChildren(...[
      h('div', { class: 'kpis' }, kpi(n((j.cuenta || {}).seguidores), 'seguidores'), kpi(n((j.cuenta || {}).publicaciones), 'publicaciones'), kpi(n(prom('likes')), 'likes promedio (últimas ' + ps.length + ')'), kpi(n(prom('comentarios')), 'comentarios promedio')),
      conIns ? null : h('div', { class: 'banner info' }, ico('bell', 18), h('div', {}, 'El alcance y los guardados no están disponibles: el token de Meta no tiene el permiso instagram_manage_insights. Likes, comentarios y seguidores sí.')),
      mejor ? h('div', { class: 'card' }, h('small', {}, 'La que mejor anduvo'), h('b', {}, (mejor.texto || '(sin texto)').slice(0, 120)), h('small', {}, '♥ ' + n(mejor.likes) + ' · 💬 ' + n(mejor.comentarios))) : null,
      h('div', { class: 'ig-grid' }, ps.length ? ps.map(tarjeta) : [vacio('Todavía no hay publicaciones.', 'instagram')]),
      h('small', {}, 'Actualizado ' + new Date(j.actualizado).toLocaleTimeString('es-UY', { hour: '2-digit', minute: '2-digit' }) + ' · se guarda 5 min')].filter(Boolean));
  } catch (err) { falla(err.message || String(err)); }
}
function conectar(nombre, pasos, fase) {
  return h('div', { class: 'card' }, h('div', { class: 'row' }, h('b', { class: 'sp' }, nombre), h('span', { class: 'chip gab' }, 'Sin conectar · ' + fase)), h('small', {}, 'Para conectarlo:'), h('ol', {}, pasos.map(p => h('li', {}, p))));
}

/* meta ads: no hay datos reales todavía, no se inventan */
let adsDias = 'mes';   // 'mes', 'mes_pasado' o 7/14/30/90 días
function vMeta(app) {
  const zona = h('div', { 'aria-live': 'polite' }, esqueleto(4));
  const sel = h('select', { 'aria-label': 'Período', onchange: ev => { adsDias = /^\d+$/.test(ev.target.value) ? +ev.target.value : ev.target.value; zona.replaceChildren(esqueleto(4)); cargarAds(zona); } }, [['mes', 'Este mes'], ['mes_pasado', 'Mes pasado'], [7, 'Últimos 7 días'], [14, 'Últimos 14 días'], [30, 'Últimos 30 días'], [90, 'Últimos 90 días']].map(([d, t]) => h('option', { value: d, selected: d === adsDias }, t)));
  const porAd = EMP.filter(e => e.campos && e.campos.anuncio), ganadasAd = porAd.filter(e => e.etapa === 'Ganado').length;
  const grupos = {}; porAd.forEach(e => { const a = e.campos.anuncio, k = a.titulo || ('Anuncio ' + a.ad_id); (grupos[k] = grupos[k] || []).push(e); });
  const tarjetaAd = h('div', { class: 'card' }, h('b', {}, 'Clientes que llegaron por anuncios (según el CRM)'),
    porAd.length ? h('div', {}, h('small', {}, porAd.length + ' contactos · ' + ganadasAd + ' ganados'), ...Object.entries(grupos).sort((a, b) => b[1].length - a[1].length).slice(0, 8).map(([k, l]) => h('div', { class: 'row' }, h('span', { class: 'sp' }, k), h('small', {}, l.length + ' · ' + l.filter(e => e.etapa === 'Ganado').length + ' ganados'))))
      : h('small', {}, 'Todavía ninguno. Cuando alguien escriba desde un anuncio que va a WhatsApp, Instagram o Messenger, queda registrado de cuál (no hace falta UTM para eso).'));
  app.append(h('div', { class: 'row' }, h('h2', { class: 'sp' }, 'Meta Ads'), sel), zona, tarjetaAd,
    h('div', { class: 'card' }, h('b', {}, 'Regla fija'), h('p', {}, 'Este panel solo lee. El CRM nunca cambia inversión ni presupuesto sin tu confirmación explícita; pausar, editar textos y crear anuncios también pedirán tu OK.')),
    h('small', {}, 'Mercado Ads, Google Ads y TikTok Ads se suman en esta misma sección.'));
  cargarAds(zona);
}
async function cargarAds(zona) {
  const falla = t => zona.replaceChildren(h('div', { class: 'banner bad', role: 'alert' }, ico('ban', 18), h('div', {}, t)), h('button', { class: 'sec', type: 'button', onclick: () => { zona.replaceChildren(esqueleto(4)); cargarAds(zona); } }, 'Reintentar'));
  if (!db || !CFG.adsUrl) return falla('Las campañas necesitan la base conectada.');
  try {
    const tokenSes = await tokenSesion();
    const r = await fetch(CFG.adsUrl, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tokenSes, apikey: CFG.key }, body: JSON.stringify({ dias: adsDias }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.ok) return falla(r.status === 404 ? 'Todavía no está desplegada la función meta-ads-metricas.' : (j.error || 'Error ' + r.status));
    const mon = j.cuenta.moneda || '', n = x => x == null ? '–' : Number(x).toLocaleString('es-UY', { maximumFractionDigits: 0 });
    const plata = x => x == null ? '–' : mon + ' ' + Number(x).toLocaleString('es-UY', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const t = j.totales, res = t.conversaciones + t.leads;
    const maxDia = Math.max(1, ...j.por_dia.map(d => d.gasto));
    const ETQ = { ACTIVE: ['Activa', 'cli'], PAUSED: ['Pausada', 'gab'], CAMPAIGN_PAUSED: ['Pausada', 'gab'], ARCHIVED: ['Archivada', 'gab'], WITH_ISSUES: ['Con problemas', 'nc'], IN_PROCESS: ['En revisión', 'gab'] };
    const fila = c => { const [et, tono] = ETQ[c.estado] || [c.estado || '', 'gab'];
      return h('div', { class: 'card' }, h('div', { class: 'row' }, h('b', { class: 'sp' }, c.nombre || '(sin nombre)'), et ? h('span', { class: 'chip ' + tono }, et) : null),
        h('small', {}, 'Gasto ' + plata(c.gasto) + (c.presupuesto_diario ? ' · presupuesto ' + plata(c.presupuesto_diario) + ' por día' : '') + ' · alcance ' + n(c.alcance) + ' · clics ' + n(c.clics) + ' · CTR ' + c.ctr.toFixed(2).replace('.', ',') + '%'),
        h('small', {}, (c.conversaciones ? n(c.conversaciones) + ' conversaciones' : '') + (c.conversaciones && c.leads ? ' · ' : '') + (c.leads ? n(c.leads) + ' leads' : '') + (c.costo_resultado != null ? ' · ' + plata(c.costo_resultado) + ' por resultado' : (!c.conversaciones && !c.leads ? 'Sin resultados registrados' : '')) + (c.compras ? ' · ' + n(c.compras) + (c.compras === 1 ? ' venta marcada' : ' ventas marcadas') : ''))); };
    zona.replaceChildren(...[
      h('small', {}, j.cuenta.nombre + ' · ' + mon + (j.otras_cuentas ? ' · hay ' + j.otras_cuentas + ' cuenta(s) más que no se muestran' : '')),
      h('div', { class: 'kpis' }, kpi(plata(t.gasto), adsDias === 'mes' ? 'gasto este mes' : adsDias === 'mes_pasado' ? 'gasto del mes pasado' : 'gasto'), kpi(n(t.alcance), 'alcance'), kpi(n(res), 'resultados (conversaciones + leads)'), kpi(plata(t.costo_resultado), 'costo por resultado'),
        kpi(n(t.compras || 0), 'ventas marcadas en los chats'), t.compras ? kpi(plata(t.costo_compra), 'de anuncios por venta') : null,
        j.presupuesto && j.presupuesto.campanas_activas ? kpi(plata(j.presupuesto.diario_activo), 'presupuesto por día (' + j.presupuesto.campanas_activas + (j.presupuesto.campanas_activas === 1 ? ' campaña activa' : ' campañas activas') + ')') : null),
      j.por_dia.length ? h('h3', {}, 'Gasto por día') : null,
      j.por_dia.length ? h('div', { class: 'card' }, j.por_dia.slice(-30).map(d => h('div', { class: 'barra pl' }, h('small', {}, fmtF(d.fecha).slice(0, 5)), h('div', { class: 'tira' }, h('i', { style: 'width:' + Math.round(d.gasto / maxDia * 100) + '%' })), h('small', {}, plata(d.gasto))))) : null,
      h('h3', {}, 'Campañas'),
      ...(j.campanas.length ? j.campanas.map(fila) : [vacio('No hubo gasto en este período. Probá con otro período arriba.', 'megaphone')]),
      h('small', {}, 'Actualizado ' + new Date(j.actualizado).toLocaleTimeString('es-UY', { hour: '2-digit', minute: '2-digit' }) + ' · se guarda 5 min. Los resultados salen de lo que Meta registra: conversaciones de mensajes iniciadas y leads. Las ventas marcadas son los chats con la etiqueta Pedido, Pagado o Enviado de gente que vino por un anuncio.')].filter(Boolean));
  } catch (err) { falla(err.message || String(err)); }
}

/* ---------- menú lateral ---------- */
const MENU = [
  ['Principal', [['hoy', 'home', 'Hoy'], ['claudio', 'sparkles', 'Claudio · para resolver']]],
  ['Mensajes', [['bandeja', 'inbox', 'Bandeja (WA · IG · FB · TikTok)'], ['recuperar', 'star', 'Para recuperar (cotizados sin cerrar)'], ['bienvenida', 'heart', 'Bienvenida (seguidores nuevos de Instagram)'], ['links', 'cash', 'Links de pago (Mercado Pago)'], ['mails', 'mail', 'Mails']]],   // links: debajo de la Bandeja (16/12, Joaquín)
  ['CRM', [['contactos', 'users', 'Contactos'], ['prospeccion', 'search', 'Alcance (prospectos y seguir gente)'], ['rendimiento', 'chart', 'Rendimiento'], ['embudo', 'funnel', 'Embudo de ventas'], ['pipeline', 'kanban', 'Pipeline'], ['seguimiento', 'star', 'Seguimiento especial'], ['embajadores', 'heart', 'Embajadores de la marca'],['ventas', 'cash', 'Ventas'], ['stock', 'cart', 'Stock (perfumes y movimientos)'], ['pedidos', 'cart', 'Pedidos web pagados'], ['gastos', 'receipt', 'Gastos'], ['tareas', 'calendar', 'Agenda y tareas']]],   // gastos: sección propia (17/12, Joaquín)
  ['Marketing', [['retargeting', 'clock', 'Retargeting'], ['meta', 'megaphone', 'Meta Ads'], ['instagram', 'instagram', 'Instagram']]],
  ['Sistema', [['sombra', 'sparkles', 'Respuestas en sombra'], ['mas', 'sliders', 'Más y ajustes']]],
  ['Optimización', [['estado', 'funnel', 'Estado del embudo']]]];   // al final de la barra (16/12, Joaquín)
const TITULOS = { empresa: 'Ficha', cotizar: 'Cotizar', hilo: 'Conversación', rama: 'Rama', mercadolibre: 'Mercado Libre', duplicados: 'Duplicados' };
const TABS = [['hoy', 'home', 'Hoy'], ['claudio', 'sparkles', 'Claudio'], ['bandeja', 'inbox', 'Bandeja'], ['contactos', 'users', 'Contactos']];
const ALIAS = { seguir: 'prospeccion', empresa: 'contactos', cotizar: 'contactos', hilo: 'bandeja', rama: 'claudio', mercadolibre: 'ventas' };
function menuTexto(n) {   // "Claudio · para resolver" → Claudio + "para resolver" chiquito; "Bandeja (WA · IG…)" → Bandeja + "WA · IG…"
  const m = n.match(/^(.+?) \((.+)\)$/) || n.match(/^(.+?) · (.+)$/);
  return h('span', { class: 'sp menu-txt' }, h('span', { class: 'menu-t' }, m ? m[1] : n), m ? h('small', { class: 'menu-sub' }, m[2]) : null);
}
function marcarMenu(v) {
  const cont = $('#menu-items'); if (!cont) return;
  const av = avisos(), tareasV = S.tareas.filter(t => !t.hecha && t.vence && t.vence < hoy()).length, sinR = hilos().filter(x => x.ultDir === 'in' && atendible(x.e)).length;
  const badge = { claudio: av.filter(a => a.p <= 1).length, bandeja: sinR, tareas: tareasV, seguimiento: typeof segPendientes === 'function' ? segPendientes().length : 0, embajadores: typeof embPendientes === 'function' ? embPendientes().length : 0 };
  const activo = ALIAS[v] || v, plano = MENU.flatMap(([, l]) => l);
  cont.replaceChildren(h('div', { class: 'marca' }, h('img', { src: 'logo.png', alt: 'MXC' }), h('small', {}, 'CRM')),
    ...MENU.map(([t, items]) => h('div', {}, h('h4', {}, t), items.map(([k, i, n]) => h('a', { href: '#/' + k, class: k === activo ? 'on' : '', 'aria-current': k === activo ? 'page' : null, onclick: cerrarMenu },
      ico(i, 20), menuTexto(n), badge[k] ? h('em', { 'aria-label': badge[k] + ' pendientes' }, badge[k] > 99 ? '99+' : badge[k]) : null)))));
  const tabs = $('#tabs');
  tabs.replaceChildren(...TABS.map(([k, i, n]) => h('a', { href: '#/' + k, class: k === activo ? 'on' : '', 'data-t': k, 'aria-current': k === activo ? 'page' : null }, ico(i, 22), n, badge[k] ? h('em', {}, badge[k] > 99 ? '99+' : badge[k]) : null)),
    h('a', { href: '#/menu', onclick: ev => { ev.preventDefault(); abrirMenu(); } }, ico('menu', 22), 'Menú'));
  const it = plano.find(x => x[0] === activo); $('#tit').textContent = TITULOS[v] || (it ? it[2].split(' (')[0] : '');
  $('#menubtn').replaceChildren(ico('menu', 24)); $('#buscarbtn').replaceChildren(ico('search', 22));
  pintarPie(); cerrarMenu();
}
const menuMovil = () => !matchMedia('(min-width:900px)').matches;
function sincronizarMenu() { const l = $('#lateral'); if (l) l.inert = menuMovil() && !l.classList.contains('abierto'); }
function cerrarMenu() { const l = $('#lateral'); if (!l) return; const estabaAbierto = l.classList.contains('abierto'); l.classList.remove('abierto'); $('#velo').classList.remove('on'); const b = $('#menubtn'); b && b.setAttribute('aria-expanded', 'false'); sincronizarMenu(); if (estabaAbierto && l.contains(document.activeElement) && b && b.offsetParent) b.focus(); }
window.addEventListener('resize', sincronizarMenu);
function abrirMenu() { $('#lateral').inert = false; $('#lateral').classList.add('abierto'); $('#velo').classList.add('on'); const b = $('#menubtn'); b && b.setAttribute('aria-expanded', 'true'); const p = $('#menu-items a.on') || $('#menu-items a'); p && p.focus(); }

/* franja de Claudio en Hoy: los 3 avisos más urgentes */
function franjaClaudio() {
  const av = avisos().slice(0, 3), c = CL();
  return h('div', { class: 'card' }, h('div', { class: 'row' }, h('div', { class: 'avatar' }, c.nombre[0]), h('div', { class: 'sp' }, h('b', {}, c.nombre + ' te marca'), h('small', {}, av.length ? 'Lo más urgente ahora' : 'Nada urgente por ahora')), h('a', { class: 'btn sec', href: '#/claudio' }, 'Ver todo')),
    ...av.map(a => { const e = POR_ID.get(a.emp); return h('a', { class: 'item', href: e ? '#/hilo/' + e.id : '#/tareas', style: 'padding:8px 0;border-top:1px solid var(--border);margin-top:8px' }, h('div', { class: 'row' }, chipP(a.p), h('b', { class: 'sp' }, e ? e.nombre : a.texto)), h('small', {}, a.razon)); }));
}

/* ---------- Fase 6: prospección (cola del día, embudo, respuesta por rubro). No envía nada solo: cada contacto lo mandás vos. ---------- */
const TOPE_IG = 20, TOPE_MAIL = 25;   // aprobados por Joaquín: 20 DMs (28/12) y 25 mails nuevos por día (MAIL_TOPE_DIA en el Apps Script de MXC)
let prospRubro = '', prospCanal = 'todos';
const nomCorto = e => {   // saludo limpio: sin emojis, sin notas entre paréntesis ni bios largas (se corta en " | ", " - " o " (")
  if (/^\s*\(/.test(e.nombre || '')) return 'ustedes';   // el nombre es solo una nota: corregirlo en la ficha
  let n = String(e.nombre || '').replace(/^[A-Z]{2,3}\s·\s/, '').replace(/[\u{1F300}-\u{1FAFF}\u2600-\u27BF\u200B]/gu, ' ').replace(/\s+/g, ' ').trim();
  n = n.split(/\s[|\-–]\s|\s\(|\s\/\s/)[0].trim();
  return (n.length > 45 ? n.slice(0, 45).replace(/\s\S*$/, '') : n) || String(e.nombre || '').trim();
};
/* Textos de primer contacto aprobados por Joaquín (ventas/mails-prospeccion.md y ventas/tareas/dms-instagram-diarios.md).
   Dos tipos: Local (para revender) y Empresa (regalos de fin de año: texto de temporada). El "se venden a" usa el precio de hoy
   (promo $790 hasta el 31/1/2027, $990 desde el 1/2/2027). DM: nunca links, mails ni teléfonos. ADJ es una nota para vos: no sale en el mail. */
const ADJ = '\n\n(Nota para vos, no sale en el mail: el kit en PDF lo adjunta el Apps Script de MXC al mandarlo.)';
const TXT_LOCAL = {
  tipo: 'Local', asunto: n => 'Perfumes para ' + n,
  mail: () => 'Hola, ¿cómo andan?\n\nSoy Joaquín, de MXC Perfumería, de Ciudad de la Costa. Tenemos Eau de Parfum de 100 ml inspirados en las fragancias más conocidas en Uruguay: Invictus, Sauvage, Phantom y Polo Blue para hombre, y Olympéa, My Way, La Vie Est Belle y 212 VIP Rosé para mujer. Duran más de 8 horas y la gente los pide mucho.\n\nPensé que les podía servir tenerlos en el local: por mayor salen ' + pesos(PRECIO.mayorista) + ' cada uno (desde ' + PRECIO.mayoristaDesde + ') y se venden a ' + pesos(precioUnidad()) + '.\n\nLes dejo el kit adjunto con fotos y condiciones. Si les interesa, respóndanme por acá y lo coordinamos.\n\nSaludos,\nJoaquín\nMXC Perfumería · @mxc.perfumes\n\n(Si no quieren recibir más mails, respondan "no".)' + ADJ,
  ig: () => 'Hola! Cómo andan? Soy Joaquín de MXC Perfumería 😊 Estamos buscando locales para vender nuestros perfumes por mayor, les interesaría que les pase info?',
  segMail: () => 'Hola, ¿cómo va? ¿Llegaron a ver el kit de los perfumes? Si quieren probar con 8, me avisan y lo coordinamos. Si no es para ustedes, no hay drama, me dicen y no les escribo más.\nJoaquín · MXC Perfumería' };
const TXT_EMPRESA = {
  tipo: 'Empresa', asunto: n => 'Regalos de fin de año para el equipo de ' + n,
  mail: () => 'Hola, ¿cómo andan?\n\nSoy Joaquín, de MXC Perfumería, de Ciudad de la Costa. Les escribo por los regalos de fin de año: tenemos Eau de Parfum de 100 ml con estuche, inspirados en las fragancias más conocidas: Invictus, Sauvage, Phantom y Polo Blue para hombre, y Olympéa, My Way, La Vie Est Belle y 212 VIP Rosé para mujer.\n\nPara empresas salen ' + pesos(PRECIO.mayorista) + ' cada uno desde ' + PRECIO.mayoristaDesde + ', y se pueden combinar como quieran. En Montevideo, Ciudad de la Costa y Las Piedras el envío es gratis pagando por transferencia o Mercado Pago.\n\nLes dejo el catálogo adjunto. Si les sirve, respóndanme con cuántos necesitan y lo armamos.\n\nSaludos,\nJoaquín\nMXC Perfumería · @mxc.perfumes\n\n(Si no quieren recibir más mails, respondan "no".)' + ADJ,
  ig: null,   // no hay DM aprobado para empresas
  segMail: () => 'Hola, ¿cómo va? ¿Pudieron ver lo de los perfumes para fin de año? Si les sirve, me pasan la cantidad y lo coordinamos. Si no, me avisan y no les escribo más.\nJoaquín · MXC Perfumería' };
const TXT_RUBRO = Object.fromEntries([
  ...['Barbería', 'Peluquería', 'Estética', 'Uñas', 'Tienda de ropa', 'Regalería', 'Cosmética', 'Perfumería'].map(r => [r, TXT_LOCAL]),
  ...['Inmobiliaria', 'Estudio contable', 'Escribanía', 'Concesionaria'].map(r => [r, TXT_EMPRESA])]);
const asuntoRubro = e => TXT_RUBRO[e.rubro].asunto(nomCorto(e));
// 22/12, Joaquín: "Sí, el mismo": el primer DM de Instagram a locales es el mismo texto que el WhatsApp (dice que son inspiraciones, el
// margen y una frase por rubro). Sin links ni teléfonos, como pide la regla de los DM.
const textoRubro = (e, c) => { const t = TXT_RUBRO[e.rubro]; if (c === 'instagram' && t === TXT_LOCAL) return waLocal1(e.rubro);
  return t && (c === 'mail' ? t.mail : t.ig) ? (c === 'mail' ? t.mail : t.ig)(nomCorto(e)) : null; };
function escribirRubro(e, c) {
  if (bloqueada(e)) return toast('Está en No contactar: no se envía nada');
  if (!textoRubro(e, c)) return toast('No hay texto aprobado para ' + (e.rubro || 'este rubro') + ' por ' + (c === 'mail' ? 'mail' : 'Instagram') + ': escribilo desde la ficha');
  return abrirMailRubro(e, c);   // mail se manda directo; Instagram (primer mensaje) se prepara acá y se registra: no se abre la app
}
/* Prospección por mail: se edita y se manda ahí mismo (sin abrir tu programa de correo). Al mandarlo pasa a Contactado. */
function abrirMailRubro(e, c = 'mail') {
  const id = 'mailr-' + e.id, previo = document.getElementById(id);
  if (previo) return previo.remove();
  const ta = h('textarea', { rows: c === 'mail' ? 8 : 5 }, textoRubro(e, c));
  ta._asuntoInicial = asuntoRubro(e);
  ta._despues = () => { if (antesDe(POR_ID.get(e.id).etapa, 'Contactado')) moverEtapa(POR_ID.get(e.id), 'Contactado'); };
  const caja = h('div', { id, class: 'mail-rubro' }, h('small', {}, 'Para: ' + (c === 'mail' ? e.email : '@' + String(e.instagram || '').replace(/^@/, ''))), bloqueEnvio(e, ta, c, null, botonIA(e, ta)));
  const boton = document.querySelector('[data-mail-rubro="' + e.id + '"]');
  (boton ? boton.closest('.card') : document.getElementById('app')).append(caja); ta.focus();
}
/* Duplicados: un prospecto que comparte teléfono, mail o Instagram con alguien ya trabajado no se ofrece en frío (sería escribirle dos veces, o a quien dijo que no). */
const clavesCanal = e => { const t = String(e.telefono || '').replace(/\D/g, '').slice(-8), m = String(e.email || '').trim().toLowerCase(), ig = String(e.instagram || '').trim().toLowerCase().replace(/^@/, '');
  return [t.length === 8 && 't:' + t, m && 'm:' + m, ig && 'i:' + ig].filter(Boolean); };
function canalesTrabajados() {
  const s = new Set();
  for (const e of POR_ID.values()) if (e.etapa !== 'Prospecto' || e.no_contactar || e.cliente || contactado(e)) clavesCanal(e).forEach(k => s.add(k));
  return s;
}
const respondio = e => ['Respondió', 'Precios enviados', 'Ganado'].includes(e.etapa) || EMBUDOS.clientes.etapas.includes(e.etapa);   // los del embudo de clientes te escribieron ellos
let CONT_CACHE = null;   // empresas a las que ya les escribimos (cualquier canal)
const conMensajeOut = () => { const ms = todosMsgs(), firma = ms.length; if (CONT_CACHE && CONT_CACHE.firma === firma) return CONT_CACHE.set;
  const s = new Set(); for (const m of ms) if (m.empresa_id != null && dirEf(m) === 'out') s.add(m.empresa_id); CONT_CACHE = { firma, set: s }; return s; };
const contactado = e => e.etapa !== 'Prospecto' || !!e.primer_contacto || (e.toques || 0) > 0 || conMensajeOut().has(e.id);
const canalFrio = e => (e.email && !e.mail_invalido) ? 'mail' : e.instagram ? 'instagram' : (e.telefono && e.telefono_tipo === 'movil' && !e.sin_whatsapp) ? 'whatsapp' : null;
/* Mails de presentación en tanda: muestra a quiénes y un ejemplo, pide confirmación, y manda de a uno con pausa.
   Se puede frenar. Si uno falla, frena todo (puede ser el cupo de Gmail) y avisa. */
let TANDA_ACTIVA = null;
async function mailsEnTanda(lista, boton) {
  if (TANDA_ACTIVA) return toast('Ya hay una tanda saliendo');
  const ej = lista[0], t = TXT_RUBRO[ej.rubro];
  const ok = confirm('Vas a mandar ' + lista.length + ' mails de presentación (reales) a:\n\n' + lista.map(e => '• ' + e.nombre + ' <' + e.email + '>').join('\n').slice(0, 1500) +
    '\n\nEjemplo (' + ej.nombre + '):\nAsunto: ' + asuntoRubro(ej) + '\n\n' + t.mail(nomCorto(ej)).replace(ADJ, '').slice(0, 600) + '\n\n¿Mandarlos?');
  if (!ok) return;
  const caja = boton.closest('.card'), estado = h('small', { role: 'status', 'aria-live': 'polite' }), frenar = h('button', { class: 'sec', type: 'button', onclick: () => { TANDA_ACTIVA.frenar = true; frenar.disabled = true; frenar.textContent = 'Frenando…'; } }, 'Frenar');
  boton.replaceWith(frenar); caja.append(estado);
  TANDA_ACTIVA = { frenar: false }; let enviados = 0, error = null;
  for (const [i, e0] of lista.entries()) {
    if (TANDA_ACTIVA.frenar) break;
    const e = POR_ID.get(e0.id) || e0;
    if (bloqueada(e) || contactado(e)) continue;   // por si cambió mientras tanto
    estado.textContent = 'Mandando ' + (i + 1) + ' de ' + lista.length + ': ' + e.nombre + '…';
    try {
      await mandarMail(e, asuntoRubro(e), TXT_RUBRO[e.rubro].mail(nomCorto(e)).replace(ADJ, ''));   // la nota es para vos, no para el cliente
      if (antesDe(e.etapa, 'Contactado')) moverEtapa(e, 'Contactado');
      enviados++;
    } catch (err) { error = e.nombre + ': ' + err.message; break; }
    if (i < lista.length - 1) await new Promise(r => setTimeout(r, 4000));
  }
  TANDA_ACTIVA = null;
  if (error) alert('Salieron ' + enviados + ' mails y se frenó la tanda.\n' + error);
  else toast('Salieron ' + enviados + (enviados === 1 ? ' mail' : ' mails'));
  if (location.hash.startsWith('#/prospeccion')) ruta();
}
function vProspeccion(app) {
  const base = EMP.filter(e => atendible(e) && !e.cliente && !(e.etiquetas || []).includes('embajador'));
  const sombra = canalesTrabajados(), esSombra = e => clavesCanal(e).some(k => sombra.has(k));
  const sinTocar = base.filter(e => e.etapa === 'Prospecto' && !contactado(e)), leads = sinTocar.filter(e => !esSombra(e)), ocultos = sinTocar.length - leads.length;
  const cont = base.filter(contactado), resp = cont.filter(respondio);
  const ms = todosMsgs(), hace24 = Date.now() - 864e5;
  const ult = canal => ms.filter(m => m.canal === canal && dirEf(m) === 'out' && m.fecha && new Date(m.fecha.replace(' ', 'T')).getTime() > hace24).length;
  const igHoy = ms.filter(m => m.canal === 'instagram' && dirEf(m) === 'out' && m.fecha && m.fecha.slice(0, 10) === hoy()).length, mail24 = ult('mail');
  app.append(h('h2', {}, 'Alcance'), pestanasAlcance('prospeccion'), bloqueAlcance(leads),
    h('div', { class: 'kpis' }, kpi(leads.length.toLocaleString('es-UY'), 'prospectos sin contactar'), kpi(cont.length.toLocaleString('es-UY'), 'ya contactados'), kpi(cont.length ? Math.round(resp.length / cont.length * 100) + '%' : '–', 'respondieron (' + resp.length + ')'), kpi(igHoy + ' / ' + TOPE_IG, 'DMs Instagram hoy (tope sano)')),
    h('div', { class: 'banner info' }, ico('bell', 18), h('div', {}, 'Reglas: mail primero (cupo Gmail ' + mail24 + ' / ~' + TOPE_MAIL + ' en 24 h), Instagram con tope de ' + TOPE_IG + ' DMs por día, y WhatsApp frío solo como último recurso (te bloquearon el número por esto). Con la tanda de arriba los mails salen solos después de que confirmás; Instagram y WhatsApp los mandás vos.')));
  // embudo
  const cuenta = ETAPAS.map(et => [et, base.filter(e => e.etapa === et).length]), maxE = Math.max(1, ...cuenta.map(c => c[1]));
  app.append(h('div', { class: 'row' }, h('h3', { class: 'sp' }, 'Embudo'), h('a', { href: '#/embudo' }, 'Ver embudo completo')), h('div', { class: 'card' }, cuenta.map(([et, n]) => h('div', { class: 'barra emb' }, h('small', {}, et), h('div', { class: 'tira' }, h('i', { style: 'width:' + Math.round(n / maxE * 100) + '%' })), h('small', {}, n.toLocaleString('es-UY'))))));
  if (ocultos) app.append(h('small', { class: 'directo' }, ocultos + ' prospectos no aparecen porque comparten teléfono, mail o Instagram con alguien que ya contactaste, que es cliente o que está en No contactar (probablemente es el mismo lugar cargado dos veces).'));
  // cola del día
  const rubros = [...new Set(leads.map(e => e.rubro).filter(Boolean))].sort();
  const selR = h('select', { 'aria-label': 'Rubro', onchange: ev => { prospRubro = ev.target.value; ruta(); } }, h('option', { value: '' }, 'Todos los rubros'), rubros.map(r => h('option', { value: r, selected: r === prospRubro }, r)));
  const selC = h('select', { 'aria-label': 'Canal', onchange: ev => { prospCanal = ev.target.value; ruta(); } }, [['todos', 'Mail e Instagram'], ['mail', 'Mail'], ['instagram', 'Instagram'], ['whatsapp', 'WhatsApp (riesgo)']].map(([k, n]) => h('option', { value: k, selected: k === prospCanal }, n)));
  const P = { A: 0, B: 1, C: 2 };
  const ORD = { mail: 0, instagram: 1, whatsapp: 2 };
  // auditor 22/12: las C (cadenas grandes y tiendas solo online) no se contactan por ningún canal: venden originales o no deciden ahí
  const cola = leads.filter(e => e.prioridad !== 'C' && (!prospRubro || e.rubro === prospRubro) && canalFrio(e) && (prospCanal === 'todos' ? canalFrio(e) !== 'whatsapp' : canalFrio(e) === prospCanal))
    .sort((a, b) => (P[a.prioridad] ?? 3) - (P[b.prioridad] ?? 3) || ORD[canalFrio(a)] - ORD[canalFrio(b)] || (a.nombre || '').localeCompare(b.nombre || '')).slice(0, 20);
  app.append(h('h3', {}, 'Cola de hoy (20)'), h('div', { class: 'row' }, selR, selC));
  if (!cola.length) app.append(vacio('No hay prospectos con ese filtro y un canal para contactarlos.', 'search'));
  cola.forEach(e => { const c = canalFrio(e);
    app.append(h('div', { class: 'card' },
      h('div', { class: 'row' }, h('a', { class: 'sp item', href: '#/empresa/' + e.id }, h('b', {}, e.nombre), h('small', {}, [e.rubro, lugar(e)].filter(Boolean).join(' · '))), e.prioridad ? h('span', { class: 'chip' }, 'Prio ' + e.prioridad) : null, h('span', { class: 'chip' + (c === 'whatsapp' ? ' nc' : '') }, (CANALES[c] || [c])[0])),
      h('div', { class: 'row' }, textoRubro(e, c) && c !== 'whatsapp' ? h('button', { class: 'enviar', type: 'button', 'data-mail-rubro': e.id, onclick: () => escribirRubro(e, c) }, c === 'mail' ? 'Escribir mail' : 'Preparar mensaje de Instagram') : null, h('a', { class: 'btn sec', href: '#/empresa/' + e.id }, 'Abrir ficha'), h('button', { class: 'sec', type: 'button', onclick: () => { moverEtapa(e, 'Contactado'); ruta(); } }, 'Ya lo contacté'))));
  });
  // seguimiento de contactados sin respuesta (toque 1 y 2), 20 por día
  const colaC = colaContactados();
  app.append(h('h3', {}, 'Seguimiento de contactados (' + colaC.length + ')'),
    h('small', {}, 'Le escribiste y no respondió. Por mail: un solo seguimiento a los 4 días (el aprobado). Por Instagram: toque 1 a los 4 días y toque 2 con el precio por mayor 4 días después; al mandarlo pasa solo a Precios enviados.'));
  if (!colaC.length) app.append(vacio('No hay contactados esperando seguimiento hoy.', 'check'));
  colaC.slice(0, 20).forEach(x => {
    const ta = h('textarea', { rows: 3 }, borradorContacto(x)), ia = botonIA(x.e, ta);
    app.append(h('div', { class: 'card' },
      h('div', { class: 'row' }, h('a', { class: 'sp item', href: '#/hilo/' + x.e.id }, h('b', {}, x.e.nombre), h('small', {}, [x.e.rubro, lugar(x.e)].filter(Boolean).join(' · '))),
        h('span', { class: 'chip' }, x.canal === 'mail' ? 'Seguimiento por mail' : x.toque === 1 ? 'Toque 1 · ¿lo vieron?' : 'Toque 2 · precio por mayor'), h('small', {}, 'hace ' + x.dias + ' d')),
      bloqueEnvio(x.e, ta, x.canal, x.key, ia),
      h('div', { class: 'mas-fila' }, h('button', { class: 'sec', onclick: () => { resolver(x.key, 'pospuesto', { hasta: sumar(hoy(), 3) }); toast('Vuelve en 3 días'); ruta(); } }, 'En 3 días'),
        h('button', { class: 'sec', onclick: () => { resolver(x.key, 'hecho'); ruta(); } }, 'Saltear'))));
  });
  const zonaImp = h('div'); app.append(h('h3', {}, 'Importar prospectos nuevos'), zonaImp); if (typeof tarjetaImportar === 'function') tarjetaImportar(zonaImp);
  // respuesta por rubro
  const por = {};
  cont.forEach(e => { const r = e.rubro || '(sin rubro)'; const o = por[r] || (por[r] = { c: 0, r: 0, g: 0 }); o.c++; if (respondio(e)) o.r++; if (e.etapa === 'Ganado') o.g++; });
  const filas = Object.entries(por).filter(([, o]) => o.c >= 10).sort((a, b) => b[1].r / b[1].c - a[1].r / a[1].c);
  if (filas.length) app.append(h('h3', {}, 'Respuesta por rubro (10 o más contactados)'), h('div', { class: 'card' }, filas.map(([r, o]) => h('div', { class: 'row' }, h('b', { class: 'sp' }, r), h('small', {}, o.c + ' contactados · ' + o.r + ' respondieron (' + Math.round(o.r / o.c * 100) + '%)' + (o.g ? ' · ' + o.g + ' ganados' : ''))))));
}

/* ---------- "Responder solo" en modo sombra: lo que el sistema HARÍA, sin mandar nada (tabla respuestas_sombra) ---------- */
async function vSombra(app) {
  app.append(h('h2', {}, 'Respuestas en sombra'), h('div', { class: 'banner info' }, ico('bell', 18), h('div', {}, 'Modo sombra: el sistema mira los mensajes nuevos de WhatsApp, Instagram y Facebook cada 5 minutos y decide qué contestaría solo. NO manda nada: acá ves sus decisiones para juzgar si acierta. Reglas en responder-solo-propuesta.md.')));
  const zona = h('div', {}, esqueleto(5)); app.append(zona);
  if (!db) return zona.replaceChildren(vacio('Necesita la base conectada.'));
  const { data, error } = await db.from('respuestas_sombra').select('*').order('creada', { ascending: false }).limit(100);
  if (error) return zona.replaceChildren(h('div', { class: 'banner bad', role: 'alert' }, ico('ban', 18), h('div', {}, /does not exist|schema cache/i.test(error.message) ? 'Todavía no está creada la tabla respuestas_sombra (falta correr db/conexiones/07-sombra.sql).' : error.message)));
  const si = data.filter(r => r.decision === 'responderia'), no = data.filter(r => r.decision === 'no');
  const motivos = {}; no.forEach(r => { const k = (r.motivo || '').split(':')[0]; motivos[k] = (motivos[k] || 0) + 1; });
  const top = Object.entries(motivos).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, n]) => k + ' (' + n + ')').join(' · ');
  const fila = r => { const e = POR_ID.get(r.empresa_id);
    return h('div', { class: 'card' },
      h('div', { class: 'row' }, h('a', { class: 'sp item', href: '#/hilo/' + r.empresa_id }, h('b', {}, e ? e.nombre : 'Contacto ' + r.empresa_id), h('small', {}, (CANALES[r.canal] || [r.canal])[0] + ' · ' + new Date(r.creada).toLocaleString('es-UY', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }))),
        h('span', { class: 'chip ' + (r.decision === 'responderia' ? 'cli' : 'gab') }, r.decision === 'responderia' ? 'Respondería' : 'No respondería')),
      h('small', {}, 'Cliente: «' + (r.texto_cliente || '').slice(0, 200) + '»'),
      r.decision === 'responderia' ? h('p', { class: 'cita' }, r.borrador) : null,
      h('small', {}, [r.tema && 'Tema: ' + r.tema, r.motivo].filter(Boolean).join(' · '))); };
  zona.replaceChildren(
    h('div', { class: 'kpis' }, kpi(data.length, 'evaluados (últimos 100)'), kpi(si.length, 'habría respondido'), kpi(no.length, 'no habría respondido'), kpi(data.length ? Math.round(si.length / data.length * 100) + '%' : '–', 'automatizable')),
    top ? h('small', {}, 'Por qué no: ' + top) : null,
    ...(data.length ? data.map(fila) : [vacio('Todavía no evaluó mensajes. Aparecen cuando entra un mensaje nuevo de WhatsApp, Instagram o Facebook.')]));
}

Object.assign(VISTAS, { sombra: vSombra, prospeccion: vProspeccion, claudio: vClaudio, rama: vRama, bandeja: vBandeja, hilo: vHilo, mails: vMails, instagram: vInstagram, meta: vMeta });

/* ---------- Retargeting (9/12, pedido de Joaquín): a los 4 días sin movimiento, un mensaje para retomar ----------
   Entran los contactos del embudo de clientes que todavía no compraron (Escribió, Consultó precio, Armando el pedido,
   Falta pago), sin "no contactar", con el último contacto hace 4 a 30 días y sin retargeting previo (una sola vez).
   Texto: /seguimiento (aprobado, TEXTOS_MXC.md 4.1). Instagram no deja mandar mensajes automáticos pasadas 24 h del último
   mensaje del cliente: esos se copian y se mandan desde el celu. El envío automático va por WhatsApp cuando esté conectado
   (plantilla aprobada por Meta) y solo con el OK de Joaquín. */
const RT_DIAS = 4, RT_MAX = 30, RT_ETAPAS = ['Escribió', 'Consultó precio', 'Armando el pedido', 'Falta pago'];
const RT_TEXTO = 'Buenas! Te quedaste con alguna duda del perfume? 😊';
const rtT = f => +new Date(String(f).replace(' ', 'T')) || 0;
const rtDia = t => { const d = new Date(t), p = n => String(n).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); };
// la última charla con el cliente: el mensaje más nuevo, suyo o nuestro (sin notas internas). Si lo último lo escribió él, está
// esperando respuesta: eso va en la Bandeja, no acá. Retargeting es para los que quedaron en "Visto" después de lo nuestro.
function rtUltimo(e) {
  let t = 0, dir = null, f = null;
  for (const m of todosMsgs()) if (m.empresa_id === e.id && m.fecha) { const d = dirEf(m); if (d === 'int') continue; const x = rtT(m.fecha); if (x >= t) { t = x; dir = d; f = m.fecha; } }
  if (!t && e.ultimo_contacto) { t = rtT(e.ultimo_contacto); f = e.ultimo_contacto; }
  return { t, dir, f };
}
function rtCandidatos() {
  return EMP.filter(e => RT_ETAPAS.includes(e.etapa) && !bloqueada(e) && !yaCompro(e) && !(e.campos || {}).retargeting_en && !(typeof pedidoDe === 'function' && pedidoDe(e)))   // los que tienen un pedido van en "Pedidos para retomar"
    .map(e => { const u = rtUltimo(e); return { e, dir: u.dir, d: u.t ? dias(rtDia(u.t)) : null, f: u.f }; })
    .filter(x => x.dir !== 'in' && x.d != null && x.d >= RT_DIAS && x.d <= RT_MAX)
    .sort((a, b) => a.d - b.d);
}
function vRetargeting(app) {
  const l = rtCandidatos(), hechos = EMP.filter(e => (e.campos || {}).retargeting_en);
  const volvieron = hechos.filter(e => todosMsgs().some(m => m.empresa_id === e.id && dirEf(m) === 'in' && rtT(m.fecha) > rtT(e.campos.retargeting_en))).length;
  const copiar = async () => { try { await navigator.clipboard.writeText(RT_TEXTO); toast('Mensaje copiado'); } catch (_) { toast('No pude copiar: ' + RT_TEXTO); } };
  const canales = e => [hayWA(e) && 'WhatsApp', (e.campos || {}).meta_instagram_id && 'Instagram', e.email && 'Mail'].filter(Boolean);
  const fila = ({ e, d, f }) => h('div', { class: 'card' },
    h('div', { class: 'row' }, h('a', { class: 'sp', href: '#/hilo/' + e.id }, h('b', {}, e.nombre)), h('span', { class: 'chip' }, e.etapa)),
    h('small', {}, 'Último contacto hace ' + d + ' días' + (f ? ' (' + cuando(f, true) + ')' : '') + (canales(e).length ? ' · ' + canales(e).join(', ') : '')),
    h('div', { class: 'row acciones rt-acciones' },
      h('button', { class: 'sec', type: 'button', onclick: copiar }, 'Copiar mensaje'),
      h('button', { type: 'button', onclick: () => {
        const canal = (e.campos || {}).meta_instagram_id ? 'instagram' : hayWA(e) ? 'whatsapp' : e.email ? 'mail' : 'nota';
        registrarEnvio(e, canal, RT_TEXTO);
        cambiar(e.id, { campos: { retargeting_en: ahora() } }, ['retargeting']);
        ruta();
      } }, ico('check', 16), ' Ya lo mandé')));
  app.append(h('h2', {}, 'Retargeting'));
  if (typeof bloquePedidos === 'function') bloquePedidos(app);   // los que dijeron que compraban en una fecha (13/12)
  app.append(
    h('small', { class: 'intro' }, 'Clientes que todavía no compraron y no contestan hace ' + RT_DIAS + ' días o más: lo último lo mandaste vos. Un mensaje para retomar, una sola vez por cliente. Los que esperan tu respuesta están en la Bandeja.'),
    h('div', { class: 'kpis' }, kpi(String(l.length), 'para retomar hoy'), kpi(String(hechos.length), 'ya retomados'), kpi(String(volvieron), 'contestaron después')),
    h('div', { class: 'card' }, h('b', {}, 'Mensaje'), h('p', {}, RT_TEXTO), h('small', {}, 'Es tu respuesta guardada /seguimiento.')),
    h('div', { class: 'banner info' }, ico('bell', 18), h('div', {},
      h('b', {}, 'Envío automático: apagado. '),
      CFG.waUrl ? 'Se prende cuando Meta apruebe la plantilla de WhatsApp y vos des el OK.' : 'Se prende cuando conectemos WhatsApp. Instagram no deja mandar mensajes automáticos pasadas 24 h del último mensaje del cliente, así que esos los copiás acá y los mandás desde el celu.')),
    ...(l.length ? l.map(fila) : [vacio('Nadie para retomar hoy', 'check')]));
}
Object.assign(VISTAS, { retargeting: vRetargeting });


/* número de mensajes esperando respuesta en el título de la pestaña (se ve aunque estés en otra pestaña) */
function actualizarTitulo() { try { const n = hilos().filter(x => x.ultDir === 'in' && atendible(x.e)).length; document.title = (n ? '(' + n + ') ' : '') + 'MXC CRM';
  // el número también en el ícono de la app del celular (iPhone con la app en la pantalla de inicio y avisos permitidos; si no se puede, no pasa nada)
  if ('setAppBadge' in navigator) (n ? navigator.setAppBadge(n) : navigator.clearAppBadge()).catch(() => {}); } catch (e) {} }


/* Alcance de hoy (22/12, Joaquín: "una sección… que sea alcance… contactar perfumerías… 50 por día"). Eligió: perfumerías; 25 mails,
   15 Instagram y 10 WhatsApp por día; WhatsApp lo manda Bruno desde el WhatsApp Business del celu (el CRM no puede escribirle a quien
   nunca escribió). Cuenta los primeros mensajes de hoy a locales del embudo de revendedores y arma la cola de lo que falta en cada canal. */
const ALCANCE_META = { mail: 25, instagram: 20, whatsapp: 20 };   // 28/12 (Joaquín): 20 de Instagram y 20 de WhatsApp. Mails: 25, el tope del Apps Script (MAIL_TOPE_DIA)
// auditor 22/12: a un revendedor lo que le importa es el margen, y hay que decir que son inspiraciones (Ley 17.250). Precios del CRM:
// por mayor $550 desde 8 (PRECIO) y al público el precio de hoy ($790 en promo hasta el 31/1, $990 desde el 1/2, solo).
// auditor 22/12: a un local que no vende perfumes hay que decirle por qué le encaja. Una frase por rubro ("pueden": no hay todavía
// barberías que lo vendan para decir "funcionan"). La perfumería no la necesita.
const WA_RUBRO = {
  'Barbería': { ej: 'Sauvage, Invictus, Polo Blue', por: 'En una barbería pueden funcionar muy bien en el mostrador: el cliente lo prueba mientras espera y se lo lleva. ' },
  'Regalería': { ej: 'Sauvage, My Way, Polo Blue', por: 'Son un regalo que sale todo el año: vienen sellados y con estuche. ' },   // "nuevo, sellado y con estuche" (catalogo/info-negocio.md)
  'Cosmética': { ej: 'My Way, Olympéa, Sauvage', por: 'Son el complemento de lo que ya venden: el que compra maquillaje o skincare se lleva el perfume. ' } };
const waLocal1 = (rubro = '') => { const r = WA_RUBRO[rubro] || { ej: 'Sauvage, My Way, Polo Blue', por: '' };
  // auditor 22/12: en "Solicitudes" de Instagram solo se ve el arranque: primero lo que vende. Y el margen con el precio de lista ($990),
  // no con el de promo (con $790 el local ve que MXC le gana en su propia web).
  const may = PRECIO.mayorista, hoyP = precioUnidad(), lista = PRECIO.lista;
  const margen = hoyP < lista ? 'El precio de lista es ' + pesos(lista) + ' (hoy en promo a ' + pesos(hoyP) + '), así que el margen es de ' + pesos(hoyP - may) + ' a ' + pesos(lista - may) + ' por frasco. '
    : 'Al público se venden a ' + pesos(lista) + ', así que el margen es de ' + pesos(lista - may) + ' por frasco. ';
  return 'Hola! Perfumes para revender en tu local: Eau de Parfum de 100 ml inspirados en ' + r.ej + ' y más, a ' + pesos(may) + ' cada uno desde ' + PRECIO.mayoristaDesde + ' 😊 ' + r.por + margen + 'Soy Joaquín, de MXC Perfumería, de Ciudad de la Costa. ¿Te paso el catálogo?'; };   // con cara, como el mail aprobado (auditor 22/12)
const waLocal2 = () => '¿Pudiste verlo? Si querés probar, arrancamos con ' + PRECIO.mayoristaDesde + ' surtidos a ' + pesos(PRECIO.mayorista) + ' cada uno, y elegís vos cuáles. Si no es para tu local, me avisás y no te escribo más 🙌';
const waLocal3 = () => 'Tenemos 93 opiniones con 5,0 en Google: el que prueba, vuelve 🙌 ¿Te paso el catálogo?';   // sin link (regla de los DM)
const ALCANCE_NOM = { mail: 'Mail', instagram: 'Instagram', whatsapp: 'WhatsApp' };
function alcanceHoy() {
  const n = { mail: 0, instagram: 0, whatsapp: 0 }, vistos = new Set();
  for (const m of todosMsgs()) {
    if (!m.fecha || String(m.fecha).slice(0, 10) !== hoy() || dirEf(m) !== 'out' || !(m.canal in n)) continue;
    const e = POR_ID.get(m.empresa_id); if (!e || e.cliente || !esRevendedor(e)) continue;
    const k = m.canal + ':' + e.id; if (vistos.has(k)) continue; vistos.add(k); n[m.canal]++;
  }
  return n;
}
/* Tanda de hoy (24/12, Joaquín: "quiero el botón que automáticamente hace x contactos por mail, y x por whatsapp y x por instagram").
   Se elige cuántos por canal y se arranca con un botón. Mail: sale solo (mailsEnTanda, con confirmación). Instagram y WhatsApp: Meta no deja
   que la API le escriba primero a quien nunca escribió, así que pasan de a uno; se mandan desde el celu.
   Los topes son los que aprobó Joaquín (ALCANCE_META) y se descuenta lo que ya salió hoy. Nadie recibe por dos canales. */
let TANDA_COLA = null;   // { cola: [{ id, canal }], i }: sigue viva si se redibuja la pantalla
const alcCel = e => typeof celularUY === 'function' ? celularUY(e.telefono) : e.telefono;
function candidatosTanda(leads, cant) {
  const P = { A: 0, B: 1 }, usados = new Set();
  // auditor 22/12: solo A y B (las C, cadenas y tiendas online, no). Primero los que parecen local a la calle; sin dirección no van por WhatsApp
  const aLaCalle = e => (e.google_maps ? 2 : 0) + (/\d/.test(e.direccion || '') ? 1 : 0);
  const base = leads.filter(e => !bloqueada(e) && !contactado(e) && TXT_RUBRO[e.rubro] && ['A', 'B'].includes(e.prioridad))
    .sort((a, b) => P[a.prioridad] - P[b.prioridad] || aLaCalle(b) - aLaCalle(a) || (a.nombre || '').localeCompare(b.nombre || ''));
  const sirve = {
    mail: e => e.email && !e.mail_invalido,
    whatsapp: e => TXT_RUBRO[e.rubro] === TXT_LOCAL && e.telefono && e.telefono_tipo === 'movil' && !e.sin_whatsapp && String(e.direccion || '').trim().length >= 5,
    instagram: e => TXT_RUBRO[e.rubro] === TXT_LOCAL && e.instagram };
  const out = {}, hay = {};
  for (const c of ['mail', 'whatsapp', 'instagram']) {
    hay[c] = base.filter(sirve[c]).length;
    // primero los que solo se pueden contactar por este canal, para no gastarle a otro canal el único que tiene
    const otros = e => Object.keys(sirve).filter(k => k !== c && sirve[k](e)).length;
    out[c] = base.filter(e => !usados.has(e.id) && sirve[c](e)).sort((a, b) => c === 'whatsapp' ? otros(a) - otros(b) : 0).slice(0, cant[c]);
    out[c].forEach(e => usados.add(e.id));
  }
  return { ...out, hay };
}
function bloqueTanda(leads, hecho) {
  const zona = h('div', { class: 'tanda-hoy' }), mail24 = todosMsgs().filter(m => m.canal === 'mail' && dirEf(m) === 'out' && m.fecha && rtT(m.fecha) > Date.now() - 864e5).length;
  const tope = { mail: Math.max(0, Math.min(ALCANCE_META.mail - hecho.mail, TOPE_MAIL - mail24)), instagram: Math.max(0, ALCANCE_META.instagram - hecho.instagram), whatsapp: Math.max(0, ALCANCE_META.whatsapp - hecho.whatsapp) };
  let guard = {}; try { guard = JSON.parse(localStorage.getItem('mxc-tanda') || '{}') || {}; } catch (_) {}
  const cant = {}; for (const c in tope) cant[c] = Math.min(tope[c], Number.isInteger(guard[c]) && guard[c] >= 0 ? guard[c] : ALCANCE_META[c]);
  const elegir = () => {
    const boton = h('button', { type: 'button', class: 'enviar tanda-ir' }), aviso = h('small', { class: 'directo' });
    const pinta = () => {
      const r = candidatosTanda(leads, cant), n = r.mail.length + r.instagram.length + r.whatsapp.length;
      boton.textContent = n ? 'Arrancar: ' + n + (n === 1 ? ' contacto' : ' contactos') : 'Nada para mandar'; boton.disabled = !n;
      const corto = Object.keys(tope).filter(c => r[c].length < cant[c]).map(c => ALCANCE_NOM[c] + ': hay ' + r[c].length);
      aviso.textContent = corto.length ? 'No alcanzan los negocios cargados. ' + corto.join(' · ') : '';
    };
    const filas = ['mail', 'instagram', 'whatsapp'].map(c => {
      const num = h('b', { 'aria-live': 'polite' }, String(cant[c]));
      const mover = d => { cant[c] = Math.max(0, Math.min(tope[c], cant[c] + d)); num.textContent = String(cant[c]);
        try { localStorage.setItem('mxc-tanda', JSON.stringify(cant)); } catch (_) {} pinta(); };
      return h('div', { class: 'vr-perf-fila' }, h('span', { class: 'sp' }, h('b', {}, ALCANCE_NOM[c]), h('small', {}, c === 'mail' ? 'sale solo' : 'lo mandás vos, de a uno')),
        h('button', { type: 'button', class: 'sec', 'aria-label': 'Menos por ' + ALCANCE_NOM[c], onclick: () => mover(-1) }, '−'), num,
        h('button', { type: 'button', 'aria-label': 'Más por ' + ALCANCE_NOM[c], onclick: () => mover(1) }, '+'));
    });
    boton.addEventListener('click', () => {
      const r = candidatosTanda(leads, cant), cola = [...r.instagram.map(e => ({ id: e.id, canal: 'instagram' })), ...r.whatsapp.map(e => ({ id: e.id, canal: 'whatsapp' }))];
      if (r.mail.length && !(db && CFG.mlUrl)) return toast('Los mails necesitan la base conectada');
      const zMail = h('div', { class: 'card tanda-mail' }), bMail = h('button', { type: 'button', hidden: true }); zMail.append(h('b', {}, 'Mails'), bMail);
      TANDA_COLA = cola.length ? { cola, i: 0 } : null;
      const zCola = h('div'); zona.replaceChildren(...[r.mail.length ? zMail : null, zCola].filter(Boolean));
      if (TANDA_COLA) paso(zCola); else if (!r.mail.length) elegir();
      if (r.mail.length) mailsEnTanda(r.mail, bMail).then(() => { if (zMail.isConnected && !zMail.querySelector('[role=status]')) { zMail.remove(); if (!TANDA_COLA) elegir(); } });
    });
    pinta();
    zona.replaceChildren(h('h4', {}, 'Tanda de hoy'), h('div', { class: 'vr-perf' }, filas), aviso, boton);
  };
  // de a uno: usuario o celular, mensaje, y al siguiente
  const paso = z => {
    const T = TANDA_COLA; while (T && T.i < T.cola.length) { const x = POR_ID.get(T.cola[T.i].id); if (x && !bloqueada(x) && !contactado(x)) break; T.i++; }
    if (!T || T.i >= T.cola.length) { TANDA_COLA = null; z.replaceChildren(h('div', { class: 'card' }, h('b', {}, '✓ Terminaste Instagram y WhatsApp')), h('button', { type: 'button', class: 'sec', onclick: () => ruta(), hidden: !!TANDA_ACTIVA }, 'Volver')); return; }
    const { id, canal } = T.cola[T.i], e = POR_ID.get(id), texto = waLocal1(e.rubro), dato = canal === 'instagram' ? '@' + String(e.instagram).replace(/^@/, '') : alcCel(e);
    const avanzar = () => { T.i++; paso(z); };
    z.replaceChildren(h('div', { class: 'alc-wa' },
      h('div', { class: 'row' }, h('b', { class: 'sp' }, ALCANCE_NOM[canal] + ' · ' + (T.i + 1) + ' de ' + T.cola.length), h('button', { type: 'button', class: 'sec', onclick: () => { TANDA_COLA = null; ruta(); }, hidden: !!TANDA_ACTIVA }, 'Cortar')),
      h('div', {}, h('b', {}, e.nombre), h('small', {}, [lugar(e), dato].filter(Boolean).join(' · '))),
      h('div', { class: 'pw-msg' }, texto),
      h('div', { class: 'row rec-acc' },
        h('button', { type: 'button', onclick: () => copiarTexto(dato, 'Copiado: ' + dato) }, ico(canal === 'instagram' ? 'search' : 'phone', 16), canal === 'instagram' ? ' 1. Copiar usuario' : ' 1. Copiar celular'),
        h('button', { type: 'button', onclick: () => copiarTexto(texto, 'Mensaje copiado') }, ico('link', 16), ' 2. Copiar mensaje')),
      h('div', { class: 'row rec-acc' },
        h('button', { type: 'button', class: 'ok', onclick: () => {
          nota(e.id, canal, 'out', 'Mandado: ' + texto);
          const a = POR_ID.get(e.id); if (a && antesDe(a.etapa, 'Contactado')) moverEtapa(a, 'Contactado');
          toast('Anotado: ' + e.nombre); avanzar();
        } }, ico('check', 16), ' Ya lo mandé, siguiente'),
        h('button', { type: 'button', class: 'sec', onclick: avanzar }, 'Saltear'))));
  };
  if (TANDA_COLA) paso(zona); else if (TANDA_ACTIVA) zona.append(h('small', { class: 'directo' }, 'Están saliendo los mails de la tanda.')); else elegir();
  return zona;
}
function bloqueAlcance(leads) {
  const hecho = alcanceHoy(), meta = ALCANCE_META, tot = Object.values(meta).reduce((a, x) => a + x, 0), van = Object.values(hecho).reduce((a, x) => a + x, 0);
  const barra = c => { const p = Math.min(100, Math.round(hecho[c] / meta[c] * 100));
    return h('div', { class: 'alc-barra' }, h('div', { class: 'row' }, h('b', { class: 'sp' }, ALCANCE_NOM[c]), h('small', {}, hecho[c] + ' / ' + meta[c])),
      h('div', { class: 'alc-pista' }, h('div', { class: 'alc-lleno' + (p >= 100 ? ' ok' : ''), style: 'width:' + p + '%' }))); };
  const caja = h('section', { class: 'card alcance', 'aria-label': 'Alcance de hoy' },
    h('div', { class: 'row' }, h('h3', { class: 'sp' }, 'Hoy: ' + van + ' de ' + tot), van >= tot ? h('span', { class: 'chip ok' }, '✓ Meta cumplida') : null),
    ...Object.keys(meta).map(barra));
  if (!leads.length) caja.append(h('small', { class: 'directo' }, 'Todavía no hay perfumerías cargadas para contactar. Importalas abajo (Importar prospectos nuevos).'));
  if (leads.length) caja.append(bloqueTanda(leads, hecho));
  // segundo WhatsApp (auditor 22/12): a los 4 días del primero, si no contestó. Uno solo; después, no se le escribe más por WhatsApp.
  const seg = [...POR_ID.values()].filter(e => !e.cliente && !bloqueada(e) && e.etapa === 'Contactado' && esRevendedor(e)).map(e => {
    const ms = todosMsgs().filter(m => m.empresa_id === e.id && m.canal === 'whatsapp');
    const env = ms.filter(m => dirEf(m) === 'out' && /^Mandado:/.test(m.resumen || '')).sort((a, b) => rtT(a.fecha) - rtT(b.fecha));
    if (!env.length || env.length > 1 || ms.some(m => dirEf(m) === 'in')) return null;
    const dias = Math.floor((Date.now() - rtT(env[0].fecha)) / DIA_MS);
    return dias >= 4 ? { e, dias } : null;
  }).filter(Boolean).slice(0, 10);
  if (seg.length) {
    caja.append(h('h4', {}, 'Segundo WhatsApp (' + seg.length + '): no contestaron el primero'));
    seg.forEach(({ e, dias }) => {
      const texto = waLocal2(), cel = typeof celularUY === 'function' ? celularUY(e.telefono) : e.telefono;
      caja.append(h('div', { class: 'alc-wa' },
        h('div', { class: 'row' }, h('a', { class: 'sp', href: '#/empresa/' + e.id }, h('b', {}, e.nombre), h('small', {}, [lugar(e), cel, 'hace ' + dias + ' días'].filter(Boolean).join(' · ')))),
        h('div', { class: 'pw-msg' }, texto),
        h('div', { class: 'row rec-acc' },
          h('button', { type: 'button', onclick: () => copiarTexto(texto, 'Mensaje copiado') }, ico('link', 16), ' Copiar mensaje'),
          h('button', { type: 'button', onclick: () => copiarTexto(cel, 'Celular copiado: ' + cel) }, ico('phone', 16), ' Copiar celular'),
          h('button', { type: 'button', class: 'ok', onclick: () => { nota(e.id, 'whatsapp', 'out', 'Mandado: ' + texto); toast('Anotado: ' + e.nombre); ruta(); } }, ico('check', 16), ' Ya lo mandé'))));
    });
  }
  return caja;
}
