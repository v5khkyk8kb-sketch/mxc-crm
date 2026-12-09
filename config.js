// Conexión a Supabase del CRM de MXC (proyecto mxc-crm, organización MXC, São Paulo). NO es el de Recover.
//   url = "Project URL"   ·   key = la clave PÚBLICA ("publishable": se puede compartir, va en la página). NUNCA la "secret".
//   Las funciones (WhatsApp, Instagram, Meta, Mercado Libre) se completan cuando se despliegan (fases 3 y 4): vacías = la app
//   no intenta mandar directo y ofrece copiar el texto.
window.MXC_CFG = {
  url: 'https://wmaxtlgqpvwgoyhpbzsn.supabase.co',
  mlUrl: '',   // web app del Apps Script de MXC (responder en Mercado Libre y mandar mails) · fase 3
  waUrl: '',   // https://wmaxtlgqpvwgoyhpbzsn.supabase.co/functions/v1/whatsapp-enviar · fase 3
  adsUrl: '',  // https://wmaxtlgqpvwgoyhpbzsn.supabase.co/functions/v1/meta-ads-metricas · fase 5
  igUrl: '',   // https://wmaxtlgqpvwgoyhpbzsn.supabase.co/functions/v1/instagram-metricas · fase 5
  metaUrl: '', // https://wmaxtlgqpvwgoyhpbzsn.supabase.co/functions/v1/meta-enviar · fase 3
  vapid: '',   // clave pública VAPID (avisos push) · fase 4
  key: 'sb_publishable_P0frEwzJMyjTYEs_V5DBjA_T1lslo_U'
};
