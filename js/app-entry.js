// ══ LINKS FROM THE LANDING PAGE ══
//   /app.html?login=1                    start Google sign-in
//   /app.html?buy=1&tier=<id>&months=<n>  open pricing on that plan
// Sign-in leaves the page, so the wish is kept and finished when the user is back.
(function(){
  'use strict';
  var KEY = 'opt_entry_intent';
  var q = new URLSearchParams(location.search);
  var fromUrl = {
    login: q.get('login') === '1',
    buy:   q.get('buy') || '',
    tier:  q.get('tier') || '',
    months: Number(q.get('months')) || 0
  };
  var urlHasIntent = fromUrl.login || fromUrl.buy;

  // Clean the address bar (keep ?code= for Supabase to finish sign-in).
  if (urlHasIntent && !q.get('code')) {
    ['login','buy','tier','months'].forEach(function(k){ q.delete(k); });
    var rest = q.toString();
    history.replaceState(null, '', location.pathname + (rest ? '?' + rest : '') + location.hash);
  }

  function saved(){
    try {
      var s = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (s && Date.now() - (s.t || 0) < 10 * 60 * 1000) return s;
    } catch (e) {}
    return null;
  }
  function save(i){ try { localStorage.setItem(KEY, JSON.stringify(Object.assign({}, i, { login: false, t: Date.now() }))); } catch (e) {} }
  function clear(){ try { localStorage.removeItem(KEY); } catch (e) {} }
  function wait(ms){ return new Promise(function(r){ setTimeout(r, ms); }); }

  async function session(){
    if (typeof supa === 'undefined' || !supa) return null;
    try { var r = await supa.auth.getSession(); return r.data.session; } catch (e) { return null; }
  }

  async function run(){
    var intent = urlHasIntent ? fromUrl : saved();
    if (!intent) return;
    var s = await session();
    var needsLogin = intent.login;

    if (needsLogin && !s) {
      save(intent);                 // finished after Google sends the user back
      if (typeof signInGoogle === 'function') signInGoogle();
      return;
    }
    clear();

    if (intent.buy && typeof openPricing === 'function') {
      if (intent.tier)   { try { _selectedTier = intent.tier; } catch (e) {} }
      if (intent.months) { try { _selectedMonths = intent.months; } catch (e) {} }
      openPricing();
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function(){ setTimeout(run, 300); });
  else setTimeout(run, 300);
})();
