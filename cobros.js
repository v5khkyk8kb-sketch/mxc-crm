/* Cobros (7/12): Mercado Pago dentro de Ventas.
   - "Cobrar con Mercado Pago": crea el link de pago de ESA venta (función mercadopago) y lo manda por WhatsApp o lo copia.
     Cuando el cliente paga, la venta pasa sola a "Para enviar" con la comisión descontada de la ganancia (y avisa por Telegram).
   - "Pagos de Mercado Pago": lo que entró a la cuenta en los últimos 30 días; los que no vienen de un link se asignan a mano.
   La ganancia: total − costo de los perfumes ($210,06 c/u) − lo que te cuesta la entrega − Bruno $50 si se cerró por chat − comisión de ML o MP. */
let PAGOS_MP = null;
const mpLlamar = async cuerpo => {
  const r = await fetch(CFG.url + '/functions/v1/mercadopago', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + await tokenSesion(), apikey: CFG.key }, body: JSON.stringify(cuerpo) });
  return r.json().catch(() => ({ ok: false, error: 'Mercado Pago no respondió (' + r.status + ')' }));
};
const ultimoRecargo = () => { try { return localStorage.getItem('mp-recargo') || '0'; } catch (_) { return '0'; } };

// manda el link de pago por WhatsApp (si no se puede, copia el mensaje)
async function mandarLinkPago(e, link, boton) {
  const texto = 'Hola! Te paso el link para pagar con Mercado Pago: ' + link + '\nApenas se acredita te aviso y coordinamos la entrega 🙌';
  if (!e || e.no_contactar || !hayWA(e)) { await navigator.clipboard.writeText(texto).catch(() => {}); return toast('Sin WhatsApp para este cliente: te copié el mensaje con el link'); }
  if (boton) boton.disabled = true;
  try {
    const j = await llamarWA({ empresa_id: e.id, texto });
    if (!j.ok) { await navigator.clipboard.writeText(texto).catch(() => {}); throw new Error((j.codigo === 'fuera_de_ventana' ? 'Pasaron más de 24 h desde su último mensaje: WhatsApp no deja mandar texto libre. ' : (j.error || 'WhatsApp no aceptó el mensaje') + '. ') + 'Te copié el mensaje con el link.'); }
    const f = j.fila || {};
    if (!f.id || !S.mensajes.some(m => String(m.id) === String(f.id))) agregarEnviado({ id: f.id || 'n' + Date.now(), empresa_id: e.id, canal: 'whatsapp', direccion: 'out', fecha: f.fecha || ahora(), resumen: f.resumen || texto.slice(0, 300), externo_id: f.externo_id || null }, j.aviso);
    toast('Link de pago enviado por WhatsApp');
  } catch (err) { alert(err.message); } finally { if (boton) boton.disabled = false; }
}
// Cotizar → "Venta + link de Mercado Pago": registra la venta, crea el link y ofrece mandarlo, todo junto
async function ventaConLink(e, C, r, boton) {
  if (boton.disabled) return;
  const v = registrarVenta(e, C, r, true); if (!v) return;   // canceló alguno de los datos
  boton.disabled = true; boton.textContent = 'Creando link…';
  try {
    await sincronizando;   // la venta tiene que existir en la base (número de venta) antes de pedir el link
    if (typeof v.id !== 'number') { await new Promise(x => setTimeout(x, 1500)); await sincronizando; }
    if (typeof v.id !== 'number') throw new Error('La venta quedó guardada, pero todavía no subió a la base. Creá el link desde Ventas en un rato.');
    const rec = prompt('Recargo por Mercado Pago (%), sobre ' + pesos(v.total) + ':', ultimoRecargo()); if (rec === null) { location.hash = '#/ventas'; return; }
    const pct = Math.max(0, Math.min(30, +String(rec).replace(',', '.') || 0)); try { localStorage.setItem('mp-recargo', String(pct)); } catch (_) {}
    const j = await mpLlamar({ accion: 'link', venta_id: v.id, recargo: pct });
    if (!j.ok) throw new Error('La venta quedó registrada, pero no se creó el link: ' + j.error);
    v.mp_link = j.link;
    if (confirm('Link creado por ' + pesos(j.monto) + '.\n\n¿Se lo mando a ' + e.nombre + ' por WhatsApp?')) await mandarLinkPago(e, j.link);
    else { await navigator.clipboard.writeText(j.link).catch(() => {}); toast('Link copiado'); }
  } catch (err) { alert(err.message); }
  finally { boton.disabled = false; location.hash = '#/ventas'; }
}

// línea de ganancia con su desglose
function detalleGanancia(v) {
  if (v.ganancia == null) return v.costo == null ? ' · ganancia: falta el costo de algún producto' : '';
  return ' · ganancia ' + pesos(v.ganancia) + ' (costo ' + pesos(v.costo || 0) + (esVentaChat(v) ? ', incluye Bruno ' + pesos(COSTO_BRUNO) : '') + (v.comision ? ', comisión ' + pesos(v.comision) : '') + ')';
}

// bloque de cobro de una venta (en la tarjeta de Ventas): Mercado Pago + comprobante de transferencia
function cobroVenta(v) { const c = cobroVentaMP(v); const comp = bloqueComprobante(v); if (comp) c.append(comp); return c; }

/* Comprobante de transferencia (7/12): subís la foto o el PDF que te mandó el cliente y la venta queda pagada ("Para enviar").
   Se guarda privado en la base (bucket "comprobantes", conexión 29) y se ve acá mismo, sin abrir otra pestaña. */
