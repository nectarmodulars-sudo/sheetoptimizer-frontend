// ══ PREMIUM / PLAN SYSTEM ══
// Plan fetched from API on load. Falls back to 'free' if API unavailable.
let PLAN = localStorage.getItem('opt_plan') || 'free';
let FEATURE_FLAGS = JSON.parse(localStorage.getItem('opt_flags')||'{}');
// Feature-set granted by the user's current plan (flag_key -> true).
// Empty for free users. Populated from /my-plan.
let PLAN_FEATURES = JSON.parse(localStorage.getItem('opt_plan_features')||'{}');

// Fetch /my-plan with retries. Returns server data, or null if every try failed.
// A signed-in user getting an anonymous answer (token not ready / expired)
// refreshes the session and retries instead of accepting 'free'.
let _planReqSeq = 0;
async function fetchMyPlan(){
  for(let attempt = 0; attempt < 4; attempt++){
    try {
      const res = await fetch(`${API_URL}/my-plan`, { headers: authHeader(), cache: 'no-store' });
      if(!res.ok) throw new Error('my-plan ' + res.status);
      const data = await res.json();
      if(CURRENT_SESSION && data.loggedIn === false){
        if(supa){
          const { data: r } = await supa.auth.refreshSession();
          if(r && r.session){ CURRENT_SESSION = r.session; CURRENT_USER = r.session.user; }
        }
        throw new Error('anonymous answer for signed-in user');
      }
      return data;
    } catch(e){
      console.warn('[plan] attempt', attempt + 1, e.message);
      if(attempt < 3) await new Promise(r => setTimeout(r, 2000 * (attempt + 1)));
    }
  }
  return null;
}

// Fetch plan + flags from server (non-blocking)
async function fetchPlanAndFlags(){
  const mySeq = ++_planReqSeq;
  try {
    const [data, flagsRes] = await Promise.all([
      fetchMyPlan(),
      fetch(`${API_URL}/flags`).catch(() => null)
    ]);
    if(mySeq !== _planReqSeq) return;   // a newer call is in charge; drop this stale answer
    if(data){
      const {plan, planExpiresAt, features} = data;
      PLAN = plan;
      PLAN_TIER_ID = data.tierId || null;
      PLAN_FEATURES = features || {};
      localStorage.setItem('opt_plan_features', JSON.stringify(PLAN_FEATURES));
      PLAN_EXPIRES_AT = planExpiresAt || null;
      localStorage.setItem('opt_plan', plan);
      const planEl = document.getElementById('hdr-user-plan');
      if(planEl) planEl.textContent = (plan||'free').toUpperCase();
      updateUpgradeBtn();
    }
    if(flagsRes && flagsRes.ok){
      FEATURE_FLAGS = await flagsRes.json();
      localStorage.setItem('opt_flags', JSON.stringify(FEATURE_FLAGS));
    }
    if(typeof Offcuts !== 'undefined') Offcuts.paint();
  } catch(e){ /* use cached values */ }
  // Resume a pending buy if the user just logged in via the Buy button.
  try {
    if(CURRENT_USER){
      const pend = JSON.parse(localStorage.getItem('opt_pending_buy')||'null');
      // Only honour a recent intent (10 min) to avoid stale reopens.
      if(pend && pend.tierId && (Date.now() - (pend.t||0) < 600000)){
        localStorage.removeItem('opt_pending_buy');
        _selectedTier   = pend.tierId;
        _selectedMonths = pend.months || 6;
        await openPricing();
        // Give the modal a tick to render, then start payment.
        setTimeout(()=>{ startPayment(); }, 400);
      } else if(pend){
        localStorage.removeItem('opt_pending_buy');
      }
    }
  } catch(e){}
}

const PREMIUM_FEATURES = {
  cutSequence:   { name: 'Cutting Sequence Diagram', plan: 'pro' },
  exportExcelFn: { name: 'Excel Export',             plan: 'pro' },
  exportCSVFn:   { name: 'CSV Export',               plan: 'pro' },
  exportLabels:  { name: 'Export Panel Labels',      plan: 'pro' },
  exportOrder:   { name: 'Export Laminate Order',    plan: 'pro' },
  costEstimation:{ name: 'Cost Estimation',          plan: 'pro' },
  edgeBanding:   { name: 'Edge Banding',             plan: 'pro' },
  reviewCheck:   { name: 'Review (Error Check)',     plan: 'pro' },
  priceBook:     { name: 'Material Price Book',      plan: 'free' },
  clients:       { name: 'Client Management',        plan: 'free' },
  projects:      { name: 'Save Projects',            plan: 'free' },
};

