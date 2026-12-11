'use strict';
/* Seguimiento especial: los leads que querés perseguir de cerca.
   Cómo funciona (sin tablas nuevas):
   - "En seguimiento" = la empresa tiene la etiqueta "seguimiento" (se marca desde esta pantalla o desde la ficha).
   - El "próximo paso" es una tarea normal de la agenda (marcada con detalle "seg-especial"), así que también aparece en Hoy y en Agenda.
   - Cada vez que mandás un seguimiento o posponés, se reprograma solo según la etapa (misma cadencia que el pipeline).
   Nunca se le hace seguimiento a una empresa marcada "No contactar". Se carga DESPUÉS de secciones.js. */

const SEG = 'seguimiento', SEG_TAREA = 'seg-especial';
const enSeg = e => (e.etiquetas || []).includes(SEG);
const cadenciaSeg = e => (REGLAS[e.etapa] || [3])[0];
const pasoDe = e => { const ab = S.tareas.filter(t => t.empresa_id === e.id && !t.hecha), seg = ab.filter(t => t.detalle === SEG_TAREA);   // primero la tarea propia del seguimiento: si no, posponer no cambiaba nada en pantalla
  return (seg.length ? seg : ab).sort((a, b) => (a.vence || '9').localeCompare(b.vence || '9'))[0]; };
const cerrarTareasSeg = id => S.tareas.forEach(t => { if (t.empresa_id === id && !t.hecha && t.detalle === SEG_TAREA) t.hecha = true; });

/* empresas en seguimiento que hay que mover hoy (vencido, de hoy o sin próximo paso) */
function segPendientes() {
  const t = hoy();
  return EMP.filter(e => enSeg(e) && !bloqueada(e)).filter(e => { const p = pasoDe(e); return !p || (p.vence && p.vence <= t); });
}

function programarSeg(e, d, queHacer) {
  cerrarTareasSeg(e.id);
  if (bloqueada(e)) return guardar();
  const r = REGLAS[e.etapa];
  tareaNueva({ empresa_id: e.id, titulo: (queHacer || (r ? r[1] : 'Retomar contacto')) + ' — ' + e.nombre, vence: sumar(hoy(), d), detalle: SEG_TAREA, tipo: 'seguimiento' });
}

function toggleSeguimiento(e) {
  if (enSeg(e)) {
    cambiar(e.id, { etiquetas: (e.etiquetas || []).filter(x => x !== SEG) });
    cerrarTareasSeg(e.id); guardar(); toast('Salió del seguimiento especial');
  } else {
    if (bloqueada(e)) return toast('Está en No contactar: no se le hace seguimiento');
    cambiar(e.id, { etiquetas: [...(e.etiquetas || []), SEG] });
    const e2 = POR_ID.get(e.id);
    if (!pasoDe(e2)) programarSeg(e2, cadenciaSeg(e2));
    nota(e.id, 'nota', 'interno', 'Pasó a seguimiento especial');
    toast('En seguimiento especial');
  }
  ruta();
}

/* textos de seguimiento: los aprobados de MXC (ventas/respuestas-guardadas.md, seguimiento-2026-10-27.md, mails-prospeccion.md),
   cortos, una sola pregunta, sin precios si no los pidieron */
function textoSeg(e, esperaTuRta) {
  if (esperaTuRta) return 'Buenas! 😊 Qué fragancia te interesaba?';
  if (e.etapa === 'Falta pago') return '¡Hola! 😊 ¿Pudiste hacer la transferencia? Apenas nos mandes el comprobante, pasamos tu pedido a logística 🚚';
  if (e.etapa === 'Armando el pedido') return 'Buenas! Seguimos en pie con el pedido? 😊';
  if (e.etapa === 'Consultó precio') return 'Buenas! Te quedaste con alguna duda del perfume? 😊';
  if (e.etapa === 'Respondió' || e.etapa === 'Precios enviados') return 'Hola! Cómo va? Si quieren probar con 8, me avisan y lo coordinamos 🙌';
  return 'Buenas! Cómo va? Cualquier duda me escribís 🙌';
}