const esArchivoComp = v => /^archivo:/.test(v.comprobante || '');
function bloqueComprobante(v) {
  if (!db || typeof v.id !== 'number' || v.mp_pago_id) return null;
  const caja = h('div', { class: 'comp' });
  if (esArchivoComp(v)) {
    const ver = h('button', { class: 'sec', type: 'button', onclick: async () => {
      const prev = caja.querySelector('.comp-vista'); if (prev) { prev.remove(); ver.textContent = 'Ver comprobante'; return; }
      ver.disabled = true;
      const camino = v.comprobante.slice(8), { data, error } = await db.storage.from('comprobantes').createSignedUrl(camino, 300);
      ver.disabled = false;
      if (error) return toast('No pude abrir el comprobante: ' + error.message);
      caja.append(h('div', { class: 'comp-vista' }, /\.pdf$/i.test(camino) ? h('iframe', { title: 'Comprobante de ' + v.cliente, src: data.signedUrl }) : h('img', { alt: 'Comprobante de ' + v.cliente, src: data.signedUrl })));
      ver.textContent = 'Ocultar comprobante';
    } }, 'Ver comprobante');
    caja.append(h('div', { class: 'row' }, h('small', { class: 'pagado sp' }, ico('check', 16), ' Comprobante cargado'), ver));
    return caja;
  }
  if (v.estado !== 'Falta pago') return null;
  const inp = h('input', { type: 'file', accept: 'image/*,application/pdf', hidden: true, onchange: async () => {
    const f = inp.files[0]; if (!f) return;
    if (f.size > 5 * 1024 * 1024) return toast('El archivo pesa más de 5 MB');
    if (!confirm('¿Marcar la venta de ' + v.cliente + ' (' + pesos(v.total) + ') como pagada con este comprobante?')) { inp.value = ''; return; }
    lbl.classList.add('ocupado'); lbl.lastChild.textContent = ' Subiendo…';
    const ext = (f.name.match(/\.(jpe?g|png|webp|heic|pdf)$/i) || ['', f.type === 'application/pdf' ? 'pdf' : 'jpg'])[1].toLowerCase();
    const camino = 'ventas/' + v.id + '/' + Date.now() + '.' + ext;
    const { error } = await db.storage.from('comprobantes').upload(camino, f, { contentType: f.type || undefined, upsert: false });
    if (error) { lbl.classList.remove('ocupado'); lbl.lastChild.textContent = ' Subir comprobante de transferencia'; inp.value = '';
      return alert('No se subió: ' + (/bucket|not found/i.test(error.message) ? 'falta correr db/conexiones/29-gastos.sql' : error.message)); }
    v.comprobante = 'archivo:' + camino; v.estado = 'Para enviar'; guardar();
    if (v.empresa_id != null) nota(v.empresa_id, 'nota', 'interno', 'Pago por transferencia: comprobante cargado (' + pesos(v.total) + ')');
    toast('Venta pagada: pasó a "Para enviar"'); ruta();
  } });
  const lbl = h('label', { class: 'btn sec subir-comp' }, inp, ico('receipt', 18), ' Subir comprobante de transferencia');
  caja.append(lbl);
  return caja;
}
function cobroVentaMP(v) {
  const caja = h('div', { class: 'cobro' });
  if (v.mp_pago_id) { caja.append(h('small', { class: 'pagado' }, ico('check', 16), ' Pagada por Mercado Pago' + (v.pagado_en ? ' el ' + fmtF(String(v.pagado_en).slice(0, 10)) : ''))); return caja; }
  if (v.estado !== 'Falta pago' || typeof v.id !== 'number' || !db) return caja;
  const e = POR_ID.get(v.empresa_id);
  const mandar = (link, boton) => mandarLinkPago(e, link, boton);
  const pintarLink = link => caja.replaceChildren(h('small', {}, 'Link de pago: ', h('code', {}, link.replace(/^https:\/\//, '').slice(0, 48) + '…')),
    h('div', { class: 'row' }, h('button', { class: 'sec', type: 'button', onclick: () => navigator.clipboard.writeText(link).then(() => toast('Link copiado'), () => toast('No pude copiar')) }, 'Copiar link'),
      e && !e.no_contactar && h('button', { type: 'button', onclick: ev => mandar(link, ev.currentTarget) }, ico('message', 18), ' Mandar por WhatsApp')));
  if (v.mp_link) { pintarLink(v.mp_link); return caja; }
  caja.append(h('button', { class: 'sec', type: 'button', onclick: async ev => {
    const b = ev.currentTarget; if (b.disabled) return;
    const rec = prompt('Recargo por Mercado Pago (%), sobre ' + pesos(v.total) + ':', ultimoRecargo()); if (rec === null) return;
    const pct = Math.max(0, Math.min(30, +String(rec).replace(',', '.') || 0)); try { localStorage.setItem('mp-recargo', String(pct)); } catch (_) {}
    b.disabled = true; b.textContent = 'Creando link…';
    const j = await mpLlamar({ accion: 'link', venta_id: v.id, recargo: pct });
    if (!j.ok) { b.disabled = false; b.replaceChildren(ico('link', 18), ' Cobrar con Mercado Pago'); return alert('No se creó el link:\n' + j.error); }
    v.mp_link = j.link; toast('Link creado por ' + pesos(j.monto)); pintarLink(j.link);
  } }, ico('link', 18), ' Cobrar con Mercado Pago'));
  return caja;
}

// sección de pagos (al final de Ventas)
/* Trae las ventas de la base (la base aplica pagos de MP, comisiones y ganancia por su cuenta) sin recargar todo el CRM.
   Si algo cambió y estás en Ventas, redibuja una vez. No pisa ventas con cambios locales sin subir. */
let REFRESCO_VENTAS = 0;
async function refrescarVentas(forzar, redibujar) {
  if (!db || (!forzar && Date.now() - REFRESCO_VENTAS < 60000)) return false;
  REFRESCO_VENTAS = Date.now();
  try {
    const filas = await traerTodo('ventas'); let cambio = false;
    for (const f of filas) {
      const nueva = { ...f, total: +f.total, costo: f.costo == null ? null : +f.costo, ganancia: f.ganancia == null ? null : +f.ganancia };
      const i = S.ventas.findIndex(v => v.id === f.id), js = JSON.stringify(aFila('ventas', nueva));
      if (i < 0) { S.ventas.push(nueva); VISTO.ventas.set(String(f.id), js); cambio = true; continue; }
      const local = JSON.stringify(aFila('ventas', S.ventas[i]));
      if (local !== VISTO.ventas.get(String(f.id))) continue;   // la editaste y no se subió todavía: no la piso
      const viejo = S.ventas[i], distinto = local !== js || Object.keys(nueva).some(k => JSON.stringify(nueva[k]) !== JSON.stringify(viejo[k]));   // también comisión, pago de MP, etc.
      if (distinto) { S.ventas[i] = nueva; VISTO.ventas.set(String(f.id), js); cambio = true; if (viejo.estado === 'Falta pago' && nueva.estado !== 'Falta pago') etapaSegunVenta(nueva); }   // se cobró (ej. pago de MP): el cliente pasa a Ganado
    }
    if (cambio && (!forzar || redibujar) && /^#\/(ventas|mercadolibre)/.test(location.hash)) ruta();
    return cambio;
  } catch (err) { if (forzar && !redibujar) toast('No pude traer las ventas: ' + err.message); return false; }
}
function seccionPagosMP(app) {
  if (!db) return;
  const zona = h('div', {}, esqueleto(2));
  const revisar = h('button', { class: 'sec', type: 'button', onclick: async () => {
    revisar.disabled = true; revisar.textContent = 'Revisando…';
    const j = await mpLlamar({ accion: 'sync' });
    revisar.disabled = false; revisar.textContent = 'Revisar pagos ahora';
    if (!j.ok) return alert(j.error);
    toast(j.revisados + ' pagos revisados' + (j.ventas_pagadas ? ' · ' + j.ventas_pagadas + ' ventas pagadas' : ''));
    PAGOS_MP = null; await refrescarVentas(true); ruta();
  } }, 'Revisar pagos ahora');
  app.append(h('h3', {}, 'Pagos de Mercado Pago'), h('small', { class: 'directo' }, 'Entran solos cada 15 minutos (y al instante cuando pagan un link del CRM). Los que no vienen de un link se asignan a su venta acá.'), h('div', { class: 'row' }, revisar), zona);
  (async () => {
    if (!PAGOS_MP) {
      const { data, error } = await db.from('pagos_mp').select('id,estado,monto,comision,pagador,descripcion,metodo,aprobado,fecha,venta_id,origen').order('fecha', { ascending: false }).limit(80);
      if (error) return zona.replaceChildren(h('div', { class: 'banner bad' }, /does not exist|schema cache/i.test(error.message) ? 'Falta correr db/conexiones/21-ganancia-y-mercadopago.sql.' : error.message));
      PAGOS_MP = (data || []).filter(p => p.origen !== 'mercadolibre').slice(0, 40);   // las ventas de Mercado Libre también pasan por MP: esas ya entran por la sincronización de ML
    }
    if (!document.body.contains(zona)) return;
    if (!PAGOS_MP.length) return zona.replaceChildren(vacio('Todavía no hay pagos de links del CRM ni transferencias por Mercado Pago (los de Mercado Libre se ven en sus ventas).', 'cash'));
    const pendientes = S.ventas.filter(v => v.estado === 'Falta pago' && typeof v.id === 'number');
    const EST = { approved: 'aprobado', pending: 'pendiente', in_process: 'en proceso', rejected: 'rechazado', refunded: 'devuelto', cancelled: 'cancelado', charged_back: 'contracargo' };
    zona.replaceChildren(...PAGOS_MP.map(p => {
      const venta = p.venta_id && S.ventas.find(v => v.id === p.venta_id);
      const sel = !p.venta_id && p.estado === 'approved' && pendientes.length ? h('select', { 'aria-label': 'Venta de este pago' }, h('option', { value: '' }, 'Asignar a la venta…'),
        pendientes.slice().sort((a, b) => Math.abs(a.total - p.monto) - Math.abs(b.total - p.monto)).map(v => h('option', { value: v.id }, v.cliente + ' · ' + pesos(v.total) + ' · ' + fmtF(v.fecha)))) : null;
      return h('div', { class: 'card' + (p.estado === 'approved' && !p.venta_id ? ' aviso p1' : '') },
        h('div', { class: 'row' }, h('div', { class: 'sp' }, h('b', {}, pesos(p.monto) + ' · ' + (EST[p.estado] || p.estado)), h('small', {}, [p.pagador, p.metodo, p.fecha && fmtF(String(p.fecha).slice(0, 10))].filter(Boolean).join(' · '))),
          p.comision ? h('small', {}, 'comisión ' + pesos(p.comision)) : null),
        venta ? h('small', {}, 'Venta: ', h('a', { href: '#/empresa/' + venta.empresa_id }, venta.cliente)) : p.descripcion ? h('small', {}, p.descripcion) : null,
        sel && h('div', { class: 'row' }, sel, h('button', { class: 'sec', type: 'button', onclick: async ev => {
          if (!sel.value) return toast('Elegí la venta');
          ev.currentTarget.disabled = true;
          const { data, error } = await db.rpc('mp_aplicar_pago', { p_id: p.id, p_venta: +sel.value });
          if (error || !data || !data.ok) { ev.currentTarget.disabled = false; return alert('No se asignó: ' + ((error && error.message) || (data && data.error) || '')); }
          toast('Pago asignado: la venta pasó a "Para enviar"'); PAGOS_MP = null; await refrescarVentas(true); ruta();
        } }, 'Asignar')));
    }));
  })();
}

/* Ganancia por producto (7/12): cuánto deja cada producto. El total de cada venta (con descuento) y su comisión se reparten
   entre sus productos según el precio de lista. Costo: el de la tabla de productos ($210,06 por perfume desde el 17/12). */
// título de una publicación de Mercado Libre → perfume de MXC (sin acentos ni mayúsculas). Igual que producto_de_titulo (conexión 21):
// sin producto si no es un perfume (desodorante, vasos, combos…) o si el título nombra dos perfumes.
const productoDeTitulo = t => { t = String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  if (/(desodorante|antitranspirante|body\s*splash|\bcremas?\b|\bjabon|\bshampoo|\bvasos?\b|\bcopas?\b|\btermos?\b|\bled\b|sustrato|\bcombos?\b|\bpacks?\b|\bkits?\b|\bsets?\b)/.test(t)) return null;
  const cods = [[/invictus/, 'MXC-INV'], [/phantom/, 'MXC-PHA'], [/sauvage/, 'MXC-SAU'], [/polo\s*blue/, 'MXC-POL'], [/(\ba(cq|q|g)ua\s*di\s*gio|\bdi\s+gio)(?!ia|r)/, 'MXC-ADG'], [/olympea/, 'MXC-OLY'],
    [/my\s*way/, 'MXC-MYW'], [/vie\s*est\s*belle/, 'MXC-LVB'], [/\b212\b|vip\s*rose/, 'MXC-212']].filter(([re]) => re.test(t)).map(x => x[1]);
  return cods.length === 1 ? cods[0] : null; };
let GPP_PERIODO = 'mes';
function seccionGananciaProducto(app) {
  const mes = hoy().slice(0, 7);
  const d12 = new Date(+mes.slice(0, 4), +mes.slice(5, 7) - 12, 1), desde12 = d12.getFullYear() + '-' + String(d12.getMonth() + 1).padStart(2, '0') + '-01';   // 12 meses calendario, como el gráfico
  const enPeriodo = v => GPP_PERIODO === 'todo' || (GPP_PERIODO === 'mes' ? String(v.fecha || '').startsWith(mes) : String(v.fecha || '') >= desde12);
  const filas = {}, sinCosto = new Set();
  for (const v of S.ventas.filter(x => x.estado !== 'Cancelado' && enPeriodo(x))) {
    const its = (v.items || []).map(i => ({ c: i.c || productoDeTitulo(i.n), q: +i.q || 1, n: i.n })).filter(i => i.q > 0);
    const conocidos = its.filter(i => PROD[i.c] && PROD[i.c].p), prom = conocidos.length ? conocidos.reduce((a, i) => a + PROD[i.c].p, 0) / conocidos.length : 1;
    const precio = i => (PROD[i.c] && PROD[i.c].p) || prom;   // un producto sin reconocer pesa como el promedio de los demás
    const lista = its.reduce((a, i) => a + precio(i) * i.q, 0) || 1;
    const cuDe = i => { const p = PROD[i.c]; return p ? p.cu : null; };
    const costosTabla = its.map(cuDe), todosConCosto = costosTabla.every(c => c != null), sumaTabla = its.reduce((a, i, k) => a + (costosTabla[k] || 0) * i.q, 0);
    const costoVenta = v.costo != null && isFinite(+v.costo) ? +v.costo : null;   // el costo guardado en la venta manda (es el del día que se vendió)
    for (const [k0, i] of its.entries()) {
      const p = PROD[i.c], peso = (precio(i) * i.q) / lista;
      const k = p ? i.c : 'otro:' + (i.n || '?'), f = filas[k] || (filas[k] = { nombre: p ? p.n : (i.n || 'Producto sin reconocer'), u: 0, ingreso: 0, costo: 0, comision: 0, conCosto: true });
      f.u += i.q; f.ingreso += (+v.total || 0) * peso; f.comision += (+v.comision || 0) * peso;
      const cu = costosTabla[k0];
      if (costoVenta != null) f.costo += todosConCosto && sumaTabla ? costoVenta * (cu * i.q) / sumaTabla : costoVenta * peso;
      else if (cu == null) { f.conCosto = false; sinCosto.add(f.nombre); } else f.costo += cu * i.q;
    }
  }
  const sel = h('select', { 'aria-label': 'Período', onchange: ev => { GPP_PERIODO = ev.target.value; ruta(); } },
    [['mes', 'Este mes'], ['12', 'Últimos 12 meses'], ['todo', 'Todo']].map(([k, n]) => h('option', { value: k, selected: k === GPP_PERIODO }, n)));
  const l = Object.values(filas).sort((a, b) => (b.ingreso - b.costo - b.comision) - (a.ingreso - a.costo - a.comision));
  app.append(h('h3', {}, 'Ganancia por producto'), h('div', { class: 'row' }, sel));
  if (!l.length) return app.append(vacio('No hay ventas en este período.', 'chart'));
  const tot = l.reduce((a, f) => ({ u: a.u + f.u, ingreso: a.ingreso + f.ingreso, gan: a.gan + (f.conCosto ? f.ingreso - f.costo - f.comision : 0) }), { u: 0, ingreso: 0, gan: 0 });
  app.append(h('div', { class: 'card gpp' }, h('table', {}, h('thead', {}, h('tr', {}, ['Producto', 'Unid.', 'Vendido', 'Costo', 'Comisión', 'Ganancia', 'Margen'].map(t => h('th', {}, t)))),
    h('tbody', {}, l.map(f => { const g = f.ingreso - f.costo - f.comision;
      return h('tr', {}, h('td', {}, f.nombre), h('td', {}, f.u), h('td', {}, pesos(f.ingreso)), h('td', {}, f.conCosto ? pesos(f.costo) : '—'), h('td', {}, f.comision ? pesos(f.comision) : '—'),
        h('td', {}, h('b', {}, f.conCosto ? pesos(g) : '—')), h('td', {}, f.conCosto && f.ingreso ? Math.round(g / f.ingreso * 100) + '%' : '—')); })),
    h('tfoot', {}, h('tr', {}, h('td', {}, 'Total'), h('td', {}, tot.u), h('td', {}, pesos(tot.ingreso)), h('td', {}), h('td', {}), h('td', {}, h('b', {}, pesos(tot.gan))), h('td', {}, tot.ingreso ? Math.round(tot.gan / tot.ingreso * 100) + '%' : '—')))),
    sinCosto.size ? h('small', {}, 'Sin costo cargado (no suman a la ganancia): ' + [...sinCosto].join(', ')) : null));
}

/* Ventas → al pasar a "Enviado": ofrece avisarle al cliente por WhatsApp (no a compras de Mercado Libre, que avisa ML). */
async function avisarEstadoVenta(v, antes) {
  if (v.estado !== 'Enviado' || antes === 'Enviado' || v.pago === 'Mercado Libre' || !db) return;
  const e = POR_ID.get(v.empresa_id); if (!e || e.no_contactar || !hayWA(e)) return;
  const nom = String(e.nombre || '').split(/\s+/)[0];
  const texto = prompt('¿Le aviso a ' + e.nombre + ' por WhatsApp que su pedido salió? (podés editar el mensaje; Cancelar = no avisar)',
    'Hola' + (nom ? ' ' + nom : '') + '! Tu pedido ya salió 🚚 Cualquier cosa me escribís por acá.');
  if (!texto || !texto.trim()) return;
  try {
    const j = await llamarWA({ empresa_id: e.id, texto: texto.trim() });
    if (!j.ok) {
      if (j.codigo === 'fuera_de_ventana' && typeof dialogoPlantillaWA === 'function') {   // fuera de las 24 h: solo plantilla aprobada
        const p = await dialogoPlantillaWA(e); if (!p) return;
        const jp = await llamarWA({ empresa_id: e.id, plantilla: { nombre: p.nombre, idioma: p.idioma, variables: p.variables, texto: p.texto } });
        if (!jp.ok) throw new Error(jp.error || 'WhatsApp no aceptó la plantilla');
        return toast('Aviso de envío mandado (plantilla)');
      }
      throw new Error(j.error || 'WhatsApp no aceptó el mensaje');
    }
    const f = j.fila || {};
    if (!f.id || !S.mensajes.some(m => String(m.id) === String(f.id))) agregarEnviado({ id: f.id || 'n' + Date.now(), empresa_id: e.id, canal: 'whatsapp', direccion: 'out', fecha: f.fecha || ahora(), resumen: f.resumen || texto.slice(0, 300), externo_id: f.externo_id || null }, j.aviso);
    toast('Le avisé a ' + e.nombre + ' que su pedido salió');
  } catch (err) { alert('No se mandó el aviso:\n' + err.message); }
}

// 22/12, Joaquín: "no pongas perfume caballero… ponés solo Invictus… dividir entre dos, hombre y mujer". Nombre corto y dos columnas.
const nombreCortoPerf = n => String(n || '').replace(/^MXC\s+/i, '');
const generoDe = c => (PROD[c] || {}).g || 'Otros';
function dosGeneros(lista, codigoDe, pintar, clase = '') {
  const grupos = ['Hombre', 'Mujer'].map(g => [g, lista.filter(x => generoDe(codigoDe(x)) === g)]).filter(([, l]) => l.length);
  const otros = lista.filter(x => !['Hombre', 'Mujer'].includes(generoDe(codigoDe(x))));
  if (otros.length) grupos.push(['Otros', otros]);
  return h('div', { class: 'dos-generos ' + clase }, grupos.map(([g, l]) => h('div', { class: 'genero-col' }, h('h4', {}, g), ...l.map(pintar))));
}
/* Stock (7/12): se carga en Más → Stock; cada venta lo descuenta sola (base: ventas_stock) y avisa por Telegram al llegar al mínimo. */
let STOCK = null;   // codigo → { stock, stock_min }
async function cargarStock(forzar) {
  if (STOCK && !forzar) return STOCK;
  if (!db) return (STOCK = {});
  let { data, error } = await db.from('productos').select('codigo,nombre,stock,stock_min,planilla_nombre,stock_planilla,planilla_at').order('id');
  if (error && /planilla/.test(error.message)) ({ data, error } = await db.from('productos').select('codigo,nombre,stock,stock_min').order('id'));   // antes de la conexión 31
  if (error) throw new Error(/stock/.test(error.message) ? 'Falta correr db/conexiones/25-stock.sql' : error.message);
  STOCK = Object.fromEntries((data || []).map(p => [p.codigo, p]));
  return STOCK;
}
/* Planilla de stock de perfumes ("STOCK MXC PERFUMERIA", conexión 31): la lee el Apps Script "MXC CRM - Stock" cada 30 min. Solo lectura. */
let PLANILLA = null;
const normStock = t => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
async function cargarPlanilla() {
  if (!db) return (PLANILLA = { filas: [], info: null });
  const [f, c] = await Promise.all([db.from('stock_planilla').select('fila,seccion,producto,cantidad,cantidad_txt,posiciones').order('fila'), db.from('config').select('valor').eq('clave', 'stock_planilla').maybeSingle()]);
  const filas = f.error ? [] : (f.data || []), perf = filas.filter(x => /perfum/i.test(x.seccion || ''));   // secciones "PERFUMES · DAMA/CABALLERO" (si viniera otra planilla, solo perfumes)
  PLANILLA = { filas: perf.length ? perf : filas, info: c.data ? c.data.valor : null, falta: !!f.error };
  return PLANILLA;
}
const filaPlanillaDe = p => { if (!PLANILLA) return null; const k = normStock(p.planilla_nombre || p.nombre); return PLANILLA.filas.find(f => normStock(f.producto) === k && f.cantidad != null) || null; };
// aviso en Cotizar si se cotiza más de lo que hay
function avisoStock(items) {
  const caja = h('div');
  const pintar = () => {
    if (!STOCK) return;
    const faltan = (items || []).filter(i => STOCK[i.c] && STOCK[i.c].stock != null && i.q > STOCK[i.c].stock).map(i => (PROD[i.c] || {}).n + ': ' + (STOCK[i.c].stock > 0 ? 'hay ' + STOCK[i.c].stock : 'sin stock'));
    caja.replaceChildren(faltan.length ? h('div', { class: 'banner warn' }, ico('ban', 18), h('div', {}, 'Stock: ' + faltan.join(' · '))) : '');
  };
  if (STOCK) pintar(); else cargarStock().then(pintar).catch(() => {});
  return caja;
}
function seccionStock(app) {
  if (!db) return;
  const zona = h('div', { class: 'card' }, esqueleto(2));
  app.append(h('h2', {}, 'Stock'), h('small', { class: 'directo' }, 'Este es el stock de MXC. Suma con lo que se fabrica (cuadro de al lado) y resta con cada venta; una venta cancelada devuelve. Los números no se cambian a mano: si hay que corregir uno, pedíselo a Joaquín. La planilla del cadete se ve en Más → Stock del local.'), zona);
  Promise.all([cargarStock(true), cargarPlanilla().catch(() => null)]).then(([st]) => {
    if (!document.body.contains(zona)) return;
    const fila = p => {
        const guardarCampo = async (campo, el) => {
          const v = el.value.trim() === '' ? null : Math.max(0, Math.round(+el.value));
          if (campo !== 'stock_min' || v == null) return;
          const { error } = await db.from('productos').update({ stock_min: v }).eq('codigo', p.codigo);
          if (error) return toast('No se guardó: ' + error.message);
          p.stock_min = v; const n = el.closest('tr') && el.closest('tr').querySelector('.stock-num'); if (n) n.classList.toggle('cero', p.stock != null && p.stock <= p.stock_min);
          toast('Mínimo guardado');
        };
        // 57 (22/12, Joaquín): el número no se cambia a mano; entra con lo fabricado y sale con las ventas
        const iS = h('b', { class: 'stock-num' + (p.stock != null && p.stock <= p.stock_min ? ' cero' : ''), 'aria-label': 'Unidades de ' + p.nombre }, p.stock == null ? '—' : String(p.stock));
        const iM = h('input', { type: 'number', min: 0, inputmode: 'numeric', value: p.stock_min ?? 1, 'aria-label': 'Mínimo de ' + p.nombre, onchange: ev => guardarCampo('stock_min', ev.target) });
        return h('tr', {}, h('td', {}, nombreCortoPerf(p.nombre)), h('td', {}, iS), h('td', {}, iM));
    };
    const tabla = l => h('table', { class: 'stock' }, h('thead', {}, h('tr', {}, [['Perfume', ''], ['Hay', ''], ['Mín.', 'Avisar cuando quede esta cantidad']].map(([t, ti]) => h('th', ti ? { title: ti } : {}, t)))), h('tbody', {}, l.map(fila)));
    const todos = Object.values(st);
    zona.replaceChildren(h('div', { class: 'dos-generos' }, [['Hombre', todos.filter(p => generoDe(p.codigo) === 'Hombre')], ['Mujer', todos.filter(p => generoDe(p.codigo) === 'Mujer')], ['Otros', todos.filter(p => !['Hombre', 'Mujer'].includes(generoDe(p.codigo)))]]
      .filter(([, l]) => l.length).map(([g, l]) => h('div', { class: 'genero-col' }, h('h4', {}, g), tabla(l)))));
  }).catch(err => zona.replaceChildren(h('div', { class: 'banner bad' }, err.message)));
}

/* Debajo de cada producto: con qué fila de la planilla del local está conectado (automático por nombre o elegido a mano). */
function lineaPlanilla(p) {
  const auto = PLANILLA.filas.find(f => normStock(f.producto) === normStock(p.nombre) && f.cantidad != null);
  const actual = filaPlanillaDe(p);
  const sel = h('select', { 'aria-label': 'Fila de la planilla para ' + p.nombre, onchange: async ev => {
    const v = ev.target.value || null;
    const { error } = await db.from('productos').update({ planilla_nombre: v, stock_planilla: null }).eq('codigo', p.codigo);   // stock_planilla en blanco: la próxima lectura toma el número de esa fila
    if (error) return toast('No se guardó: ' + error.message);
    p.planilla_nombre = v; toast(v ? 'Conectado a "' + v + '" (solo de referencia)' : 'Vuelve a buscarse por nombre');
  } }, h('option', { value: '' }, auto ? 'Automático: ' + auto.producto : 'Elegí su fila en la planilla'),
    PLANILLA.filas.filter(f => f.cantidad != null).map(f => h('option', { value: f.producto, selected: p.planilla_nombre === f.producto }, (f.seccion ? f.seccion + ' · ' : '') + f.producto + ' (' + f.cantidad_txt + ')')));
  return h('div', { class: 'stock-pl-in' }, h('small', {}, actual ? 'Planilla del cadete: ' + actual.cantidad_txt + (p.planilla_at ? ' · tomado ' + haceTiempo(p.planilla_at) : '') : 'En la planilla:'), sel);
}
const haceTiempo = iso => { const m = Math.round((Date.now() - Date.parse(iso)) / 6e4); return m < 1 ? 'recién' : m < 60 ? 'hace ' + m + ' min' : m < 1440 ? 'hace ' + Math.round(m / 60) + ' h' : 'hace ' + Math.round(m / 1440) + ' d'; };

/* Más → Stock del local: los perfumes de la planilla "STOCK MXC PERFUMERIA", con buscador. */
function seccionStockLocal(app) {
  if (!db) return;
  const zona = h('div', {}, esqueleto(2));
  app.append(h('h2', {}, 'Stock del local'), zona);
  cargarPlanilla().then(P => {
    if (!document.body.contains(zona)) return;
    if (P.falta || !P.filas.length) return zona.replaceChildren(h('div', { class: 'banner info' }, ico('bell', 18), h('div', {}, 'Todavía no llegó la planilla de stock ("STOCK MXC PERFUMERIA"). Cuando se conecte, acá aparece todo lo que hay, con cantidades y posiciones, y se actualiza solo cada 30 minutos.')));
    const info = P.info || {}, q = h('input', { type: 'search', placeholder: 'Buscar producto o posición', 'aria-label': 'Buscar en el stock del local' });
    const lista = h('div');
    const fila = f => h('div', { class: 'row stock-local-fila' + (f.cantidad === 0 ? ' sin' : '') }, h('span', { class: 'sp' }, f.producto, f.posiciones ? h('small', {}, 'Posición ' + f.posiciones) : null), h('b', {}, f.cantidad_txt || '—'));
    const grupos = () => { const g = new Map(); P.filas.forEach(f => { const k = f.seccion || 'Otros'; if (!g.has(k)) g.set(k, []); g.get(k).push(f); }); return g; };
    const pintar = () => {
      const t = normStock(q.value);
      if (t) { const r = P.filas.filter(f => normStock(f.producto + ' ' + (f.posiciones || '') + ' ' + (f.seccion || '')).includes(t)); return lista.replaceChildren(h('div', { class: 'card' }, r.length ? r.map(fila) : vacio('Nada con "' + q.value + '"', 'search'))); }
      lista.replaceChildren(...[...grupos()].map(([sec, fs]) => desplegable('stock:' + sec, h('span', { class: 'emb-fase-tit' }, h('b', {}, sec), h('small', {}, fs.filter(f => f.cantidad === 0).length ? fs.filter(f => f.cantidad === 0).length + ' sin stock' : 'todo con stock')), fs.length, () => [h('div', { class: 'card' }, fs.map(fila))])));
    };
    q.addEventListener('input', () => { clearTimeout(pintar.t); pintar.t = setTimeout(pintar, 120); });
    zona.replaceChildren(h('small', { class: 'directo' }, 'Planilla "' + (info.hoja || 'STOCK MXC PERFUMERIA') + '" · ' + P.filas.length + ' productos · se actualiza sola cada 30 min' + (info.sincronizado ? ' · última lectura ' + haceTiempo(info.sincronizado) : '') + '. Solo se lee: la planilla no se toca desde el CRM.'), q, lista);
    pintar();
  }).catch(err => zona.replaceChildren(h('div', { class: 'banner bad' }, err.message)));
}

/* Links de pago (16/12, Joaquín): "una sección en el CRM que sea donde estén todos los links de Mercado Pago… envíos dentro de
   Montevideo: un perfume con el envío, 2 perfumes que ya tienen envío gratis, 3 perfumes… y otra sección… interior… Que se pueda
   copiar para el que nos responde los mensajes directamente ahí en el CRM… abajo de la bandeja".
   Los links los crea la función pedido-web (acción 'links') con los mismos precios que la web más $50 de recargo por link ("Con
   recargo" → "50 pesos", 16/12); se guardan y se rehacen
   solos cuando cambia el precio (1/2). Acá solo se copian: el CRM no abre ninguna app. Un pago por estos links entra "sin asignar"
   y se asigna a su venta en Ventas → Pagos de Mercado Pago. */
let LINKS_PAGO = null;
async function pedirLinksPago(forzar) {
  const r = await fetch(CFG.url + '/functions/v1/pedido-web', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + await tokenSesion(), apikey: CFG.key }, body: JSON.stringify({ accion: 'links', forzar: !!forzar }) });
  const j = await r.json().catch(() => ({ ok: false, error: 'Mercado Pago no respondió (' + r.status + ')' }));
  if (!j.ok) throw new Error(j.error || 'No pude traer los links');
  return (LINKS_PAGO = j);
}
const ZONAS_LINK = [
  ['cadete', 'Montevideo, Ciudad de la Costa y Las Piedras', 'Envío por cadete: $200 con 1 perfume, gratis desde 2.'],
  ['interior', 'Interior', 'El envío por agencia lo paga el cliente al retirar: no va en el link.']];
const mensajeLink = link => 'Te paso el link para pagar con Mercado Pago: ' + link + '\nApenas se acredita te aviso y coordinamos la entrega 🙌';
function vLinks(app) {
  app.append(volver('#/bandeja', 'Bandeja'), h('h2', {}, 'Links de pago'),
    h('p', { class: 'intro' }, 'Links de Mercado Pago listos para pasar en los chats. Elegí la zona y cuántos perfumes lleva, y copiá el link o el mensaje con el link.'));
  const zona = h('div', { 'aria-live': 'polite' }, esqueleto(3));
  app.append(zona);
  if (!db || !CFG.url) return zona.replaceChildren(vacio('Los links aparecen cuando el CRM está conectado a la base.', 'cash'));
  const tarjeta = l => h('div', { class: 'card link-pago' },
    h('div', { class: 'row' }, h('div', { class: 'sp' }, h('b', {}, l.n + (l.n === 1 ? ' perfume' : ' perfumes')),
      h('small', {}, (l.n > 1 ? l.n + ' × ' : '') + pesos(l.unidad) + (l.envio ? ' + ' + pesos(l.envio) + ' de envío' : l.zona === 'cadete' ? ' · envío gratis' : ' · envío en la agencia') + (l.recargo ? ' + ' + pesos(l.recargo) + ' de recargo' : ''))),
      h('b', { class: 'link-monto' }, pesos(l.monto))),
    h('div', { class: 'row link-acciones' },
      h('button', { type: 'button', onclick: () => copiarTexto(mensajeLink(l.link), 'Mensaje con el link copiado') }, 'Copiar mensaje'),
      h('button', { type: 'button', class: 'sec', onclick: () => copiarTexto(l.link, 'Link copiado') }, 'Copiar link')));   // sin el ícono de "link": parece que abre otra pestaña y solo copia
  const pintar = j => {
    if (!document.body.contains(zona)) return;
    const promo = typeof enPromo === 'function' && enPromo();
    zona.replaceChildren(
      ...ZONAS_LINK.map(([k, tit, sub]) => h('section', { class: 'links-zona', 'aria-label': tit }, h('h3', {}, tit), h('small', { class: 'directo' }, sub),
        ...j.links.filter(l => l.zona === k).sort((a, b) => a.n - b.n).map(tarjeta))),
      h('small', { class: 'directo' }, (promo ? 'Precio de promo (' + pesos(j.unidad) + ' cada uno) hasta el 31/1. El 1/2 los links se rehacen solos con el precio nuevo. ' : 'Precio: ' + pesos(j.unidad) + ' cada uno. ')
        + (j.recargo ? 'Incluyen ' + pesos(j.recargo) + ' de recargo por pagar con Mercado Pago (en la web no hay recargo). ' : 'Sin recargo. ') + 'Cuando alguien paga con uno de estos links te llega el aviso "PAGO SIN ASIGNAR": lo asignás a su venta en Ventas → Pagos de Mercado Pago.'),
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'sec', onclick: async ev => {
        if (!confirm('¿Crear links nuevos? Los de ahora siguen andando, pero conviene pasar los nuevos.')) return;
        const b = ev.currentTarget; b.disabled = true; zona.setAttribute('aria-busy', 'true');
        try { pintar(await pedirLinksPago(true)); toast('Links nuevos listos'); } catch (err) { b.disabled = false; toast(err.message); } finally { zona.removeAttribute('aria-busy'); }
      } }, 'Volver a crear los links')));
  };
  const enMano = LINKS_PAGO && typeof precioUnidad === 'function' && LINKS_PAGO.unidad === precioUnidad(hoy());
  if (enMano) return pintar(LINKS_PAGO);
  pedirLinksPago(false).then(pintar).catch(err => zona.replaceChildren(h('div', { class: 'banner bad', role: 'alert' }, ico('ban', 20), h('div', {}, 'No pude traer los links: ' + err.message))));
}
Object.assign(VISTAS, { links: vLinks });


