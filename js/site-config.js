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
    icon: 'data:image/svg+xml;base64,' + btoa('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><rect width="40" height="40" rx="9" fill="#ECB22E"/><path d="M9 9h22v22H9zM9 17h22M18 17v14M18 24h13" fill="none" stroke="#2A0A2C" stroke-width="2.6" stroke-linejoin="round"/></svg>')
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
