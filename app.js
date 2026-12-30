'use strict';
/* MXC CRM: copia adaptada del CRM de Recover (v71). Con config.js completo usa Supabase; vacío = modo local de prueba.
   Decisiones de MXC: ESTADO.md y ADAPTAR_A_MXC.md (en la carpeta del kit). */

// Los métodos nativos replaceChildren/append/prepend convierten null, false y undefined en texto ("null", "false"): en toda la
// app se ignoran, así un "condición && elemento" que no se cumple no deja basura en pantalla (pasaba en Cotizar).
for (const m of ['replaceChildren', 'append', 'prepend']) {
  const nativo = Element.prototype[m];
  Element.prototype[m] = function (...hijos) { return nativo.apply(this, hijos.filter(x => x != null && x !== false)); };
}

/* ---------- embudos (decisión 9/12/2026) ---------- */
// Clientes: gente que te escribe sola (Instagram, WhatsApp, Mercado Libre). Revendedores: locales y mayoristas que salís a buscar.
const EMBUDOS = {
  clientes: { nombre: 'Clientes', etapas: ['Escribió', 'Consultó precio', 'Armando el pedido', 'Falta pago'] },
  revendedores: { nombre: 'Revendedores', etapas: ['Prospecto', 'Contactado', 'Respondió', 'Precios enviados'] } };
const FINALES = ['Ganado', 'Perdido'];   // comunes a los dos embudos
const ETAPAS = [...EMBUDOS.clientes.etapas, ...EMBUDOS.revendedores.etapas, ...FINALES];
// embajadores (etiqueta 'embajador') quedan en 'Prospecto' fuera de los dos embudos, salvo que también sean revendedores
const esRevendedor = e => !!e && ((e.etiquetas || []).includes('revendedor') || (EMBUDOS.revendedores.etapas.includes(e.etapa) && !(e.etiquetas || []).includes('embajador')));
const embudoDe = e => esRevendedor(e) ? 'revendedores' : 'clientes';
const embudoDeEtapa = et => EMBUDOS.revendedores.etapas.includes(et) ? 'revendedores' : EMBUDOS.clientes.etapas.includes(et) ? 'clientes' : null;
// ¿la etapa a viene antes que b? Se compara solo dentro del embudo de b (de un embudo al otro da false)
function antesDe(a, b) {
  if (FINALES.includes(b)) return !FINALES.includes(a);
  const emb = embudoDeEtapa(b); if (!emb) return false;
  const l = EMBUDOS[emb].etapas, i = l.indexOf(a);
  return i >= 0 && i < l.indexOf(b);
}
const siguienteEtapa = et => { const emb = embudoDeEtapa(et); if (!emb) return null; const l = EMBUDOS[emb].etapas, i = l.indexOf(et); return i < l.length - 1 ? l[i + 1] : 'Ganado'; };
const REGLAS = { // días hasta el próximo seguimiento y qué hacer (igual que db/schema.sql; propuesta inicial, se puede ajustar)
  'Escribió': [1, 'Responder lo que preguntó'], 'Consultó precio': [2, 'Seguimiento corto: ¿te quedó alguna duda o te lo reservo?'],
  'Armando el pedido': [1, 'Confirmar fragancia, entrega y forma de pago'], 'Falta pago': [1, 'Recordar el pago'],
  'Contactado': [4, 'Seguimiento corto: ¿pudieron ver?'], 'Respondió': [1, 'Responder y pasar los precios por mayor'],
  'Precios enviados': [3, 'Seguimiento: ¿arrancamos con un primer pedido?'] };
const TIPOS = ['seguimiento', 'llamada', 'visita', 'entrega', 'retiro', 'otro'];
const TIPO_NOM = { seguimiento: 'Seguimiento', llamada: 'Llamada', visita: 'Visita a un local', entrega: 'Entrega', retiro: 'Retiro en El Pinar', otro: 'Otro' };

/* ---------- catálogo y precios (ADAPTAR_A_MXC.md §1, decisión del 30/11/2026) ---------- */
// Los 8 perfumes son inspiraciones: nunca se dicen "originales" (si preguntan: "son inspiraciones exactas").
const PRECIO = {
  lista: 990,                              // precio de lista (Joaquín 22/12: "es 990 el precio pero hacemos promo… la mantenemos en enero")
  promo: 790, promoHasta: '2027-01-31',    // promo $790 ("antes $990") hasta el 31/1/2027; desde el 1/2/2027, $990. Cambiar solo esta fecha
  mayorista: 550, mayoristaDesde: 8,       // $550 c/u desde 8 perfumes, mismo precio aunque sean 20 o más. Sin factura.
  recompra: 10 };                          // % para quien ya compró (desde el 27/10)
const precioUnidad = (fecha = hoy()) => String(fecha).slice(0, 10) <= PRECIO.promoHasta ? PRECIO.promo : PRECIO.lista;
const enPromo = (fecha = hoy()) => precioUnidad(fecha) < PRECIO.lista;
// Joaquín (21/12): "Paga $790" el que confirmó hasta el 31/12 aunque pague o reciba después. Del 1/1 al 7/1 (auditor 21/12):
//  'confirmo' → en el chat le pasamos $790 ($790, $1.580 o $2.370) del 17/12 al 31/12 y antes del 1/1 dijo que sí (dale, lo quiero, mandó
//               comprobante…) o se lo agendamos → el CRM sugiere $790 y lo avisa
//  'cotizo'   → solo se le pasó el precio → sugiere $990 y pregunta (cotizar no es confirmar)
const RESPETA_HASTA = '2027-02-07', RX_PROMO = /\$ ?(790|1\.?580|2\.?370)\b/;
const RX_CONFIRMA = /^(s[ií]+|dale|ok|okey|listo|perfecto|bueno)\b|lo quiero|los quiero|confirm|me lo (mand|llev|qued)|me los (mand|llev|qued)|quiero (el|los|uno|dos|tres|[23])\b|p[aá]same (la cuenta|los datos)|ya (te )?transfer|comprobante|ya pagu[eé]/i;
function promoDic(e, fecha = hoy()) {
  if (!e || fecha <= PRECIO.promoHasta || fecha > RESPETA_HASTA) return null;
  const dia = m => String(m.fecha).slice(0, 10), l = todosMsgs().filter(m => m.empresa_id === e.id && m.fecha);
  const cot = l.filter(m => dirEf(m) === 'out' && RX_PROMO.test(m.resumen || '') && dia(m) >= sumar(PRECIO.promoHasta, -14) && dia(m) <= PRECIO.promoHasta)
    .sort((a, b) => rtT(a.fecha) - rtT(b.fecha))[0];
  if (!cot) return null;
  const desde = rtT(cot.fecha), hasta = rtT(sumar(PRECIO.promoHasta, 1) + ' 00:00');
  const si = l.some(m => rtT(m.fecha) >= desde && rtT(m.fecha) < hasta && ((dirEf(m) === 'in' && RX_CONFIRMA.test(String(m.resumen || '').trim()))
    || (dirEf(m) === 'out' && typeof VC !== 'undefined' && VC.confirma.test(m.resumen || ''))));
  return si ? 'confirmo' : 'cotizo';
}
const AVISO_PROMO = { confirmo: 'Le cotizaste $790 en la promo. Si confirmó hasta el 31/1, se le respeta $790 aunque pague o reciba ahora.',
  cotizo: 'Le cotizaste $790 en la promo. ¿Confirmó antes del 1/2? Si confirmó, va a $790.' };
// costos reales (17/12, Joaquín: "8006 los 100… el perfume en sí, no solo el frasco, nos sale 130" → "1 sí, 2 venta"): cada perfume
// $210,06 (frasco $80,06 + perfume $130) y Bruno $50 por cada venta cerrada por chat. Los mismos que usa la base (conexión 41).
const COSTO_PERFUME = 210.06, COSTO_BRUNO = 50;
const PRODUCTOS = [
  ['MXC-INV', 'MXC Invictus', 'Hombre'], ['MXC-PHA', 'MXC Phantom', 'Hombre'], ['MXC-SAU', 'MXC Sauvage', 'Hombre'], ['MXC-POL', 'MXC Polo Blue', 'Hombre'], ['MXC-ADG', 'MXC Acqua di Giò', 'Hombre'],
  ['MXC-OLY', 'MXC Olympéa', 'Mujer'], ['MXC-MYW', 'MXC My Way', 'Mujer'], ['MXC-LVB', 'MXC La Vie Est Belle', 'Mujer'], ['MXC-212', 'MXC 212 VIP Rosé', 'Mujer']
].map(([c, n, g]) => ({ c, n, g, cat: 'perfume', cu: COSTO_PERFUME, get p() { return precioUnidad(); } }));   // p = precio de hoy (pasa solo a $990 el 1/2/2027); costo COSTO_PERFUME
const PROD = Object.fromEntries(PRODUCTOS.map(p => [p.c, p]));
const PAGOS = ['Transferencia', 'Abitab/RedPagos', 'Link de Mercado Pago (con recargo)', 'POS al recibir (solo zona cadete, crédito sin recargo)'];   // sin efectivo
const ENTREGAS = ['Cadete (Montevideo, Ciudad de la Costa, Las Piedras)', 'Interior por agencia (paga el cliente)', 'Retiro en El Pinar (Animal Club)'];
const ESTADOS_VENTA = ['Falta pago', 'Para enviar', 'Enviado', 'Entregado', 'Cancelado'];
const COBRADA = ['Para enviar', 'Enviado', 'Entregado'];   // estados de una venta ya pagada
const pesos = n => '$' + Math.round(n).toLocaleString('es-UY');
// Envío al cliente: cadete $200 con 1 perfume, gratis desde 2; con POS al recibir, $200 siempre (Joaquín 23/12: "Sí, $200"). Interior: lo paga el cliente en la agencia. Retiro: sin costo.
const ENVIO_CADETE = 200, ENVIO_GRATIS_DESDE = 2;
const esPOS = pago => /^POS/i.test(pago || '');
const envioDe = (entrega, unidades, pago) => /^Cadete/.test(entrega || '') && (unidades < ENVIO_GRATIS_DESDE || esPOS(pago)) ? ENVIO_CADETE : 0;
// Lo que te cuesta a vos cada entrega (para la ganancia): cadete $183, despacho por agencia $70, retiro en el local $25 de atención.
// lo que cuesta atender una venta cerrada por chat: Bruno, $50 (las de la web y Mercado Libre no). Igual que costo_atencion en la base (conexión 41)
const esVentaChat = v => !String(v.externo_id || '').startsWith('web:') && !/mercado ?libre/i.test(v.pago || '') && !/^(o|ml)[:_]/i.test(String(v.externo_id || ''));
const costoEntrega = entrega => /^Cadete/.test(entrega || '') ? 183 : /^Interior/.test(entrega || '') ? 70 : /^Retiro/.test(entrega || '') ? 25 : 0;
// "ya compró" = tiene una compra pagada (o la marca de cliente). El pedido que todavía debe no cuenta: si no, al volver a cotizarlo le daría el 10%
const yaCompro = e => !!e && (!!e.cliente || (S.ventas || []).some(v => v.empresa_id === e.id && COBRADA.includes(v.estado)));
// % de descuento automático de un pedido: 10% para quien ya compró. Decisión de Joaquín (9/12/2026): NO se suma al precio
// por mayor (desde 8 perfumes el precio de $550 ya es su descuento).
function descRecompra(unidades, compro) {
  if (!compro || unidades >= PRECIO.mayoristaDesde) return 0;
  return PRECIO.recompra;
}
function calcular(items, descManual, entrega, e, pago) {
  const validas = (items || []).filter(i => PROD[i.c] && i.q > 0);
  const unidades = validas.reduce((a, i) => a + i.q, 0), mayorista = unidades >= PRECIO.mayoristaDesde;
  const pu = mayorista ? PRECIO.mayorista : promoDic(e) === 'confirmo' ? PRECIO.promo : precioUnidad();
  const lineas = validas.map(i => ({ ...i, prod: PROD[i.c], pu, sub: pu * i.q }));
  const auto = descRecompra(unidades, yaCompro(e)), desc = Math.max(0, Math.min(20, descManual != null && descManual !== '' ? (+descManual || 0) : auto));
  const bruto = lineas.reduce((a, l) => a + l.sub, 0), descMonto = Math.round(bruto * desc / 100), envio = lineas.length ? envioDe(entrega, unidades, pago) : 0;
  return { lineas, unidades, mayorista, pu, auto, desc, bruto, descMonto, envio, total: bruto - descMonto + envio };
}
function costoDe(items) { let c = 0; for (const i of items || []) { const p = PROD[i.c]; if (p) c += p.cu * i.q; } return c; }   // UYU: COSTO_PERFUME ($210,06) por perfume
const KEY = 'mxc-crm-v1';
const $ = s => document.querySelector(s);
let seed, S; // seed = datos migrados; S = cambios locales