const FLAG_KEY_MAP = {
  exportExcelFn:    'exportExcel',
  exportCSVFn:      'exportCSV',
  exportLabels:     'exportLabels',
  cutSequence:      'cutSequenceTable',
  exportOrder:      'exportOrder',
  costEstimation:   'costEstimation',
  edgeBanding:      'edgeBanding',
  reviewCheck:      'reviewCheck',
};

function isPro(){ return PLAN && PLAN !== 'free'; }

// Feature access resolution (order matters):
// 1. Admin flag set to "free" → available to everyone (global override).
// 2. User's plan grants this specific feature → available.
// 3. Otherwise locked.
function hasFeature(flagKey){
  // 1. Admin global "free" override — available to everyone
  const flag = FEATURE_FLAGS && FEATURE_FLAGS[flagKey];
  if(flag === 'free' || flag === true) return true;
  if(flagKey === 'multipleCutLists') return hasFeature('projects');   // part of Save projects
  // 2. Granted only if the user's plan feature-set includes it.
  //    (Backend always returns a real tier feature-set for pro users,
  //     so there is no "empty = all-on" fallback — unchecked means locked.)
  if(isPro() && PLAN_FEATURES && PLAN_FEATURES[flagKey] === true) return true;
  // 3. Locked
  return false;
}

// Also show/hide upgrade button based on current plan
function toggleMobNav(){
  const nav = document.getElementById('mob-nav');
  nav.classList.toggle('open');
}

function updateUpgradeBtn(){
  ['hdr-upgrade-btn','mob-upgrade-btn'].forEach(id => {
    const b = document.getElementById(id);
    if(b) b.style.display = hasTopPlan() ? 'none' : '';
  });
}
// Nothing left to upgrade to: the plan has every feature
function hasTopPlan(){ return isPro() && tierFeatures().every(f => PLAN_FEATURES[f[0]] === true); }

function requirePro(featureKey, cb){
  const flagKey = FLAG_KEY_MAP[featureKey] || featureKey;
  if(hasFeature(flagKey)){ cb(); return; }
  const feat = PREMIUM_FEATURES[featureKey] || { name: featureKey };
  showUpgrade(feat.name);
}

function showUpgrade(featureName=''){
  // Open the pricing modal for everyone (logged in or not).
  openPricing(featureName);
}

// ══ PRICING & PAYMENTS (tier system) ══
let _selectedTier   = null;   // tier_id
let _selectedMonths = 6;      // duration toggle
let _tierData       = null;   // { tiers:[], pricing:[] }
let PLAN_TIER_ID = null;      // the user's plan
let PLAN_EXPIRES_AT = null;

// The gateable features, in display order. Must match admin OPT_FEATURES keys.
const TIER_FEATURE_LIST = [
  ['edgeBanding',      'Edge band effect'],
  ['exportLabels',     'Panel stickers print'],
  ['exportOrder',      'Export material order'],
  ['costEstimation',   'Cost estimation'],
  ['projects',         'Save projects'],
  ['pdfLogoHeader',    'PDF — Company logo'],
  ['pdfClientName',    'PDF — Client name'],
  ['pdfCompanyName',   'PDF — Company name'],
  ['pdfCustomText',    'PDF — Custom header'],
  ['cutSequenceTable', 'Cutting sequence badge'],
  ['reviewCheck',      'Review check'],
  ['manualEdit',       'Move pieces by hand'],
  ['offcuts',          'Offcut stock'],
  ['photoList',        'Photo to cut list'],
];
// Photo to cut list is only offered once the server is set up for it
function tierFeatures(){ return TIER_FEATURE_LIST.filter(f => f[0] !== 'photoList' || window.PHOTO_READY); }

async function openPricing(featureName=''){
  // Open for everyone — logged-out users can browse plans.
  // Login is only required at Buy (see startPayment).
  const sub = document.getElementById('pricing-sub');
  if(featureName && sub) sub.textContent = `"${featureName}" is a Pro feature. Choose a plan to unlock it.`;
  else if(sub) sub.textContent = 'One payment for the full period. No automatic renewal.';
  document.getElementById('pricing-modal').style.display = 'flex';
  await loadPricing();
}

function closePricing(){
  document.getElementById('pricing-modal').style.display = 'none';
}

async function loadPricing(){
  try {
    const res = await fetch(`${API_URL}/tiers`);
    if(!res.ok) throw new Error('tiers ' + res.status);
    _tierData = await res.json();
    if(!_tierData.tiers || !_tierData.tiers.length) return;

    const months = _pmMonths();
    if(months.length && !months.includes(_selectedMonths)) _selectedMonths = months.includes(6) ? 6 : months[0];
    renderPricing();
  } catch(e){
    console.error('loadPricing:', e);
    const w = document.getElementById('pricing-tiers');
    if(w) w.innerHTML = '<div style="padding:24px;text-align:center">Plans could not load. <button class="pm-btn" onclick="loadPricing()">Try again</button></div>';
  }
}

