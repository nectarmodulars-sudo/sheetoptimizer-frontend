/* site-config.js: the only file to change for the name, domain and keys.
   Loaded first on every page. Nothing secret goes here: visitors can read this file. */
window.SITE = (function () {
  var local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  var domain = 'sheetoptimizer.com';                   // domain, without https:// and www
  return {
    name: 'Sheet Optimizer',                                 // product name
    domain: domain,
    api: local ? 'http://' + location.hostname + ':3101' : 'https://api.' + domain,
    supabaseUrl: 'https://dulkajwmzplrrdbtrwuc.supabase.co',   // new Supabase project -> Settings -> API
    supabaseKey: 'sb_publishable_CxbxmXxOJ-DcUvCSP-kB5Q_OmSFn5sr',   // the publishable (anon) key, not the service key
    whatsapp: '+91 75077 44859',
    icon: 'data:image/svg+xml;base64,' + btoa('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><path d="M4 4h33v24H4zM4 32h15v28H4zM23 32h37v12H23zM23 48h22v12H23z" fill="#0F2742"/><path d="M41 4h19v24H41zM49 48h11v12H49z" fill="#FF8A2B"/></svg>')
  };
})();
// Puts the name, domain and WhatsApp link into the page: data-site="name", data-wa="message"
(function () {
  function fill() {
    document.querySelectorAll('[data-site]').forEach(function (el) { el.textContent = SITE[el.dataset.site] || ''; });
    document.querySelectorAll('[data-wa]').forEach(function (el) {
      el.href = 'https://wa.me/' + SITE.whatsapp.replace(/\D/g, '') + '?text=' + encodeURIComponent(el.dataset.wa);
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fill); else fill();
})();