/* ---------- helpers ---------- */
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k === 'class') el.className = v; else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (v === true) el.setAttribute(k, ''); else if (v !== false && v != null) el.setAttribute(k, v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) el.append(c.nodeType ? c : document.createTextNode(c));
  return el;
}
const hoy = () => ahora().slice(0, 10);   // fecha local del dispositivo (no UTC: después de las 21 h en Uruguay UTC daría mañana)
const sumar = (f, d) => { const x = new Date(f + 'T12:00:00'); x.setDate(x.getDate() + d); return x.toISOString().slice(0, 10); };
const ahora = () => { const d = new Date(); const p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`; };
let toastT = null;
function toast(t, ms) { const e = $('#toast'); e.textContent = t; e.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => e.classList.remove('on'), ms || (/no se (pudo )?guard|error|falt|inv[aá]lid|no se pudo/i.test(t) ? 5000 : 2200)); }
function toastDeshacer(t, fn) {   // aviso con botón Deshacer (8 s) para lo que se toca sin querer en el celular
  const e = $('#toast'); e.replaceChildren(t + ' ', h('button', { type: 'button', class: 'toast-deshacer', onclick: () => { clearTimeout(toastT); e.classList.remove('on'); fn(); } }, 'Deshacer'));
  e.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => e.classList.remove('on'), 8000);
}
const fmtF = f => { if (!f) return ''; const [a, m, d] = f.slice(0, 10).split('-'); return `${d}/${m}/${a}`; };
const dias = f => Math.round((new Date(hoy() + 'T12:00:00') - new Date(f.slice(0, 10) + 'T12:00:00')) / 864e5);

/* ---------- datos ---------- */
// Dos modos: local (seed.json + localStorage) o Supabase (config.js con url y key). En Supabase, localStorage guarda solo filtros.
let db = null;
const CFG = window.MXC_CFG || {};
/* los filtros de Contactos solo se guardan en este navegador (antes cada tecla subía todo a la base y trababa el celular) */
let filtrosT = null;
function guardarFiltros() {
  clearTimeout(filtrosT);
  filtrosT = setTimeout(() => { try { const prev = JSON.parse(localStorage.getItem(KEY) || '{}'); localStorage.setItem(KEY, JSON.stringify(db ? { ...prev, filtros: S.filtros, segmentos: S.segmentos, claudio: S.claudio } : S)); } catch (_) {} }, 400);
}
function guardar() {
  try { localStorage.setItem(KEY, JSON.stringify(db ? { filtros: S.filtros, segmentos: S.segmentos, claudio: S.claudio } : S)); } catch (e) { toast('No pude guardar en este navegador'); }
  if (db) sincronizar();
}
/* --- Supabase: se sube solo lo que cambió (tareas, mensajes, cotizaciones, ventas, config) --- */
// de dónde vino una venta de la página (16/12, Joaquín: "sí, armalo"): "instagram / historia / diciembre", o solo el sitio que la trajo
// ("www.google.com"). La guarda pedido-web en ventas.procedencia; el CRM solo la lee (no está en COLS, así nunca la pisa).
const vinoDe = v => { const p = v && v.procedencia; if (!p || typeof p !== 'object') return ''; return [p.fuente, p.medio, p.campana].filter(Boolean).join(' / ') || p.ref || ''; };
const COLS = {
  tareas: ['empresa_id', 'tipo', 'titulo', 'detalle', 'canal', 'vence', 'hora', 'hecha', 'auto'],
  mensajes: ['empresa_id', 'canal', 'direccion', 'fecha', 'resumen'],
  cotizaciones: ['empresa_id', 'fecha', 'items', 'descuento', 'total', 'entrega', 'pago', 'nota'],
  ventas: ['empresa_id', 'fecha', 'cliente', 'telefono', 'direccion', 'ciudad', 'items', 'total', 'pago', 'entrega', 'costo', 'ganancia', 'comprobante', 'estado', 'entregado_en', 'envio_fecha'] };   // envio_fecha: Envío con POS (20/12). recordatorios lo escribe la base
const VISTO = { tareas: new Map(), mensajes: new Map(), cotizaciones: new Map(), ventas: new Map() };
// mensaje que mandó una Edge Function: si el servidor no lo anotó porque YA estaba (eco del webhook / sync), no se sube otra copia
function agregarEnviado(m, aviso) {
  if (/duplicate|23505|unique/i.test(aviso || '')) VISTO.mensajes.set(String(m.id), JSON.stringify(aFila('mensajes', m)));
  S.mensajes.push(m);
}
const aFila = (t, o) => { const r = {}; for (const c of COLS[t]) { let v = c === 'descuento' ? o.desc : o[c]; r[c] = v === '' ? null : v ?? null; } if (t === 'tareas') { r.auto = !!o.auto; if (o.hecha) r.hecha_en = o.hecha_en = o.hecha_en || (o._sinFecha ? null : new Date().toISOString()); } return r; };
let sincronizando = Promise.resolve();
function sincronizar() {
  sincronizando = sincronizando.then(async () => {
    for (const t of Object.keys(COLS)) {
      for (const o of S[t]) {
        const fila = aFila(t, o), js = JSON.stringify(fila);
        if (VISTO[t].get(String(o.id)) === js) continue;
        const nuevo = typeof o.id !== 'number';
        let cambios = fila;
        if (!nuevo && VISTO[t].has(String(o.id))) { const antes = JSON.parse(VISTO[t].get(String(o.id))); cambios = {}; for (const k of Object.keys(fila)) if (JSON.stringify(fila[k]) !== JSON.stringify(antes[k])) cambios[k] = fila[k]; }   // solo lo que cambió: no pisa lo que actualizó la base (pagos de MP, stock)
        if (!nuevo && !Object.keys(cambios).length) { VISTO[t].set(String(o.id), js); continue; }
        const { data, error } = nuevo ? await db.from(t).insert(fila).select('id').single() : await db.from(t).update(cambios).eq('id', o.id);
        if (error) { toast('No se guardó en la base: ' + error.message); console.error(t, error); continue; }
        if (nuevo) { const viejo = o.id; o.id = data.id; if (t === 'cotizaciones' && location.hash.includes(viejo)) location.hash = location.hash.replace(viejo, o.id); }
        VISTO[t].set(String(o.id), js);
      }
    }
    const tc = JSON.stringify(S.config.tc ?? null);
    if (VISTO.tc !== tc) { const { error } = await db.from('config').upsert({ clave: 'tc', valor: S.config.tc ?? null }); if (!error) VISTO.tc = tc; }
  });
}
// primera página con el total; el resto de las páginas en paralelo (antes iban una tras otra: ~2 s con 5.000+ empresas)
async function traerTodo(tabla, cols = '*', orden = 'id') {
  const pagina = d => db.from(tabla).select(cols, d === 0 ? { count: 'exact' } : undefined).order(orden).range(d, d + 999);
  const primera = await pagina(0);
  if (primera.error) throw new Error(tabla + ': ' + primera.error.message);
  const out = [...primera.data], total = primera.count;
  if (primera.data.length < 1000) return out;
  if (total == null) {   // sin total: como antes, de a una
    for (let d = 1000; ; d += 1000) { const { data, error } = await pagina(d); if (error) throw new Error(tabla + ': ' + error.message); out.push(...data); if (data.length < 1000) return out; }
  }
  const resto = await Promise.all(Array.from({ length: Math.ceil(total / 1000) - 1 }, (_, i) => pagina((i + 1) * 1000)));
  for (const r of resto) { if (r.error) throw new Error(tabla + ': ' + r.error.message); out.push(...r.data); }
  const vistos = new Set(); return out.filter(x => { const k = x[orden]; if (k == null) return true; if (vistos.has(k)) return false; vistos.add(k); return true; });   // por si entró una fila entre páginas
}
// mensajes con la foto (conexión 35, 11/12). Si la columna todavía no existe en la base, se traen sin ella y la app sigue andando
const COLS_MSG = 'id,empresa_id,canal,direccion,fecha,resumen,externo_id,historico';   // historico: chats viejos (historial de WhatsApp), no cuentan como sin responder
const traerMensajes = () => traerTodo('mensajes', COLS_MSG + ',adjunto').catch(err => { if (/adjunto/.test(err.message)) return traerTodo('mensajes', COLS_MSG); throw err; });
const sinNulos = o => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== false && !(Array.isArray(v) && !v.length)));
/* Estado de Claudio: la base manda; lo que ya tenías guardado solo en este navegador se sube una vez. */
function claudioDesdeBase(filas, config, local) {
  const nombreBase = (config.find(c => c.clave === 'claudio_nombre') || {}).valor;
  const c = { nombre: nombreBase || 'Claudio',   // nombre fijo del asistente (se define en la base, no desde la app)
    res: {}, prio: {}, enBase: filas !== null };
  (filas || []).forEach(r => {
    if (r.estado) c.res[r.clave] = { est: r.estado, hasta: r.hasta, fecha: r.actualizado };
    if (r.prio !== null && r.prio !== undefined) c.prio[r.clave] = r.prio;
  });
  if (filas !== null && local) {   // subir una sola vez lo que había solo en este navegador
    const subir = [], claves = new Set([...Object.keys(local.res || {}), ...Object.keys(local.prio || {})]);
    claves.forEach(k => { if (!(k in c.res) && !(k in c.prio)) {
      const r = (local.res || {})[k], p = (local.prio || {})[k];
      if (r) c.res[k] = r; if (p !== undefined) c.prio[k] = p;
      subir.push({ clave: k, estado: r ? r.est : null, hasta: r ? r.hasta || null : null, prio: p === undefined ? null : p });
    } });
    if (subir.length) db.from('claudio_estado').upsert(subir).then(({ error }) => error && console.error('claudio_estado', error));
  }
  return c;
}
const EMP_COLS = 'id,nombre,rubro,departamento,localidad,direccion,telefono,telefono_tipo,telefonos_extra,instagram,email,emails_extra,web,google_maps,resenas,prioridad,origen,etapa,canales_usados,primer_contacto,ultimo_contacto,notas,historial_resumen,no_contactar,no_contactar_motivo,no_contactar_fecha,cliente,segmento_gabriel,sin_whatsapp,mail_invalido,etiquetas,nombres_fusionados,valor_estimado,campos';
async function cargarDesdeBase() {
  $('#app').replaceChildren(esqueleto(4));
  const [empresas, tareas, mensajes, cotizaciones, ventas, config, claudioFilas, sinAsignar] = await Promise.all([
    traerTodo('empresas', EMP_COLS),
    traerTodo('tareas'), traerMensajes(), traerTodo('cotizaciones'), traerTodo('ventas'), traerTodo('config', '*', 'clave'), traerTodo('claudio_estado', '*', 'clave').catch(() => null), traerTodo('mensajes_sin_asignar', '*', 'id').then(l => l.filter(x => !x.descartado)).catch(() => null)]);
  const fecha = v => v && String(v).replace('T', ' ').slice(0, 16);
  seed = { empresas: empresas.map(e => sinNulos({ ...e, primer_contacto: fecha(e.primer_contacto), ultimo_contacto: fecha(e.ultimo_contacto) })), mensajes: [], tareas: [], etapas: [],
    informe: '' };
  let loc = {}; try { loc = JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) {}
  S = { patch: {}, nuevas: [], auditoria: [], filtros: loc.filtros || {}, segmentos: loc.segmentos || [], claudio: claudioDesdeBase(claudioFilas, config, loc.claudio), sinAsignar: sinAsignar,
    tareas: tareas.map(t => ({ ...t, hora: t.hora && t.hora.slice(0, 5), _sinFecha: !!t.hecha && !t.hecha_en })), mensajes: mensajes.map(m => ({ ...m, fecha: fecha(m.fecha) })),
    cotizaciones: cotizaciones.map(c => ({ ...c, desc: +c.descuento, total: +c.total })), ventas: ventas.map(v => ({ ...v, total: +v.total, costo: v.costo == null ? null : +v.costo, ganancia: v.ganancia == null ? null : +v.ganancia })),
    config: { tc: (config.find(c => c.clave === 'tc') || {}).valor ?? null } };
  for (const t of Object.keys(COLS)) S[t].forEach(o => VISTO[t].set(String(o.id), JSON.stringify(aFila(t, o))));
  VISTO.tc = JSON.stringify(S.config.tc ?? null);
}
function pantallaLogin(msg) {
  document.body.classList.add('login');
  const traducir = m => /invalid login credentials/i.test(m) ? 'Mail o contraseña incorrectos. Revisá cómo los escribiste, o pedí el link por mail (abajo).'
    : /rate limit|too many|over_email/i.test(m) ? 'Se pidieron muchos mails seguidos. Esperá unos minutos y probá de nuevo.'
    : /signups not allowed|user not found|not allowed/i.test(m) ? 'Ese mail no tiene usuario en el CRM de MXC.'
    : /network|fetch/i.test(m) ? 'No hay conexión. Revisá tu internet y probá de nuevo.' : 'No pude entrar: ' + m;
  const aviso = h('div', { class: 'aviso-login', role: 'alert', 'aria-live': 'assertive', hidden: true });
  const ver = (texto, tipo = 'bad') => { aviso.hidden = !texto; aviso.className = 'aviso-login ' + tipo; aviso.textContent = texto || ''; };
  const mail = h('input', { id: 'l-mail', type: 'email', name: 'username', autocomplete: 'username', inputmode: 'email', autocapitalize: 'none', autocorrect: 'off', spellcheck: 'false', placeholder: 'nombre@gmail.com', required: true });
  const clave = h('input', { id: 'l-clave', type: 'password', name: 'password', autocomplete: 'current-password', placeholder: 'Tu contraseña', required: true });
  const verClave = h('button', { type: 'button', class: 'ojo', 'aria-label': 'Mostrar contraseña', onclick: () => { const t = clave.type === 'password'; clave.type = t ? 'text' : 'password'; verClave.textContent = t ? 'Ocultar' : 'Mostrar'; verClave.setAttribute('aria-label', t ? 'Ocultar contraseña' : 'Mostrar contraseña'); } }, 'Mostrar');
  const btnEntrar = h('button', { type: 'submit', class: 'enviar grande' }, 'Entrar');
  const btnLink = h('button', { type: 'button', class: 'sec grande' }, 'Mandarme un link al mail');
  const ocupado = (b, t) => { [btnEntrar, btnLink].forEach(x => x.disabled = !!t); b.dataset.t = b.dataset.t || b.textContent; b.textContent = t || b.dataset.t; };
  const entrar = async ev => {
    ev.preventDefault(); ver('');
    if (!mail.value.trim() || !clave.value) return ver('Escribí tu mail y tu contraseña, o pedí el link por mail.', 'warn');
    ocupado(btnEntrar, 'Entrando…');
    const { error } = await db.auth.signInWithPassword({ email: mail.value.trim(), password: clave.value });
    if (error) { ocupado(btnEntrar, null); return ver(traducir(error.message)); }
    location.reload();
  };
  btnLink.addEventListener('click', async () => {
    ver('');
    if (!/^\S+@\S+\.\S+$/.test(mail.value.trim())) { mail.focus(); return ver('Escribí tu mail arriba y volvé a tocar este botón.', 'warn'); }
    ocupado(btnLink, 'Enviando…');
    const { error } = await db.auth.signInWithOtp({ email: mail.value.trim(), options: { emailRedirectTo: location.origin + location.pathname, shouldCreateUser: false } });
    ocupado(btnLink, null);
    ver(error ? traducir(error.message) : 'Listo. Te mandamos un link a ' + mail.value.trim() + '. Abrí tu mail y tocá el link para entrar (mirá también en Spam).', error ? 'bad' : 'ok');
  });
  const form = h('form', { class: 'login-form', onsubmit: entrar, novalidate: true },
    h('label', { for: 'l-mail' }, 'Tu mail'), mail,
    h('label', { for: 'l-clave' }, 'Contraseña'), h('div', { class: 'campo-clave' }, clave, verClave),
    aviso, btnEntrar,
    h('div', { class: 'o' }, h('span', {}, 'o')),
    btnLink, h('p', { class: 'ayuda' }, 'Si no te acordás la contraseña, el link te deja entrar sin escribirla.'));
  $('#app').replaceChildren(h('div', { class: 'login-wrap' },
    h('div', { class: 'login-marca' }, h('img', { src: 'logo.png', alt: 'MXC', width: 168 }), h('h1', {}, 'Bienvenido al CRM de MXC'), h('p', {}, 'Tus clientes, mensajes y ventas en un solo lugar.')),
    h('div', { class: 'login-card' }, form),
    msg ? h('p', { class: 'aviso-login warn' }, msg) : null,
    h('p', { class: 'login-pie' }, '¿No te llega el link? Mirá en Spam o esperá unos minutos y pedilo de nuevo.')));
}
function cargarLocal() {
  try { S = JSON.parse(localStorage.getItem(KEY)); } catch (e) { S = null; }
  if (!S) S = { patch: {}, nuevas: [], tareas: null, mensajes: [], auditoria: [], filtros: {}, segmentos: [] };
  if (!S.tareas) S.tareas = seed.tareas.map(t => ({ ...t, id: 's' + t.id }));
  S.cotizaciones = S.cotizaciones || []; S.ventas = S.ventas || []; S.config = S.config || {};
}
let EMP = [], POR_ID = new Map();
function armar() {   // en el CRM de MXC todo es de MXC (lo de Recover nunca llega acá)
  const todas = seed.empresas.concat(S.nuevas).map(e => S.patch[e.id] ? { ...e, ...S.patch[e.id] } : e);
  POR_ID = new Map(todas.map(e => [e.id, e]));
  EMP = todas;
}
function cambiar(id, cambios, detalle) {
  const e = POR_ID.get(id); if (!e) return;
  if (db) {
    Object.assign(seed.empresas.find(x => x.id === id), cambios);
    const guardarFila = fila => db.from('empresas').update(fila).eq('id', id).then(({ error }) => error && toast('No se guardó en la base: ' + error.message));
    const fila = { ...cambios, actualizado: new Date().toISOString() };
    if (cambios.campos) {   // 'campos' lo escribe también el webhook (IDs de Meta): se mezcla con lo que hay en la base para no borrarlo
      db.from('empresas').select('campos').eq('id', id).single().then(({ data, error }) => {
        if (error) return toast('No se guardó (no pude leer los datos actuales): ' + error.message + '. Probá de nuevo.');
        const mezcla = { ...((data && data.campos) || {}), ...cambios.campos };
        const local = seed.empresas.find(x => x.id === id); if (local) { local.campos = mezcla; armar(); }
        guardarFila({ ...fila, campos: mezcla });
      }, () => guardarFila(fila));
    } else guardarFila(fila);
    db.from('auditoria').insert({ accion: 'empresa.editar', tabla: 'empresas', registro_id: String(id), detalle: { campos: detalle || Object.keys(cambios) } }).then(() => {});
    S.auditoria.push({ cuando: ahora(), accion: 'empresa.editar', id, cambios: detalle || Object.keys(cambios) });
    return armar();
  }
  if (e.id >= 900000) Object.assign(S.nuevas.find(x => x.id === id), cambios);
  else S.patch[id] = { ...(S.patch[id] || {}), ...cambios };
  S.auditoria.push({ cuando: ahora(), accion: 'empresa.editar', id, cambios: detalle || Object.keys(cambios) });
  guardar(); armar();
}
const msgsDe = id => seed.mensajes.filter(m => m.empresa_id === id).concat(S.mensajes.filter(m => m.empresa_id === id))
  .sort((a, b) => (b.fecha || '').localeCompare(a.fecha || ''));
function nota(id, canal, direccion, resumen) {
  S.mensajes.push({ id: 'n' + Date.now(), empresa_id: id, canal, direccion, fecha: ahora(), resumen }); guardar();
}
function tareaNueva(t) { S.tareas.push({ id: 'n' + Date.now() + Math.random().toString(36).slice(2, 5), hecha: false, tipo: 'seguimiento', ...t }); guardar(); }

/* ---------- reglas de negocio ---------- */
// Bloqueo duro: a un "no contactar" no se le genera ninguna acción de contacto.
const bloqueada = e => !!e.no_contactar;

function moverEtapa(e, etapa) {
  if (etapa === 'Perdido') {
    // motivo de una lista: solo "no quiere que le escriban" bloquea para siempre; los demás vuelven a Claudio más adelante
    const OPC = [['Precio', 120], ['Compró a otro', 180], ['No es el momento', 120], ['Sin respuesta', 90], ['No le interesa / pidió que no le escriban', 0]];
    const r = prompt('¿Por qué se perdió? Escribí el número:\n' + OPC.map((o, i) => (i + 1) + ') ' + o[0] + (o[1] ? ' (vuelve a Claudio en ' + Math.round(o[1] / 30) + ' meses)' : ' (no se le escribe más)')).join('\n') + '\n\n(Podés agregar un detalle después del número, ej: "1 le pareció caro")');
    if (r === null) return;
    const m = String(r).trim().match(/^([1-5])\s*(.*)$/);
    if (!m) return toast('Elegí un número del 1 al 5');
    const [mot, diasR] = OPC[+m[1] - 1], detalle = m[2].trim(), motivo = mot + (detalle ? ': ' + detalle : '');
    S.tareas.forEach(t => { if (t.empresa_id === e.id && !t.hecha) t.hecha = true; });   // un perdido no deja seguimientos pendientes
    const campos = { ...(e.campos || {}), perdido: { motivo, fecha: hoy() } };
    if (diasR) { campos.reactivar_en = sumar(hoy(), diasR); cambiar(e.id, { etapa, campos }); }
    else { delete campos.reactivar_en; cambiar(e.id, { etapa, campos, no_contactar: true, no_contactar_motivo: motivo, no_contactar_fecha: hoy() }); }
    nota(e.id, 'nota', 'interno', 'Pasó a Perdido: ' + motivo + (diasR ? ' · se reactiva el ' + fmtF(campos.reactivar_en) : ' · no contactar'));
    return toast(diasR ? 'Perdido · vuelve a Claudio el ' + fmtF(campos.reactivar_en) : 'Perdido y bloqueado para envíos');
  }
  const c = { etapa }, tags = e.etiquetas || [];
  if (etapa === 'Ganado') c.cliente = true;
  if (embudoDeEtapa(etapa) === 'revendedores' && !tags.includes('revendedor')) c.etiquetas = [...tags, 'revendedor'];   // pasó al embudo de revendedores
  if (embudoDeEtapa(etapa) === 'clientes' && tags.includes('revendedor')) c.etiquetas = tags.filter(x => x !== 'revendedor');
  cambiar(e.id, c);
  nota(e.id, 'nota', 'interno', 'Etapa: ' + etapa);
  // seguimiento automático según la etapa (reemplaza el pendiente anterior de la misma empresa)
  S.tareas.forEach(t => { if (t.empresa_id === e.id && !t.hecha && t.auto) t.hecha = true; });
  const r = REGLAS[etapa];
  if (r && !bloqueada(e) && !e.cliente) tareaNueva({ empresa_id: e.id, titulo: r[1] + ' — ' + e.nombre, vence: sumar(hoy(), r[0]), auto: true, canal: null });
  guardar();
  toast('Etapa: ' + etapa + (r && !bloqueada(e) && !e.cliente ? ' · seguimiento en ' + r[0] + ' d' : ''));
}

/* ---------- vistas ---------- */
const VISTAS = { hoy: vHoy, contactos: vContactos, pipeline: vPipeline, tareas: vTareas, mas: vMas, empresa: vEmpresa, cotizar: vCotizar, ventas: vVentas };
let rutaPrevia = null;
function ruta() {
  const [, v = 'hoy', arg] = location.hash.split('/');
  const misma = rutaPrevia === location.hash, y = window.scrollY; rutaPrevia = location.hash;   // misma pantalla (tocaste un botón): no saltar arriba
  ruta.misma = misma;   // las pantallas saben si recién se abrieron (la conversación baja hasta la respuesta solo al abrirla)
  document.body.dataset.vista = v;   // el CSS sabe en qué pantalla estás (13/12: en el celu la Bandeja va sin la barra de arriba)
  if (window.marcarMenu) marcarMenu(v);
  const app = $('#app'); app.replaceChildren();
  (VISTAS[v] || vHoy)(app, arg); window.scrollTo(0, misma ? y : 0);
  if (window.actualizarTitulo) actualizarTitulo();
}
const chips = e => [
  e.no_contactar && h('span', { class: 'chip nc' }, 'No contactar'), e.cliente && h('span', { class: 'chip cli' }, 'Cliente'),
  esRevendedor(e) && h('span', { class: 'chip rev' }, 'Revendedor'), e.prioridad && h('span', { class: 'chip' }, 'Prio ' + e.prioridad),
  h('span', { class: 'chip' }, e.etapa)];
const lugar = e => [e.localidad, e.departamento].filter(Boolean).filter((x, i, a) => a.indexOf(x) === i).join(', ');
function tarjeta(e) {
  const hl = typeof ultimoHilo === 'function' ? ultimoHilo(e.id) : null;   // cuándo fue el último mensaje y quién lo mandó (11/12)
  return h('a', { class: 'card item', href: '#/empresa/' + e.id }, h('b', {}, e.nombre),
    h('small', {}, [e.rubro, lugar(e)].filter(Boolean).join(' · ')),
    hl && hl.ult.fecha ? h('small', { class: 'ult-msg' }, 'Último mensaje ' + cuando(hl.ult.fecha, true) + (dirEf(hl.ult) === 'in' ? ' · te escribió' : ' · le escribiste')) : null,
    h('div', {}, chips(e)));
}

function tareaFila(t, conEmpresa = true) {
  const e = POR_ID.get(t.empresa_id), d = t.vence ? dias(t.vence) : 0;
  return h('div', { class: 'card ' + (t.vence && d > 0 ? 'venc' : t.vence && d === 0 ? 'hoyc' : '') },
    h('div', { class: 'row' },
      h('div', { class: 'sp' }, h('b', {}, t.titulo), h('small', {}, [t.vence && fmtF(t.vence) + (d > 0 ? ` (venció hace ${d} d)` : d === 0 ? ' (hoy)' : ''), t.hora, TIPO_NOM[t.tipo] || t.tipo].filter(Boolean).join(' · '))),
      t.vence && d >= 0 ? h('button', { class: 'sec mini', 'aria-label': 'Pasar a mañana', title: 'Pasar a mañana', onclick: () => { const antes = t.vence; t.vence = sumar(hoy(), 1); guardar(); ruta(); toastDeshacer('Pasada a mañana', () => { t.vence = antes; guardar(); ruta(); }); } }, 'Mañana') : null,
      h('button', { class: 'ok icon', 'aria-label': 'Marcar como hecha', onclick: () => { t.hecha = true; guardar(); ruta(); toastDeshacer('Tarea hecha', () => { t.hecha = false; t.hecha_en = null; guardar(); ruta(); }); } }, ico('check'))),
    t.detalle && h('small', {}, t.detalle),
    conEmpresa && e && h('div', {}, h('a', { href: '#/empresa/' + e.id }, e.nombre), ' ', bloqueada(e) && h('span', { class: 'chip nc' }, 'No contactar')),
    e && t.tipo === 'llamada' && e.telefono ? h('small', { class: 'tel-num' }, 'Tel. ' + e.telefono) : null,
    e && ['visita', 'entrega'].includes(t.tipo) && lugarVisita(e) ? h('div', { class: 'row' }, h('button', { class: 'sec', type: 'button', onclick: ev => mapaTarea(e, ev.currentTarget) }, ico('map', 16), ' Ver mapa'),
      e.telefono ? h('small', { class: 'tel-num' }, 'Tel. ' + e.telefono) : null) : null);
}
// dirección para una visita (lo que haya: dirección, localidad, departamento)
const lugarVisita = e => [e.direccion, e.localidad, e.departamento].filter(Boolean).join(', ');
function mapaTarea(e, boton) {
  const card = boton.closest('.card'), prev = card.querySelector('.mapa-ficha');
  if (prev) { prev.remove(); boton.lastChild.textContent = ' Ver mapa'; return; }
  card.append(h('div', { class: 'mapa-ficha' }, h('iframe', { title: 'Mapa de ' + e.nombre, loading: 'lazy', referrerpolicy: 'no-referrer-when-downgrade', src: 'https://maps.google.com/maps?q=' + encodeURIComponent(lugarVisita(e) + ', Uruguay') + '&z=15&output=embed' })));
  boton.lastChild.textContent = ' Ocultar mapa';
}

function vHoy(app) {
  app.append(h('div', { class: 'saludo' }, h('h2', {}, saludo()), h('p', {}, fechaLarga())));
  const t = hoy(), pend = S.tareas.filter(x => !x.hecha).sort((a, b) => (a.vence || '9').localeCompare(b.vence || '9'));
  const venc = pend.filter(x => x.vence && x.vence < t), deHoy = pend.filter(x => x.vence === t).sort((a, b) => (a.hora || '99').localeCompare(b.hora || '99'));
  // esperan tu respuesta: su último mensaje es de ellos (la misma cuenta que usa Claudio)
  const resp = typeof hilos === 'function' ? hilos().filter(x => x.ultDir === 'in' && !x.e.no_contactar).map(x => x.e) : EMP.filter(e => ['Escribió', 'Respondió'].includes(e.etapa) && !e.no_contactar);
  const nPend = EMP.filter(e => ['Consultó precio', 'Armando el pedido', 'Precios enviados'].includes(e.etapa)).length;
  const vHoyL = S.ventas.filter(v => v.fecha === t && v.estado !== 'Cancelado');
  const vcHoy = typeof ventasChat === 'function' ? ventasChat().pendientes.filter(v => v.fecha === t) : [];   // cerradas hoy en los chats, sin cargar
  const totHoy = vHoyL.reduce((a, v) => a + v.total, 0) + vcHoy.reduce((a, v) => a + (v.monto || 0), 0);
  const faltaPago = S.ventas.filter(v => v.estado === 'Falta pago').length, paraEnviar = S.ventas.filter(v => v.estado === 'Para enviar').length;
  if (typeof bloqueQuieren === 'function') bloqueQuieren(app);   // piden comprar y esperan respuesta: antes que todo (25/12)
  app.append(h('div', { class: 'kpis' },
    kpi(venc.length, 'seguimientos vencidos', venc.length ? 'bad' : 'ok', '#/tareas'), kpi(deHoy.length, 'tareas de hoy', deHoy.length ? 'warn' : '', '#/tareas'),
    kpi(resp.length, 'esperan tu respuesta', resp.length ? 'warn' : '', '#/bandeja'), kpi(nPend, 'consultaron precio o arman pedido', '', '#/pipeline'),
    kpi(vHoyL.length + vcHoy.length ? pesos(totHoy) : '0', vcHoy.length ? 'ventas de hoy (con las de los chats)' : 'ventas de hoy', '', '#/ventas'), kpi(faltaPago, 'ventas con falta de pago', faltaPago ? 'bad' : '', '#/ventas/falta'), kpi(paraEnviar, 'pagadas para enviar', paraEnviar ? 'warn' : '', '#/ventas/enviar')));
  if (window.franjaClaudio) app.append(franjaClaudio());
  if (typeof avisoBrunoHoy === 'function') avisoBrunoHoy(app);   // los lunes: lo que se le debe a Bruno (21/12)
  if (typeof bloqueWeb === 'function') bloqueWeb(app);   // pedidos de la página web: pagados para coordinar y transferencias a confirmar (13/12)
  if (typeof avisoSinStock === 'function') avisoSinStock(app);   // preguntan por perfumes que no hay
  app.append(h('h2', {}, 'Vencidos'), ...(venc.length ? venc.map(x => tareaFila(x)) : [vacio('Nada vencido', 'check')]));
  app.append(h('h2', {}, 'Hoy'), ...(deHoy.length ? deHoy.map(x => tareaFila(x)) : [vacio('Nada para hoy', 'calendar')]));
  if (typeof bloqueEnvios === 'function') { const b = bloqueEnvios(); if (b) app.append(b); }
  app.append(h('h2', {}, 'Te escribieron: esperan respuesta'), ...(resp.length ? [] : [vacio('Nadie esperando respuesta', 'check')]), ...resp.slice(0, 15).map(e => { const c = tarjeta(e); if (VISTAS.hilo) { c.href = '#/hilo/' + e.id; c.setAttribute('aria-label', 'Responder a ' + e.nombre); } return c; }));
  if (resp.length > 15) app.append(h('a', { href: '#/bandeja' }, `Ver las ${resp.length} en la Bandeja`));
}
const kpi = (n, l, tono = '', href) => h(href ? 'a' : 'div', { class: 'kpi ' + tono, href }, h('b', {}, n), h('small', {}, l));

/* ---- contactos ---- */
const LIM = 40;
function vContactos(app) {
  const F = S.filtros = { q: '', etapa: '', rubro: '', depto: '', prio: '', marca: '', embudo: '', ...S.filtros };
  let pag = 1;
  const uniq = k => [...new Set(EMP.map(e => e[k]).filter(Boolean))].sort();
  const sel = (k, label, vals) => h('select', { onchange: ev => { F[k] = ev.target.value; pag = 1; lista(); } },
    h('option', { value: '' }, label), vals.map(v => h('option', { value: v, selected: F[k] === v }, v)));
  const out = h('div'), cont = h('p', { class: 'vacio' });
  const q = h('input', { type: 'search', placeholder: 'Buscar nombre, teléfono, @instagram o mail', value: F.q, oninput: ev => { F.q = ev.target.value; pag = 1; clearTimeout(lista.t); lista.t = setTimeout(lista, 180); } });   // espera a que pares de tipear
  const marcas = h('select', { onchange: ev => { F.marca = ev.target.value; pag = 1; lista(); } },
    [['', 'Todas las marcas'], ['no_contactar', 'No contactar'], ['cliente', 'Ya compraron'], ['sin_ig_mail', 'Solo con teléfono'], ['sin_canal', 'Sin ningún canal']]
      .map(([v, l]) => h('option', { value: v, selected: F.marca === v }, l)));
  const embudoSel = h('select', { 'aria-label': 'Embudo', onchange: ev => { F.embudo = ev.target.value; pag = 1; lista(); } },
    [['', 'Clientes y revendedores'], ['clientes', 'Solo clientes'], ['revendedores', 'Solo revendedores']].map(([v, l]) => h('option', { value: v, selected: F.embudo === v }, l)));
  // en el celular los 6 filtros quedan plegados detrás de un botón "Filtros (n)": la lista se ve de entrada
  const nFiltros = () => ['etapa', 'prio', 'rubro', 'depto', 'marca', 'embudo'].filter(k => F[k]).length;
  const filtros = h('div', { class: 'filtros' });
  const togTxt = h('span', {}), togFiltros = h('button', { type: 'button', class: 'sec solo-celu tog-filtros', 'aria-expanded': 'false',
    onclick: () => togFiltros.setAttribute('aria-expanded', String(filtros.classList.toggle('abiertos'))) }, ico('sliders', 18), togTxt);
  const pintarTog = () => { const n = nFiltros(); togTxt.textContent = n ? ' Filtros (' + n + ')' : ' Filtros'; };
  filtros.addEventListener('change', pintarTog); pintarTog();
  filtros.append(h('div', { class: 'full fila-buscar' }, q, togFiltros),
    h('div', { class: 'filtros-mas' }, sel('etapa', 'Etapa', ETAPAS), sel('prio', 'Prioridad', ['A', 'B', 'C']), sel('rubro', 'Rubro', uniq('rubro')), sel('depto', 'Departamento', uniq('departamento')),
      h('div', {}, marcas), h('div', {}, embudoSel)));
  app.append(filtros,
    h('div', { class: 'row fila-cuenta' }, cont, h('span', { class: 'sp' }),
      h('button', { class: 'sec', onclick: guardarSegmento }, ico('star', 18), ' Guardar filtro'), h('button', { class: 'sec csv', onclick: exportarCSV }, 'Excel (CSV)')),
    segmentosUI(), out);
  function filtrar() {
    const qq = F.q.trim().toLowerCase().replace(/^@/, ''), qd = qq.replace(/\D/g, '');
    return EMP.filter(e => {
      if (F.embudo && embudoDe(e) !== F.embudo) return false;
      if (F.etapa && e.etapa !== F.etapa) return false;
      if (F.prio && e.prioridad !== F.prio) return false;
      if (F.rubro && e.rubro !== F.rubro) return false;
      if (F.depto && e.departamento !== F.depto) return false;
      if (F.marca === 'no_contactar' && !e.no_contactar) return false;
      if (F.marca === 'cliente' && !e.cliente) return false;
      if (F.marca === 'sin_ig_mail' && (e.instagram || e.email || !e.telefono)) return false;
      if (F.marca === 'sin_canal' && (e.telefono || e.instagram || e.email)) return false;
      if (qq) {
        const blob = (e.nombre + ' ' + (e.instagram || '') + ' ' + (e.email || '') + ' ' + (e.nombres_fusionados || []).join(' ')).toLowerCase();
        if (!blob.includes(qq) && !(qd.length >= 4 && ((e.telefono || '').includes(qd) || (e.telefonos_extra || []).some(t => t.includes(qd))))) return false;
      }
      return true;
    });
  }
  function lista() {
    const r = filtrar().sort((a, b) => (a.prioridad || 'Z').localeCompare(b.prioridad || 'Z') || a.nombre.localeCompare(b.nombre));
    guardarFiltros(); out.replaceChildren(...r.slice(0, pag * LIM).map(tarjeta));
    if (!r.length) out.append(vacio('Ningún contacto con estos filtros.', 'users', h('button', { class: 'sec', onclick: () => { S.filtros = {}; guardar(); ruta(); } }, 'Limpiar filtros')));
    cont.textContent = r.length + ' contactos';
    if (r.length > pag * LIM) out.append(h('button', { class: 'sec', onclick: () => { pag++; lista(); } }, 'Ver más'));
    lista.actual = r;
  }
  function exportarCSV() {
    const r = lista.actual || [], cols = ['nombre', 'rubro', 'departamento', 'localidad', 'telefono', 'instagram', 'email', 'web', 'prioridad', 'etapa', 'no_contactar', 'cliente'];
    const esc = v => { let t = String(v ?? ''); if (typeof v === 'string' && /^(=|@|\t|\r|[+-](?![\d\s]))/.test(t)) t = "'" + t; return '"' + t.replace(/"/g, '""') + '"'; };   // el apóstrofe evita que Excel ejecute fórmulas
    const csv = [cols.join(',')].concat(r.map(e => cols.map(c => esc(e[c])).join(','))).join('\n');
    const a = h('a', { href: URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv' })), download: 'contactos-mxc.csv' }); a.click();
  }
  function guardarSegmento() {
    const n = prompt('Nombre del segmento:'); if (!n) return;
    S.segmentos.push({ n, f: { ...F } }); guardar(); ruta();
  }
  lista();
}
function segmentosUI() {
  if (!S.segmentos.length) return h('span');
  return h('div', { class: 'row segs' }, S.segmentos.map((s, i) => h('span', { class: 'seg' },
    h('button', { class: 'sec', type: 'button', onclick: () => { S.filtros = { ...s.f }; guardar(); ruta(); } }, s.n),
    h('button', { class: 'sec seg-x', type: 'button', 'aria-label': 'Borrar filtro ' + s.n, onclick: () => { if (confirm('¿Borrar el filtro guardado "' + s.n + '"?')) { S.segmentos.splice(i, 1); guardar(); ruta(); } } }, '×'))));
}

/* ---- ficha ---- */
/* Llamar: no abre ninguna app (decisión 7/12). Muestra el número para copiarlo y deja anotar la llamada ahí mismo. */
function panelLlamada(e) {
  const lugar = document.getElementById('escribir-ficha'); if (!lugar) return;
  if (lugar.dataset.modo === 'llamada' && lugar.firstChild) { lugar.dataset.modo = ''; return lugar.replaceChildren(); }
  lugar.dataset.modo = 'llamada';
  const nums = [e.telefono, ...(e.telefonos_extra || [])].filter(Boolean), nota1 = h('textarea', { rows: 3, placeholder: '¿Qué hablaron? (queda en el historial)' });
  const copiar = n => navigator.clipboard ? navigator.clipboard.writeText(String(n)).then(() => toast('Número copiado'), () => toast('No pude copiar')) : toast(n);
  lugar.replaceChildren(h('div', { class: 'card' }, h('h3', {}, 'Llamar a ' + e.nombre),
    ...nums.map(n => h('div', { class: 'row' }, h('b', { class: 'sp tel-num' }, n), h('button', { class: 'sec', type: 'button', onclick: () => copiar(n) }, 'Copiar número'))),
    nota1, h('button', { type: 'button', onclick: () => { const t = nota1.value.trim(); if (!t) { toast('Escribí qué hablaron'); return nota1.focus(); }
      nota(e.id, 'telefono', 'interno', 'Llamada: ' + t); cambiar(e.id, { ultimo_contacto: ahora() }); toast('Llamada anotada'); lugar.dataset.modo = ''; ruta(); } }, ico('check', 18), ' Anotar llamada')));
  lugar.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}
/* Mapa embebido en la ficha (sin abrir Google Maps aparte). */
function verMapa(e, boton) {
  const fila = boton.closest('.dato'), prev = fila.nextElementSibling;
  if (prev && prev.classList.contains('mapa-ficha')) { prev.remove(); boton.textContent = 'Ver mapa acá'; return; }
  const datos = [e.direccion, e.localidad, e.departamento].filter(Boolean), q = datos.length ? datos.concat('Uruguay').join(', ') : e.nombre + ', Uruguay';
  fila.after(h('div', { class: 'mapa-ficha' }, h('iframe', { title: 'Mapa de ' + e.nombre, loading: 'lazy', referrerpolicy: 'no-referrer-when-downgrade', src: 'https://maps.google.com/maps?q=' + encodeURIComponent(q) + '&z=15&output=embed' })));
  boton.textContent = 'Ocultar mapa';
}
/* Ficha → "Escribir": el mismo bloque de envío de la Bandeja (WhatsApp, Instagram, Facebook, Mercado Libre o mail), ahí mismo. */
function escribirDesdeFicha(e) {
  const lugar = document.getElementById('escribir-ficha'); if (!lugar) return;
  if (lugar.firstChild && lugar.dataset.modo !== 'llamada') return lugar.replaceChildren();   // segundo toque: cerrar
  lugar.dataset.modo = 'escribir';
  const hl = typeof hilos === 'function' && hilos().find(x => x.e.id === e.id), ta = h('textarea', { rows: 4, placeholder: 'Escribí el mensaje…' });
  lugar.replaceChildren(h('div', { class: 'card' }, h('h3', {}, 'Escribir a ' + e.nombre), bloqueEnvio(e, ta, hl && hl.ult && hl.ult.canal, null, botonIA(e, ta))));
  ta.focus(); lugar.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}
function vEmpresa(app, id) {
  const e = POR_ID.get(+id); if (!e) return app.append(vacio('No encontré ese contacto (puede que se haya fusionado con otro).', 'search', irA('#/contactos', 'Buscar en Contactos', false)));
  app.append(volver('#/contactos', 'Contactos'), h('h2', {}, e.nombre), h('div', {}, chips(e)));
  if (e.no_contactar) app.append(h('div', { class: 'banner bad', role: 'alert' }, ico('ban', 20), h('div', {}, 'No contactar: ' + (e.no_contactar_motivo || 'sin motivo') + (e.no_contactar_fecha ? ' (' + e.no_contactar_fecha + ')' : ''), h('br'),
    'No se generan seguimientos ni envíos para esta empresa.')));
  if ((e.etiquetas || []).includes('revisar-motivo')) app.append(h('div', { class: 'banner warn' }, 'Está en no-contactar sin motivo: ¿cliente cerrado o dijo que no? Corregilo abajo.'));
  const tel = e.telefono, wa = tel && String(tel).replace(/\D/g, '');
  const acciones = h('div', { class: 'row' },
    tel && h('button', { class: 'sec', onclick: () => panelLlamada(e) }, ico('phone', 18), ' Llamar'),
    h('a', { class: 'btn sec', href: '#/cotizar/' + e.id }, ico('receipt', 18), ' Cotizar'),
    !e.no_contactar && window.bloqueEnvio && h('button', { onclick: () => escribirDesdeFicha(e) }, ico('message', 18), ' Escribir'),
    !e.no_contactar && window.toggleSeguimiento && h('button', { class: (e.etiquetas || []).includes('seguimiento') ? '' : 'sec', onclick: () => toggleSeguimiento(e) }, ico('star', 18), (e.etiquetas || []).includes('seguimiento') ? ' En seguimiento especial' : ' Seguimiento especial'),
    !e.no_contactar && window.hacerEmbajador && h('button', { class: (e.etiquetas || []).includes('embajador') ? '' : 'sec', onclick: () => hacerEmbajador(e, (e.etiquetas || []).includes('embajador')) }, ico('heart', 18), (e.etiquetas || []).includes('embajador') ? ' Es embajador (quitar)' : ' Hacer embajador'));
  app.append(h('div', { class: 'card' }, acciones, e.no_contactar && h('small', {}, 'Botones de mensaje ocultos por la marca No contactar.')));
  app.append(h('div', { id: 'escribir-ficha' }));
  if (typeof resumenCompras === 'function') { const rc = resumenCompras(e); if (rc) app.append(rc); }

  const dato = (k, v) => v ? h('div', { class: 'dato' }, h('span', {}, k), h('span', {}, v)) : null;
  app.append(h('div', { class: 'card' }, dato('Rubro', e.rubro), dato('Lugar', lugar(e)), dato('Dirección', e.direccion), dato('Teléfono', [e.telefono, ...(e.telefonos_extra || [])].filter(Boolean).join(' · ')),
    dato('Instagram', e.instagram && '@' + e.instagram), dato('Mail', [e.email, ...(e.emails_extra || [])].filter(Boolean).join(' · ')), dato('Web', e.web),
    dato('Primer contacto', fmtF(e.primer_contacto)), dato('Último contacto', fmtF(e.ultimo_contacto)), dato('Canales usados', (e.canales_usados || []).join(', ')),
    dato('Origen', (e.origen || []).join(', ')), (e.direccion || e.localidad || /^https?:\/\//i.test(e.google_maps || '')) && h('div', { class: 'dato' }, h('span', {}, 'Mapa'), h('button', { class: 'sec', type: 'button', onclick: ev => verMapa(e, ev.currentTarget) }, 'Ver mapa acá')),
    dato('Otras sedes / nombres', (e.nombres_fusionados || []).slice(0, 8).join(' · '))));

  // etapa
  const grupo = (nom, l) => h('optgroup', { label: nom }, l.map(x => h('option', { value: x, selected: x === e.etapa }, x)));
  const selE = h('select', { 'aria-label': 'Etapa', onchange: ev => { moverEtapa(e, ev.target.value); ruta(); } },
    grupo('Clientes', EMBUDOS.clientes.etapas), grupo('Revendedores', EMBUDOS.revendedores.etapas), grupo('Final', FINALES));
  app.append(h('h3', {}, 'Pipeline · ' + EMBUDOS[embudoDe(e)].nombre), h('div', { class: 'card' }, selE, h('small', {}, 'Cada etapa programa su seguimiento sola. "Perdido" pide motivo. Elegir una etapa del otro grupo lo cambia de embudo.'),
    e.valor_estimado && h('div', { class: 'dato' }, h('span', {}, 'Valor estimado'), h('span', {}, pesos(e.valor_estimado))),
    h('div', { class: 'row' }, h('a', { class: 'btn', href: '#/cotizar/' + e.id }, ico('receipt', 18), ' Cotizar / registrar venta'))));
  // marcas
  const marca = (k, label, extra) => h('label', { class: 'row' }, h('input', { type: 'checkbox', style: 'width:auto', checked: !!e[k], onchange: ev => {
    if (k === 'no_contactar') {
      if (ev.target.checked) { const m = (prompt('Motivo (obligatorio):') || '').trim(); if (!m) { ev.target.checked = false; return; }
        cambiar(e.id, { no_contactar: true, no_contactar_motivo: m, no_contactar_fecha: hoy(), etiquetas: (e.etiquetas || []).filter(x => x !== 'revisar-motivo') });
        S.tareas.forEach(t => { if (t.empresa_id === e.id && !t.hecha) t.hecha = true; }); guardar(); }
      else cambiar(e.id, { no_contactar: false, no_contactar_motivo: null });
    } else cambiar(e.id, { [k]: ev.target.checked });
    ruta(); } }), label);
  app.append(h('h3', {}, 'Marcas'), h('div', { class: 'card' }, marca('no_contactar', 'No contactar'), marca('cliente', 'Ya compró (cliente)')));
  // notas
  const ta = h('textarea', { rows: 3, placeholder: 'Notas (se guardan solas al salir del campo)', onblur: () => { if (ta.value !== (POR_ID.get(e.id).notas || '')) { cambiar(e.id, { notas: ta.value }); toast('Notas guardadas'); } } }, e.notas || '');
  app.append(h('h3', {}, 'Notas'), h('div', { class: 'card' }, ta, h('button', { class: 'sec', onclick: () => { if (ta.value === (POR_ID.get(e.id).notas || '')) return toast('No hay cambios'); cambiar(e.id, { notas: ta.value }); toast('Notas guardadas'); } }, 'Guardar notas')));
  // tareas
  const mias = S.tareas.filter(t => t.empresa_id === e.id && !t.hecha);
  const tt = h('input', { placeholder: 'Nueva tarea (ej: llamar)', onkeydown: ev => { if (ev.key === 'Enter' && !ev.isComposing) { ev.preventDefault(); ev.target.closest('.card').querySelector('button:last-of-type').click(); } } }), tf = h('input', { type: 'date', value: sumar(hoy(), 1), 'aria-label': 'Fecha' }), th = h('input', { type: 'time', 'aria-label': 'Hora (opcional)', title: 'Hora (opcional)' }), ty = h('select', { 'aria-label': 'Tipo' }, TIPOS.map(x => h('option', { value: x }, TIPO_NOM[x])));
  app.append(h('h3', {}, 'Tareas y agenda'), ...mias.map(t => tareaFila(t, false)), h('div', { class: 'card' }, tt, h('div', { class: 'row' }, tf, th, ty),
    h('button', { onclick: () => { if (!tt.value.trim()) { toast('Escribí la tarea primero'); return tt.focus(); } if (bloqueada(e) && ['seguimiento', 'llamada'].includes(ty.value)) return toast('Está en No contactar: no se agendan contactos'); tareaNueva({ empresa_id: e.id, titulo: tt.value.trim(), vence: tf.value, tipo: ty.value, hora: th.value || null, detalle: ['visita', 'entrega'].includes(ty.value) && lugarVisita(e) ? lugarVisita(e) : null });
      toast('Agendada'); ruta(); } }, 'Agregar')));
  // historial: una sola línea de tiempo (mensajes, notas, cotizaciones, ventas y tareas hechas)
  const rn = h('input', { placeholder: 'Anotar algo (llamada, charla, etc.)', onkeydown: ev => { if (ev.key === 'Enter' && !ev.isComposing) { ev.preventDefault(); ev.target.closest('.card').querySelector('button').click(); } } }), rc = h('select', {}, [['telefono', 'Llamada'], ['whatsapp', 'WhatsApp'], ['instagram', 'Instagram'], ['mail', 'Mail'], ['nota', 'Nota']].map(([v, l]) => h('option', { value: v }, l)));
  app.append(h('h3', {}, 'Historial'), h('div', { class: 'card' }, h('div', { class: 'row' }, rc, rn), h('button', { class: 'sec', onclick: () => { if (!rn.value.trim()) { toast('Escribí qué pasó primero'); return rn.focus(); } nota(e.id, rc.value, 'interno', rn.value.trim()); cambiar(e.id, { ultimo_contacto: ahora() }); toast('Agregado al historial'); ruta(); } }, 'Agregar al historial')),
    lineaTiempo(e),
    e.historial_resumen ? h('div', { class: 'card' }, h('small', {}, 'Resumen del CRM anterior'), h('div', {}, e.historial_resumen)) : '');
}

/* Ficha → línea de tiempo única. Las notas automáticas "Cotización: …" / "Venta: …" no se repiten si está la cotización o venta de ese día. */
const FILTROS_LT = [['todo', 'Todo'], ['msg', 'Mensajes'], ['nota', 'Notas'], ['plata', 'Cotizaciones y ventas'], ['tarea', 'Tareas']];
let FILTRO_LT = 'todo', FILTRO_LT_ID = null;   // el filtro se recuerda solo dentro de la misma ficha
function lineaTiempo(e) {
  const cots = S.cotizaciones.filter(c => c.empresa_id === e.id), vts = S.ventas.filter(v => v.empresa_id === e.id);
  const diaCot = new Set(cots.map(c => (c.fecha || '').slice(0, 10))), diaVta = new Set(vts.map(v => (v.fecha || '').slice(0, 10)));
  const CANAL = { whatsapp: 'WhatsApp', instagram: 'Instagram', facebook: 'Facebook', mercadolibre: 'Mercado Libre', mail: 'Mail', telefono: 'Teléfono', nota: 'Nota' };
  const ICO = { whatsapp: 'message', instagram: 'instagram', facebook: 'facebook', mercadolibre: 'cart', mail: 'mail', telefono: 'phone', nota: 'receipt' };
  const ev = [];
  msgsDe(e.id).forEach(m => {
    const txt = m.resumen || '', dia = (m.fecha || '').slice(0, 10), interno = m.direccion === 'interno' || m.canal === 'nota';
    if (interno && ((/^Cotización:/.test(txt) && diaCot.has(dia)) || (/^Venta:/.test(txt) && diaVta.has(dia)))) return;
    const etapa = interno && /^Etapa: /.test(txt), dir = interno ? 'int' : typeof dirEf === 'function' ? dirEf(m) : m.direccion;   // notas viejas "dice que…" = respuesta del cliente
    ev.push({ f: m.fecha || '', tipo: interno ? 'nota' : 'msg', clase: etapa ? 'etapa' : interno ? 'nota' : dir === 'in' ? 'in' : 'out', ico: etapa ? 'kanban' : ICO[m.canal] || 'message',
      tit: etapa ? 'Pasó a ' + txt.slice(7) : interno ? (m.canal && m.canal !== 'nota' ? 'Nota · ' + (CANAL[m.canal] || m.canal) : 'Nota') : (CANAL[m.canal] || m.canal) + (dir === 'in' ? ' · recibido' : ' · enviado'),
      cuerpo: etapa ? '' : interno ? txt : txt.replace(/^Mensaje:\s*/, '') });
  });
  cots.forEach(c => ev.push({ f: c.fecha || '', tipo: 'plata', clase: 'cot', ico: 'receipt', tit: 'Cotización · ' + pesos(c.total) + (c.desc ? ' (' + c.desc + '% off)' : ''), cuerpo: resumenItems(c.items),
    extra: h('div', { class: 'row' }, h('button', { class: 'sec', title: 'Descarga el presupuesto en PDF', onclick: () => descargarPdfCot(e, c) }, ico('download', 16), ' PDF'), h('a', { class: 'btn sec', href: '#/cotizar/' + e.id + '?c=' + c.id }, 'Usar')) }));
  vts.forEach(v => ev.push({ f: v.fecha || '', tipo: 'plata', clase: 'venta', ico: 'cash', tit: 'Venta · ' + pesos(v.total) + ' · ' + v.estado, cuerpo: resumenItems(v.items) }));
  S.tareas.filter(t => t.empresa_id === e.id && t.hecha && !t.auto).forEach(t => ev.push({ f: t.hecha_en ? fechaLocal(t.hecha_en) : (t.vence || ''), tipo: 'tarea', clase: 'tarea', ico: 'check', tit: 'Tarea hecha · ' + (t.tipo || ''), cuerpo: t.titulo + (t.detalle ? ' — ' + t.detalle : '') }));
  ev.sort((a, b) => b.f.localeCompare(a.f));

  if (FILTRO_LT_ID !== e.id || !ev.some(x => x.tipo === FILTRO_LT)) FILTRO_LT = 'todo';
  FILTRO_LT_ID = e.id;
  const caja = h('div', { class: 'lt' });
  let cuantos = 40;
  const pintar = () => {
    const l = ev.filter(x => FILTRO_LT === 'todo' || x.tipo === FILTRO_LT);
    const filtros = h('div', { class: 'row lt-filtros', role: 'group', 'aria-label': 'Filtrar historial' }, FILTROS_LT.map(([k, n]) => {
      const c = k === 'todo' ? ev.length : ev.filter(x => x.tipo === k).length;
      return c || k === 'todo' ? h('button', { class: FILTRO_LT === k ? '' : 'sec', 'aria-pressed': String(FILTRO_LT === k), onclick: () => { FILTRO_LT = k; cuantos = 40; pintar(); } }, n + ' (' + c + ')') : null;
    }));
    const lista = h('ol', { class: 'lt-lista' }); let diaPrev = null;
    l.slice(0, cuantos).forEach(x => {
      const dia = x.f.slice(0, 10);
      if (dia !== diaPrev) { lista.append(h('li', { class: 'lt-dia' }, diaLegible(dia))); diaPrev = dia; }
      const hora = /\d{2}:\d{2}/.test(x.f.slice(11)) ? x.f.slice(11, 16) : '';
      lista.append(h('li', { class: 'lt-item ' + x.clase }, h('span', { class: 'lt-ico', 'aria-hidden': 'true' }, ico(x.ico, 16)),
        h('div', { class: 'lt-cont' }, h('div', { class: 'lt-tit' }, h('b', {}, x.tit), hora && h('small', {}, hora)), x.cuerpo && h('div', { class: 'lt-txt' }, x.cuerpo), x.extra || null)));
    });
    caja.replaceChildren(filtros, l.length ? lista : h('p', { class: 'vacio' }, ev.length ? 'Nada de este tipo todavía' : 'Todavía no hay nada en el historial'),
      l.length > cuantos ? h('button', { class: 'sec', onclick: () => { cuantos += 60; pintar(); } }, 'Ver más (' + (l.length - cuantos) + ')') : '');
  };
  pintar();
  return caja;
}
function descargarPdfCot(e, c) {   // el PDF real, armado acá mismo (sin ventana emergente ni internet)
  if (typeof pdfCotizacion !== 'function') return toast('No se cargó el generador de PDF: recargá la página');
  const nombre = 'Pedido-MXC-' + String(e.nombre || 'cliente').normalize('NFD').replace(/[^\w]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) + '.pdf';
  const url = URL.createObjectURL(pdfCotizacion(e, c)), a = h('a', { href: url, download: nombre });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 4000);
}
const fechaLocal = iso => { const d = new Date(iso); if (isNaN(d)) return String(iso || ''); const p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`; };
function diaLegible(dia) {
  if (!dia) return 'Sin fecha';
  if (dia === hoy()) return 'Hoy';
  if (dia === sumar(hoy(), -1)) return 'Ayer';
  const d = new Date(dia + 'T12:00'), dd = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'][d.getDay()];
  return dd + ' ' + fmtF(dia);
}

