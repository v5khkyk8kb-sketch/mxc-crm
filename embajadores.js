'use strict';
/* Embajadores de la marca: gente que representa a MXC (creadores, influencers, clientes que recomiendan) y el seguimiento de cada uno.
   Cómo funciona (sin tablas nuevas):
   - Es un contacto más del CRM con la etiqueta "embajador"; sus datos propios (estado, beneficio, código, seguidores, última publicación)
     viven en el campo "campos" de la empresa (campos.emb).
   - El próximo paso es una tarea de la agenda (detalle "emb-seg"), así aparece también en Hoy y en Agenda.
   - Se reprograma solo según el estado: Candidato 3 d, Invitado 4 d, Activo 14 d, Pausado 30 d.
   Nunca se escribe a alguien marcado "No contactar". Se carga DESPUÉS de seguimiento.js. */

const EMB = 'embajador', EMB_TAREA = 'emb-seg';
const ESTADOS_EMB = ['Candidato', 'Invitado', 'Activo', 'Pausado'];
const CADENCIA_EMB = { Candidato: 3, Invitado: 4, Activo: 14, Pausado: 30 };
const enEmb = e => (e.etiquetas || []).includes(EMB);
const datosEmb = e => (e.campos && e.campos.emb) || {};
const estadoEmb = e => datosEmb(e).estado || 'Candidato';
const pasoEmb = e => S.tareas.filter(t => t.empresa_id === e.id && !t.hecha && t.detalle === EMB_TAREA).sort((a, b) => (a.vence || '9').localeCompare(b.vence || '9'))[0];
const cerrarTareasEmb = id => S.tareas.forEach(t => { if (t.empresa_id === id && !t.hecha && t.detalle === EMB_TAREA) t.hecha = true; });
const guardarEmb = (e, cambios) => { cambiar(e.id, { campos: { ...(e.campos || {}), emb: { ...datosEmb(e), ...cambios } } }, ['embajador']); return POR_ID.get(e.id); };

function embPendientes() {
  const t = hoy();
  return EMP.filter(e => enEmb(e) && !bloqueada(e)).filter(e => { const p = pasoEmb(e); return !p || (p.vence && p.vence <= t); });
}

function programarEmb(e, d) {
  cerrarTareasEmb(e.id);
  if (bloqueada(e)) return guardar();
  const verbo = { Candidato: 'Invitar a ser embajador', Invitado: 'Seguir la invitación', Activo: 'Hablar con el embajador', Pausado: 'Retomar con el embajador' }[estadoEmb(e)];
  tareaNueva({ empresa_id: e.id, titulo: verbo + ' — ' + e.nombre, vence: sumar(hoy(), d ?? CADENCIA_EMB[estadoEmb(e)]), detalle: EMB_TAREA, tipo: 'seguimiento' });
}

function hacerEmbajador(e, quitar) {
  if (quitar) {
    cambiar(e.id, { etiquetas: (e.etiquetas || []).filter(x => x !== EMB) });
    cerrarTareasEmb(e.id); guardar(); toast('Salió de embajadores'); return ruta();
  }
  if (bloqueada(e)) return toast('Está en No contactar: no se le hace seguimiento');
  cambiar(e.id, { etiquetas: [...(e.etiquetas || []), EMB], campos: { ...(e.campos || {}), emb: { ...datosEmb(e), estado: estadoEmb(e) } } }, ['embajador']);
  const e2 = POR_ID.get(e.id); if (!pasoEmb(e2)) programarEmb(e2);
  nota(e.id, 'nota', 'interno', 'Pasó a embajadores de la marca (' + estadoEmb(e2) + ')');
  toast('Agregado a embajadores'); ruta();
}

