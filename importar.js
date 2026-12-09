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