/* ---- pipeline: dos embudos (Clientes / Revendedores). Los Prospectos no se muestran acá: están en Prospección. ---- */
let EMBUDO_VISTO = 'clientes';
function vPipeline(app, arg) {
  if (EMBUDOS[arg]) EMBUDO_VISTO = arg;
  const emb = EMBUDO_VISTO, cols = [...EMBUDOS[emb].etapas.filter(x => x !== 'Prospecto'), ...FINALES];
  const abiertos = k => EMP.filter(e => embudoDe(e) === k && !FINALES.includes(e.etapa) && e.etapa !== 'Prospecto').length;
  app.append(h('h2', {}, 'Pipeline'),
    h('div', { class: 'selector-embudo', role: 'group', 'aria-label': 'Embudo' }, Object.entries(EMBUDOS).map(([k, x]) =>
      h('a', { class: k === emb ? 'activo' : '', href: '#/pipeline/' + k, 'aria-current': k === emb ? 'page' : null }, x.nombre, h('small', {}, abiertos(k))))),
    h('small', {}, (emb === 'revendedores' ? 'Los prospectos que todavía no contactaste están en Prospección. ' : '') + 'Tocá una tarjeta para abrir la ficha, o el botón → para pasarla a la etapa siguiente.'));
  const k = h('div', { class: 'kanban' });
  cols.forEach(et => {
    const l = EMP.filter(e => e.etapa === et && embudoDe(e) === emb).sort((a, b) => (b.ultimo_contacto || '').localeCompare(a.ultimo_contacto || ''));
    const col = h('div', { class: 'col', 'data-e': et }, h('h4', {}, et, h('span', {}, l.length)));
    l.slice(0, 25).forEach(e => col.append(h('div', { class: 'card' }, h('a', { class: 'item', href: '#/empresa/' + e.id }, h('b', {}, e.nombre), h('small', {}, [e.rubro, e.ultimo_contacto && 'últ. ' + fmtF(e.ultimo_contacto)].filter(Boolean).join(' · '))),
      !FINALES.includes(et) && h('div', { class: 'row' },
        h('button', { class: 'sec', onclick: () => { moverEtapa(e, siguienteEtapa(et)); ruta(); } }, '→ ' + siguienteEtapa(et))))));
    if (l.length > 25) col.append(h('small', {}, `+ ${l.length - 25} más (buscalos en Contactos filtrando por etapa)`));
    k.append(col);
  });
  app.append(k);
}