function tarjetaSeg(e, H, sugerido) {
  const hl = H.get(e.id), blq = bloqueada(e), paso = pasoDe(e), d = paso && paso.vence ? dias(paso.vence) : null;
  const espera = !!(hl && hl.ultDir === 'in');
  const ultimo = hl && hl.ult && hl.ult.fecha ? hl.ult.fecha : e.ultimo_contacto;
  const clase = 'card seg ' + (!sugerido && d !== null && d > 0 ? 'venc' : !sugerido && d === 0 ? 'hoyc' : '');
  const head = h('div', { class: 'row' }, h('a', { class: 'sp', href: '#/empresa/' + e.id }, h('b', {}, e.nombre)), h('span', { class: 'chip' }, e.etapa), e.prioridad && h('span', { class: 'chip' }, 'Prio ' + e.prioridad));
  const lugarTxt = [e.rubro, lugar(e)].filter(Boolean).join(' · ');
  const estado = h('small', {}, [ultimo ? 'Último contacto ' + hace(ultimo) : 'Sin contacto registrado', espera ? 'te escribió y falta tu respuesta' : (hl && hl.ultDir === 'out' ? 'sin respuesta' : '')].filter(Boolean).join(' · '));
  const proximo = sugerido ? null : h('div', { class: 'seg-prox' }, ico('clock', 16),
    h('span', {}, paso ? [paso.titulo.split(' — ')[0], ' · ', paso.vence ? (d > 0 ? `venció hace ${d} d` : d === 0 ? 'hoy' : 'en ' + (-d) + ' d (' + fmtF(paso.vence) + ')') : 'sin fecha'] : 'Sin próximo paso: elegí cuándo seguir'));
  const card = h('div', { class: clase }, head, lugarTxt && h('small', {}, lugarTxt), estado, proximo);
  if (blq) return card.append(h('div', { class: 'banner bad', role: 'alert' }, ico('ban', 20), h('div', {}, 'No contactar: ' + (e.no_contactar_motivo || 'sin motivo') + '. Sacala del seguimiento.')),
    h('button', { class: 'sec', onclick: () => toggleSeguimiento(e) }, 'Quitar del seguimiento')), card;

  if (sugerido) {
    card.append(h('small', {}, 'Claudio sugiere: ' + (espera ? 'te respondió y no le contestaste.' : e.etapa + (ultimo ? ' hace ' + (dias(ultimo.slice(0, 10)) || 0) + ' d.' : '.'))),
      h('div', { class: 'row' }, h('button', { onclick: () => toggleSeguimiento(e) }, [ico('star', 18), ' Seguimiento especial']), h('a', { class: 'btn sec', href: '#/hilo/' + e.id }, 'Ver conversación')));
    return card;
  }

  // mensaje (editable) + canal
  const ta = h('textarea', { rows: 3 }, textoSeg(e, espera));
  ta._despues = () => { programarSeg(POR_ID.get(e.id), cadenciaSeg(e)); toast('Próximo seguimiento en ' + cadenciaSeg(e) + ' d'); };   // después de mandar (directo o confirmado)
  card.append(h('details', {}, h('summary', {}, 'Mandar seguimiento'), bloqueEnvio(e, ta, hl && hl.ult && hl.ult.canal, null, botonIA(e, ta))));

  const pos = h('select', { 'aria-label': 'Posponer', onchange: ev => { const n = +ev.target.value; if (!n) return; programarSeg(POR_ID.get(e.id), n); toast('Seguimiento en ' + n + ' d'); ruta(); } },
    h('option', { value: '' }, 'Posponer…'), [[1, 'Mañana'], [3, 'En 3 días'], [7, 'En 1 semana'], [14, 'En 2 semanas']].map(([n, t]) => h('option', { value: n }, t)));
  const etapa = h('select', { 'aria-label': 'Etapa', onchange: ev => {
    moverEtapa(e, ev.target.value); const e2 = POR_ID.get(e.id);
    if (['Ganado', 'Perdido'].includes(e2.etapa)) { cambiar(e.id, { etiquetas: (e2.etiquetas || []).filter(x => x !== SEG) }); cerrarTareasSeg(e.id); guardar(); }
    else if (S.tareas.some(t => t.empresa_id === e.id && !t.hecha && t.auto)) { cerrarTareasSeg(e.id); guardar(); }
    ruta(); } }, ETAPAS.map(x => h('option', { value: x, selected: x === e.etapa }, x)));
  const nt = h('input', { placeholder: 'Anotar qué pasó (llamada, respuesta…)', 'aria-label': 'Anotar' });
  const anotar = () => { if (!nt.value.trim()) return; nota(e.id, 'nota', 'interno', nt.value.trim()); cambiar(e.id, { ultimo_contacto: ahora() }); toast('Anotado'); ruta(); };
  nt.addEventListener('keydown', ev => { if (ev.key === 'Enter') anotar(); });
  card.append(h('div', { class: 'row' }, pos, etapa), h('div', { class: 'row' }, nt, h('button', { class: 'sec', onclick: anotar }, 'Anotar')),
    h('div', { class: 'row' }, h('a', { class: 'btn sec', href: '#/hilo/' + e.id }, 'Conversación'), h('a', { class: 'btn sec', href: '#/cotizar/' + e.id }, 'Cotizar'),
      h('button', { class: 'sec', onclick: () => { if (confirm('¿Sacar a ' + e.nombre + ' del seguimiento especial?')) toggleSeguimiento(e); } }, 'Quitar')));
  return card;
}