/* Sección Stock (22/12, Joaquín: "una sección en el CRM que sea stock… registres automáticamente qué perfumes se van y lo vayas
   restando… con avisos debajo del stock: se salió −1 Invictus"). Arriba el stock de cada perfume (se corrige a mano), después las
   ventas que se cargaron solas sin saber el perfume (no descuentan hasta elegirlo) y abajo los movimientos (conexión 55). */
const MOV_TXT = { venta: 'venta', devuelta: 'devuelto (venta cancelada o corregida)', 'a mano': 'conteo o corrección', planilla: 'de la planilla', fabricado: 'fabricado', 'corrección': 'corrección' };
function vStock(app) {
  const dos = h('div', { class: 'stock-dos' }), izq = h('div'), der = h('div');
  dos.append(izq, der); app.append(dos);
  seccionStock(izq);
  if (!db) return;
  der.append(formProduccion());
  avisosStock(app);
  bloqueSinElegir(app);
  const zona = h('div', { class: 'card mov-caja' }, esqueleto(3));
  app.append(h('h3', {}, 'Movimientos'), zona);
  db.from('stock_movimientos').select('id,creado,codigo,nombre,cambio,stock_despues,motivo,venta_id,usuario').order('creado', { ascending: false }).limit(80).then(({ data, error }) => {
    if (!document.body.contains(zona)) return;
    if (error) return zona.replaceChildren(h('div', { class: 'banner info' }, /stock_movimientos/.test(error.message) ? 'Todavía no se corrió la conexión 55 (movimientos de stock).' : error.message));
    if (!data.length) return zona.replaceChildren(h('small', { class: 'directo' }, 'Todavía no hay movimientos. Aparecen solos con cada venta.'));
    const porId = new Map((S.ventas || []).map(v => [String(v.id), v]));
    zona.replaceChildren(...data.map(m => {
      const v = m.venta_id ? porId.get(String(m.venta_id)) : null, sale = m.cambio < 0;
      return h('div', { class: 'mov-fila' + (sale ? ' sale' : ' entra') },
        h('b', { class: 'mov-cant' }, (sale ? '−' : '+') + Math.abs(m.cambio)),
        h('span', { class: 'sp' }, h('span', {}, String(m.nombre || m.codigo).replace(/^MXC\s+/, '')),
          h('small', {}, [MOV_TXT[m.motivo] || m.motivo, v ? (v.cliente || '') : m.venta_id ? 'venta #' + m.venta_id : '', m.usuario || '', haceTiempo(m.creado)].filter(Boolean).join(' · '))),
        h('small', { class: 'mov-quedan' }, m.stock_despues != null ? 'quedan ' + m.stock_despues : ''));
    }));
  });
}
// ventas pagadas con "Perfume (sin elegir)": se elige cuál fue y recién ahí se descuenta del stock
function bloqueSinElegir(app) {
  const l = (S.ventas || []).filter(v => v.estado !== 'Cancelado' && (v.items || []).some(i => !i.c && /sin elegir/i.test(i.n || ''))).sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)));
  if (!l.length) return;
  const filas = l.map(v => {
    const gen = v.items.find(i => !i.c && /sin elegir/i.test(i.n || ''));
    const sel = h('select', { 'aria-label': 'Qué perfume fue en la venta de ' + v.cliente, onchange: ev => {
      const c = ev.target.value; if (!c) return;
      const q = Math.max(1, +gen.q || 1);
      if (q > 1) gen.q = q - 1; else v.items = v.items.filter(i => i !== gen);
      const ya = v.items.find(i => i.c === c);
      if (ya) ya.q = (+ya.q || 1) + 1; else v.items.push({ c, q: 1, n: (PROD[c] || {}).n || c });
      guardar(); if (v.empresa_id) nota(v.empresa_id, 'nota', 'interno', 'Stock: la venta era ' + ((PROD[c] || {}).n || c));
      toast('Listo: −1 ' + String((PROD[c] || {}).n || c).replace(/^MXC\s+/, '') + ' del stock'); ruta();
    } }, h('option', { value: '' }, 'Elegí cuál fue…'), PRODUCTOS.filter(p => p.cat === 'perfume').map(p => h('option', { value: p.c }, p.n.replace(/^MXC\s+/, ''))));
    return h('div', { class: 'mov-fila' }, h('span', { class: 'sp' }, h('b', {}, v.cliente), h('small', {}, fmtF(v.fecha) + ' · ' + pesos(v.total) + ' · ' + (+gen.q || 1) + (+gen.q > 1 ? ' perfumes sin elegir' : ' perfume sin elegir'))), sel);
  });
  app.append(h('h3', {}, 'Falta saber qué perfume fue (' + l.length + ')'),
    h('div', { class: 'card' }, h('small', { class: 'directo' }, 'El CRM las cargó solas cuando el cliente mandó el comprobante, pero no supo el perfume. No descuentan del stock hasta que elijas cuál fue.'), ...filas));
}
Object.assign(VISTAS, { stock: vStock });