/* ---- cotizador y ventas ---- */
const resumenItems = items => (items || []).filter(i => PROD[i.c] || i.n).map(i => i.q + '× ' + (PROD[i.c] ? PROD[i.c].n : i.n)).join(', ');   // i.n: producto de Mercado Libre (título de la publicación)
function textoCotizacion(e, c) {
  const r = calcular(c.items, c.desc, c.entrega, e, c.pago), antes = !r.mayorista && enPromo() ? ' (antes ' + pesos(PRECIO.lista) + ')'
    : !r.mayorista && r.pu === PRECIO.promo && promoDic(e) === 'confirmo' ? ' (precio de promo que te respetamos)' : '';
  return ['Te paso el resumen del pedido 🙌', '',
    ...r.lineas.map(l => `• ${l.q} × ${l.prod.n.replace(/^MXC /, '')}: ${pesos(l.pu)} c/u${antes}`),   // en los mensajes, el perfume sin "MXC" adelante (voz de MXC)
    r.mayorista ? `Precio por mayor: ${pesos(PRECIO.mayorista)} c/u desde ${PRECIO.mayoristaDesde} perfumes` : null,
    r.desc ? `Descuento${r.desc === r.auto ? ' por recompra' : ''} ${r.desc}%: -${pesos(r.descMonto)}` : null,
    /^Cadete/.test(c.entrega || '') ? 'Envío por cadete: ' + (r.envio ? pesos(r.envio) : 'gratis') : null,
    `Total: ${pesos(r.total)}`, c.entrega ? 'Entrega: ' + c.entrega : null, c.pago ? 'Pago: ' + c.pago : null,
    c.nota || null, '', 'Te lo confirmo así?'].filter(x => x !== null).join('\n');
}
const esc = s => String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
function vCotizar(app, arg) {
  const [id, qs] = (arg || '').split('?'), e = POR_ID.get(+id);
  if (!e) return app.append(vacio('No encontré esa empresa.', 'search', irA('#/contactos', 'Buscar en Contactos', false)));
  const previa = qs && S.cotizaciones.find(c => String(c.id) === new URLSearchParams(qs).get('c'));
  const rep = !previa && window.REPETIR && window.REPETIR.empresa === e.id ? window.REPETIR : null; window.REPETIR = null;   // "Repetir compra" desde la ficha
  const C = previa ? JSON.parse(JSON.stringify(previa)) : rep ? { items: JSON.parse(JSON.stringify(rep.items)), desc: '', entrega: ENTREGAS.includes(rep.entrega) ? rep.entrega : ENTREGAS[0], pago: PAGOS.includes(rep.pago) ? rep.pago : PAGOS[0], nota: '' } : { items: [{ c: PRODUCTOS[0].c, q: 1 }], desc: '', entrega: ENTREGAS[0], pago: PAGOS[0], nota: '' };
  if (previa && +C.desc === calcular(C.items, '', C.entrega, e).auto) C.desc = '';   // era el descuento automático: que se recalcule
  app.append(volver('#/empresa/' + e.id, e.nombre), h('h2', {}, 'Cotizar'));
  if (e.no_contactar) app.append(h('div', { class: 'banner bad', role: 'alert' }, ico('ban', 20), h('div', {}, 'Está en No contactar (' + (e.no_contactar_motivo || 'sin motivo') + '). Podés registrar una venta si te escribió él, pero no se envía nada desde acá.')));
  const lineas = h('div'), res = h('div', { class: 'card' }), descI = h('input', { type: 'number', min: 0, max: 20, inputmode: 'numeric', 'aria-label': 'Descuento en porcentaje', placeholder: 'auto', value: C.desc, oninput: ev => { C.desc = ev.target.value; pintar(); } });
  const selF = (vals, k) => h('select', { 'aria-label': k === 'entrega' ? 'Entrega' : 'Forma de pago', onchange: ev => { C[k] = ev.target.value; pintar(); } }, vals.map(v => h('option', { value: v, selected: C[k] === v }, v)));
  const notaI = h('input', { placeholder: 'Nota (opcional)', 'aria-label': 'Nota', value: C.nota, oninput: ev => { C.nota = ev.target.value; pintar(); } });
  function pintarLineas() {
    lineas.replaceChildren(...C.items.map((it, i) => h('div', { class: 'row linea-prod' },
      h('select', { class: 'sp', onchange: ev => { it.c = ev.target.value; pintar(); } }, PRODUCTOS.map(p => h('option', { value: p.c, selected: p.c === it.c }, p.n + ' · ' + p.g))),
      h('input', { type: 'number', min: 1, inputmode: 'numeric', 'aria-label': 'Cantidad', value: it.q, style: 'width:70px', oninput: ev => { it.q = Math.max(0, +ev.target.value || 0); pintar(); } }),
      h('button', { class: 'sec icon', 'aria-label': 'Quitar producto', onclick: () => { C.items.splice(i, 1); pintarLineas(); pintar(); } }, ico('x', 18)))),
      h('button', { class: 'sec', onclick: () => { C.items.push({ c: (PRODUCTOS.find(p => !C.items.some(i => i.c === p.c)) || PRODUCTOS[0]).c, q: 1 }); pintarLineas(); pintar(); } }, '+ Perfume'));
  }
  function pintar() {
    const r = calcular(C.items, C.desc, C.entrega, e, C.pago), txt = textoCotizacion(e, C);
    descI.placeholder = 'auto: ' + r.auto + '%';
    res.replaceChildren(
      typeof avisoStock === 'function' ? avisoStock(C.items) : null,
      h('div', { class: 'dato' }, h('span', {}, 'Perfumes'), h('span', {}, r.unidades)),
      h('div', { class: 'dato' }, h('span', {}, 'Precio por unidad'), h('span', {}, pesos(r.pu) + (r.mayorista ? ' (por mayor)' : enPromo() ? ' (antes ' + pesos(PRECIO.lista) + ')' : ''))),
      h('div', { class: 'dato' }, h('span', {}, 'Subtotal'), h('span', {}, pesos(r.bruto))),
      h('div', { class: 'dato' }, h('span', {}, 'Descuento'), h('span', {}, r.desc + '%' + (r.desc !== r.auto ? ' (manual; el automático daría ' + r.auto + '%)' : r.desc ? ' (recompra)' : ''))),
      /^Cadete/.test(C.entrega || '') ? h('div', { class: 'dato' }, h('span', {}, 'Envío por cadete'), h('span', {}, r.envio ? pesos(r.envio) + (esPOS(C.pago) && r.unidades >= ENVIO_GRATIS_DESDE ? ' (con POS se cobra siempre)' : '') : 'Gratis (desde ' + ENVIO_GRATIS_DESDE + ' perfumes)')) : null,
      promoDic(e) ? h('div', { class: 'banner warn aviso-promo' }, AVISO_PROMO[promoDic(e)]) : null,   // auditor 21/12: que Bruno vea por qué
      h('div', { class: 'dato' }, h('span', {}, h('b', {}, 'Total')), h('span', {}, h('b', {}, pesos(r.total)))),
      h('pre', {}, txt),
      h('div', { class: 'row acciones-cot' },
        h('button', { class: 'sec', onclick: async () => { try { await navigator.clipboard.writeText(txt); toast('Copiado'); } catch (_) { toast('No pude copiar'); } } }, 'Copiar texto'),
        r.mayorista && h('button', { class: 'sec', onclick: () => descargarPdfCot(e, { ...C, fecha: hoy() }) }, ico('download', 16), ' Descargar PDF'),
        r.mayorista && db && !e.no_contactar && h('button', { class: 'sec', onclick: ev => copiarLinkCotizacion(e, C, r, ev.currentTarget) }, 'Copiar link del PDF')),
      r.mayorista && db && typeof hayWA === 'function' && hayWA(e) && !e.no_contactar && !e.sin_whatsapp && h('div', { class: 'row acciones-cot' },
        h('button', { class: 'ok', onclick: ev => mandarCotizacionWA(e, C, r, ev.currentTarget) }, ico('message', 18), ' Mandar PDF por WhatsApp')),
      h('div', { class: 'row acciones-cot' },
        h('button', { onclick: ev => {
          if (!r.lineas.length) return toast('Agregá al menos un producto');
          if (ev.currentTarget.disabled) return; ev.currentTarget.disabled = true;
          registrarCotizacion(e, C, r);
          toast('Cotización guardada'); location.hash = '#/empresa/' + e.id; } }, 'Guardar cotización'),
        h('button', { class: 'ok', onclick: () => registrarVenta(e, C, r) }, 'Registrar venta'),
        db && typeof ventaConLink === 'function' && !e.no_contactar && h('button', { class: 'ok', onclick: ev => ventaConLink(e, C, r, ev.currentTarget) }, ico('link', 18), ' Venta + link de Mercado Pago')));
  }
  app.append(h('h3', {}, 'Perfumes'), h('div', { class: 'card' }, lineas, h('small', {}, 'Desde ' + PRECIO.mayoristaDesde + ' perfumes va solo el precio por mayor (' + pesos(PRECIO.mayorista) + ' c/u) y se habilita el presupuesto en PDF. Envío por cadete gratis desde ' + ENVIO_GRATIS_DESDE + '; con POS al recibir, ' + pesos(ENVIO_CADETE) + ' siempre.')),
    h('h3', {}, 'Condiciones'), h('div', { class: 'card' },
      h('label', {}, 'Descuento % (vacío = automático; tope 20%)'), descI,
      h('label', {}, 'Entrega'), selF(ENTREGAS, 'entrega'), h('label', {}, 'Forma de pago'), selF(PAGOS, 'pago'), notaI),
    h('h3', {}, 'Resultado'), res);
  pintarLineas(); pintar();
}
function registrarVenta(e, C, r, sinIr) {   // sinIr: la usa "Venta + link de Mercado Pago" (sigue con el cobro)
  if (!r.lineas.length) return toast('Agregá al menos un producto');
  const dir = prompt('Dirección de entrega (o "retiro"):', e.direccion || ''); if (dir === null) return;
  const ciudad = prompt('Ciudad:', e.localidad || e.departamento || ''); if (ciudad === null) return;
  const totalTxt = prompt('Total cobrado (pesos):', Math.round(r.total)); if (totalTxt === null) return;
  const limpio = String(totalTxt).replace(/[^\d.,]/g, ''), total = totalTxt.trim() ? +(/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(limpio) ? limpio.replace(/\./g, '').replace(',', '.') : limpio.replace(',', '.')) : r.total;   // acepta $3.950, 3950 o 3950,50
  if (!isFinite(total) || total <= 0) return toast('Total inválido');
  const costo = costoDe(C.items) + costoEntrega(C.entrega) + COSTO_BRUNO;   // perfumes ($210,06 c/u) + la entrega (cadete $183, agencia $70, retiro $25) + Bruno $50 (venta por chat)
  const venta = { id: 'v' + Date.now(), empresa_id: e.id, fecha: hoy(), cliente: e.nombre, telefono: e.telefono || '', direccion: dir, ciudad,
    items: JSON.parse(JSON.stringify(C.items.filter(i => PROD[i.c] && i.q > 0))), total, pago: C.pago, entrega: C.entrega,
    costo, ganancia: total - costo, comprobante: '', estado: 'Falta pago' };
  // 21/12 (5 ventas dobles en la base): si el CRM ya cargó sola esta venta (pagado automático, comprobante "auto:…", 5 días), se corrige
  // esa con el detalle real y queda pagada (por eso la cargó), en vez de sumar otra
  const auto = (S.ventas || []).find(x => x.empresa_id === e.id && x.estado !== 'Cancelado' && /^auto:/.test(String(x.comprobante || '')) && String(x.fecha || '') >= sumar(hoy(), -5));
  if (auto) {
    Object.assign(auto, { cliente: venta.cliente, telefono: venta.telefono || auto.telefono, direccion: dir, ciudad, items: venta.items, total, pago: C.pago || auto.pago, entrega: C.entrega, costo: null, ganancia: null });
    guardar(); nota(e.id, 'nota', 'interno', 'Venta corregida a mano: ' + resumenItems(C.items) + ' — ' + pesos(total) + ' (la había cargado sola el CRM, ya pagada)');
    toast('Corregí la venta que ya estaba cargada (pagada): ' + pesos(total));
    if (sinIr) return auto; location.hash = '#/ventas'; return;
  }
  S.ventas.push(venta); guardar();
  nota(e.id, 'nota', 'interno', 'Venta: ' + resumenItems(C.items) + ' — ' + pesos(total));
  // clientes: queda en "Falta pago" hasta que la venta se cobre (ahí pasa sola a Ganado). Revendedores: Ganado directo.
  const ahoraE = POR_ID.get(e.id) || e;
  if (esRevendedor(ahoraE)) { if (ahoraE.etapa !== 'Ganado') moverEtapa(ahoraE, 'Ganado'); }
  else if (ahoraE.etapa !== 'Falta pago') moverEtapa(ahoraE, 'Falta pago');
  if (sinIr) return venta;
  location.hash = '#/ventas';
}
// venta cobrada (pasó de "Falta pago" a para enviar, enviada o entregada): el cliente pasa a Ganado, si no debe otra
function etapaSegunVenta(v) {
  const emp = v && POR_ID.get(v.empresa_id);
  if (emp && COBRADA.includes(v.estado) && emp.etapa === 'Falta pago' && !S.ventas.some(x => x.empresa_id === emp.id && x.estado === 'Falta pago')) moverEtapa(emp, 'Ganado');
}
// al abrir la app: si un pago entró con la app cerrada (Mercado Pago, o la marcaste en otro dispositivo), el cliente
// que quedó en "Falta pago" sin ninguna venta impaga y con alguna cobrada pasa a Ganado
function conciliarFaltaPago() {
  for (const e of EMP) if (e.etapa === 'Falta pago') {
    const vs = S.ventas.filter(v => v.empresa_id === e.id);
    if (vs.some(v => COBRADA.includes(v.estado)) && !vs.some(v => v.estado === 'Falta pago')) moverEtapa(e, 'Ganado');
  }
}
const VENTAS_F = { estado: '', q: '' }, SLUG_VENTA = { todas: '', falta: 'Falta pago', enviar: 'Para enviar', enviado: 'Enviado', entregado: 'Entregado', cancelado: 'Cancelado' };
function vVentas(app, arg) {
  if (db && typeof refrescarVentas === 'function') refrescarVentas();   // trae pagos de MP y comisiones aplicados por la base
  app.append(volver('#/hoy', 'Hoy'), h('div', { class: 'row' }, h('h2', { class: 'sp' }, 'Ventas'), h('a', { class: 'btn sec', href: '#/mercadolibre' }, ico('cart', 18), ' Estado Mercado Libre')));
  const mes = hoy().slice(0, 7), act = S.ventas.filter(v => v.estado !== 'Cancelado');
  const delMes = act.filter(v => v.fecha.startsWith(mes)), gan = delMes.filter(v => v.ganancia != null);
  // las cerradas en los chats que nadie cargó también son ventas: se suman (con su monto del chat) hasta que se cargan
  const vcMes = typeof ventasChat === 'function' ? ventasChat().pendientes.filter(v => v.fecha.startsWith(mes)) : [];
  app.append(h('div', { class: 'kpis' }, kpi(pesos(delMes.reduce((a, v) => a + v.total, 0) + vcMes.reduce((a, v) => a + (v.monto || 0), 0)), 'vendido este mes'),
    kpi(delMes.length + vcMes.length, vcMes.length ? 'ventas este mes (' + vcMes.length + ' de los chats, sin cargar)' : 'ventas este mes'),
    kpi(gan.length ? pesos(gan.reduce((a, v) => a + v.ganancia, 0)) : '—', 'ganancia del mes (ya descontadas comisiones)'),
    kpi(S.ventas.filter(v => v.estado === 'Falta pago').length, 'falta pago', S.ventas.some(v => v.estado === 'Falta pago') ? 'bad' : '', '#/ventas/falta')));
  if (typeof bloqueVentasChat === 'function') bloqueVentasChat(app);
  bloqueViejasParaEnviar(app);
  // los números van DESPUÉS de la lista (8/12): en el celular la lista de ventas quedaba al fondo de todo
  const analisis = h('div', { id: 'ventas-numeros' });
  analisis.append(h('h2', {}, 'Números del negocio'), graficoVentas(act));
  if (typeof seccionGananciaProducto === 'function') seccionGananciaProducto(analisis);
  // gastos (17/12): ahora tienen su propia sección en el menú; acá queda el acceso
  if (typeof seccionGastos === 'function') { analisis.append(h('div', { class: 'row' }, h('a', { class: 'btn sec', href: '#/gastos' }, ico('receipt', 18), ' Gastos y resultado neto'))); seccionCanalesVenta(analisis); seccionPronostico(analisis); }
  analisis.append(h('div', { class: 'row' }, h('button', { class: 'sec', onclick: exportarVentas }, 'Excel (CSV) — formato planilla del bot')));
  app.append(h('div', { class: 'row' }, h('a', { class: 'btn sec', href: '#/ventas', onclick: ev => { ev.preventDefault(); analisis.scrollIntoView({ behavior: 'smooth' }); } }, ico('chart', 18), ' Ver números del negocio')));
  if (!S.ventas.length) app.append(vcMes.length ? vacio('Todavía no hay ventas cargadas. Cargá las de los chats de arriba con un toque, o desde la conversación → Venta.', 'cash')
    : vacio('Todavía no hay ventas. Se cargan desde la conversación → Venta, o desde la ficha del cliente → Cotizar.', 'cash', irA('#/contactos', 'Buscar un cliente para cotizar', false)));
  const tarjetaVenta = v => h('div', { class: 'card' },
    h('div', { class: 'row' }, h('div', { class: 'sp' }, h('b', {}, v.cliente), h('small', {}, [fmtF(v.fecha), v.ciudad, v.pago, vinoDe(v) && 'vino de ' + vinoDe(v)].filter(Boolean).join(' · '))), h('b', {}, pesos(v.total))),
    h('small', {}, resumenItems(v.items) + (typeof detalleGanancia === 'function' ? detalleGanancia(v) : v.ganancia != null ? ' · ganancia ' + pesos(v.ganancia) : '')),
    typeof cobroVenta === 'function' ? cobroVenta(v) : null,
    typeof envioPOS === 'function' ? envioPOS(v) : null,
    h('div', { class: 'row' }, h('select', { 'aria-label': 'Estado de la venta', onchange: ev => { const antes = v.estado; if (ev.target.value === 'Cancelado' && !confirm('¿Cancelar la venta de ' + v.cliente + ' por ' + pesos(v.total) + '? Vuelve el stock y deja de contar en los números.')) { ev.target.value = antes; return; } v.estado = ev.target.value; if (v.estado === 'Entregado' && !v.entregado_en) v.entregado_en = hoy(); guardar(); toast('Estado: ' + v.estado); etapaSegunVenta(v); if (typeof avisarEstadoVenta === 'function') avisarEstadoVenta(v, antes); ruta(); } }, ESTADOS_VENTA.map(x => h('option', { value: x, selected: x === v.estado }, x))),
      /^archivo:/.test(v.comprobante || '') ? null : h('input', { placeholder: 'O escribí el nº de comprobante', 'aria-label': 'Número de comprobante', value: v.comprobante || '', onchange: ev => { v.comprobante = ev.target.value; guardar(); } })),
    h('a', { href: '#/empresa/' + v.empresa_id }, 'Ver ficha'));
  // lista con filtro por estado y buscador (de a 30)
  if (S.ventas.length) {
    VENTAS_F.estado = arg && SLUG_VENTA[arg] !== undefined ? SLUG_VENTA[arg] : '';   // el filtro vive en la dirección (#/ventas/falta): al volver a Ventas arranca en Todas
    const lista = h('div'), cuenta = h('small', { class: 'vacio' });
    let cuantas = 30;
    const pintar = () => {
      const q = normNombre(VENTAS_F.q || '');
      const l = S.ventas.filter(v => (!VENTAS_F.estado || v.estado === VENTAS_F.estado) && (!q || normNombre([v.cliente, v.ciudad, v.telefono, resumenItems(v.items)].join(' ')).includes(q)))
        .sort((a, b) => String(b.fecha || '').localeCompare(String(a.fecha || '')) || (+b.id || 0) - (+a.id || 0));
      lista.replaceChildren(...l.slice(0, cuantas).map(tarjetaVenta),
        l.length > cuantas ? h('button', { class: 'sec', type: 'button', onclick: () => { cuantas += 30; pintar(); } }, 'Ver más (' + (l.length - cuantas) + ')') : '');
      if (!l.length) lista.append(vacio('No hay ventas con ese filtro.', 'search'));
      cuenta.textContent = l.length + (l.length === 1 ? ' venta' : ' ventas') + (VENTAS_F.estado || q ? ' con este filtro' : '') + ' · ' + pesos(l.filter(v => v.estado !== 'Cancelado').reduce((a, v) => a + (+v.total || 0), 0));
    };
    const chips = h('div', { class: 'chips-filtro', role: 'group', 'aria-label': 'Filtrar por estado' }, ['', ...ESTADOS_VENTA].map(est => {
      const n = est ? S.ventas.filter(v => v.estado === est).length : S.ventas.length;
      return h('button', { type: 'button', class: 'chip' + (VENTAS_F.estado === est ? ' activo' : ''), 'aria-pressed': String(VENTAS_F.estado === est), onclick: ev => {
        VENTAS_F.estado = est; const slug = Object.keys(SLUG_VENTA).find(k => SLUG_VENTA[k] === est); history.replaceState(null, '', '#/ventas' + (est ? '/' + slug : '')); rutaPrevia = location.hash;
        chips.querySelectorAll('.chip').forEach(c => { c.classList.toggle('activo', c === ev.currentTarget); c.setAttribute('aria-pressed', String(c === ev.currentTarget)); }); cuantas = 30; pintar(); } }, (est || 'Todas') + ' ' + n);
    }));
    const buscar = h('input', { type: 'search', placeholder: 'Buscar cliente, ciudad, teléfono o producto', 'aria-label': 'Buscar ventas', value: VENTAS_F.q, oninput: ev => { VENTAS_F.q = ev.target.value; cuantas = 30; clearTimeout(pintar.t); pintar.t = setTimeout(pintar, 150); } });
    app.append(h('h3', {}, 'Ventas'), chips, buscar, cuenta, lista); pintar();
  }
  if (typeof seccionPagosMP === 'function') seccionPagosMP(app);
  app.append(analisis);
}
/* Mejora 8: lo vendido mes a mes (últimos 12) y el ticket promedio. Sin canceladas. */
function graficoVentas(act) {
  const p2 = n => String(n).padStart(2, '0'), [a0, m0] = hoy().slice(0, 7).split('-').map(Number);
  const meses = Array.from({ length: 12 }, (_, i) => { const d = new Date(a0, m0 - 12 + i, 1); return d.getFullYear() + '-' + p2(d.getMonth() + 1); });
  const NOM = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  const datos = meses.map(ym => { const l = act.filter(v => (v.fecha || '').startsWith(ym)), t = l.reduce((a, v) => a + (+v.total || 0), 0); return { ym, n: l.length, t }; });
  const max = Math.max(1, ...datos.map(d => d.t)), ult = datos[11], ant = datos[10];
  const en12 = datos.reduce((a, d) => a + d.n, 0), tot12 = datos.reduce((a, d) => a + d.t, 0);
  const ticket = (t, n) => n ? pesos(t / n) : '—';
  const dif = ant.t ? Math.round((ult.t - ant.t) / ant.t * 100) : null;
  const caja = h('div', { class: 'card graf-ventas' },
    h('div', { class: 'kpis' },
      kpi(ticket(ult.t, ult.n), 'ticket promedio del mes'),
      kpi(ticket(tot12, en12), 'ticket promedio 12 meses'),
      kpi(pesos(tot12), 'vendido en 12 meses'),
      kpi(dif == null ? '—' : (dif > 0 ? '+' : '') + dif + '%', 'vs. mes anterior', dif == null ? '' : dif >= 0 ? 'ok' : 'bad')),
    h('h3', {}, 'Vendido por mes'));
  if (!en12) { caja.append(h('p', { class: 'vacio' }, 'El gráfico aparece con la primera venta registrada.')); return caja; }
  caja.append(h('div', { class: 'barras', role: 'img', 'aria-label': 'Ventas de los últimos 12 meses: ' + datos.filter(d => d.n).map(d => NOM[+d.ym.slice(5) - 1] + ' ' + pesos(d.t)).join(', ') },
    ...datos.map((d, i) => h('div', { class: 'barra' + (i === 11 ? ' actual' : ''), title: NOM[+d.ym.slice(5) - 1] + ' ' + d.ym.slice(0, 4) + ': ' + pesos(d.t) + ' · ' + d.n + (d.n === 1 ? ' venta' : ' ventas') + (d.n ? ' · ticket ' + pesos(d.t / d.n) : '') },
      h('small', { class: 'monto' }, d.t ? (d.t >= 1e6 ? (d.t / 1e6).toFixed(1).replace('.', ',') + 'M' : Math.round(d.t / 1000) + 'k') : ''),
      h('div', { class: 'relleno', style: 'height:' + Math.max(d.t ? 4 : 0, Math.round(d.t / max * 100)) + '%' }),
      h('small', { class: 'mes' }, NOM[+d.ym.slice(5) - 1])))));
  caja.append(h('small', {}, 'Montos en pesos, sin ventas canceladas. Tocá o pasá el mouse por una barra para ver el detalle.'));
  return caja;
}
function exportarVentas() {
  const cols = ['Fecha', 'Cliente', 'Teléfono', 'Dirección', 'Ciudad', 'Productos', 'Cantidad', 'Total cobrado', 'Forma de pago', 'Forma de entrega', 'Costo', 'Ganancia', 'Comprobante', 'Estado'];
  const esc = x => { let t = String(x ?? ''); if (typeof x === 'string' && /^(=|@|\t|\r|[+-](?![\d\s]))/.test(t)) t = "'" + t; return '"' + t.replace(/"/g, '""') + '"'; };   // el apóstrofe evita que Excel ejecute fórmulas
  const filas = S.ventas.map(v => [fmtF(v.fecha), v.cliente, v.telefono, v.direccion, v.ciudad, resumenItems(v.items), v.items.reduce((a, i) => a + i.q, 0), Math.round(v.total), v.pago, v.entrega,
    v.costo == null ? '' : Math.round(v.costo), v.ganancia == null ? '' : Math.round(v.ganancia), v.comprobante, v.estado].map(esc).join(','));
  h('a', { href: URL.createObjectURL(new Blob(['﻿' + [cols.join(',')].concat(filas).join('\n')], { type: 'text/csv' })), download: 'ventas-mxc.csv' }).click();
}

/* ---- tareas / calendario ---- */
function vTareas(app, arg) {
  const pend = S.tareas.filter(t => !t.hecha).sort((a, b) => (a.vence || '9').localeCompare(b.vence || '9') || (a.hora || '').localeCompare(b.hora || ''));
  app.append(h('div', { class: 'row' }, h('h2', { class: 'sp' }, 'Agenda'),
    h('a', { class: 'btn ' + (arg ? 'sec' : ''), href: '#/tareas' }, 'Lista'), h('a', { class: 'btn ' + (arg ? '' : 'sec'), href: '#/tareas/' + hoy().slice(0, 7) }, 'Mes')));
  if (arg) return vMes(app, arg, pend);
  if (!pend.length) app.append(vacio('Sin tareas pendientes. Las que agendes desde una ficha aparecen acá.', 'calendar', irA('#/claudio', 'Ver qué propone Claudio')));
  let ult = null;
  pend.forEach(t => { const g = !t.vence ? 'Sin fecha' : t.vence < hoy() ? 'Vencidas' : t.vence === hoy() ? 'Hoy' : fmtF(t.vence);
    if (g !== ult) { app.append(h('h3', {}, g)); ult = g; } app.append(tareaFila(t)); });
  const hechas = S.tareas.filter(t => t.hecha).length;
  if (hechas) app.append(h('p', { class: 'vacio' }, hechas + ' tareas hechas'));
}
function vMes(app, arg, pend) {
  const [ym, diaSel] = arg.split('-').length === 3 ? [arg.slice(0, 7), arg] : [arg, null];
  const [a, m] = ym.split('-').map(Number), p = n => String(n).padStart(2, '0');
  const mov = d => { const x = new Date(a, m - 1 + d, 1); return x.getFullYear() + '-' + p(x.getMonth() + 1); };
  const nombre = new Date(a, m - 1, 1).toLocaleDateString('es-UY', { month: 'long', year: 'numeric' });
  const porDia = {}; pend.forEach(t => { if (t.vence && t.vence.startsWith(ym)) (porDia[t.vence] = porDia[t.vence] || []).push(t); });
  S.ventas.forEach(v => { if (v.fecha.startsWith(ym)) (porDia['v' + v.fecha] = porDia['v' + v.fecha] || []).push(v); });
  app.append(h('div', { class: 'row' }, h('a', { class: 'btn sec', href: '#/tareas/' + mov(-1), 'aria-label': 'Mes anterior' }, '‹'), h('b', { class: 'sp', style: 'text-align:center' }, nombre), h('a', { class: 'btn sec', href: '#/tareas/' + mov(1), 'aria-label': 'Mes siguiente' }, '›')));
  const grid = h('div', { class: 'mes' }, ['L', 'M', 'X', 'J', 'V', 'S', 'D'].map(d => h('small', {}, d)));
  const off = (new Date(a, m - 1, 1).getDay() + 6) % 7, nd = new Date(a, m, 0).getDate();
  for (let i = 0; i < off; i++) grid.append(h('span'));
  for (let d = 1; d <= nd; d++) {
    const f = `${ym}-${p(d)}`, n = (porDia[f] || []).length, v = (porDia['v' + f] || []).length;
    grid.append(h('a', { href: '#/tareas/' + f, class: 'dia' + (f === hoy() ? ' hoy' : '') + (f === diaSel ? ' sel' : '') + (n && f < hoy() ? ' venc' : '') },
      h('b', {}, d), n ? h('small', {}, n + ' tar.') : null, v ? h('small', { class: 'vta' }, v + ' vta.') : null));
  }
  app.append(grid);
  if (diaSel) {
    app.append(h('h3', {}, fmtF(diaSel)));
    const l = porDia[diaSel] || [], vs = porDia['v' + diaSel] || [];
    if (!l.length && !vs.length) app.append(h('p', { class: 'vacio' }, 'Nada ese día'));
    l.forEach(t => app.append(tareaFila(t)));
    vs.forEach(v => app.append(h('div', { class: 'card' }, h('b', {}, 'Venta: ' + v.cliente), h('small', {}, resumenItems(v.items) + ' — ' + pesos(v.total) + ' · ' + v.estado))));
  }
}

/* ---- más ---- */
/* Más → Mi cuenta (8/12): cada uno pone o cambia SU contraseña desde su propia sesión (nadie la escribe por otro).
   Si Supabase pide confirmar que sos vos (sesión vieja), manda un código al mail y se completa acá mismo. */
function seccionCuenta(app) {
  if (!db) return;
  const quien = h('small', {}, 'Cargando tu cuenta…'), aviso = h('div', { role: 'status', 'aria-live': 'polite' });
  const usuario = h('input', { type: 'email', name: 'username', autocomplete: 'username', hidden: true, readonly: true });   // para que el celular guarde la clave junto a tu mail
  const c1 = h('input', { type: 'password', name: 'new-password', autocomplete: 'new-password', placeholder: 'Nueva contraseña (mínimo 8)', 'aria-label': 'Nueva contraseña', minlength: 6 });
  const c2 = h('input', { type: 'password', name: 'confirm-password', autocomplete: 'new-password', placeholder: 'Repetila', 'aria-label': 'Repetir la contraseña', minlength: 6 });
  const ver = h('button', { type: 'button', class: 'sec mini', onclick: () => { const t = c1.type === 'password' ? 'text' : 'password'; c1.type = c2.type = t; ver.textContent = t === 'text' ? 'Ocultar' : 'Mostrar'; } }, 'Mostrar');
  const guardarB = h('button', { type: 'submit' }, ico('check', 18), ' Guardar mi contraseña');
  const codigo = h('input', { inputmode: 'numeric', autocomplete: 'one-time-code', placeholder: 'Código que te llegó al mail', 'aria-label': 'Código del mail', hidden: true });
  const mostrar = (t, tono = 'info') => aviso.replaceChildren(t ? h('div', { class: 'banner ' + tono }, h('div', {}, t)) : '');
  const traducir = m => /reauth|nonce/i.test(m) ? null
    : /same|different from the old|igual/i.test(m) ? 'Esa ya es tu contraseña actual: elegí otra.'
    : /at least|characters|weak|short|pwned|leaked/i.test(m) ? 'Supabase no la aceptó por corta o muy fácil. Usá al menos 8 caracteres, con letras y números.'
    : /network|fetch/i.test(m) ? 'Sin conexión. Probá de nuevo en un rato.' : 'No se pudo guardar: ' + m;
  db.auth.getSession().then(({ data }) => { const mail = data && data.session && data.session.user.email; quien.textContent = mail ? 'Entraste como ' + mail : 'Sin sesión'; usuario.value = mail || ''; });
  const form = h('form', { class: 'cuenta-form', novalidate: true, onsubmit: async ev => {
    ev.preventDefault(); mostrar('');
    const p = c1.value;
    if (p.length < 6) { c1.focus(); return mostrar('Tiene que tener al menos 6 caracteres (mejor 8 o más).', 'warn'); }
    if (p !== c2.value) { c2.focus(); return mostrar('Las dos no coinciden. Escribila igual en los dos campos.', 'warn'); }
    guardarB.disabled = true;
    try {
      const nonce = codigo.hidden ? undefined : codigo.value.trim();
      const { error } = await db.auth.updateUser(nonce ? { password: p, nonce } : { password: p });
      if (error) {
        const t = traducir(error.message || '');
        if (t === null) {   // Supabase pide confirmar con un código por mail
          const r = await db.auth.reauthenticate();
          if (r.error) return mostrar(traducir(r.error.message || '') || 'No pude mandar el código: ' + r.error.message, 'bad');
          codigo.hidden = false; codigo.focus();
          return mostrar('Por seguridad, Supabase pide confirmar que sos vos: te mandé un código a tu mail. Escribilo abajo y tocá Guardar de nuevo.', 'warn');
        }
        return mostrar(t, 'bad');
      }
      c1.value = c2.value = codigo.value = ''; codigo.hidden = true;
      mostrar('Listo: desde ahora podés entrar con tu mail y esta contraseña. Si el celular te ofrece guardarla, aceptá y no la vas a tener que escribir.', 'ok');
      toast('Contraseña guardada');
    } catch (e) { mostrar(traducir(String(e.message || e)) || String(e), 'bad'); }
    finally { guardarB.disabled = false; }
  } }, usuario, c1, c2, codigo, h('div', { class: 'row' }, guardarB, ver));
  app.append(h('h2', {}, 'Mi cuenta'), h('div', { class: 'card' }, quien,
    h('p', {}, 'Poné o cambiá tu contraseña. La escribís vos y queda solo en tu cuenta (cada usuario pone la suya desde su sesión). Igual podés seguir entrando con el link al mail.'),
    form, aviso));
}
function vMas(app) {
  seccionCuenta(app);
  app.append(h('h2', {}, 'Ventas'), h('div', { class: 'card' }, h('div', { class: 'row' }, h('a', { class: 'btn', href: '#/ventas' }, 'Ver ventas (' + S.ventas.length + ')'), h('a', { class: 'btn sec', href: '#/mercadolibre' }, ico('cart', 18), ' Mercado Libre (' + S.ventas.filter(v => /^o:/.test(String(v.externo_id || '')) || v.pago === 'Mercado Libre').length + ')'))));
  if (typeof seccionStock === 'function') seccionStock(app);
  if (typeof seccionStockLocal === 'function') seccionStockLocal(app);
  if (typeof seccionRapidas === 'function') seccionRapidas(app);
  app.append(h('h2', {}, 'Asistente'), h('div', { class: 'card' }, h('p', {}, h('b', {}, CL().nombre), ' es el asistente fijo del CRM: audita todo lo que entra por WhatsApp, Instagram, Facebook, Mail y Mercado Libre, te avisa por Telegram qué es cada cosa (venta, pregunta, quiere comprar, reclamo o mensaje), qué hacer, y te deja una respuesta sugerida. No manda nada solo.')));
  if (window.Notification) {
    const est = h('small', {}, 'Estado: ' + ({ granted: 'activados', denied: 'bloqueados en el navegador', default: 'sin activar' }[Notification.permission] || ''));
    app.append(h('h2', {}, 'Avisos'), h('div', { class: 'card' }, h('p', {}, 'Un aviso del sistema cuando llega un mensaje nuevo y no tenés la app a la vista. Funciona con la app abierta y también cerrada, en los dispositivos donde los actives.'),
      h('button', { class: 'sec', onclick: async () => { const r = await Notification.requestPermission(); toast(r === 'granted' ? 'Avisos activados' : 'No se activaron los avisos'); if (r === 'granted') await suscribirPush(true); ruta(); } }, 'Activar avisos de mensajes nuevos'), est,
      h('small', {}, 'Con la app cerrada: ' + (S.pushOk === true ? 'activado en este dispositivo ✅' : S.pushOk === false ? 'no se pudo activar' : 'se activa junto con los avisos'))));
  }
  app.append(h('h2', {}, 'Registro de actividad'), h('div', { class: 'card' }, S.auditoria.length ? S.auditoria.slice(-25).reverse().map(a => h('div', {}, h('small', {}, a.cuando + ' · ' + a.accion + ' #' + a.id + ' · ' + a.cambios.join(', ')))) : h('small', {}, 'Todavía no hiciste cambios.')));
  if (db) return app.append(h('h2', {}, 'Datos'), h('div', { class: 'card' }, h('p', {}, 'Conectado a la base (Supabase): lo que cambiás se ve en la PC y en el celular.'), h('button', { class: 'sec', onclick: async () => { if (!confirm('¿Cerrar sesión en este dispositivo? Vas a tener que volver a entrar con tu mail.')) return; await db.auth.signOut(); location.reload(); } }, ico('logout', 18), ' Cerrar sesión')));
  app.append(h('h2', {}, 'Datos'), h('div', { class: 'card' }, h('p', {}, 'Modo local: tus cambios se guardan solo en este navegador. Para usarlo desde el celular y con ayudante hay que conectar la base (Supabase).'),
    h('button', { class: 'bad', onclick: () => { if (confirm('Esto borra TUS cambios locales y vuelve a los datos migrados. ¿Seguro?')) { localStorage.removeItem(KEY); location.reload(); } } }, 'Borrar mis cambios locales')));
}

/* ---------- tiempo real: los mensajes nuevos aparecen solos, sin recargar ---------- */
let refrescando = false, repetir = false, hayNuevoSinPintar = false;
const fechaCorta = v => v && String(v).replace('T', ' ').slice(0, 16);
const escribiendo = () => {
  const a = document.activeElement;
  if (a && a.tagName === 'INPUT' && a.type !== 'checkbox' && (a.value || '').trim() && a.dataset.editado) return true;
  if (a && a.tagName === 'TEXTAREA' && (a.value || '').trim() && a.dataset.editado) return true;
  if ([...document.querySelectorAll('.audio-chat audio')].some(x => !x.paused)) return true;   // está sonando un audio: no se corta
  if (/^#\/cotizar/.test(location.hash)) return true;
  if (document.querySelector('[data-esperando]')) return true;                               // hay un envío en cuenta regresiva                                       // la cotización armada vive solo en pantalla
  return [...document.querySelectorAll('textarea')].some(t => (t.value || '').trim() && t.dataset.editado);   // solo cuenta si lo tocaste (los borradores de la IA no frenan el refresco)       // borrador escrito aunque el foco esté en un botón o selector
};
async function refrescarMensajes() {
  if (!db) return;
  if (refrescando) { repetir = true; return; }
  refrescando = true;
  try {
    const [msgs, sinAsignar] = await Promise.all([traerMensajes(), traerTodo('mensajes_sin_asignar', '*', 'id').then(l => l.filter(x => !x.descartado)).catch(() => null)]);
    const conocidos = new Set(S.mensajes.map(m => String(m.id)));
    const nuevos = msgs.filter(m => !conocidos.has(String(m.id)));
    if (nuevos.some(m => m.empresa_id && !POR_ID.has(m.empresa_id))) {      // llegó alguien que todavía no estaba en la lista
      const emp = await traerTodo('empresas', EMP_COLS);
      seed.empresas = emp.map(e => sinNulos({ ...e, primer_contacto: fechaCorta(e.primer_contacto), ultimo_contacto: fechaCorta(e.ultimo_contacto) })); armar();
    }
    const deBase = msgs.map(m => ({ ...m, fecha: fechaCorta(m.fecha) }));
    deBase.forEach(m => VISTO.mensajes.set(String(m.id), JSON.stringify(aFila('mensajes', m))));
    const locales = S.mensajes.filter(m => typeof m.id !== 'number' && !deBase.some(d => d.empresa_id === m.empresa_id && d.direccion === m.direccion && (d.resumen || '') === (m.resumen || '')));
    const cambioSin = sinAsignar && JSON.stringify(sinAsignar) !== JSON.stringify(S.sinAsignar);
    if (!nuevos.length && !cambioSin) return;
    S.mensajes = deBase.concat(locales); if (sinAsignar) S.sinAsignar = sinAsignar;
    const entrantes = nuevos.filter(m => m.direccion === 'in');
    if (entrantes.length) {
      const e = POR_ID.get(entrantes[entrantes.length - 1].empresa_id), quien = e ? e.nombre : 'un cliente';
      toast('Mensaje nuevo' + (e ? ' de ' + e.nombre : ''));
      // aviso del sistema solo si no estás mirando la app (hay que activarlo antes en Más → Avisos)
      try { if (document.hidden && window.Notification && Notification.permission === 'granted') new Notification('MXC CRM', { body: 'Mensaje nuevo de ' + quien, icon: 'icon-192.png', tag: 'mensaje-nuevo' }); } catch (_) {}
    }
    if (escribiendo()) { hayNuevoSinPintar = true; avisoNuevos(entrantes); return; }   // no te piso lo que estás escribiendo: aviso fijo con Actualizar
    if (/^#\/(prospeccion|meta|instagram|contactos|sombra)/.test(location.hash)) { marcarMenu((location.hash.split('/')[1] || 'hoy')); return; }   // vistas que no muestran mensajes: no se recargan (perdían la vista previa, la página o pedían métricas de nuevo)
    const y = window.scrollY; ruta(); window.scrollTo(0, y);
  } catch (err) { console.error('tiempo real', err); }
  finally { refrescando = false; if (repetir) { repetir = false; refrescarMensajes(); } }
}
/* aviso fijo "Mensajes nuevos · Actualizar": aparece cuando llega algo mientras escribís; actualizar conserva lo que tenías escrito */
let cuentaNuevos = 0, quienesNuevos = [];
function avisoNuevos(entrantes) {
  let el = document.getElementById('aviso-nuevos');
  if (!entrantes) { cuentaNuevos = 0; quienesNuevos = []; if (el) el.remove(); return; }
  cuentaNuevos += entrantes.length || 0;
  entrantes.forEach(m => { const e = POR_ID.get(m.empresa_id), n = e ? e.nombre : 'un cliente'; if (!quienesNuevos.includes(n)) quienesNuevos.push(n); });
  if (!cuentaNuevos) { if (!el) cuentaNuevos = 0; else return; }
  const texto = (cuentaNuevos === 1 ? '1 mensaje nuevo' : cuentaNuevos ? cuentaNuevos + ' mensajes nuevos' : 'Hay cambios') + (quienesNuevos.length ? ' de ' + quienesNuevos.slice(0, 2).join(', ') + (quienesNuevos.length > 2 ? ' y ' + (quienesNuevos.length - 2) + ' más' : '') : '');
  const nuevo = h('div', { id: 'aviso-nuevos', role: 'status', 'aria-live': 'polite' }, ico('inbox', 18), h('span', { class: 'sp' }, texto),
    h('button', { type: 'button', onclick: actualizarConBorradores }, 'Actualizar'),
    h('button', { type: 'button', class: 'sec cerrar', 'aria-label': 'Cerrar aviso', onclick: () => avisoNuevos(null) }, '×'));
  if (el) el.replaceWith(nuevo); else document.body.append(nuevo);
}
function actualizarConBorradores() {
  const guardados = {};
  document.querySelectorAll('textarea[data-clave]').forEach(t => { if (t.dataset.editado && t.value.trim()) guardados[t.dataset.clave] = t.value; });
  const foco = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.clave : null;
  hayNuevoSinPintar = false; avisoNuevos(null);
  const y = window.scrollY; ruta(); window.scrollTo(0, y);
  document.querySelectorAll('textarea[data-clave]').forEach(t => { if (guardados[t.dataset.clave] != null) { t.value = guardados[t.dataset.clave]; t.dataset.editado = '1'; t._ajustar && t._ajustar(); if (t.dataset.clave === foco) t.focus(); } });
}
function activarTiempoReal() {
  let t = null;
  const pedir = () => { clearTimeout(t); t = setTimeout(refrescarMensajes, 400); };
  db.channel('mensajes-en-vivo')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'mensajes' }, pedir)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'mensajes_sin_asignar' }, pedir)
    .subscribe();
  // Red de seguridad: si se corta la conexión en vivo (celular dormido, wifi), al volver o cada 30 s se pone al día.
  document.addEventListener('visibilitychange', () => { if (!document.hidden) pedir(); });
  window.addEventListener('online', pedir); window.addEventListener('focus', pedir);
  setInterval(async () => {                         // chequeo barato: solo mira el último id; si cambió, recién ahí trae todo
    if (document.hidden || refrescando) return;
    const { data } = await db.from('mensajes').select('id').order('id', { ascending: false }).limit(1);
    const ult = Math.max(0, ...S.mensajes.map(m => typeof m.id === 'number' ? m.id : 0));
    if (data && data[0] && data[0].id > ult) refrescarMensajes();
  }, 30000);
  window.addEventListener('hashchange', () => { hayNuevoSinPintar = false; avisoNuevos(null); });
  document.addEventListener('input', ev => { if (ev.target && /^(TEXTAREA|INPUT)$/.test(ev.target.tagName)) ev.target.dataset.editado = '1'; }, true);
  document.addEventListener('focusout', () => setTimeout(() => {                 // al salir del texto, pinto lo que llegó mientras escribías
    if (hayNuevoSinPintar && !escribiendo()) actualizarConBorradores();
  }, 300), true);
}