/* sugeridos: gente caliente que todavía no está en seguimiento especial */
const CALIENTE = { 'Falta pago': 5, 'Armando el pedido': 5, 'Respondió': 5, 'Consultó precio': 4, 'Precios enviados': 3 };
function sugeridosSeg(H) {
  return EMP.filter(e => atendible(e) && !e.cliente && !enSeg(e) && CALIENTE[e.etapa])
    .map(e => { const hl = H.get(e.id); return { e, s: CALIENTE[e.etapa] * 10 + (hl && hl.ultDir === 'in' ? 15 : 0), f: (hl && hl.ult && hl.ult.fecha) || e.ultimo_contacto || '' }; })
    .sort((a, b) => b.s - a.s || b.f.localeCompare(a.f)).map(x => x.e);
}

function vSeguimiento(app, arg) {
  const tab = ['hoy', 'todos', 'sugeridos'].includes(arg) ? arg : 'hoy', H = new Map(hilos().map(x => [x.e.id, x]));
  const todos = EMP.filter(enSeg), pend = segPendientes(), t = hoy();
  const atrasados = todos.filter(e => { const p = pasoDe(e); return p && p.vence && p.vence < t && !bloqueada(e); }).length;
  const sinPaso = todos.filter(e => !pasoDe(e) && !bloqueada(e)).length, sug = sugeridosSeg(H);
  app.append(h('h2', {}, 'Seguimiento especial'), h('small', { class: 'intro' }, 'Los contactos que querés perseguir de cerca: cuándo toca, qué decirles y cómo viene cada uno.'),
    h('div', { class: 'kpis' }, kpi(todos.length, 'en seguimiento'), kpi(pend.length, 'para mover hoy', pend.length ? 'warn' : ''), kpi(atrasados, 'atrasados', atrasados ? 'bad' : ''), kpi(sinPaso, 'sin próximo paso')));
  app.append(h('div', { class: 'row' }, [['hoy', 'Para hoy (' + pend.length + ')'], ['todos', 'Todos (' + todos.length + ')'], ['sugeridos', 'Sugeridos (' + sug.length + ')']].map(([k, n]) => h('a', { class: 'btn ' + (tab === k ? '' : 'sec'), href: '#/seguimiento/' + k }, n))));
  const orden = (a, b) => { const pa = pasoDe(a), pb = pasoDe(b); return (pa ? pa.vence || '9' : '0').localeCompare(pb ? pb.vence || '9' : '0'); };
  if (tab === 'sugeridos') {
    if (!sug.length) return app.append(vacio('No hay nadie más para sugerir', 'check'));
    app.append(h('small', {}, 'Gente que consultó precio, está armando el pedido o debe el pago, y revendedores que respondieron o recibieron los precios. Los que te escribieron y esperan respuesta van primero.'));
    sug.slice(0, 30).forEach(e => app.append(tarjetaSeg(e, H, true)));
    if (sug.length > 30) app.append(h('p', { class: 'vacio' }, `Mostrando 30 de ${sug.length}`));
    return;
  }
  const lista = (tab === 'hoy' ? pend : todos).slice().sort(orden);
  if (!lista.length) return app.append(vacio(tab === 'hoy' ? (todos.length ? 'Nada para mover hoy. Todo al día 🎉' : 'Todavía no hay nadie en seguimiento especial') : 'Todavía no hay nadie en seguimiento especial', 'star',
    h('a', { class: 'btn', href: '#/seguimiento/sugeridos' }, 'Ver sugeridos')));
  lista.slice(0, 40).forEach(e => app.append(tarjetaSeg(e, H, false)));
  if (lista.length > 40) app.append(h('p', { class: 'vacio' }, `Mostrando 40 de ${lista.length}`));
}

Object.assign(VISTAS, { seguimiento: vSeguimiento });