function _pmMonths(){ return [...new Set((_tierData.pricing||[]).map(p => p.months))].sort((a,b)=>a-b); }

function renderPricing(){
  const months = _pmMonths();
  const dur = document.getElementById('pricing-duration-toggle');
  if(dur) dur.style.display = months.length > 1 ? '' : 'none';
  renderDurationToggle(months);
  renderTierColumns();
}

function renderDurationToggle(months){
  const el = document.getElementById('pricing-duration-toggle');
  if(!el) return;
  const lbl = m => m === 12 ? '1 Year' : (m + ' Months');
  el.innerHTML = months.map(m =>
    `<button class="${m===_selectedMonths?'on active':''}" onclick="setDuration(${m})">${lbl(m)}</button>`
  ).join('');
}

function setDuration(m){
  _selectedMonths = m;
  renderPricing();
}

function priceFor(tierId, months){
  const row = (_tierData.pricing||[]).find(p => p.tier_id===tierId && p.months===months);
  return row ? Number(row.price_inr) : null;
}

const _inr = n => '₹' + Math.round(Number(n)).toLocaleString('en-IN');
const _durName = m => m === 12 ? '12 Months' : m + ' Months';

function renderTierColumns(){
  const wrap = document.getElementById('pricing-tiers');
  if(!wrap) return;
  const tiers = _tierData.tiers || [];
  if(!_selectedTier || !priceFor(_selectedTier, _selectedMonths)){
    const firstPriced = tiers.find(t => priceFor(t.tier_id, _selectedMonths) != null);
    _selectedTier = firstPriced ? firstPriced.tier_id : (tiers[0] && tiers[0].tier_id);
  }
  wrap.innerHTML = tiers.map((t, ti) => {
    const price = priceFor(t.tier_id, _selectedMonths);
    const f = t.features || {};
    const mine = PLAN === 'pro' && PLAN_TIER_ID === t.tier_id;
    const isBest = !!t.badge;
    const btn = mine ? `<button class="pm-btn" disabled>✓ Your plan</button>`
      : `<button class="pm-btn${isBest?' gold':''}"${price == null ? ' disabled' : ''} onclick="selectTier('${t.tier_id}');startPayment()">Choose plan</button>`;
    return `<div class="pm-card${isBest?' best':''}" id="tier-${t.tier_id}">
      ${t.badge ? `<span class="pm-pill">${esc(t.badge)}</span>` : ''}
      <div class="pm-name">${esc(t.name)} — ${_durName(_selectedMonths)}</div>
      <div class="pm-price">${price != null ? _inr(price) : '<span class="pm-na">Not available</span>'}</div>
      <div class="pm-per">${price != null ? _inr(price / _selectedMonths) + '/month' : '&nbsp;'}${t.subtitle ? ' · ' + esc(t.subtitle) : ''}</div>
      <ul class="pm-feats">${tierFeatures().map(x => `<li class="${f[x[0]] === true ? '' : 'off'}">${x[1]}</li>`).join('')}</ul>
      ${btn}
    </div>`;
  }).join('');
}

function selectTier(tierId){
  _selectedTier = tierId;
  document.querySelectorAll('#pricing-tiers .tier-col').forEach(el => {
    el.classList.toggle('selected', el.id === 'tier-'+tierId);
  });
}

// Asked before payment only while /admin, Settings says that plans are sold in one state. Gives back the state code, or null when closed.
const GST_STATES = {'35':'Andaman and Nicobar Islands','37':'Andhra Pradesh','12':'Arunachal Pradesh','18':'Assam','10':'Bihar','04':'Chandigarh','22':'Chhattisgarh','26':'Dadra and Nagar Haveli and Daman and Diu','07':'Delhi','30':'Goa','24':'Gujarat','06':'Haryana','02':'Himachal Pradesh','01':'Jammu and Kashmir','20':'Jharkhand','29':'Karnataka','32':'Kerala','38':'Ladakh','31':'Lakshadweep','23':'Madhya Pradesh','27':'Maharashtra','14':'Manipur','17':'Meghalaya','15':'Mizoram','13':'Nagaland','21':'Odisha','34':'Puducherry','03':'Punjab','08':'Rajasthan','11':'Sikkim','33':'Tamil Nadu','36':'Telangana','16':'Tripura','09':'Uttar Pradesh','05':'Uttarakhand','19':'West Bengal'};
function askState(price){
  return new Promise(done => {
    let old = ''; try { old = localStorage.getItem('opt_state') || ''; } catch(e){}
    const d = document.createElement('div');
    d.className = 'modal-overlay'; d.id = 'state-modal'; d.style.display = 'flex'; d.style.zIndex = 100000;
    d.innerHTML = `<form class="modal so-modal so-bill" role="dialog" aria-modal="true" aria-labelledby="st-t" novalidate>
      <div class="so-mh"><div class="modal-title" id="st-t">Where are you?</div><button type="button" class="btn btn-ghost" id="st-x" aria-label="Close">✕</button></div>
      <label for="st-state">State</label><select id="st-state"><option value="">Choose your state</option>${Object.entries(GST_STATES).sort((a,b)=>a[1]<b[1]?-1:1).map(([k,v])=>`<option value="${k}"${k===old?' selected':''}>${v}</option>`).join('')}</select>
      <div class="so-err" id="st-err" role="alert" hidden>Choose your state.</div>
      <div class="modal-btns"><button type="submit" class="btn btn-accent">Pay ₹${Number(price).toLocaleString('en-IN')}</button></div></form>`;
    document.body.appendChild(d);
    const sel = d.querySelector('#st-state'), end = v => { d.remove(); done(v); };
    d.querySelector('#st-x').onclick = () => end(null); sel.focus();
    d.onkeydown = e => { if(e.key === 'Escape') end(null); };
    d.querySelector('form').onsubmit = e => { e.preventDefault(); if(!sel.value){ d.querySelector('#st-err').hidden = false; sel.focus(); return; } try { localStorage.setItem('opt_state', sel.value); } catch(x){} end(sel.value); };
  });
}

