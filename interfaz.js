'use strict';
/* Interfaz viva (8/12): luz que sigue el cursor, tarjetas que se iluminan e inclinan, onda al tocar y cambio de pantalla suave.
   Un solo listener por tipo de evento (delegado) y con requestAnimationFrame: no carga el celular. */
(function () {
  const quieto = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const conMouse = window.matchMedia && matchMedia('(hover: hover) and (pointer: fine)').matches;
  const luz = document.createElement('div'); luz.id = 'luz'; luz.setAttribute('aria-hidden', 'true');
  document.addEventListener('DOMContentLoaded', () => document.body.prepend(luz));

  // --- mouse: luz de fondo + tarjeta / ítem del menú bajo el cursor ---
  let pend = null, actual = null, agendado = false;
  const BLANCO = '.card, .kpi, #menu-items a';
  if (conMouse && !quieto) {
    document.addEventListener('pointermove', ev => {
      if (ev.pointerType !== 'mouse') return;
      pend = ev; if (agendado) return; agendado = true;
      requestAnimationFrame(() => {
        agendado = false; const e = pend; pend = null; if (!e) return;
        document.body.classList.add('con-mouse');
        luz.style.setProperty('--mx', e.clientX + 'px'); luz.style.setProperty('--my', e.clientY + 'px');
        const t = e.target.closest && e.target.closest(BLANCO);
        if (actual && actual !== t) { actual.classList.remove('luz'); actual.style.removeProperty('--rx'); actual.style.removeProperty('--ry'); }
        actual = t; if (!t) return;
        const r = t.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
        t.style.setProperty('--x', x + 'px'); t.style.setProperty('--y', y + 'px'); t.classList.add('luz');
        if (t.classList.contains('kpi')) { t.style.setProperty('--ry', ((x / r.width) - .5) * 10 + 'deg'); t.style.setProperty('--rx', (.5 - (y / r.height)) * 10 + 'deg'); }
      });
    }, { passive: true });
    document.addEventListener('pointerleave', () => { document.body.classList.remove('con-mouse'); if (actual) actual.classList.remove('luz'); actual = null; });
  }

  // --- onda al tocar (dedo o mouse) ---
  if (!quieto) document.addEventListener('pointerdown', ev => {
    const b = ev.target.closest && ev.target.closest('button, .btn, #tabs a, #menu-items a, a.item, a.kpi');
    if (!b || b.disabled) return;
    const r = b.getBoundingClientRect(), d = Math.max(r.width, r.height) * 2.2, o = document.createElement('span');
    o.className = 'onda'; o.style.cssText = `width:${d}px;height:${d}px;left:${ev.clientX - r.left - d / 2}px;top:${ev.clientY - r.top - d / 2}px`;
    if (getComputedStyle(b).position === 'static') b.style.position = 'relative';
    let capa = b.querySelector(':scope > .ondas'); if (!capa) { capa = document.createElement('span'); capa.className = 'ondas'; capa.setAttribute('aria-hidden', 'true'); b.append(capa); }   // capa que recorta la onda: el botón no necesita overflow:hidden
    capa.append(o); setTimeout(() => o.remove(), 600);
  }, { passive: true });

  // --- celular: los textos de ayuda largos (.intro) se muestran en 2 renglones; un toque los abre o los cierra ---
  document.addEventListener('click', ev => { const t = ev.target.closest && ev.target.closest('.intro'); if (t) t.classList.toggle('abierta'); });

  // --- cambio de pantalla: las secciones entran suave (solo al cambiar de pantalla, no al tocar un botón) ---
  if (!quieto) window.addEventListener('hashchange', () => {
    const app = document.getElementById('app'); if (!app) return;
    app.classList.remove('entra'); void app.offsetWidth; app.classList.add('entra');
    clearTimeout(app._entra); app._entra = setTimeout(() => app.classList.remove('entra'), 700);
  });
})();