/* crear un contacto nuevo que no estaba en el CRM */
const limpiarIG = t => String(t || '').trim().replace(/^https?:\/\/(www\.)?instagram\.com\//i, '').replace(/^@/, '').replace(/[/?#].*$/, '').toLowerCase();
function normalizarTel(t) {
  const d = String(t || '').replace(/\D/g, ''); if (!d) return null;
  if (/^09\d{7}$/.test(d)) return '+598' + d.slice(1);
  if (/^5989\d{7}$/.test(d)) return '+' + d;
  if (String(t).trim().startsWith('+') && d.length >= 10) return '+' + d;
  return undefined; // no se reconoce: se avisa
}
async function crearEmbajador(nombre, ig, tel) {
  nombre = nombre.trim(); ig = limpiarIG(ig);
  if (!nombre) return toast('Poné el nombre');
  const t = normalizarTel(tel); if (t === undefined) return toast('No reconozco ese teléfono. Usá 09X XXX XXX o +código de país');
  const t8 = t ? String(t).replace(/\D/g, '').slice(-8) : '';   // mismo Instagram (con o sin @) o mismo teléfono = ya existe
  const dup = [...POR_ID.values()].find(e => (ig && String(e.instagram || '').trim().toLowerCase().replace(/^@/, '') === ig) || (t8.length === 8 && String(e.telefono || '').replace(/\D/g, '').slice(-8) === t8)) || null;
  if (dup) { if (enEmb(dup)) return toast('Ya es embajador: ' + dup.nombre); toast('Ya existe: ' + dup.nombre); return hacerEmbajador(dup); }
  const fila = { nombre, rubro: 'Embajador', instagram: ig || null, telefono: t || null, telefono_tipo: t ? (t.startsWith('+5989') ? 'movil' : null) : null, etapa: 'Prospecto', prioridad: null,   // con la etiqueta 'embajador' no entra a ningún embudo
    origen: ['embajadores'], etiquetas: [EMB], campos: { emb: { estado: 'Candidato' } }, duenio: 'joaquin' };
  let nueva;
  if (db) {
    const { data, error } = await db.from('empresas').insert(fila).select('*').single();
    if (error) return toast('No se pudo crear: ' + error.message);
    nueva = sinNulos(data); seed.empresas.push(nueva);
  } else {
    nueva = { id: 900001 + S.nuevas.length, ...sinNulos(fila), campos: fila.campos, etiquetas: fila.etiquetas }; S.nuevas.push(nueva); guardar();
  }
  armar(); const e = POR_ID.get(nueva.id);
  programarEmb(e); nota(e.id, 'nota', 'interno', 'Nuevo embajador candidato'); toast('Agregado: ' + nombre); ruta();
}

/* mensajes de ejemplo (los editás antes de mandar; sin precios ni promesas de beneficios) */
function textoEmb(e) {
  const n = e.nombre.split(/[ (·-]/)[0];
  const est = estadoEmb(e);
  if (est === 'Candidato') return `Hola ${n}! Te sigo y me gusta lo que hacés 🙌 Somos MXC Perfumería. Estamos armando un grupo de embajadores de la marca. ¿Te copa que te cuente cómo funciona?`;
  if (est === 'Invitado') return `Hola ${n}! ¿Pudiste ver lo que te conté de ser embajador de MXC? Si querés lo charlamos y te explico todo sin compromiso 🙌`;
  if (est === 'Pausado') return `Hola ${n}! ¿Cómo andás? Hace un tiempo que no hablamos, ¿te gustaría retomar lo de MXC?`;
  return `Hola ${n}! ¿Cómo va todo? ¿Necesitás material o contenido nuevo para publicar de MXC?`;
}

function tarjetaEmb(e, H) {
  const hl = H.get(e.id), blq = bloqueada(e), paso = pasoEmb(e), d = paso && paso.vence ? dias(paso.vence) : null, dt = datosEmb(e), est = estadoEmb(e);
  const ultimo = hl && hl.ult && hl.ult.fecha ? hl.ult.fecha : e.ultimo_contacto;
  const espera = !!(hl && hl.ultDir === 'in');
  const card = h('div', { class: 'card seg ' + (d !== null && d > 0 ? 'venc' : d === 0 ? 'hoyc' : '') },
    h('div', { class: 'row' }, h('a', { class: 'sp', href: '#/empresa/' + e.id }, h('b', {}, e.nombre)), h('span', { class: 'chip' + (est === 'Activo' ? ' cli' : '') }, est)),
    h('small', {}, [e.instagram && '@' + e.instagram, dt.seguidores && dt.seguidores + ' seguidores', dt.codigo && 'código ' + dt.codigo].filter(Boolean).join(' · ') || 'Sin datos de red todavía'),
    h('small', {}, [ultimo ? 'Último contacto ' + hace(ultimo) : 'Sin contacto registrado', espera ? 'te escribió y falta tu respuesta' : '', dt.ultima ? 'última publicación ' + fmtF(dt.ultima) : ''].filter(Boolean).join(' · ')),
    h('div', { class: 'seg-prox' }, ico('clock', 16), h('span', {}, paso ? [paso.titulo.split(' — ')[0], ' · ', paso.vence ? (d > 0 ? `venció hace ${d} d` : d === 0 ? 'hoy' : 'en ' + (-d) + ' d (' + fmtF(paso.vence) + ')') : 'sin fecha'] : 'Sin próximo paso: elegí cuándo seguir')));
  if (blq) { card.append(h('div', { class: 'banner bad', role: 'alert' }, ico('ban', 20), h('div', {}, 'No contactar: ' + (e.no_contactar_motivo || 'sin motivo') + '. Sacalo de embajadores.')), h('button', { class: 'sec', onclick: () => hacerEmbajador(e, true) }, 'Quitar de embajadores')); return card; }

  const sel = h('select', { 'aria-label': 'Estado', onchange: ev => { const e2 = guardarEmb(e, { estado: ev.target.value }); programarEmb(e2); nota(e.id, 'nota', 'interno', 'Embajador: ' + ev.target.value); toast('Estado: ' + ev.target.value); ruta(); } },
    ESTADOS_EMB.map(x => h('option', { value: x, selected: x === est }, x)));
  const pos = h('select', { 'aria-label': 'Posponer', onchange: ev => { const n = +ev.target.value; if (!n) return; programarEmb(POR_ID.get(e.id), n); toast('Seguimiento en ' + n + ' d'); ruta(); } },
    h('option', { value: '' }, 'Posponer…'), [[1, 'Mañana'], [3, 'En 3 días'], [7, 'En 1 semana'], [14, 'En 2 semanas'], [30, 'En 1 mes']].map(([n, t]) => h('option', { value: n }, t)));
  card.append(h('div', { class: 'row' }, sel, pos));

  const ta = h('textarea', { rows: 3 }, textoEmb(e));
  ta._despues = () => { let e2 = POR_ID.get(e.id); if (estadoEmb(e2) === 'Candidato') e2 = guardarEmb(e2, { estado: 'Invitado' }); programarEmb(e2); toast('Próximo seguimiento en ' + CADENCIA_EMB[estadoEmb(e2)] + ' d'); };
  card.append(h('details', {}, h('summary', {}, 'Mandar mensaje'), bloqueEnvio(e, ta, (hl && hl.ult && hl.ult.canal) || 'instagram', null, botonIA(e, ta))));

  const campo = (k, ph, tipo = 'text') => { const i = h('input', { type: tipo, placeholder: ph, value: dt[k] || '', 'aria-label': ph }); i.addEventListener('change', () => { guardarEmb(POR_ID.get(e.id), { [k]: i.value.trim() || null }); toast('Guardado'); }); return i; };
  card.append(h('details', {}, h('summary', {}, 'Datos del embajador'),
    h('div', { class: 'row' }, campo('seguidores', 'Seguidores (ej: 12k)'), campo('codigo', 'Código o link propio')), h('div', { class: 'row' }, campo('beneficio', 'Qué recibe (producto, comisión…)'), campo('ultima', 'Última publicación', 'date')),
    h('small', {}, 'Se guarda al salir de cada campo.')));

  const nt = h('input', { placeholder: 'Anotar qué pasó (respuesta, publicación…)', 'aria-label': 'Anotar' });
  const anotar = () => { if (!nt.value.trim()) return; nota(e.id, 'nota', 'interno', nt.value.trim()); cambiar(e.id, { ultimo_contacto: ahora() }); toast('Anotado'); ruta(); };
  nt.addEventListener('keydown', ev => { if (ev.key === 'Enter') anotar(); });
  card.append(h('div', { class: 'row' }, nt, h('button', { class: 'sec', onclick: anotar }, 'Anotar')),
    h('div', { class: 'row' }, h('a', { class: 'btn sec', href: '#/hilo/' + e.id }, 'Conversación'), h('a', { class: 'btn sec', href: '#/empresa/' + e.id }, 'Ficha'), h('button', { class: 'sec', onclick: () => confirm('¿Sacar a ' + e.nombre + ' de embajadores?') && hacerEmbajador(e, true) }, 'Quitar')));
  return card;
}

function vEmbajadores(app, arg) {
  const tab = ['todos', 'hoy', 'candidatos', 'activos'].includes(arg) ? arg : 'todos', H = new Map(hilos().map(x => [x.e.id, x]));
  const todos = EMP.filter(enEmb), pend = embPendientes();
  const act = todos.filter(e => estadoEmb(e) === 'Activo'), cand = todos.filter(e => ['Candidato', 'Invitado'].includes(estadoEmb(e)));
  app.append(h('h2', {}, 'Embajadores de la marca'), h('small', { class: 'intro' }, 'La gente que representa a MXC: invitalos, seguí cada conversación y mantenelos activos.'),
    h('div', { class: 'kpis' }, kpi(todos.length, 'embajadores'), kpi(act.length, 'activos'), kpi(cand.length, 'candidatos e invitados'), kpi(pend.length, 'para mover hoy', pend.length ? 'warn' : '')));

  // agregar: uno que ya está en el CRM, o uno nuevo
  const q = h('input', { placeholder: 'Buscar en tus contactos para agregar…', 'aria-label': 'Buscar contacto' }), res = h('div');
  q.addEventListener('input', () => {
    const t = q.value.trim().toLowerCase(); res.replaceChildren(); if (t.length < 2) return;
    EMP.filter(e => !enEmb(e) && (e.nombre + ' ' + (e.instagram || '') + ' ' + (e.email || '')).toLowerCase().includes(t)).slice(0, 6)
      .forEach(e => res.append(h('button', { class: 'sec', style: 'width:100%;justify-content:flex-start;margin-top:6px', onclick: () => hacerEmbajador(e) }, e.nombre + (e.instagram ? ' · @' + e.instagram : '') + ' · ' + e.etapa)));
  });
  const nn = h('input', { placeholder: 'Nombre', 'aria-label': 'Nombre' }), ni = h('input', { placeholder: '@instagram', 'aria-label': 'Instagram' }), nt = h('input', { placeholder: 'Teléfono (opcional)', 'aria-label': 'Teléfono', inputmode: 'tel' });
  app.append(h('details', { class: 'card' }, h('summary', {}, [ico('heart', 18), ' Agregar embajador']), h('small', {}, 'Si ya está en el CRM:'), q, res,
    h('small', { style: 'display:block;margin-top:10px' }, 'Si es nuevo:'), nn, h('div', { class: 'row' }, ni, nt), h('button', { onclick: async ev => { const b = ev.currentTarget; if (b.disabled) return; b.disabled = true; try { await crearEmbajador(nn.value, ni.value, nt.value); } finally { b.disabled = false; } } }, 'Crear y agregar')));

  app.append(h('div', { class: 'row' }, [['todos', 'Todos (' + todos.length + ')'], ['hoy', 'Para hoy (' + pend.length + ')'], ['candidatos', 'Candidatos (' + cand.length + ')'], ['activos', 'Activos (' + act.length + ')']]
    .map(([k, n]) => h('a', { class: 'btn ' + (tab === k ? '' : 'sec'), href: '#/embajadores/' + k }, n))));
  const base = { todos, hoy: pend, candidatos: cand, activos: act }[tab].slice().sort((a, b) => { const pa = pasoEmb(a), pb = pasoEmb(b); return (pa ? pa.vence || '9' : '0').localeCompare(pb ? pb.vence || '9' : '0'); });
  if (!base.length) return app.append(vacio(todos.length ? 'No hay nadie en esta lista' : 'Todavía no cargaste embajadores. Agregá el primero arriba.', 'heart'));
  base.slice(0, 40).forEach(e => app.append(tarjetaEmb(e, H)));
  if (base.length > 40) app.append(h('p', { class: 'vacio' }, `Mostrando 40 de ${base.length}`));
}

Object.assign(VISTAS, { embajadores: vEmbajadores });
