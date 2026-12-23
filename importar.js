'use strict';
/* Importar listas de prospectos (locales y mayoristas, CSV) con detección de duplicados. Se carga después de secciones.js.
   Nada se guarda hasta que apretás "Agregar" y confirmás. Los duplicados (incluidos los marcados No contactar) nunca se agregan. */

const sinAcento = t => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const ALIAS_COL = {
  nombre: ['nombre', 'name', 'empresa', 'negocio', 'razon social'], rubro: ['rubro', 'categoria', 'tipo', 'category'],
  departamento: ['departamento', 'depto', 'provincia', 'state'], localidad: ['localidad', 'ciudad', 'barrio', 'city'],
  direccion: ['direccion', 'address', 'domicilio'], telefono: ['telefono', 'tel', 'celular', 'whatsapp', 'phone', 'movil'],
  instagram: ['instagram', 'ig', 'usuario instagram', 'insta'], email: ['email', 'mail', 'correo', 'e-mail'],
  web: ['web', 'sitio', 'website', 'pagina', 'url'], google_maps: ['maps', 'google maps', 'google_maps', 'mapa'], prioridad: ['prioridad', 'prio', 'priority']
};
function parseCSV(texto) {
  let t = String(texto || '').replace(/^﻿/, '');
  const sepExcel = t.match(/^sep=(.)\r?\n/i);   // Excel a veces agrega una primera línea "sep=;"
  if (sepExcel) t = t.slice(sepExcel[0].length);
  const primera = t.split(/\r?\n/, 1)[0] || '', sep = sepExcel ? sepExcel[1] : (primera.match(/;/g) || []).length > (primera.match(/,/g) || []).length ? ';' : ',';
  const filas = []; let fila = [], campo = '', q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) { if (c === '"') { if (t[i + 1] === '"') { campo += '"'; i++; } else q = false; } else campo += c; }
    else if (c === '"') q = true;
    else if (c === sep) { fila.push(campo); campo = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; fila.push(campo); campo = ''; if (fila.some(x => x.trim() !== '')) filas.push(fila); fila = []; }
    else campo += c;
  }
  fila.push(campo); if (fila.some(x => x.trim() !== '')) filas.push(fila);
  if (!filas.length) return [];
  const enc = filas[0].map(sinAcento), idx = {};
  for (const [k, al] of Object.entries(ALIAS_COL)) { const i = enc.findIndex(x => al.includes(x)); if (i >= 0) idx[k] = i; }
  return filas.slice(1).map(f => { const o = {}; for (const [k, i] of Object.entries(idx)) o[k] = (f[i] || '').trim(); return o; });
}
function normTel(t) {   // Uruguay: 09x xxx xxx → +5989xxxxxxxx; fijos 2/4 xxx xxxx → +598...
  const partes = String(t || '').split(/\s*(?:\/|;|,|\by\b|\bo\b)\s*/);   // "099… / 098…": se usa el primero válido
  if (partes.length > 1) { for (const x of partes) { const n = normTel(x); if (n) return n; } return null; }
  let d = String(t || '').replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  if (d.startsWith('598')) d = d.slice(3);
  if (d.startsWith('0')) d = d.slice(1);
  if (/^9\d{7}$/.test(d)) return { tel: '+598' + d, tipo: 'movil' };
  if (/^[24]\d{7}$/.test(d)) return { tel: '+598' + d, tipo: 'fijo' };
  return null;
}
const normIG = t => { let x = String(t || '').trim(); const m = x.match(/instagram\.com\/([A-Za-z0-9._]+)/i); if (m) x = m[1]; x = x.replace(/^@/, '').replace(/[/?#].*$/, ''); return /^[A-Za-z0-9._]{2,30}$/.test(x) ? x.toLowerCase() : ''; };
const normMail = t => { const x = String(t || '').trim().toLowerCase().split(/[\s;,]/)[0]; return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(x) ? x : ''; };
const normNom = t => sinAcento(t).replace(/[^a-z0-9]+/g, ' ').trim();

function analizarImport(filas, existentes) {
  const idx = { tel: new Map(), ig: new Map(), mail: new Map(), nom: new Map() };
  const poner = (e, orig) => {
    for (const t of [e.telefono].concat(e.telefonos_extra || [])) { const n = normTel(t); if (n) idx.tel.set(n.tel, orig); }
    const ig = normIG(e.instagram); if (ig) idx.ig.set(ig, orig);
    for (const m of [e.email].concat(e.emails_extra || [])) { const x = normMail(m); if (x) idx.mail.set(x, orig); }
    const nn = normNom(e.nombre) + '|' + normNom(e.localidad || e.departamento); if (normNom(e.nombre)) idx.nom.set(nn, orig);
  };
  existentes.forEach(e => poner(e, { nombre: e.nombre, bloqueado: !!e.no_contactar }));
  const nuevos = [], duplicados = [], invalidos = [];
  filas.forEach((f, i) => {
    const nombre = (f.nombre || '').trim();
    const tel = normTel(f.telefono), ig = normIG(f.instagram), mail = normMail(f.email);
    if (!nombre) return invalidos.push({ fila: i + 2, motivo: 'sin nombre' });
    if (!tel && !ig && !mail) return invalidos.push({ fila: i + 2, nombre, motivo: 'sin teléfono, Instagram ni mail válidos' });
    const nn = normNom(nombre) + '|' + normNom(f.localidad || f.departamento);
    const hit = (tel && idx.tel.get(tel.tel) && ['teléfono', idx.tel.get(tel.tel)]) || (ig && idx.ig.get(ig) && ['Instagram', idx.ig.get(ig)]) || (mail && idx.mail.get(mail) && ['mail', idx.mail.get(mail)]) || (idx.nom.get(nn) && ['nombre y lugar', idx.nom.get(nn)]);
    if (hit) return duplicados.push({ fila: i + 2, nombre, por: hit[0], con: hit[1].nombre, bloqueado: !!hit[1].bloqueado });
    const reg = { nombre, rubro: f.rubro || null, departamento: f.departamento || null, localidad: f.localidad || null, direccion: f.direccion || null,
      telefono: tel ? tel.tel : null, telefono_tipo: tel ? tel.tipo : null, instagram: ig || null, email: mail || null,
      web: /^https?:\/\//i.test(f.web || '') ? f.web : null, google_maps: /^https?:\/\//i.test(f.google_maps || '') ? f.google_maps : null,
      prioridad: ['A', 'B', 'C'].includes((f.prioridad || '').toUpperCase()) ? f.prioridad.toUpperCase() : 'C' };
    nuevos.push(reg); poner(reg, { nombre, bloqueado: false });   // también evita duplicados dentro del mismo archivo
  });
  return { nuevos, duplicados, invalidos };
}

/* el CSV de Excel en Windows viene en Windows-1252 (no UTF-8): sin esto "Teléfono" llegaba roto y la columna se perdía */
async function leerTexto(f) {
  const buf = await f.arrayBuffer();
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch (_) { return new TextDecoder('windows-1252').decode(buf); }
}
/* ---- pantalla ---- */
function tarjetaImportar(zona) {
  const entrada = h('input', { type: 'file', accept: '.csv,text/csv', 'aria-label': 'Elegir archivo CSV', onchange: async ev => {
    const f = ev.target.files[0]; if (!f) return;
    if (f.size > 3e6) return toast('El archivo pasa de 3 MB');
    const filas = parseCSV(await leerTexto(f));
    if (!filas.length) return toast('No encontré filas: el CSV necesita una fila de títulos (nombre, telefono, instagram, email…)');
    if (filas.length > 2000) return toast('Máximo 2.000 filas por importación');
    vistaPreviaImport(zona, analizarImport(filas, [...POR_ID.values()]), f.name);
  } });
  zona.replaceChildren(h('div', { class: 'card' }, h('b', {}, 'Importar prospectos: locales y mayoristas (CSV)'),
    h('small', {}, 'Columnas reconocidas: nombre (obligatoria), rubro, departamento, localidad, direccion, telefono, instagram, email, web, maps, prioridad. Antes de guardar te muestro cuántos son nuevos y cuáles ya existen. Los que ya están en el CRM, incluso los de No contactar, no se agregan.'), entrada));
}
function vistaPreviaImport(zona, r, nombreArchivo) {
  const bloq = r.duplicados.filter(d => d.bloqueado).length;
  const agregar = h('button', { class: 'enviar', type: 'button', disabled: !r.nuevos.length, onclick: async () => {
    if (!db) return toast('Importar necesita la base conectada');
    if (!confirm('Se van a agregar ' + r.nuevos.length + ' prospectos nuevos (embudo de revendedores). ¿Confirmás?')) return;
    agregar.disabled = true; let ok = 0, fallo = '';
    for (let i = 0; i < r.nuevos.length; i += 200) {
      const lote = r.nuevos.slice(i, i + 200).map(x => ({ ...x, origen: ['importado ' + hoy()], etapa: 'Prospecto', etiquetas: ['revendedor'] }));   // las listas que importás son locales y mayoristas: embudo de revendedores
      const { data, error } = await db.from('empresas').insert(lote).select();
      if (error) { fallo = error.message; console.error('importar', error); break; }
      seed.empresas.push(...data); ok += data.length;
    }
    if (ok) { await db.from('auditoria').insert({ accion: 'empresas.importar', tabla: 'empresas', registro_id: '-', detalle: { archivo: nombreArchivo, agregadas: ok } }); armar(); }
    if (fallo) { toast((ok ? 'Se agregaron ' + ok + ' de ' + r.nuevos.length + '. ' : '') + 'No se pudo guardar el resto: ' + fallo, 9000); if (ok) setTimeout(ruta, 9000); else agregar.disabled = false; }
    else { toast(ok + ' prospectos agregados'); ruta(); }
  } }, 'Agregar ' + r.nuevos.length + ' prospectos');
  zona.replaceChildren(h('div', { class: 'card' }, h('b', {}, 'Vista previa · ' + nombreArchivo),
    h('div', { class: 'kpis' }, kpi(r.nuevos.length, 'nuevos'), kpi(r.duplicados.length, 'ya existen' + (bloq ? ' (' + bloq + ' en No contactar)' : '')), kpi(r.invalidos.length, 'inválidos')),
    r.nuevos.length ? h('small', {}, 'Ejemplos nuevos: ' + r.nuevos.slice(0, 5).map(x => x.nombre).join(' · ')) : null,
    r.duplicados.length ? h('div', {}, h('small', {}, 'Ya existen (primeros 8):'), h('ul', {}, r.duplicados.slice(0, 8).map(d => h('li', {}, d.nombre + ' → ' + d.con + ' (mismo ' + d.por + (d.bloqueado ? ', No contactar' : '') + ')')))) : null,
    r.invalidos.length ? h('div', {}, h('small', {}, 'Inválidos (primeros 5):'), h('ul', {}, r.invalidos.slice(0, 5).map(d => h('li', {}, 'fila ' + d.fila + (d.nombre ? ' ' + d.nombre : '') + ': ' + d.motivo)))) : null,
    h('div', { class: 'row' }, agregar, h('button', { class: 'sec', type: 'button', onclick: () => tarjetaImportar(zona) }, 'Cancelar'))));
}

/* Bienvenida a seguidores nuevos de Instagram (23/12, Joaquín: "a los nuevos seguidores se les mande un mensaje de bienvenida" → "Sí,
   armá la sección Bienvenida"). Instagram no avisa quién empezó a seguir ni deja escribirle primero por la API: Bruno pega los usuarios,
   el CRM saca a los que ya conoce, da el mensaje para copiar y anota a quién se le mandó. Se manda a mano desde la app de Instagram.
   Se guarda en config 'bienvenida': [{ u: usuario, a: agregado, e: 'pendiente' | 'mandado' | 'saltado', f: fecha }]. */
const BIENV_TOPE = 20;   // por día, para que Instagram no lo tome como spam
let BIENV = null;
async function leerBienvenida() {
  const { data, error } = await db.from('config').select('valor').eq('clave', 'bienvenida').maybeSingle();
  if (error) throw new Error(error.message);
  return (BIENV = data && Array.isArray(data.valor) ? data.valor : []);
}
// siempre relee antes de guardar: Bruno y Marito pueden estar usándola a la vez
async function cambiarBienvenida(fn) {
  const nueva = fn((await leerBienvenida()).slice());
  const { error } = await db.from('config').upsert({ clave: 'bienvenida', valor: nueva });
  if (error) throw new Error(error.message);
  BIENV = nueva;
}
const nochebuenaAbierta = (d = hoy(), hora = new Date().getHours()) => d < '2026-12-23' || (d === '2026-12-23' && hora < 13);   // el 24 no hay reparto (Joaquín 23/12)
// 10% por seguirnos (Joaquín 23/12: "vamos a hacerles un 10"), sobre el precio de hoy, solo en la primera compra. Mientras dura la promo, vence con ella
const DESC_SEGUIDOR = 10, precioSeguidor = () => Math.round(precioUnidad() * (100 - DESC_SEGUIDOR) / 100);
const venceSeguidor = d => d <= PRECIO.promoHasta ? ', hasta el ' + +PRECIO.promoHasta.slice(8) + '/' + +PRECIO.promoHasta.slice(5, 7) : '';
// auditor 23/12: los dos dicen que son inspiraciones, y cerca de un feriado se dice la fecha exacta (el 25/12 y el 1/1 no hay reparto)
function textoBienvenida(d = hoy(), hora = new Date().getHours()) {
  // auditor 23/12: más corto, el 10% primero y cómo se usa (la web y los links cobran el precio completo: se aplica por chat)
  const base = '¡Hola! Soy Bruno, de MXC Perfumería 💙 Por seguirnos tenés ' + DESC_SEGUIDOR + '% en tu primera compra: perfumes inspirados en los más conocidos a ' + pesos(precioSeguidor()) + ' en vez de ' + pesos(precioUnidad()) + venceSeguidor(d) + '. ';   // OJO: el bot reconoce el descuento por "por seguirnos" + "10%" (bot/build/js/cerebro.js, MARCA_SEGUIDOR): no sacarlos
  if (nochebuenaAbierta(d, hora)) return base + 'Confirmando hoy antes de las 13 llega para Nochebuena en Montevideo, Costa y Las Piedras 🎄 Respondeme y te lo aplico: ¿es para hombre o para mujer?';
  let prox = d; if (!hayReparto(d) || hora >= 13) do prox = sumar(prox, 1); while (!hayReparto(prox));
  const cerca = esFeriado(d) || esFeriado(sumar(d, 1)) && prox !== d;
  const dia = DIAS_LARGO[new Date(prox + 'T12:00:00').getDay()].toLowerCase() + ' ' + +prox.slice(8);
  return base + 'En Montevideo, Costa y Las Piedras ' + (cerca ? 'te llega el ' + dia : 'llega en el día confirmando antes de las 13 (lunes a sábado, menos feriados)') + '. Respondeme y te lo aplico: ¿qué perfume usás?';
}
// segunda respuesta: ofrece solo lo que hay en stock (los 2 que más se vendieron en 14 días). Sin decir "los que más salen": no siempre lo son
function respuestaGenero(g, st) {
  const desde = sumar(hoy(), -14), vend = {};
  for (const v of S.ventas || []) if (v.estado !== 'Cancelado' && String(v.fecha) >= desde) for (const i of v.items || []) if (i.c) vend[i.c] = (vend[i.c] || 0) + Math.max(1, +i.q || 1);
  const hay = PRODUCTOS.filter(p => p.cat === 'perfume' && p.g === g && st[p.c] && st[p.c].stock > 0).sort((a, b) => (vend[b.c] || 0) - (vend[a.c] || 0)).slice(0, 2).map(p => p.n.replace(/^MXC\s+/, ''));
  if (!hay.length) return null;
  return 'Para ' + g.toLowerCase() + ' tenemos ' + hay.join(' y ') + '. ' + (hay.length > 1 ? 'Son inspiraciones' : 'Es una inspiración') + ', Eau de Parfum de 100 ml, ' + (hay.length > 1 ? 'sellados' : 'sellado') + ' y con estuche. Con tu ' + DESC_SEGUIDOR + '% por seguirnos, cada uno te queda a ' + pesos(precioSeguidor()) + venceSeguidor(hoy()) + '. Llevando 2 te quedan en ' + pesos(Math.round(precioUnidad() * 2 * (100 - DESC_SEGUIDOR) / 100)) + ', con envío gratis en Montevideo, Costa y Las Piedras pagando por transferencia o Mercado Pago. ¿' + (hay.length > 1 ? 'Cuál te mando' : 'Te lo mando') + '?';
}
// "@ana, juan.perez", uno por renglón, links, o lo copiado de Instagram ("ana_p empezó a seguirte. 2 h")
function usuariosPegados(txt) {
  const out = new Set();
  for (const parte of String(txt || '').split(/[\n,;]+/)) {
    const pal = parte.trim().split(/\s+/).filter(Boolean); if (!pal.length) continue;
    const arroba = pal.filter(p => p.startsWith('@'));
    const usar = arroba.length ? arroba : /segui|follow/i.test(parte) ? pal.slice(0, 1) : pal;
    for (const p of usar) { const u = normIG(p.replace(/[.:]+$/, '')); if (u) out.add(u.toLowerCase()); }
  }
  return [...out];
}
function contactosPorIG() {
  const m = new Map();
  for (const e of POR_ID.values()) for (const x of [e.instagram, (/^IG · (.+)$/.exec(e.nombre || '') || [])[1]]) { const u = normIG(x); if (u) m.set(u.toLowerCase(), e); }
  return m;
}
function vBienvenida(app) {
  app.append(h('h2', {}, 'Bienvenida'), h('p', { class: 'intro' }, 'Pegá los usuarios nuevos y mandales el mensaje desde Instagram.'));
  if (!db) return app.append(vacio('La Bienvenida se usa con el CRM conectado a la base.', 'message'));
  const ta = h('textarea', { rows: 2, placeholder: '@usuario1, @usuario2… o uno por renglón', 'aria-label': 'Usuarios que empezaron a seguirte' });
  const zona = h('div', {}, esqueleto(2));
  const fallo = err => toast('No se guardó: ' + err.message);
  const agregar = h('button', { type: 'button', class: 'ok', onclick: async () => {
    const us = usuariosPegados(ta.value); if (!us.length) return toast('No encontré usuarios en lo que pegaste');
    agregar.disabled = true;
    try {
      const conocidos = contactosPorIG(); let nuevos = 0, ya = 0, rep = 0;
      await cambiarBienvenida(l => { nuevos = ya = rep = 0; const hay = new Set(l.map(x => x.u));
        for (const u of us) { if (hay.has(u)) { rep++; continue; } if (conocidos.has(u)) { ya++; continue; } hay.add(u); l.push({ u, a: new Date().toISOString(), e: 'pendiente' }); nuevos++; }
        return l; });
      ta.value = ''; toast([nuevos + (nuevos === 1 ? ' agregado' : ' agregados'), ya && ya + ' ya en el CRM', rep && rep + ' ya en la lista'].filter(Boolean).join(' · '), 6000); pintar();
    } catch (err) { fallo(err); } finally { agregar.disabled = false; }
  } }, ico('check', 18), ' Agregar');
  app.append(h('div', { class: 'card' }, h('label', {}, 'Seguidores nuevos', ta), h('div', { class: 'row' }, agregar)), zona);
  const diaUY = iso => new Date(iso).toLocaleDateString('sv-SE', { timeZone: 'America/Montevideo' });
  function pintar() {
    if (!document.body.contains(zona)) return;
    const l = BIENV || [], pend = l.filter(x => x.e === 'pendiente').reverse(), mand = l.filter(x => x.e === 'mandado');
    const hoyN = mand.filter(x => diaUY(x.f) === hoy()).length, faltan = Math.max(0, BIENV_TOPE - hoyN), texto = textoBienvenida();
    const conocidos = contactosPorIG(), ms = todosMsgs(); let cont = 0, comp = 0;
    for (const x of mand) { const e = conocidos.get(x.u); if (!e) continue; const t = Date.parse(x.f);
      if (ms.some(m => m.empresa_id === e.id && dirEf(m) === 'in' && rtT(m.fecha) >= t)) cont++;
      if ((S.ventas || []).some(v => v.empresa_id === e.id && COBRADA.includes(v.estado) && String(v.fecha) >= diaUY(x.f))) comp++; }
    const marcar = (u, est) => async ev => { ev.currentTarget.disabled = true;
      try { await cambiarBienvenida(z => z.map(x => x.u === u ? { ...x, e: est, f: new Date().toISOString() } : x)); toast(est === 'mandado' ? 'Anotado: @' + u : 'Listo, no aparece más'); } catch (err) { fallo(err); } pintar(); };
    const resp = STOCK ? ['Hombre', 'Mujer'].map(g => [g, respuestaGenero(g, STOCK)]) : [];
    zona.replaceChildren(
      pend.length ? h('div', { class: 'card' }, h('small', {}, 'Mensaje de hoy'), h('div', { class: 'pw-msg' }, texto)) : vacio('No hay seguidores esperando la bienvenida. Pegá los nuevos arriba.', 'check'),
      pend.length && !faltan ? h('div', { class: 'banner info' }, ico('bell', 18), h('div', {}, 'Ya mandaste ' + BIENV_TOPE + ' hoy. Los ' + pend.length + ' que quedan siguen mañana, así Instagram no lo toma como spam.')) : '',
      // en cada tarjeta, los pasos en orden: copiar uno borra el otro del portapapeles
      ...pend.slice(0, faltan).map(x => { const e = conocidos.get(x.u); return h('div', { class: 'card' }, h('div', { class: 'row' }, h('b', { class: 'sp' }, '@' + x.u), e ? h('a', { href: '#/hilo/' + e.id }, 'Ya te escribió: ver el chat') : null),
        h('div', { class: 'row rec-acc' }, e ? null : h('button', { type: 'button', onclick: () => copiarTexto(x.u, 'Usuario copiado: ' + x.u) }, '1. Copiar usuario'),
          e ? null : h('button', { type: 'button', onclick: () => copiarTexto(texto, 'Mensaje copiado') }, '2. Copiar mensaje'),
          e ? null : h('button', { type: 'button', class: 'ok', onclick: marcar(x.u, 'mandado') }, '3. Ya lo mandé'),
          h('button', { type: 'button', class: 'sec', onclick: marcar(x.u, 'saltado') }, 'Saltear'))); }),
      faltan && pend.length > faltan ? h('small', {}, 'Y ' + (pend.length - faltan) + ' más para los próximos días.') : '',
      resp.length ? h('div', { class: 'card' }, h('b', {}, 'Cuando contestan'), h('small', { class: 'directo' }, 'Ofrecen solo lo que hay hoy en Stock.'),
        ...resp.map(([g, t]) => t ? h('div', { class: 'web-recuperar' }, h('div', { class: 'pw-msg' }, t), h('div', { class: 'row' }, h('button', { type: 'button', onclick: () => copiarTexto(t, 'Respuesta copiada') }, ico('link', 16), ' Copiar para ' + g.toLowerCase())))
          : h('small', {}, 'Para ' + g.toLowerCase() + ' no hay stock de ninguno.'))) : '',
      h('div', { class: 'kpis' }, kpi(hoyN + ' / ' + BIENV_TOPE, 'mandados hoy'), kpi(mand.length, 'mandados en total'), kpi(cont, 'contestaron'), kpi(comp, 'compraron')));
  }
  Promise.all([leerBienvenida(), cargarStock(true).catch(() => null)]).then(pintar).catch(err => zona.replaceChildren(h('div', { class: 'banner bad' }, err.message)));
}
Object.assign(VISTAS, { bienvenida: vBienvenida });
