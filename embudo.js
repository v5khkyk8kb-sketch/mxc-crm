/* Embudo de ventas: todo el camino de un contacto, en una sola pantalla, para los dos embudos de MXC (clientes y revendedores).
   Fases → etapas desplegables. Cada etapa muestra cuántos hay, cuántos pasaron a la siguiente y quiénes están frenados.
   "Llegaron" = contactos de ese embudo que hoy están en esa etapa o en una posterior (los Perdidos se cuentan aparte, porque
   no se sabe en qué etapa se cayeron). */
const EMB_FASES = {
  clientes: [
    ['Conversación', 'Te escribieron y están consultando', ['Escribió', 'Consultó precio']],
    ['Pedido', 'Armando el pedido o esperando el pago', ['Armando el pedido', 'Falta pago']],
    ['Cierre', 'Ya compraron', ['Ganado']]],
  revendedores: [
    ['Captación', 'Locales y mayoristas que todavía no contactaste', ['Prospecto']],
    ['Primer contacto', 'Les escribiste y estás esperando o charlando', ['Contactado', 'Respondió']],
    ['Propuesta', 'Ya tienen los precios por mayor', ['Precios enviados']],
    ['Cierre', 'Ya te compraron', ['Ganado']]] };
const EMB_ABIERTO = {};   // qué desplegables dejaste abiertos (se mantiene mientras uses la app)
const EMB_LIM = 30;