/* ---------- avisos push (app cerrada) ---------- */
const b64aBytes = t => { const p = '='.repeat((4 - t.length % 4) % 4), r = atob((t + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(r, c => c.charCodeAt(0)); };
async function suscribirPush(avisar) {
  try {
    if (!db || !CFG.vapid || !('serviceWorker' in navigator) || !('PushManager' in window)) { S.pushOk = false; if (avisar) toast('Este navegador no soporta avisos con la app cerrada (en iPhone hay que instalar la app en el inicio)'); return false; }
    const reg = await Promise.race([navigator.serviceWorker.ready, new Promise((_, no) => setTimeout(() => no(new Error('el service worker no respondió; recargá la app y probá de nuevo')), 8000))]);
    let sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64aBytes(CFG.vapid) });
    const j = sub.toJSON();
    const { error } = await db.from('push_suscripciones').upsert({ endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth, dispositivo: (navigator.userAgent || '').slice(0, 120) }, { onConflict: 'endpoint' });
    if (error) throw error;
    S.pushOk = true; if (avisar) toast('Avisos con la app cerrada activados'); return true;
  } catch (e) { console.error('push', e); S.pushOk = false; if (avisar) toast('No se pudo activar: ' + (e.message || e)); return false; }
}

/* ---------- arranque ---------- */
async function tokenSesion() {            // token de la sesión actual; si venció, avisa claro en vez de romper
  const { data } = await db.auth.getSession();
  if (!data || !data.session) throw new Error('Tu sesión venció. Recargá la página e iniciá sesión de nuevo.');
  return data.session.access_token;
}
(async function () {
  // esperar a que se ejecuten TODOS los scripts (ui.js, secciones.js, …): si la sesión ya estaba en memoria, el arranque se adelantaba y fallaba con "esqueleto is not defined"
  if (document.readyState === 'loading') await new Promise(r => document.addEventListener('DOMContentLoaded', r, { once: true }));
  if (CFG.url && CFG.key && !window.supabase) {   // la librería no cargó (sin internet o bloqueada): no caer en modo local con datos viejos
    $('#app').replaceChildren(h('div', { class: 'banner bad', role: 'alert' }, h('div', {}, 'No pude cargar la librería de conexión. Revisá tu internet y recargá la página.'), h('button', { onclick: () => location.reload() }, 'Recargar')));
    return;
  }
  if (CFG.url && CFG.key && window.supabase) {
    db = window.supabase.createClient(CFG.url, CFG.key);
    const { data: { session } } = await db.auth.getSession();
    if (!session) return pantallaLogin();
    try { await cargarDesdeBase(); }
    catch (e) { return pantallaLogin('No pude leer la base (' + e.message + '). ¿Tu mail está en la tabla "permitidos"?'); }
    if (!seed.empresas.length) {   // base nueva sin contactos todavía: está bien, salvo que el mail no esté autorizado
      const { data: miembro, error } = await db.rpc('es_miembro');
      if (error || !miembro) return pantallaLogin('Entraste como ' + session.user.email + ', pero ese mail no está autorizado en el CRM de MXC.');
    }
    armar();
    $('#sub').textContent = EMP.length.toLocaleString('es-UY') + ' contactos · ' + session.user.email;
  } else {
    try { seed = await (await fetch('data/seed.json')).json(); }
    catch (e) { $('#app').textContent = 'No pude cargar data/seed.json. Corré build_seed.py (ver LEEME).'; return; }
    cargarLocal(); armar();
    $('#sub').textContent = EMP.length.toLocaleString('es-UY') + ' contactos · modo local';
  }
  try { conciliarFaltaPago(); } catch (e) { console.error('conciliar', e); }
  window.addEventListener('hashchange', ruta); ruta();
  if (db) { activarTiempoReal(); if (window.Notification && Notification.permission === 'granted') suscribirPush(false); }
})();