/* Producción (22/12, Joaquín: "el que hace los perfumes, cuando termine de hacerlos… una sección que ponga cuánto se hizo hoy… pone un
   Invictus… pone guardar y eso se manda directamente a la planilla que está dentro del CRM"). Suma al stock por stock_producir (57) y
   queda en los movimientos como "fabricado". No se puede editar ni borrar desde el CRM: un error lo corrige Claude cuando Joaquín lo pide. */
function vProduccion(app) {   // la ruta #/produccion sigue andando; lo normal es cargar desde Stock (al costado de la tabla)
  app.append(h('h2', {}, 'Producción'));
  if (!db) return app.append(vacio('La producción se carga cuando el CRM está conectado a la base.', 'cart'));
  app.append(formProduccion());
  historialProduccion(app);
}
// lo que se fabricó: + y − por perfume y Guardar (suma al stock con stock_producir, conexión 57)
function formProduccion() {
  const perf = PRODUCTOS.filter(p => p.cat === 'perfume'), cant = {};
  const total = h('b'), guardarB = h('button', { type: 'button', class: 'ok' }, ico('check', 18), ' Guardar');
  const pintarTotal = () => { const n = Object.values(cant).reduce((a, x) => a + x, 0); total.textContent = n ? n + (n === 1 ? ' perfume' : ' perfumes') : 'Nada cargado'; guardarB.disabled = !n; };
  const filas = perf.map(p => {
    const num = h('b', { class: 'prod-num' }, '0');
    const cambiar = d => { cant[p.c] = Math.max(0, Math.min(500, (cant[p.c] || 0) + d)); num.textContent = String(cant[p.c]); pintarTotal(); };
    return h('div', { class: 'prod-fila', 'data-c': p.c }, h('span', { class: 'sp' }, nombreCortoPerf(p.n)),
      h('button', { type: 'button', class: 'sec prod-btn', 'aria-label': 'Uno menos de ' + p.n, onclick: () => cambiar(-1) }, '−'), num,
      h('button', { type: 'button', class: 'prod-btn', 'aria-label': 'Uno más de ' + p.n, onclick: () => cambiar(1) }, '+'));
  });
  guardarB.onclick = async () => {
    const items = perf.filter(p => cant[p.c] > 0).map(p => ({ c: p.c, q: cant[p.c] }));
    if (!items.length) return;
    const resumen = items.map(i => i.q + ' ' + PROD[i.c].n.replace(/^MXC\s+/, '')).join(', ');
    if (!confirm('¿Guardar lo que se hizo hoy?\n\n' + resumen + '\n\nDespués no se puede cambiar desde el CRM.')) return;
    guardarB.disabled = true;
    const { data, error } = await db.rpc('stock_producir', { p_items: items });
    if (error) { guardarB.disabled = false; return alert('No se guardó: ' + error.message); }
    STOCK = null; toast('Guardado: ' + resumen); ruta();
  };
  pintarTotal();
  return h('div', { class: 'card prod-caja' }, h('b', {}, '🧪 Lo que se fabricó'), h('small', { class: 'directo' }, 'El que hace los perfumes carga acá lo que va saliendo y toca Guardar: se suma solo al stock.'),
    dosGeneros(filas, f => f.dataset.c, f => f, 'prod-generos'), h('div', { class: 'row prod-pie' }, h('span', { class: 'sp' }, total), guardarB));
}
function historialProduccion(app) {
  const hist = h('div', { class: 'card mov-caja' }, esqueleto(2));
  app.append(h('h3', {}, 'Lo que se hizo'), hist);
  db.from('stock_movimientos').select('creado,nombre,cambio,usuario').eq('motivo', 'fabricado').order('creado', { ascending: false }).limit(200).then(({ data, error }) => {
    if (!document.body.contains(hist)) return;
    if (error) return hist.replaceChildren(h('div', { class: 'banner info' }, /stock_movimientos|motivo/.test(error.message) ? 'Falta correr la conexión 57.' : error.message));
    if (!data.length) return hist.replaceChildren(h('small', { class: 'directo' }, 'Todavía no se cargó producción.'));
    const dias = new Map();
    for (const m of data) { const d = new Date(m.creado).toLocaleDateString('sv-SE', { timeZone: 'America/Montevideo' }); if (!dias.has(d)) dias.set(d, new Map()); const k = String(m.nombre).replace(/^MXC\s+/, ''); dias.get(d).set(k, (dias.get(d).get(k) || 0) + m.cambio); }
    hist.replaceChildren(...[...dias].slice(0, 14).map(([d, mp]) => {
      const n = [...mp.values()].reduce((a, x) => a + x, 0);
      return h('div', { class: 'mov-fila entra' }, h('b', { class: 'mov-cant' }, '+' + n),
        h('span', { class: 'sp' }, h('span', {}, d === hoy() ? 'Hoy' : d === sumar(hoy(), -1) ? 'Ayer' : fmtF(d)), h('small', {}, [...mp].map(([k, q]) => q + ' ' + k).join(' · '))));
    }));
  });
}
Object.assign(VISTAS, { produccion: vProduccion });