function etapasEmbudo(app) {
  const todos = EMP;
  const ultimo = e => e.ultimo_contacto || e.primer_contacto || '';
  const sinTocar = e => ultimo(e) ? dias(ultimo(e)) : null;
  const frenado = e => { const r = REGLAS[e.etapa], d = sinTocar(e); return !!(r && d != null && d > r[0] && !e.no_contactar); };
  const enJuego = todos.filter(e => !FINALES.includes(e.etapa) && e.etapa !== 'Prospecto');
  const potencial = enJuego.reduce((a, e) => a + (+e.valor_estimado || 0), 0);
  const mes = hoy().slice(0, 7), vMes = S.ventas.filter(v => (v.fecha || '').startsWith(mes) && v.estado !== 'Cancelado');
  // + las cerradas en los chats sin cargar, igual que en Ventas (si no, las dos pantallas darían montos distintos)
  const vcMes = typeof ventasChat === 'function' ? ventasChat().pendientes.filter(v => v.fecha.startsWith(mes)) : [];
  const ganados = todos.filter(e => e.etapa === 'Ganado').length, perdidos = todos.filter(e => e.etapa === 'Perdido').length;

  app.append(h('h2', {}, 'Por etapas del CRM'),
    h('small', {}, 'Según la etapa de cada contacto, en los dos embudos. Tocá cada etapa para ver quiénes están ahí.'),
    h('div', { class: 'kpis' },
      kpi(enJuego.length, 'en juego ahora', '', '#/pipeline'),
      kpi(potencial ? pesos(potencial) : '—', 'valor estimado en juego'),
      kpi(enJuego.filter(frenado).length, 'frenados (pasó su plazo)', enJuego.some(frenado) ? 'bad' : 'ok'),
      kpi(ganados + perdidos ? Math.round(ganados / (ganados + perdidos) * 100) + '%' : '—', 'cierre (ganados vs perdidos)'),
      kpi(vMes.length + vcMes.length ? pesos(vMes.reduce((a, v) => a + (+v.total || 0), 0) + vcMes.reduce((a, v) => a + (v.monto || 0), 0)) : '0', 'vendido este mes', '', '#/ventas')));

  for (const [emb, fases] of Object.entries(EMB_FASES)) {
    const base = todos.filter(e => embudoDe(e) === emb);
    const orden = [...EMBUDOS[emb].etapas, 'Ganado'], idx = et => orden.indexOf(et);
    const enEtapa = et => base.filter(e => e.etapa === et);
    const llegaron = et => base.filter(e => e.etapa !== 'Perdido' && idx(e.etapa) >= idx(et)).length;
    const tope = Math.max(1, llegaron(orden[0])), inicial = orden[0];
    app.append(h('h3', {}, 'Embudo de ' + EMBUDOS[emb].nombre.toLowerCase()));
    fases.forEach(([fase, ayuda, etapas]) => {
      const total = etapas.reduce((a, et) => a + enEtapa(et).length, 0);
      app.append(desplegable('f:' + emb + ':' + fase, h('span', { class: 'emb-fase-tit' }, h('b', {}, fase), h('small', {}, ayuda)), total,
        etapas.map(et => etapaEmbudo(et))));
    });
    function etapaEmbudo(et) {
      const l = enEtapa(et), lleg = llegaron(et), sig = orden[idx(et) + 1], pasaron = sig ? llegaron(sig) : null;
      const pct = Math.round(lleg / tope * 100), conv = sig && lleg ? Math.round(pasaron / lleg * 100) : null;
      const fren = l.filter(frenado).length, r = REGLAS[et];
      const resumen = h('span', { class: 'emb-et' },
        h('span', { class: 'emb-et-tit' }, h('b', {}, et), fren ? h('span', { class: 'chip nc' }, fren + ' frenados') : null),
        h('span', { class: 'emb-barra', 'aria-hidden': 'true' }, h('i', { style: 'width:' + Math.max(2, pct) + '%' })),
        h('small', {}, [l.length + ' ahora', et !== inicial ? lleg + ' llegaron hasta acá' : null, conv != null ? conv + '% pasó a ' + sig : null].filter(Boolean).join(' · ')));
      return desplegable('e:' + emb + ':' + et, resumen, null, () => {
        const lista = [...l].sort((a, b) => et === 'Prospecto' ? (a.prioridad || 'Z').localeCompare(b.prioridad || 'Z') || a.nombre.localeCompare(b.nombre)
          : (frenado(b) - frenado(a)) || ultimo(a).localeCompare(ultimo(b)));   // primero los frenados y los que hace más que no tocás
        const out = [];
        if (r) out.push(h('p', { class: 'emb-hacer' }, ico('sparkles', 16), ' Qué hacer: ' + r[1] + ' (plazo ' + r[0] + (r[0] === 1 ? ' día' : ' días') + ')'));
        if (et === 'Prospecto') out.push(h('p', { class: 'emb-hacer' }, ico('search', 16), ' Para escribirles, usá ', h('a', { href: '#/prospeccion' }, 'Prospección'), '.'));
        if (!lista.length) out.push(vacio('Nadie en esta etapa', 'check'));
        lista.slice(0, EMB_LIM).forEach(e => out.push(filaEmbudo(e)));
        if (lista.length > EMB_LIM) out.push(h('small', {}, '+ ' + (lista.length - EMB_LIM) + ' más: en Contactos, filtrá por la etapa "' + et + '".'));
        return out;
      });
    }
  }
  app.append(fasePostventa(), fasePerdidos());

  function filaEmbudo(e) {
    const d = sinTocar(e);
    return h('a', { class: 'card item emb-fila' + (frenado(e) ? ' venc' : ''), href: '#/empresa/' + e.id },
      h('div', { class: 'row' }, h('b', { class: 'sp' }, e.nombre), e.valor_estimado ? h('b', { class: 'emb-valor' }, pesos(e.valor_estimado)) : null),
      h('small', {}, [e.rubro, lugar(e), e.etapa === 'Prospecto' ? (e.prioridad ? 'prioridad ' + e.prioridad : null) : d == null ? 'sin contacto registrado' : d === 0 ? 'contacto hoy' : 'último contacto hace ' + d + (d === 1 ? ' día' : ' días')].filter(Boolean).join(' · ')),
      e.no_contactar ? h('span', { class: 'chip nc' }, 'No contactar') : null);
  }
  function fasePostventa() {
    const desde = sumar(hoy(), -60), vs = S.ventas.filter(v => (v.fecha || '') >= desde);
    const pasos = ['Falta pago', 'Para enviar', 'Enviado', 'Entregado'];
    const total = vs.filter(v => v.estado !== 'Cancelado' && v.estado !== 'Entregado').length;
    return desplegable('f:post', h('span', { class: 'emb-fase-tit' }, h('b', {}, 'Después de la venta'), h('small', {}, 'Ventas de los últimos 60 días, del pago a la entrega')), total,
      pasos.map(p => {
        const l = vs.filter(v => v.estado === p);
        return desplegable('v:' + p, h('span', { class: 'emb-et' }, h('span', { class: 'emb-et-tit' }, h('b', {}, p)),
          h('small', {}, l.length + (l.length === 1 ? ' venta' : ' ventas') + (l.length ? ' · ' + pesos(l.reduce((a, v) => a + (+v.total || 0), 0)) : ''))), null, () => {
          const out = l.length ? [] : [vacio('Ninguna', 'check')];
          if (l.length) out.push(h('a', { href: '#/ventas/' + Object.keys(SLUG_VENTA).find(k => SLUG_VENTA[k] === p) }, 'Ver en Ventas'));
          [...l].sort((a, b) => (a.fecha || '').localeCompare(b.fecha || '')).slice(0, EMB_LIM).forEach(v => out.push(h('a', { class: 'card item emb-fila', href: v.empresa_id != null ? '#/empresa/' + v.empresa_id : '#/ventas' },
            h('div', { class: 'row' }, h('b', { class: 'sp' }, v.cliente || 'Sin nombre'), h('b', { class: 'emb-valor' }, pesos(v.total))),
            h('small', {}, [resumenItems(v.items), 'vendida el ' + fmtF(v.fecha), esVentaML(v) ? 'Mercado Libre' : null].filter(Boolean).join(' · ')))));
          return out;
        });
      }));
  }
  function fasePerdidos() {
    const l = todos.filter(e => e.etapa === 'Perdido'), mot = {};
    l.forEach(e => { const m = (((e.campos || {}).perdido || {}).motivo || 'Sin motivo anotado').split(':')[0]; mot[m] = (mot[m] || 0) + 1; });
    return desplegable('f:perdido', h('span', { class: 'emb-fase-tit' }, h('b', {}, 'Se cayeron'), h('small', {}, 'Perdidos y por qué')), l.length, () => {
      const out = [h('div', { class: 'emb-motivos' }, Object.entries(mot).sort((a, b) => b[1] - a[1]).map(([m, n]) => h('span', { class: 'chip' }, m + ': ' + n)))];
      [...l].sort((a, b) => ultimo(b).localeCompare(ultimo(a))).slice(0, EMB_LIM).forEach(e => {
        const p = (e.campos || {}).perdido || {}, vuelve = (e.campos || {}).reactivar_en;
        out.push(h('a', { class: 'card item emb-fila', href: '#/empresa/' + e.id }, h('b', {}, e.nombre),
          h('small', {}, [p.motivo || 'sin motivo', p.fecha && 'el ' + fmtF(p.fecha), vuelve && 'vuelve a Claudio el ' + fmtF(vuelve)].filter(Boolean).join(' · '))));
      });
      if (!l.length) out.push(vacio('Nadie perdido', 'check'));
      return out;
    });
  }
}
/* una capa del embudo general: trapecio centrado, más angosto en cada paso; al tocarla se abre el detalle debajo */
const EMB_ANCHOS = [100, 86, 72, 58, 46];
function capaEmbudo(clave, i, nv, numero, hijos) {
  const d = h('details', { class: 'emb-capa n' + i + (nv.k === 'vta' ? ' fin' : ''), open: !!EMB_ABIERTO[clave] },
    h('summary', { style: 'width:' + (EMB_ANCHOS[i] || 46) + '%' }, h('b', {}, nv.t), h('em', {}, numero), h('small', {}, nv.s)));
  const cuerpo = h('div', { class: 'emb-cuerpo' }); d.append(cuerpo);
  const llenar = () => { if (cuerpo.firstChild) return; cuerpo.append(...[].concat(hijos()).filter(Boolean)); };
  if (d.open) llenar();
  d.addEventListener('toggle', () => { EMB_ABIERTO[clave] = d.open; if (d.open) llenar(); });
  return d;
}
/* desplegable: el contenido se arma recién al abrirlo (la etapa Prospecto puede tener miles) */
function desplegable(clave, titulo, numero, hijos) {
  const d = h('details', { class: 'emb-det', open: !!EMB_ABIERTO[clave] }, h('summary', {}, titulo, numero != null ? h('em', { class: 'emb-n' }, numero) : null));
  const cuerpo = h('div', { class: 'emb-cuerpo' }); d.append(cuerpo);
  const llenar = () => { if (cuerpo.firstChild) return; cuerpo.append(...[].concat(typeof hijos === 'function' ? hijos() : hijos).filter(Boolean)); };
  if (d.open) llenar();
  d.addEventListener('toggle', () => { EMB_ABIERTO[clave] = d.open; if (d.open) llenar(); });
  return d;
}