/* Ventas viejas en "Para enviar" (21/12, Joaquín: "Sí, sumalo"). Había 29 con 3 días o más: ya entregadas sin marcar, que inflan
   "pagadas para enviar". Las lista (todas tildadas) y las marca Entregado de una. La fecha de entrega se estima: el día del envío con POS
   si lo tiene, si no el día siguiente a la venta (2 días si va por DAC o agencia), nunca después de hoy. Entregado no le escribe al
   cliente; a los 3 días sale el aviso de reseña de la posventa, como con cualquier entrega. */
const VIEJA_DIAS = 3;
const viejasParaEnviar = () => (S.ventas || []).filter(v => v.estado === 'Para enviar' && String(v.fecha || '') <= sumar(hoy(), -VIEJA_DIAS)
  && !(v.envio_fecha && String(v.envio_fecha) >= sumar(hoy(), -1))).sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)));
const entregaEstimada = v => { const e = v.envio_fecha || sumar(String(v.fecha).slice(0, 10), /dac|agencia|interior/i.test(v.entrega || '') ? 2 : 1); return e > hoy() ? hoy() : e; };
function bloqueViejasParaEnviar(app) {
  const l = viejasParaEnviar(); if (!l.length) return;
  const marcadas = new Set(l.map(v => v.id));
  const boton = h('button', { type: 'button', class: 'ok' });
  const contar = () => { boton.textContent = '✓ Marcar ' + marcadas.size + (marcadas.size === 1 ? ' como entregada' : ' como entregadas'); boton.disabled = !marcadas.size; };
  const filas = l.map(v => h('label', { class: 'vieja-fila' }, h('input', { type: 'checkbox', checked: true, onchange: ev => { ev.target.checked ? marcadas.add(v.id) : marcadas.delete(v.id); contar(); } }),
    h('span', { class: 'sp' }, h('b', {}, v.cliente), h('small', {}, fmtF(v.fecha) + ' · ' + pesos(v.total) + (v.entrega ? ' · ' + String(v.entrega).split(' (')[0] : ''))),
    h('small', {}, 'hace ' + Math.round((Date.parse(hoy()) - Date.parse(String(v.fecha).slice(0, 10))) / 864e5) + ' días')));
  boton.onclick = () => {
    const sel = l.filter(v => marcadas.has(v.id)); if (!sel.length) return;
    if (!confirm('¿Marcar ' + sel.length + (sel.length === 1 ? ' venta' : ' ventas') + ' como entregada' + (sel.length === 1 ? '' : 's') + '? No se le escribe a ningún cliente.')) return;
    for (const v of sel) { v.estado = 'Entregado'; v.entregado_en = entregaEstimada(v); etapaSegunVenta(v); }
    guardar(); toast(sel.length + (sel.length === 1 ? ' venta marcada como entregada' : ' ventas marcadas como entregadas')); ruta();
  };
  contar();
  app.append(h('details', { class: 'card viejas-enviar', open: true },
    h('summary', {}, h('b', {}, '📦 ' + l.length + (l.length === 1 ? ' venta lleva' : ' ventas llevan') + ' ' + VIEJA_DIAS + ' días o más en "Para enviar"'),
      h('small', {}, ' Si ya llegaron, marcalas entregadas. Destildá las que todavía no salieron.')),
    ...filas, h('div', { class: 'row' }, boton)));
}