/* Avisos del stock (22/12, Joaquín: "que sea independiente y que sea inteligente… una sección de notificaciones dentro de la pantalla de
   stock"). Se arman solos con el stock y lo que se vendió los últimos 14 días: qué se acaba y cuándo, a qué ritmo se vende, qué conviene
   fabricar. No mandan nada a nadie: se ven en la pantalla. */
function avisosStock(app) {
  const caja = h('div', { class: 'card avisos-stock' }, esqueleto(2));
  app.append(h('h3', {}, 'Avisos'), caja);
  cargarStock(true).then(st => {
    if (!document.body.contains(caja)) return;
    const desde = sumar(hoy(), -14), vend = {};
    for (const v of S.ventas || []) { if (v.estado === 'Cancelado' || String(v.fecha) < desde) continue; for (const i of v.items || []) if (i.c) vend[i.c] = (vend[i.c] || 0) + Math.max(1, +i.q || 1); }
    const sinElegir = (S.ventas || []).filter(v => v.estado !== 'Cancelado' && (v.items || []).some(i => !i.c && /sin elegir/i.test(i.n || ''))).length;
    const l = [];
    for (const p of Object.values(st)) {
      if (p.stock == null) continue;
      const nom = String(p.nombre).replace(/^MXC\s+/, ''), porDia = (vend[p.codigo] || 0) / 14, dias = porDia > 0 ? Math.floor(Math.max(p.stock, 0) / porDia) : null;
      const ritmo = porDia >= 1 ? '~' + Math.round(porDia) + ' por día' : porDia > 0 ? '~' + Math.max(1, Math.round(porDia * 7)) + ' por semana' : 'sin ventas en 14 días';
      if (p.stock <= 0) l.push([0, '🔴', nom + ': sin stock', 'Se vende ' + ritmo + '. Fabricá ya: cada pedido de ' + nom + ' hoy no se puede mandar.']);
      else if (p.stock <= p.stock_min) l.push([1, '🟠', nom + ': queda' + (p.stock === 1 ? ' 1' : 'n ' + p.stock), 'Llegó al mínimo (' + p.stock_min + '). Se vende ' + ritmo + '.']);
      else if (dias != null && dias <= 3) l.push([2, '🟡', nom + ': alcanza para ' + (dias === 0 ? 'hoy' : dias === 1 ? '1 día' : dias + ' días'), 'Quedan ' + p.stock + ' y se vende ' + ritmo + '. Conviene fabricar.']);
    }
    const top = Object.entries(vend).sort((a, b) => b[1] - a[1])[0];
    if (top && st[top[0]]) l.push([3, '📈', 'El que más sale: ' + String(st[top[0]].nombre).replace(/^MXC\s+/, ''), top[1] + ' vendidos en 14 días · quedan ' + (st[top[0]].stock ?? '—') + '.']);
    if (sinElegir) l.push([1, '❔', sinElegir + (sinElegir === 1 ? ' venta sin perfume elegido' : ' ventas sin perfume elegido'), 'No descuentan hasta que se elija cuál fue (abajo). El stock real puede ser un poco menos.']);
    l.sort((a, b) => a[0] - b[0]);
    caja.replaceChildren(...(l.length ? l.map(([, ic, t, d]) => h('div', { class: 'aviso-stock' }, h('span', { class: 'aviso-ic' }, ic), h('span', { class: 'sp' }, h('b', {}, t), h('small', {}, d))))
      : [h('small', { class: 'directo' }, '✓ Todo con stock para varios días.')]));
  }).catch(err => caja.replaceChildren(h('div', { class: 'banner bad' }, err.message)));
}