async function startPayment(){
  if(!_selectedTier){ alert('Please select a plan.'); return; }
  const price = priceFor(_selectedTier, _selectedMonths);
  if(price == null){ alert('This plan is not available for the selected duration.'); return; }

  // Not logged in → stash selection, send to Google sign-in, resume after redirect.
  if(!CURRENT_USER){
    try {
      localStorage.setItem('opt_pending_buy', JSON.stringify({
        tierId: _selectedTier, months: _selectedMonths, t: Date.now()
      }));
    } catch(e){}
    signInGoogle();
    return;
  }

  try {
    let state = '';
    const set = await fetch(`${API_URL}/settings`, {cache:'no-store'}).then(r => r.json()).catch(() => ({}));
    if((set.settings || {}).onlyState){ state = await askState(price); if(!state) return; }
    const res = await fetch(`${API_URL}/payments/create-order`, {
      method:'POST',
      headers:{'Content-Type':'application/json', ...authHeader()},
      body: JSON.stringify({
        tierId:  _selectedTier,
        months:  _selectedMonths,
        state,
      })
    });
    const order = await res.json();
    if(!res.ok) throw new Error(order.error || 'Failed to create order');

    const tierObj = (_tierData.tiers||[]).find(t => t.tier_id===_selectedTier);
    const rzp = new Razorpay({
      key:         order.keyId,
      amount:      order.amount,
      currency:    order.currency,
      order_id:    order.orderId,
      name:        SITE.name,
      description: (tierObj?.name || 'Pro') + ' — ' + (_selectedMonths===12?'1 Year':_selectedMonths+' Months'),
      prefill:     { email: CURRENT_USER.email || '' },
      theme:       { color: '#0F2742' },
      handler: async function(response){
        await verifyPayment(response, order.orderId, order);
      },
    });
    rzp.open();
  } catch(e){
    alert('Error: ' + e.message);
  }
}

async function verifyPayment(response, orderId, order){
  try {
    const res = await fetch(`${API_URL}/payments/verify`, {
      method:'POST',
      headers:{'Content-Type':'application/json', ...authHeader()},
      body: JSON.stringify({
        razorpay_order_id:   orderId,
        razorpay_payment_id: response.razorpay_payment_id,
        razorpay_signature:  response.razorpay_signature,
      })
    });
    const result = await res.json();
    if(!res.ok) throw new Error(result.error || 'Verification failed');

    // Success — update local state
    if(window.SitePixel) SitePixel.track('Purchase', { value: ((order && order.amount) || 0) / 100, currency: (order && order.currency) || 'INR', content_name: 'Optimizer ' + _selectedTier + ' ' + _selectedMonths + 'm' });
    PLAN = 'pro';
    PLAN_EXPIRES_AT = result.expiresAt;
    localStorage.setItem('opt_plan', 'pro');
    const planEl = document.getElementById('hdr-user-plan');
    if(planEl) planEl.textContent = 'PRO';
    updateUpgradeBtn();
    closePricing();

    // Refresh plan from server
    await fetchPlanAndFlags();

    const expDate = new Date(result.expiresAt).toLocaleDateString('en-IN',{day:'2-digit',month:'short',year:'numeric'});
    alert(`🎉 Welcome to ${SITE.name}!\nYour plan is active until ${expDate}.`);
  } catch(e){
    alert('Payment verification failed: ' + e.message + '\nPlease contact support with your payment ID: ' + response.razorpay_payment_id);
  }
}