/* ---------- Embudo general (8/12): de la gente que te vio a la que te compró, juntando todas las fuentes ----------
   Impresiones (Meta Ads, Instagram) → Interacciones (clics, likes, preguntas de ML) → Contactos nuevos (primer mensaje
   de cada persona, por canal) → Cotizaciones → Ventas. Lo que una fuente no da, se muestra como "sin dato": no se inventa. */
let EMB_DIAS = 'mes';   // 'mes' (este mes calendario) o 7/30/90 días
const EMB_CACHE = {};   // respuestas de Meta e Instagram por período (5 min), para no pedirlas en cada toque
async function embTraer(url, cuerpo) {
  const k = url + JSON.stringify(cuerpo), c = EMB_CACHE[k];
  if (c && Date.now() - c.t < 3e5) return c.j;
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + await tokenSesion(), apikey: CFG.key }, body: JSON.stringify(cuerpo) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.ok) throw new Error(j.error || 'Error ' + r.status);
  EMB_CACHE[k] = { t: Date.now(), j }; return j;
}
function vEmbudo(app) {
  const zona = h('div');
  const chipsP = h('div', { class: 'row emb-periodo', role: 'group', 'aria-label': 'Período' }, [['mes', 'Este mes'], [7, '7 días'], [30, '30 días'], [90, '90 días']].map(([d, t]) => h('button', { class: d === EMB_DIAS ? '' : 'sec', type: 'button', 'aria-pressed': d === EMB_DIAS ? 'true' : 'false', onclick: () => { EMB_DIAS = d; ruta(); } }, t)));
  app.append(h('h2', {}, 'Embudo de ventas'), h('small', { class: 'intro' }, 'De la gente que te vio a la que te compró, juntando Meta, Instagram, Mercado Libre, WhatsApp y mail.'), chipsP, zona);
  embudoGeneral(zona);
  app.append(h('div', { class: 'emb-sep' }));
  etapasEmbudo(app);
}
function embudoGeneral(zona) {
  const desde = EMB_DIAS === 'mes' ? hoy().slice(0, 8) + '01' : sumar(hoy(), -EMB_DIAS + 1), enPer = f => String(f || '').slice(0, 10) >= desde;
  const perTxt = EMB_DIAS === 'mes' ? 'este mes' : 'últimos ' + EMB_DIAS + ' días';
  const N = x => x == null ? 'sin dato' : Number(x).toLocaleString('es-UY', { maximumFractionDigits: 0 });
  const nomC = c => (typeof NOM_CANAL !== 'undefined' && NOM_CANAL[c]) || String(c).replace(/_/g, ' ');
  // contactos nuevos: primer mensaje entrante de cada contacto, si cayó en el período
  const pri = new Map();
  for (const m of todosMsgs()) { if (m.canal === 'nota' || dirEf(m) !== 'in') continue; const p = pri.get(m.empresa_id); if (!p || String(m.fecha) < String(p.fecha)) pri.set(m.empresa_id, m); }
  const nuevos = [...pri.values()].filter(m => enPer(m.fecha) && POR_ID.get(m.empresa_id));
  const porCanal = l => { const g = {}; l.forEach(x => { g[x] = (g[x] || 0) + 1; }); return Object.entries(g).sort((a, b) => b[1] - a[1]); };
  const canalEmp = id => { const m = pri.get(id); return m ? m.canal : ((POR_ID.get(id) || {}).origen || [])[0] || 'sin dato'; };
  const cots = S.cotizaciones.filter(c => enPer(c.fecha)), vts = S.ventas.filter(v => enPer(v.fecha) && v.estado !== 'Cancelado');
  const preguntasML = todosMsgs().filter(m => m.canal === 'mercadolibre' && dirEf(m) === 'in' && enPer(m.fecha) && /^q:/.test(String(m.externo_id || ''))).length;
  const enviadosProsp = todosMsgs().filter(m => dirEf(m) === 'out' && enPer(m.fecha) && ['mail', 'whatsapp', 'instagram'].includes(m.canal)).length;
  const deAnuncio = id => !!(((POR_ID.get(id) || {}).campos || {}).anuncio);
  const porAnuncio = nuevos.filter(m => deAnuncio(m.empresa_id)).length;
  const vtsAnuncio = vts.filter(v => deAnuncio(v.empresa_id));
  // ventas cerradas en los chats sin cargar (ventas-chat.js) y quién pidió precio en el chat: el embudo mide lo que pasa en los
  // mensajes, no solo lo que alguien cargó a mano (11/12: había 0 ventas cargadas y 6 cerradas en los chats)
  const det = typeof ventasChat === 'function' ? ventasChat().pendientes.filter(v => enPer(v.fecha)) : [], detAnuncio = det.filter(v => v.anuncio);
  const sumaChat = l => l.reduce((a, v) => a + (v.monto || 0), 0);
  const RX_PRECIO = /(precio|cu[aá]nto (sale|cuesta|est[aá]|vale)|\$ ?\d)/i;
  const precioChat = new Set(todosMsgs().filter(m => m.empresa_id && enPer(m.fecha) && dirEf(m) !== 'int' && RX_PRECIO.test(m.resumen || '')).map(m => m.empresa_id));
  const pidieron = new Set([...precioChat, ...cots.map(c => c.empresa_id)]);
  const D = { meta: null, ig: null, metaErr: null, igErr: null };

  const pinta = () => {
    const M = D.meta && D.meta.totales, imprMeta = D.meta ? D.meta.campanas.reduce((a, c) => a + (c.impresiones || 0), 0) : null;
    // ventas marcadas en los chats (etiqueta Pedido/Pagado/Enviado): Meta las registra solo si la persona vino por un anuncio. Son las
    // mismas ventas que el CRM cuenta como "de anuncio", medidas por otro lado: se toma la cifra mayor de las dos para no contar dos
    // veces una venta cargada en el CRM y también marcada en el chat (pedido de Joaquín, 9/12: "los que dicen paid" son ventas).
    const anuncioCRM = vtsAnuncio.length + detAnuncio.length, montoAnuncio = vtsAnuncio.reduce((a, v) => a + (+v.total || 0), 0) + sumaChat(detAnuncio);
    const vtsMeta = D.meta && M ? (M.compras || 0) : 0, extraMeta = Math.max(0, vtsMeta - anuncioCRM), deAnuncioTot = Math.max(anuncioCRM, vtsMeta);
    const igPosts = D.ig ? (D.ig.posts || []).filter(p => enPer(p.fecha)) : [];
    const igAlc = D.ig && D.ig.insights ? igPosts.reduce((a, p) => a + (p.alcance || 0), 0) : null;
    const igInter = D.ig ? igPosts.reduce((a, p) => a + (p.likes || 0) + (p.comentarios || 0), 0) : null;
    const plataMeta = x => (D.meta.cuenta.moneda || '') + ' ' + Number(x).toLocaleString('es-UY', { maximumFractionDigits: x < 100 ? 2 : 0 });
    const cargando = t => D[t] === null && !D[t + 'Err'] ? 'cargando…' : null;
    const niveles = [
      { k: 'impr', t: 'Te vieron', s: 'Impresiones y alcance', n: (imprMeta || 0) + (igAlc || 0) || null, filas: [
        ['Meta Ads · impresiones', cargando('meta') || (D.metaErr ? 'sin dato (' + D.metaErr + ')' : N(imprMeta))],
        ['Meta Ads · personas alcanzadas', D.meta ? N(M.alcance) : cargando('meta') || 'sin dato'],
        ['Instagram orgánico · alcance de lo publicado', cargando('ig') || (D.igErr ? 'sin dato (' + D.igErr + ')' : igAlc == null ? 'sin dato (falta el permiso de estadísticas de Instagram)' : N(igAlc))],
        ['Mercado Libre · visitas a publicaciones', 'sin dato (todavía no se sincroniza)'],
        ['Mensajes que mandaste (prospección y respuestas)', N(enviadosProsp)]] },
      { k: 'int', t: 'Interactuaron', s: 'Clics, likes, comentarios y preguntas', n: ((M && M.clics) || 0) + (igInter || 0) + preguntasML || null, filas: [
        ['Meta Ads · clics', D.meta ? N(M.clics) : cargando('meta') || 'sin dato'],
        ['Instagram · likes y comentarios', D.ig ? N(igInter) : cargando('ig') || 'sin dato'],
        ['Mercado Libre · preguntas', N(preguntasML)]] },
      { k: 'cont', t: 'Te escribieron', s: 'Personas nuevas que te mandaron su primer mensaje', n: nuevos.length, filas: [
        ...porCanal(nuevos.map(m => m.canal)).map(([c, n]) => [nomC(c), N(n)]),
        ['…de esos, vinieron de un anuncio', N(porAnuncio)],
        ['Meta Ads · conversaciones y leads (según Meta)', D.meta ? N(M.conversaciones + M.leads) : cargando('meta') || 'sin dato']] },
      { k: 'cot', t: 'Pidieron precio', s: 'En el chat o con una cotización', n: pidieron.size, filas: [
        ['Preguntaron el precio o se lo pasaste en el chat', N(precioChat.size)],
        ['Cotizaciones armadas', N(cots.length)],
        ...porCanal(cots.map(c => canalEmp(c.empresa_id))).map(([c, n]) => [nomC(c), N(n)]),
        ['Monto cotizado', pesos(cots.reduce((a, c) => a + (+c.total || 0), 0))]] },
      { k: 'vta', t: 'Compraron', s: 'Ventas cargadas, cerradas en los chats y marcadas Pagado', n: vts.length + det.length + extraMeta, filas: [
        ...porCanal(vts.map(v => typeof canalDeVenta === 'function' ? canalDeVenta(v) : 'sin dato')).map(([c, n]) => [nomC(c), N(n)]),
        ['Cerradas en los chats ("quedó agendado"), sin cargar', N(det.length) + (sumaChat(det) ? ' · ' + pesos(sumaChat(det)) + ' según los chats' : '')],
        ['Marcadas en los chats como Pedido, Pagado o Enviado (según Meta, solo de anuncios)', D.meta ? N(vtsMeta) : cargando('meta') || 'sin dato'],
        extraMeta ? ['…sumadas acá porque no están ni cargadas ni cerradas en los chats del CRM', N(extraMeta)] : null,
        ['Vendido (cargado en el CRM)', pesos(vts.reduce((a, v) => a + (+v.total || 0), 0))],
        ['…de gente que vino por un anuncio (cargadas y de los chats)', N(anuncioCRM) + (montoAnuncio ? ' · ' + pesos(montoAnuncio) : '')],
        D.meta && M.gasto ? ['Gasto en Meta Ads', plataMeta(M.gasto)] : null,
        D.meta && M.gasto && (M.conversaciones + M.leads) ? ['Costo por contacto de anuncios (según Meta)', plataMeta(M.gasto / (M.conversaciones + M.leads))] : null,
        D.meta && M.gasto && deAnuncioTot ? ['Costo de anuncios por cada venta que vino de un anuncio', plataMeta(M.gasto / deAnuncioTot)] : null].filter(Boolean) }];
    // arriba de todo: el presupuesto de anuncios, en verde (pedido de Joaquín, 9/12). Lo invertido en Meta (en la moneda de la
    // cuenta, USD) y lo vendido a quien vino por un anuncio (en pesos) van por separado: no se convierte moneda.
    const P = D.meta && D.meta.presupuesto;
    const presu = h('section', { class: 'card emb-presu', 'aria-label': 'Presupuesto en anuncios' },
      h('div', { class: 'emb-presu-tit' }, h('b', {}, 'Presupuesto en anuncios'), h('small', {}, perTxt)),
      ...(D.meta ? [
        h('div', { class: 'emb-presu-num' }, plataMeta(M.gasto || 0)), h('small', {}, 'invertido en Meta Ads'),
        P && P.campanas_activas ? h('small', {}, 'Presupuesto de las campañas activas: ' + plataMeta(P.diario_activo) + ' por día · ' + P.campanas_activas + (P.campanas_activas === 1 ? ' campaña' : ' campañas') + (P.sin_diario ? ' (' + P.sin_diario + ' con presupuesto por conjunto de anuncios)' : ''))
          : h('small', {}, 'No hay campañas activas ahora.'),
        h('small', {}, 'Ventas marcadas en los chats (Pagado): ' + vtsMeta + (vtsMeta && M.gasto ? ' · ' + plataMeta(M.gasto / vtsMeta) + ' de anuncios por venta' : '')),
        anuncioCRM ? h('small', {}, 'Vendido a gente que vino por un anuncio: ' + pesos(montoAnuncio) + ' (' + anuncioCRM + (anuncioCRM === 1 ? ' venta' : ' ventas') + (detAnuncio.length ? ', ' + detAnuncio.length + ' de los chats' : '') + ')') : null]
        : [h('small', {}, D.metaErr ? 'Sin dato: ' + D.metaErr : CFG.adsUrl && db ? 'Cargando lo invertido…' : 'Meta Ads todavía no está conectado.')]));
    // el embudo con forma de embudo: cada capa más angosta que la anterior; el número y el % de paso dicen la proporción real
    const capas = [];
    niveles.forEach((nv, i) => {
      // contra qué paso se compara: las ventas de ML no pasan por cotización, así que ventas y cotizaciones se miden contra "Te escribieron"
      // (sin % si pasa de 100: en 7 días puede pedir precio gente que escribió antes de ese período)
      const ref = nv.k === 'cot' || nv.k === 'vta' ? niveles[2] : niveles[i - 1], conv = ref && ref.n && nv.n != null && nv.n <= ref.n ? Math.round(nv.n / ref.n * 1000) / 10 : null;
      if (i) capas.push(h('div', { class: 'emb-paso' }, conv != null ? '↓ ' + conv.toLocaleString('es-UY') + '% ' + (ref === niveles[2] ? 'de los que te escribieron' : 'del paso anterior') : '↓'));
      capas.push(capaEmbudo('g:' + nv.k, i, nv, nv.n == null ? '—' : N(nv.n), () => [h('div', { class: 'card emb-tabla' }, nv.filas.map(([a, b]) => h('div', { class: 'row' }, h('span', { class: 'sp' }, a), h('b', {}, b))))]));
    });
    zona.replaceChildren(presu, h('div', { class: 'emb-funnel' }, ...capas),
      h('small', {}, (EMB_DIAS === 'mes' ? 'Este mes' : 'Últimos ' + EMB_DIAS + ' días') + '. Tocá cada parte del embudo para ver el detalle. "Te escribieron" cuenta a cada persona una sola vez, por el canal de su primer mensaje. Las visitas de Mercado Libre todavía no se traen.'));
  };
  pinta();
  if (!db) return;
  if (CFG.adsUrl) embTraer(CFG.adsUrl, { dias: EMB_DIAS }).then(j => { D.meta = j; }, e => { D.metaErr = e.message; }).then(() => zona.isConnected && pinta());
  if (CFG.igUrl) embTraer(CFG.igUrl, {}).then(j => { D.ig = j; }, e => { D.igErr = e.message; }).then(() => zona.isConnected && pinta());
}
VISTAS.embudo = vEmbudo;
