import { $, $$, h, money, when, read, icon, vegMark, dietMark, api, toast, reveal, readImage } from './lib.js';

const main = $('#main'), modal = $('#modal'), modalBody = $('#modal-body');
const state = {
  config: {}, user: null, restaurants: [],
  cart: read('gather-cart', []), checkoutKey: null,
  filter: { cat: 'All', diet: { veg: false, mixed: false, nonveg: false }, open: false, q: '' },
  rest: null, queues: {}, poller: null, dash: { tab: 'orders' },
};
state.cart = Array.isArray(state.cart) ? state.cart.filter((l) => l && typeof l.itemId === 'string' && typeof l.restaurantId === 'string' && Number.isInteger(l.qty) && l.qty > 0 && l.qty <= 20 && Number.isFinite(l.unitMinor) && Array.isArray(l.modifiers)) : [];

const CATS = [['grid', 'All', ''], ['cup', 'Cafe', 'cafe'], ['spice', 'Misal', 'misal'], ['home', 'Thali', 'thali'], ['cup', 'Desserts', 'dessert'], ['bread', 'Bakery', 'bakery'], ['grill', 'Grills', 'grill']]
const CRAVE = [['Misal pav', 'Misal', '/assets/crave/misal.jpg'], ['Parsi and Irani cafes', 'Cafe', '/assets/crave/cafe.jpg'], ['Thali and veg', 'Thali', '/assets/crave/thali.jpg'], ['Mastani and sweets', 'Desserts', '/assets/crave/mastani.jpg'], ['Grills', 'Grills', '/assets/crave/grills.jpg'], ['Bakery', 'Bakery', '/assets/crave/bakery.jpg']];
const AREA_ICON = { camp: 'fort', 'sadashiv peth': 'temple', 'koregaon park': 'tree', aundh: 'tower', baner: 'hill', kothrud: 'home', 'fc road': 'cap', 'mg road': 'bag', wakad: 'tower', 'karve road': 'road', 'sassoon road': 'hosp', 'dhole patil road': 'road', 'east street': 'store', 'moledina road': 'road', 'apte road': 'cap', bibwewadi: 'leaf' };
const areaIcon = (n) => AREA_ICON[String(n).toLowerCase()] || 'pin';
const catCount = (cat) => { const c = CATS.find((x) => x[1] === cat); return state.restaurants.filter((r) => c && (c[2] ? (r.cuisine || []).join(' ').toLowerCase().includes(c[2]) : true)).length; };;
const cuisineIcon = (r) => { const c = (r.cuisine || []).join(' ').toLowerCase(); return c.includes('pizza') ? 'pizza' : c.includes('burger') ? 'burger' : c.includes('cafe') ? 'cup' : c.includes('bak') ? 'bread' : c.includes('grill') ? 'grill' : c.includes('misal') ? 'spice' : c.includes('south') ? 'bowl' : r.veg ? 'leaf' : 'store'; };
const typeLabel = { pizza: 'Pizza', drink: 'Drinks', side: 'Sides', dessert: 'Desserts', parcel_service: 'Parcels' };
const itemCat = (i) => i.category || typeLabel[i.type] || 'Menu';
const orderable = (r) => (r.itemCount || 0) > 0;
const stageLabel = { PENDING: 'Confirming', CONFIRMED: 'Confirmed', PREPARING: 'Cooking', READY: 'Ready', OUT_FOR_DELIVERY: 'On the way', DELIVERED: 'Delivered', CANCELLED: 'Cancelled' };
const STAGES = [['CONFIRMED', 'check'], ['PREPARING', 'pan'], ['READY', 'box'], ['OUT_FOR_DELIVERY', 'bike'], ['DELIVERED', 'home']];

/* ---------- favorites, delivery preferences, reviews ---------- */
const PREF_LABELS = { leave_door: 'Leave at the door', no_bell: "Don't ring the doorbell", leave_guard: 'Leave with the guard', hand_over: 'Hand it to me', call_arrival: 'Call when you arrive', no_call: "Don't call me", no_cutlery: 'No cutlery' };
const PREF_ORDER = ['leave_door', 'no_bell', 'leave_guard', 'hand_over', 'call_arrival', 'no_call', 'no_cutlery'];
const prefTags = (p) => { const d = (p?.delivery || []).filter((x) => PREF_LABELS[x]); return d.length || p?.note ? `<div class="prefln">${d.map((x) => `<span class="tag wait">${h(PREF_LABELS[x])}</span>`).join('')}${p?.note ? `<span class="tag wait">${h(p.note)}</span>` : ''}</div>` : ''; };
const prefsForm = (p = {}) => { const d = new Set(p.delivery || []); return `<fieldset class="og"><legend>${icon('bike', 18)}Delivery preferences</legend>${PREF_ORDER.map((k) => `<label class="opt2"><span><input type="checkbox" name="pref" value="${k}" ${d.has(k) ? 'checked' : ''}>${h(PREF_LABELS[k])}</span></label>`).join('')}<label class="fld"><span>${icon('edit', 18)}Delivery note <small class="opt">Optional</small></span><input name="prefnote" maxlength="200" placeholder="For example: the gate is shared with the next house" value="${h(p.note || '')}"></label></fieldset>`; };
const readPrefs = (form) => ({ delivery: $$('input[name=pref]:checked', form).map((i) => i.value), note: String(form.elements.prefnote?.value || '').slice(0, 200), payment: $('input[name=paypref]:checked', form)?.value || state.user?.prefs?.payment || 'mock' });
function bindPrefs(form) { $$('input[name=pref]', form).forEach((i) => i.addEventListener('change', () => { if (!i.checked) return; const other = i.value === 'call_arrival' ? 'no_call' : i.value === 'no_call' ? 'call_arrival' : null; const o = other && $(`input[name=pref][value="${other}"]`, form); if (o) o.checked = false; })); }
async function savePrefs(form) { const d = await api('/me/prefs', { method: 'PUT', body: readPrefs(form) }); state.user = { ...state.user, prefs: d.prefs }; }
const PREF_ICONS = { leave_door: 'door', no_bell: 'bellx', leave_guard: 'users', hand_over: 'user', call_arrival: 'phone', no_call: 'phonex', no_cutlery: 'cutlery' };
const prefsCards = (p = {}) => {
  const d = new Set(p.delivery || []), pages = [];
  for (let i = 0; i < PREF_ORDER.length; i += 3) pages.push(PREF_ORDER.slice(i, i + 3));
  return `<fieldset class="og"><legend>${icon('bike', 18)}Delivery preferences</legend><div class="pfwrap"><button type="button" class="pfar hid" id="pfprev" aria-label="Previous options">${icon('back', 16)}</button><div class="pfview"><div class="pfcs" id="pfcs">${pages.map((pg) => `<div class="pfpage">${pg.map((k) => `<label class="pfc ${d.has(k) ? 'on' : ''}"><input type="checkbox" name="pref" value="${k}" ${d.has(k) ? 'checked' : ''} hidden><span class="pfi">${icon(PREF_ICONS[k] || 'check', 22)}</span><span class="pfl">${h(PREF_LABELS[k])}</span><i class="ck">${icon('check', 14)}</i></label>`).join('')}</div>`).join('')}</div></div><button type="button" class="pfar ${pages.length > 1 ? '' : 'hid'}" id="pfnext" aria-label="More delivery options">${icon('arrow', 16)}</button></div></fieldset>`;
};
function bindPrefCards(form) {
  const strip = $('#pfcs', form); if (!strip) return;
  const pages = Math.ceil(PREF_ORDER.length / 3); let page = 0;
  const show = () => { strip.style.transform = `translateX(-${page * 100}%)`; $('#pfprev', form)?.classList.toggle('hid', page === 0); $('#pfnext', form)?.classList.toggle('hid', page >= pages - 1); };
  $('#pfprev', form).onclick = () => { page = Math.max(0, page - 1); show(); };
  $('#pfnext', form).onclick = () => { page = Math.min(pages - 1, page + 1); show(); };
  $$('input[name=pref]', form).forEach((i) => i.addEventListener('change', () => {
    i.closest('.pfc').classList.toggle('on', i.checked);
    if (!i.checked) return;
    const other = i.value === 'call_arrival' ? 'no_call' : i.value === 'no_call' ? 'call_arrival' : null;
    const o = other && $(`input[name=pref][value="${other}"]`, form);
    if (o) { o.checked = false; o.closest('.pfc').classList.remove('on'); }
  }));
  show();
}
const favs = () => new Set(state.user?.favorites || []);
const heartBtn = (id, inline = false) => { const has = favs().has(id); return state.user ? `<button type="button" class="favb ${inline ? 'in ' : ''}${has ? 'on' : ''}" data-fav="${h(id)}" aria-pressed="${has}" aria-label="${has ? 'Remove from favorites' : 'Save to favorites'}">${icon('heart', 20)}</button>` : `<a class="favb ${inline ? 'in' : ''}" href="#account" aria-label="Sign in to save favorites">${icon('heart', 20)}</a>`; };
function bindFavs(root, after) {
  $$('[data-fav]', root).forEach((b) => b.onclick = async (ev) => {
    ev.preventDefault(); ev.stopPropagation();
    const id = b.dataset.fav, has = favs().has(id); b.disabled = true;
    try {
      const d = await api(`/me/favorites/${encodeURIComponent(id)}`, { method: has ? 'DELETE' : 'PUT', body: {} });
      state.user.favorites = d.favorites;
      $$(`[data-fav="${id}"]`).forEach((x) => { x.classList.toggle('on', !has); x.setAttribute('aria-pressed', String(!has)); x.setAttribute('aria-label', !has ? 'Remove from favorites' : 'Save to favorites'); });
      toast(has ? 'Removed from favorites' : 'Saved to favorites'); after?.(id);
    } catch (err) { toast(err.message, 'bad'); }
    b.disabled = false;
  });
}
async function loadMyReviews() { if (!state.user) return {}; try { state.reviews = (await api('/me/reviews')).reviews || {}; } catch { state.reviews = state.reviews || {}; } return state.reviews; }
const starsRow = (r, sz = 14) => `<span class="strs">${[1, 2, 3, 4, 5].map((n) => icon('star', sz).replace('<svg ', `<svg class="${n <= r ? 'on' : ''}" `)).join('')}</span>`;
const reviewListHtml = (d, empty) => `${d.count ? `<p class="hint" style="margin:0 0 14px">${d.avg} average across ${d.count} review${d.count === 1 ? '' : 's'}.</p>` : ''}${d.count ? d.reviews.map((r) => `<div class="rvi"><div class="rvh"><b>${h(r.name)}</b>${starsRow(r.rating)}<small>${when(r.updatedAt)}</small></div>${r.text ? `<p>${h(r.text)}</p>` : ''}</div>`).join('') : `<p class="hint">${empty}</p>`}`;
function reviewFormHtml(o, rv) {
  return `<div class="rvw"><h3>${icon('star', 20)}${rv ? `Your review of ${h(o.restaurantName || 'this order')}` : `Rate ${h(o.restaurantName || 'this order')}`}</h3><div class="stars" role="radiogroup" aria-label="Your rating">${[1, 2, 3, 4, 5].map((n) => `<button type="button" class="str ${rv && n <= rv.rating ? 'on' : ''}" data-star="${n}" role="radio" aria-checked="${rv?.rating === n}" aria-label="${n} star${n > 1 ? 's' : ''}">${icon('star', 26)}</button>`).join('')}</div><textarea id="rtext" maxlength="600" rows="3" aria-label="Review text" placeholder="How was the food and the delivery? Optional.">${h(rv?.text || '')}</textarea><p class="err" id="rverr" role="alert"></p><div class="rvacts"><button class="btn sm" id="rvsave">${rv ? 'Update review' : 'Post review'}</button>${rv ? `<button type="button" class="btn sm sec rvdel" id="rvdel">${icon('trash', 16)}Delete review</button>` : ''}</div></div>`;
}
function bindReview(root, orderId, done) {
  let rating = state.reviews?.[orderId]?.rating || 0;
  const paint = () => $$('.str', root).forEach((b) => { const on = Number(b.dataset.star) <= rating; b.classList.toggle('on', on); b.setAttribute('aria-checked', String(Number(b.dataset.star) === rating)); });
  $$('.str', root).forEach((b) => b.onclick = () => { rating = Number(b.dataset.star); paint(); });
  paint();
  $('#rvsave', root).onclick = async (ev) => {
    const b = ev.currentTarget; b.disabled = true;
    try {
      if (!rating) throw new Error('Choose a star rating first.');
      const d = await api(`/orders/${orderId}/review`, { method: 'POST', body: { rating, text: $('#rtext', root).value } });
      state.reviews = { ...(state.reviews || {}), [orderId]: d.review };
      toast('Review saved'); done?.(d.review);
    } catch (err) { $('#rverr', root).textContent = err.message; b.disabled = false; }
  };
  const del = $('#rvdel', root);
  if (del) del.onclick = async () => {
    // Two-tap confirm for the destructive action, inline so no modal juggling.
    if (del.dataset.arm !== '1') {
      del.dataset.arm = '1'; del.innerHTML = `${icon('trash', 16)}Tap again to delete`;
      setTimeout(() => { if (del.isConnected) { del.dataset.arm = ''; del.innerHTML = `${icon('trash', 16)}Delete review`; } }, 3500);
      return;
    }
    del.disabled = true;
    try {
      await api(`/orders/${orderId}/review`, { method: 'DELETE', body: {} });
      const next = { ...(state.reviews || {}) }; delete next[orderId]; state.reviews = next;
      toast('Review deleted'); done?.(null);
    } catch (err) { $('#rverr', root).textContent = err.message; del.disabled = false; }
  };
}
async function loadReviewsFor(id) {
  try {
    const d = await api(`/restaurants/${encodeURIComponent(id)}/reviews`), el = $('#rvs');
    if (!el || !location.hash.startsWith('#r/')) return;
    el.innerHTML = `<section class="more" style="margin-top:44px"><div class="sech">${icon('star', 26)}Reviews</div>${reviewListHtml(d, 'No reviews yet. Delivered orders can be reviewed from the order page or the orders list.')}</section>`;
    reveal(el);
  } catch { /* reviews are optional */ }
}


/* ---------- cart ---------- */
const cartCount = () => state.cart.reduce((n, l) => n + l.qty, 0);
const cartTotal = () => state.cart.reduce((n, l) => n + l.qty * l.unitMinor, 0);
const gstOf = (n) => Math.round(n * 0.05);
const cartRest = () => state.cart[0] ? { id: state.cart[0].restaurantId, name: state.cart[0].restaurantName } : null;
function persist() {
  localStorage.setItem('gather-cart', JSON.stringify(state.cart));
  $('#cart-button').innerHTML = `${icon('bag', 20)}<span>Cart</span><i>${cartCount()}</i>`;
  state.checkoutKey = null;
}
function addLine(item, rest, modifiers, qty, unitMinor) {
  const signature = JSON.stringify({ itemId: item._id, modifiers });
  const old = state.cart.find((l) => l.signature === signature);
  if (old) old.qty = Math.min(20, old.qty + qty);
  else state.cart.push({ signature, itemId: item._id, name: item.name, restaurantId: rest._id, restaurantName: rest.name, modifiers, qty, unitMinor, veg: (item.tags || []).includes('veg') });
  persist();
}
function guardRestaurant(rest, go) {
  const cr = cartRest();
  if (!cr || cr.id === rest._id) return go();
  openModal(`<h2>Start a new cart?</h2><p class="hint">Your cart has items from ${h(cr.name)}. A cart holds one restaurant at a time.</p><div class="mb"><button class="btn sec" id="keep">Keep it</button><button class="btn" id="swap">Start new</button></div>`);
  $('#keep').onclick = () => modal.close();
  $('#swap').onclick = () => { state.cart = []; persist(); modal.close(); go(); };
}
function lineSimple(item) { return state.cart.find((l) => l.signature === JSON.stringify({ itemId: item._id, modifiers: [] })); }
const needsChoices = (i) => i.type === 'drink' || (i.modifierGroups || []).length > 0;

function openModal(html) { modalBody.innerHTML = html; if (!modal.open) modal.showModal(); }
$('#modal-x').innerHTML = icon('x', 18);
$('#modal-x').addEventListener('click', () => modal.close());
modal.addEventListener('click', (ev) => { if (ev.target === modal) { const r = modal.getBoundingClientRect(); if (ev.clientX < r.left || ev.clientX > r.right || ev.clientY < r.top || ev.clientY > r.bottom) modal.close(); } });

/* ---------- shell ---------- */
function drawChip(page) {
  const a = selAddr(), p = curLoc(), chip = $('#locchip'), acc = $('#accbtn'); if (!chip || !acc) return;
  chip.innerHTML = `${icon(a ? addrLabelIcon(a.label) : 'pin', 18)}<span>${h(a ? a.label : (p?.area || p?.city || 'Set location'))}</span>`;
  chip.title = 'Choose where your food goes';
  acc.innerHTML = state.user ? `<b>${h((state.user.name || state.user.email || '?').trim().charAt(0).toUpperCase())}</b>` : icon('user', 22);
  acc.setAttribute('aria-label', state.user ? 'Account and settings' : 'Sign in');
  acc.classList.toggle('on', page === 'account' || page === 'settings');
  chip.onclick = () => toggleLocMenu();
  acc.onclick = () => toggleAccMenu();
}
function toggleAccMenu() {
  if (!state.user) { location.hash = 'account'; return; }
  let menu = $('#accmenu');
  if (menu?.classList.contains('open')) { menu.classList.remove('open'); return; }
  if (!menu) {
    menu = document.createElement('div'); menu.id = 'accmenu'; menu.setAttribute('role', 'menu'); document.body.appendChild(menu);
    document.addEventListener('click', (ev) => { if (menu.classList.contains('open') && !menu.contains(ev.target) && !ev.target.closest('#accbtn')) menu.classList.remove('open'); });
    addEventListener('keydown', (ev) => { if (ev.key === 'Escape') menu.classList.remove('open'); });
  }
  const item = (href, ic, label) => `<a class="am-item" role="menuitem" href="${href}">${icon(ic, 20)}<span>${label}</span></a>`;
  menu.innerHTML = `<div class="am-sec"><div class="am-lab">Activity</div>${item('#favorites', 'heart', 'My favorites')}</div>`
    + `<div class="am-sep"></div><div class="am-sec"><div class="am-lab">Addresses</div>${item('#account', 'pin', 'Saved addresses')}</div>`
    + `<div class="am-sep"></div><div class="am-sec"><div class="am-lab">Account</div>${item('#settings', 'gear', 'Settings')}<button type="button" class="am-item danger" role="menuitem" id="am-out">${icon('logout', 20)}<span>Sign out</span></button></div>`;
  const r = $('#accbtn').getBoundingClientRect();
  menu.style.top = `${r.bottom + 8}px`;
  menu.style.right = `${Math.max(12, innerWidth - r.right - 10)}px`;
  requestAnimationFrame(() => menu.classList.add('open'));
  $$('#accmenu a.am-item').forEach((x) => x.addEventListener('click', () => menu.classList.remove('open')));
  $('#am-out').onclick = async () => { menu.classList.remove('open'); await api('/auth/logout', { method: 'POST', body: {} }); state.user = null; localStorage.setItem('gather-logout', String(Date.now())); shell('account'); location.hash = 'account'; };
}
function useCurrentLocation() {
  const chip = $('#locchip');
  if (!navigator.geolocation) { toast('Location is not available on this device.', 'bad'); return; }
  chip.classList.add('busy');
  navigator.geolocation.getCurrentPosition(async (g) => {
    const q = { lat: g.coords.latitude, lng: g.coords.longitude };
    try { const r = await api(`/geo/reverse?lat=${q.lat}&lng=${q.lng}`); q.area = r.area; q.city = r.city; q.line = r.line; } catch { /* keep the pin only */ }
    saveSelAddr(null); saveHere(q); chip.classList.remove('busy'); drawChip(); dispatchEvent(new Event('gather:here'));
  }, () => { chip.classList.remove('busy'); toast('Could not get your location. Allow location access and try again.', 'bad'); }, { enableHighAccuracy: false, timeout: 10000 });
}
function flyToCart(fromEl) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const cart = $('#cart-button'); if (!fromEl || !cart) return;
  const a = fromEl.getBoundingClientRect(); const b = cart.getBoundingClientRect();
  const dot = document.createElement('div'); dot.className = 'flydot';
  dot.style.left = `${a.left + a.width / 2}px`; dot.style.top = `${a.top + a.height / 2}px`;
  document.body.appendChild(dot);
  const dx = b.left + b.width / 2 - (a.left + a.width / 2); const dy = b.top + b.height / 2 - (a.top + a.height / 2);
  const an = dot.animate([
    { transform: 'translate(0,0) scale(1)', opacity: 1, offset: 0 },
    { transform: `translate(${dx * 0.55}px,${dy - 90}px) scale(.8)`, opacity: 1, offset: 0.55 },
    { transform: `translate(${dx}px,${dy}px) scale(.4)`, opacity: 0.9, offset: 1 },
  ], { duration: 450, easing: 'cubic-bezier(.3,.7,.4,1)' });
  an.onfinish = () => { dot.remove(); cart.classList.remove('pop'); void cart.offsetWidth; cart.classList.add('pop'); };
}

function toggleLocMenu() {
  let menu = $('#locmenu');
  if (menu?.classList.contains('open')) { menu.classList.remove('open'); return; }
  if (!menu) {
    menu = document.createElement('div'); menu.id = 'locmenu'; document.body.appendChild(menu);
    document.addEventListener('click', (ev) => { if (menu.classList.contains('open') && !menu.contains(ev.target) && !ev.target.closest('#locchip')) menu.classList.remove('open'); });
    addEventListener('keydown', (ev) => { if (ev.key === 'Escape') menu.classList.remove('open'); });
  }
  const sel = selAddr(), addrs = state.user?.addresses || [];
  menu.innerHTML = `<div class="lm-head">${icon('pin', 16)}Deliver to</div>`
    + (addrs.length ? addrs.map((a) => `<button type="button" class="lm-item ${sel?.id === a.id ? 'on' : ''}" data-addr="${h(a.id)}">${icon(addrLabelIcon(a.label), 20)}<span><b>${h(a.label)}</b><small>${h(a.line)}</small></span>${sel?.id === a.id ? `<i class="ck">${icon('check', 18)}</i>` : ''}</button>`).join('') : (state.user ? `<p class="lm-none">No saved addresses yet.</p>` : ''))
    + `<button type="button" class="lm-item ${!sel ? 'on' : ''}" data-cur="1">${icon('navi', 20)}<span><b>Use my current location</b><small>GPS pin</small></span>${!sel ? `<i class="ck">${icon('check', 18)}</i>` : ''}</button>`
    + (state.user ? `<a class="lm-item" href="#account">${icon('plus', 20)}<span><b>Add a new address</b><small>Saved to your account</small></span></a>` : `<a class="lm-item" href="#account">${icon('user', 20)}<span><b>Sign in</b><small>To save your addresses</small></span></a>`);
  const r = $('#locchip').getBoundingClientRect();
  menu.style.top = `${r.bottom + 8}px`;
  menu.style.right = `${Math.max(12, innerWidth - r.right - 10)}px`;
  menu.classList.add('open');
  $$('#locmenu [data-addr]').forEach((b) => b.onclick = () => {
    const a = (state.user?.addresses || []).find((x) => x.id === b.dataset.addr); if (!a) return;
    menu.classList.remove('open'); pickAddr(a); toast(`Delivering to ${a.label}`);
  });
  menu.querySelector('[data-cur]').onclick = () => { menu.classList.remove('open'); useCurrentLocation(); };
  $$('#locmenu a.lm-item').forEach((x) => x.addEventListener('click', () => menu.classList.remove('open')));
}
function shell(page) {
  const tabs = [['#home', 'home', 'pin', 'Places'], ['#orders', 'orders', 'receipt', 'Orders']];
  if (state.user?.role === 'business') tabs.push(['#business/dashboard', 'dashboard', 'store', 'My restaurant']);
  else tabs.push(['#business', 'business', 'store', 'For restaurants']);
  tabs.push(['#account', 'account', 'user', state.user ? 'Account' : 'Sign in']);
  const html = tabs.map(([href, key, ic, label]) => `<a href="${href}" class="${page === key ? 'on' : ''}">${icon(ic, 20)}${label}</a>`).join('');
  $('#tabs').innerHTML = tabs.filter((t) => t[1] !== 'account').map(([href, key, ic, label]) => `<a href="${href}" class="${page === key ? 'on' : ''}">${icon(ic, 20)}${label}</a>`).join('');
  drawChip(page);
  $('#tabbar').innerHTML = html.replace(/>For restaurants</g, '>Restaurants<').replace(/>My restaurant</g, '>Mine<');
  $('#top').classList.toggle('sc', scrollY > 8);
}
addEventListener('scroll', () => $('#top').classList.toggle('sc', scrollY > 8), { passive: true });
$('#cart-button').addEventListener('click', () => { location.hash = 'cart'; });

/* ---------- receipt ---------- */
function railHtml(stage) {
  const idx = STAGES.findIndex((s) => s[0] === stage);
  return `<div class="rail">${STAGES.map(([s, ic], i) => `${i ? `<s class="${i <= idx ? 'd' : ''}"></s>` : ''}<div class="st"><b class="${i < idx ? 'd' : i === idx ? 'c' : ''}">${icon(i < idx ? 'check' : ic, 16)}</b><em>${stageLabel[s]}</em></div>`).join('')}</div>`;
}
const addrPlace = (o) => {
  const a = o.address || {};
  const saved = (state.user?.addresses || []).find((x) => Number.isFinite(x.lat) && Number.isFinite(a.lat) && Math.abs(x.lat - a.lat) < 0.0005 && Math.abs(x.lng - a.lng) < 0.0005);
  if (saved) return saved.label;
  return (a.line || '').split(',').slice(0, 2).join(',');
};
function receiptHtml({ lines, total, stage, flat = false, head, rail = true, extra = '', eta = false, tax = null, group = null }) {
  return `<div class="rc ${flat ? 'flat' : ''}"><div class="h"><span>${icon('receipt', 16)} ${h(head || 'RECEIPT')}</span>${group ? `<span class="tag" style="margin-left:auto;gap:5px;letter-spacing:0">${icon('users', 13)}Group order · ${group.shares.length}</span>` : ''}${eta ? '<span id="reta" class="heta" hidden></span>' : ''}</div>${lines.length ? lines.map((l) => `<div class="r"><span>${l.veg === undefined ? '' : vegMark(l.veg)}${l.qty} × ${h(l.name)}</span><b>${money(l.qty * l.unitMinor)}</b></div>`).join('') : `<div class="r" style="justify-content:center;color:var(--mut);padding:14px 0 8px">nothing here, yet</div>`}${tax != null ? `<div class="r gst"><span>GST</span><b>${money(tax)}</b></div>` : ''}<div class="tot"><span>Total</span><span>${money(total)}</span></div>${extra}${rail ? railHtml(stage) : ''}</div>`;
}

/* ---------- kitchen queue ---------- */
const modLabel = (items, itemId, m) => { const it = (items || []).find((i) => i._id === itemId); const g = (it?.modifierGroups || []).find((x) => x.name === m.group); const o = g?.options.find((x) => x.id === m.optionId); const size = it?.sizes?.find((z) => String(z.ml) === m.optionId); return o ? o.label : size ? `${size.ml} ml` : String(m.optionId).replace(/[-_]/g, ' ').replace(/^./, (c) => c.toUpperCase()); };
const queueOf = (id) => state.queues[id] || null;
const queueText = (q) => !q ? '' : q.ahead === 0 ? 'No wait' : `${q.ahead} ${q.ahead === 1 ? 'order' : 'orders'} ahead`;
async function loadQueues() { try { state.queues = (await api('/queues')).queues || {}; } catch { /* the queue line is simply left out */ } }

/* ---------- home ---------- */
const dietOfR = (r) => r.diet || (r.veg ? 'veg' : 'non-veg');
function matches(r) {
  const f = state.filter, c = CATS.find((x) => x[1] === f.cat);
  if (c && c[2] && !(r.cuisine || []).join(' ').toLowerCase().includes(c[2])) return false;
  const ds = [f.diet.veg && 'veg', f.diet.mixed && 'mixed', f.diet.nonveg && 'non-veg'].filter(Boolean);
  if (ds.length && !ds.includes(dietOfR(r))) return false;
  if (f.open && !orderable(r)) return false;
  if (f.q && !`${r.name} ${(r.cuisine || []).join(' ')} ${r.area}`.toLowerCase().includes(f.q.toLowerCase())) return false;
  return true;
}
function tileFor(r) {
  if (r.image) return `<div class="ph photo" role="img" aria-label="${h(r.name)}" style="background-image:url('${h(r.image)}')"></div>`;
  if (r.logo) return `<div class="ph brand"><img src="${h(r.logo)}" alt="${h(r.name)} logo" loading="lazy"></div>`;
  return `<div class="ph tile" aria-hidden="true">${h(r.name.trim()[0] || 'g').toUpperCase()}</div>`;
}
function ratingChip(r) { return r.rating ? `<span class="rt" title="${h(r.ratingCount.toLocaleString('en-IN'))} ratings on ${h(r.ratingSource || 'magicpin')}">${icon('star', 14)}${r.rating.toFixed(1)}<small>${r.ratingCount >= 1000 ? (r.ratingCount / 1000).toFixed(1).replace('.0', '') + 'k' : r.ratingCount}</small></span>` : ''; }
const km = (m) => m >= 1000 ? `${(m / 1000).toFixed(m >= 10000 ? 0 : 1)} km` : `${Math.round(m)} m`;
const etaOf = (r) => state.etas?.[r._id] || null;
const etaChip = (r, fallback) => { const e = etaOf(r); return e ? `<span title="Kitchen time plus ${e.source === 'tomtom' ? 'live traffic' : 'estimated'} ride">${icon('clock', 16)}${e.totalMin} min · ${km(e.distanceM)}</span>` : fallback ? `<span>${icon('clock', 16)}${fallback} min</span>` : ''; };
const mapsLink = (r) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(r.lat != null && r.lng != null && !r.address ? `${r.lat},${r.lng}` : `${r.name}, ${r.address ? r.address : r.area + ", Pune"}`)}`;
const mapsBtn = (r, label = 'View in Maps') => `<a class="btn sec sm mapsb" href="${mapsLink(r)}" target="_blank" rel="noopener">${icon('navi', 18)}${label}</a>`;
async function loadEtas() {
  const p = curLoc(); if (!p) return;
  try { state.etas = (await api(`/eta/batch?lat=${p.lat}&lng=${p.lng}`)).etas || {}; } catch { /* cards keep the kitchen time */ }
}
addEventListener('gather:here', async () => { await loadEtas(); if ($('#places')) renderResults(); const id = state.rest?.rest?._id; if (id && location.hash.startsWith('#r/')) renderRestaurant(id); });
function cardHtml(r) {
  const q = queueOf(r._id), eta = q ? q.etaMin : r.prepMinutes;
  return `<div class="cardw rv"><a href="#r/${h(r._id)}" class="card"><div class="phw">${tileFor(r)}${ratingChip(r)}</div><span class="ic2">${icon(cuisineIcon(r), 20)}${h((r.cuisine || [])[0] || 'Kitchen')}</span>${orderable(r) ? '' : `<span class="soon">${icon('clock', 16)}Soon</span>`}<div class="bd"><div><h3>${h(r.name)}</h3><div class="cuis">${h((r.cuisine || []).join(', '))} · ${h(r.area)}</div><div class="meta">${etaChip(r, eta)}${r.costForTwo ? `<span>${icon('tag', 16)}${money(r.costForTwo)} for two</span>` : ''}${q && orderable(r) && q.ahead ? `<span class="qn busy">${icon('receipt', 16)}${q.ahead} ahead</span>` : ''}<span>${dietMark(dietOfR(r))}</span></div></div><span class="go">${icon('arrow', 20)}</span></div></a>${heartBtn(r._id)}</div>`;
}
function ffHtml(r) {
  return `<a href="#r/${h(r._id)}" class="ffc rv"><div class="lg"><img src="${h(r.logo)}" alt="" loading="lazy"></div><span>${h(r.name)}<small>${h((r.cuisine || [])[0] || '')}</small></span></a>`;
}
function renderResults() {
  const list = state.restaurants.filter(matches), fast = list.filter((r) => r.logo && !r.image), places = list.filter((r) => !(r.logo && !r.image));
  $('#places').innerHTML = places.length ? `<div class="sech">${icon('store', 26)}Restaurants<small>${places.length}</small></div><div class="grid">${places.map(cardHtml).join('')}</div>` : '';
  $('#fast').innerHTML = fast.length ? `<div class="sech" style="margin-top:44px">${icon('burger', 26)}Fast food<small>${fast.length}</small></div><div class="ff">${fast.map(ffHtml).join('')}</div>` : '';
  $('#none').innerHTML = list.length ? '' : `<div class="empty">${icon('search', 40)}<h2>No matches</h2></div>`;
  bindFavs($('#places'));
  reveal(main);
}
async function renderHome() {
  // The listing is cached from app boot; refresh it so newly created (or
  // moved) restaurants show up without a full page reload.
  api('/restaurants').then((d) => {
    const fresh = d.restaurants || [];
    if (JSON.stringify(fresh.map((r) => [r._id, r.itemCount, r.lat, r.lng])) !== JSON.stringify((state.restaurants || []).map((r) => [r._id, r.itemCount, r.lat, r.lng]))) { state.restaurants = fresh; if ($('#places')) renderResults(); }
  }).catch(() => {});
  await Promise.all([loadQueues(), loadEtas()]);
  const cr = cartRest();
  main.innerHTML = `<div class="hero-glow"></div><section class="hero"><div class="hero-copy"><h1 class="big sm">Hungry? <em>Start here.</em></h1><div class="crave-h">What are you craving?</div><div class="crave" role="group" aria-label="Cravings">${CRAVE.map(([l, c, img]) => `<button class="cv" data-sg="${c}"><span class="cvi" style="background-image:url('${h(img)}')"></span><b>${l}</b><small>${catCount(c)} ${catCount(c) === 1 ? 'place' : 'places'}</small></button>`).join('')}</div></div><div class="rcslot" id="rcslot">${receiptHtml({ lines: state.cart, total: cartTotal() + gstOf(cartTotal()), tax: state.cart.length ? gstOf(cartTotal()) : null, stage: 'CONFIRMED', head: cr ? cr.name.toUpperCase() : 'YOUR ORDER' })}</div></section>
  <div class="filters" id="filters"><div class="dd" id="dd"><button class="chip ddb ${state.filter.cat === 'All' ? '' : 'on'}" id="ddb" aria-haspopup="listbox" aria-expanded="false" aria-controls="ddm">${icon('grid', 18)}<span id="ddl">${state.filter.cat === 'All' ? 'All categories' : state.filter.cat}</span><i class="car"></i></button><div class="ddm" id="ddm" role="listbox" aria-label="Categories" hidden>${CATS.map(([ic, l]) => `<button role="option" class="opt3 ${state.filter.cat === l ? 'on' : ''}" data-cat="${l}" aria-selected="${state.filter.cat === l}">${icon(ic, 18)}${l}<small>${catCount(l)}</small></button>`).join('')}</div></div>
  <button class="tog ${state.filter.diet.veg ? 'on' : ''}" id="t-dveg" aria-pressed="${state.filter.diet.veg}">${vegMark(true)}Pure veg<span class="sw"></span></button>
  <button class="tog ${state.filter.diet.mixed ? 'on' : ''}" id="t-dmixed" aria-pressed="${state.filter.diet.mixed}">${dietMark('mixed')}Mixed<span class="sw"></span></button>
  <button class="tog ${state.filter.diet.nonveg ? 'on' : ''}" id="t-dnonveg" aria-pressed="${state.filter.diet.nonveg}">${vegMark(false)}Non-veg<span class="sw"></span></button>
  <button class="tog ${state.filter.open ? 'on' : ''}" id="t-open" aria-pressed="${state.filter.open}">${icon('bag', 18)}Open for orders<span class="sw"></span></button>
  <label class="search">${icon('search', 18)}<input id="q" type="search" aria-label="Search" autocomplete="off" style="border:0;outline:0;background:none;font:inherit;width:100%" value="${h(state.filter.q)}"></label></div>
  <div id="again"></div><div id="places"></div><div id="fast"></div><div id="none"></div>
<div id="more"></div>`;
  moreHtml();
  $$('[data-sg]').forEach((b) => b.onclick = () => { $(`[data-cat="${b.dataset.sg}"]`)?.click(); $('#filters')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); });
  const ddm = $('#ddm'), ddb = $('#ddb'), setDd = (open) => { ddm.hidden = !open; ddb.setAttribute('aria-expanded', open); };
  ddb.onclick = (ev) => { ev.stopPropagation(); setDd(ddm.hidden); };
  ddm.onclick = (ev) => ev.stopPropagation();
  const closeDd = () => { if (!document.body.contains(ddb)) return document.removeEventListener('click', closeDd); setDd(false); };
  document.addEventListener('click', closeDd);
  ddb.onkeydown = (ev) => { if (ev.key === 'Escape') setDd(false); };
  ddm.onkeydown = (ev) => { if (ev.key === 'Escape') { setDd(false); ddb.focus(); } };
  $$('[data-cat]').forEach((b) => b.onclick = () => { state.filter.cat = b.dataset.cat; $$('[data-cat]').forEach((x) => { const on = x.dataset.cat === state.filter.cat; x.classList.toggle('on', on); x.setAttribute('aria-selected', on); }); $('#ddl').textContent = state.filter.cat === 'All' ? 'All categories' : state.filter.cat; ddb.classList.toggle('on', state.filter.cat !== 'All'); setDd(false); renderResults(); });
  [['t-dveg', 'veg'], ['t-dmixed', 'mixed'], ['t-dnonveg', 'nonveg']].forEach(([id, k]) => { const b = $(`#${id}`); if (b) b.onclick = (ev) => { state.filter.diet[k] = !state.filter.diet[k]; ev.currentTarget.classList.toggle('on', state.filter.diet[k]); ev.currentTarget.setAttribute('aria-pressed', String(state.filter.diet[k])); renderResults(); }; });
  $('#t-open').onclick = (ev) => { state.filter.open = !state.filter.open; ev.currentTarget.classList.toggle('on', state.filter.open); renderResults(); };
  $('#q').oninput = (ev) => { state.filter.q = ev.target.value; renderResults(); };
  renderResults();
  if (state.user) { loadAgain(); liveReceipt(); }
}
let rowRaf = 0;
function autoRow() {
  cancelAnimationFrame(rowRaf);
  const row = $('#tr'), trk = $('#trk'); if (!row) return;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let hover = false, focus = false, held = false, last = 0, x = 0;
  $$('.trc', trk).forEach((c, k, all) => { if (k >= all.length / 2) { c.tabIndex = -1; c.setAttribute('aria-hidden', 'true'); } });
  trk.addEventListener('pointerover', (ev) => { if (ev.target.closest('.trc')) hover = true; });
  trk.addEventListener('pointerout', (ev) => { if (ev.target.closest('.trc') && !ev.relatedTarget?.closest?.('.trc')) hover = false; });
  row.addEventListener('focusin', () => { focus = true; }); row.addEventListener('focusout', () => { focus = false; });
  row.addEventListener('pointerdown', () => { held = true; }); addEventListener('pointerup', () => { held = false; });
  const step = (t) => {
    if (!document.body.contains(row)) return;
    const dt = Math.min(64, t - last); last = t;
    if (!reduce && !hover && !focus && !held) {
      const half = trk.scrollWidth / 2; x = row.scrollLeft + dt * 0.035;
      if (x >= half) x -= half;
      row.scrollLeft = x;
    }
    rowRaf = requestAnimationFrame(step);
  };
  rowRaf = requestAnimationFrame(step);
}
function moreHtml() {
  const rs = state.restaurants, top = rs.filter((r) => r.rating && r.ratingCount >= 100).sort((x, y) => y.rating - x.rating || y.ratingCount - x.ratingCount).slice(0, 8);
  const areas = Object.entries(rs.reduce((m, r) => (m[r.area] = (m[r.area] || 0) + 1, m), {})).filter(([k]) => k).sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0])).slice(0, 8);
  $('#more').innerHTML = `<section class="more"><div class="sech">${icon('star', 26)}<span>Top rated in Pune</span></div><div class="tr" id="tr" role="list"><div class="trk" id="trk">${top.concat(top).map((r) => `<a role="listitem" href="#r/${h(r._id)}" class="trc"><div class="trp">${tileFor(r)}${ratingChip(r)}</div><b>${h(r.name)}</b><small>${h((r.cuisine || [])[0] || 'Kitchen')} · ${h(r.area)}</small></a>`).join('')}</div></div>
  <div class="sech" style="margin-top:48px">${icon('pin', 26)}Explore by area</div><div class="areas">${areas.map(([n, c]) => `<button class="ar" data-area="${h(n)}"><span>${icon(areaIcon(n), 22)}</span><b>${h(n)}</b><small>${c} ${c === 1 ? 'place' : 'places'}</small></button>`).join('')}</div></section>`;
  autoRow();
  $$('[data-area]').forEach((b) => b.onclick = () => { state.filter.q = b.dataset.area; $('#q').value = state.filter.q; renderResults(); $('#filters')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); });
}
async function loadAgain() {
  try {
    const { orders } = await api('/orders'), seen = new Set(), recent = [];
    for (const o of orders) { if (o.status === 'CANCELLED' || !o.restaurantId || seen.has(o.restaurantId)) continue; seen.add(o.restaurantId); recent.push(o); if (recent.length === 4) break; }
    const slot = $('#again'); if (!slot || !recent.length) return;
    slot.innerHTML = `<div class="sech">${icon('receipt', 26)}Order again</div><div class="again">${recent.map((o) => `<a class="ag rv" href="#r/${h(o.restaurantId)}"><div><b>${h(o.restaurantName || 'Gather Kitchen')}</b><small>${icon('clock', 14)}${when(o.createdAt)}<span>·</span>${money(o.totalMinor)}</small></div><span class="re">${icon('arrow', 16)}</span></a>`).join('')}</div>`;
    reveal(slot);
  } catch { /* shown only for signed-in customers */ }
}

let liveTimer = null;
async function liveReceipt() {
  clearInterval(liveTimer);
  let sig = '';
  const tick = async () => {
    const slot = $('#rcslot');
    if (!slot || !state.user) { clearInterval(liveTimer); return; }
    try {
      const { orders } = await api('/orders');
      const act = orders.find((o) => o.status !== 'CANCELLED' && o.stage !== 'DELIVERED');
      if (!act) {
        // latest order is done or cancelled: drop any stale cart left over from it (e.g. synced from another tab/device)
        const done = orders.find((o) => o.stage === 'DELIVERED' || o.status === 'CANCELLED');
        if (done && state.cart.length) {
          const cr = cartRest();
          if (cr && done.restaurantName && cr.name.toLowerCase() === String(done.restaurantName).toLowerCase()) { state.cart = []; persist(); }
        }
        const next = `idle:${done ? `${done.orderId}:${done.stage || done.status}` : 'none'}:${state.cart.length}`;
        if (sig !== next) { sig = next; const cr = cartRest(); slot.innerHTML = receiptHtml({ lines: state.cart, total: cartTotal() + gstOf(cartTotal()), tax: state.cart.length ? gstOf(cartTotal()) : null, stage: 'CONFIRMED', head: cr ? cr.name.toUpperCase() : 'YOUR ORDER' }); }
        return;
      }
      const o = await api(`/orders/${encodeURIComponent(act.orderId)}`);
      const s = `${o.orderId || act.orderId}:${o.stage}:${o.totalMinor}:${o.items.length}`;
      if (s === sig) return;
      sig = s;
      slot.innerHTML = `<a href="#order/${h(act.orderId)}" class="rclive" aria-label="Open your order">${receiptHtml({ lines: o.items.map((i) => ({ ...i })), total: o.totalMinor, tax: o.taxMinor ?? null, stage: o.stage, head: `${(o.restaurantName || 'Your order').toUpperCase()}` })}</a>`;
    } catch { /* the default receipt stays */ }
  };
  await tick();
  liveTimer = setInterval(tick, 4000);
}

/* ---------- restaurant ---------- */
function cartPanelHtml(rest) {
  const mine = state.cart.filter((l) => l.restaurantId === rest._id), total = mine.reduce((n, l) => n + l.qty * l.unitMinor, 0);
  return `<h3>${icon('bag', 22)}Cart${mine.length ? `<span class="tag" style="margin-left:auto">${mine.reduce((n, l) => n + l.qty, 0)}</span>` : ''}</h3>${mine.length ? mine.map((l) => `<div class="cl"><span class="nm">${vegMark(l.veg)}<span>${h(l.name)}${l.modifiers.length ? `<br><small class="hint">${h(l.modifiers.map((m) => modLabel(state.rest?.items, l.itemId, m)).join(', '))}</small>` : ''}</span></span><div class="step"><button data-sig='${h(l.signature)}' data-d="-1" aria-label="Fewer ${h(l.name)}">${icon('minus', 16)}</button><b>${l.qty}</b><button data-sig='${h(l.signature)}' data-d="1" aria-label="More ${h(l.name)}">${icon('plus', 16)}</button></div><b>${money(l.qty * l.unitMinor)}</b></div>`).join('') + `<div class="row"><span>${icon('tag', 16)}Items</span><span>${money(total)}</span></div><div class="row"><span>${icon('receipt', 16)}GST</span><span>${money(gstOf(total))}</span></div><div class="row"><span>${icon('bike', 16)}Delivery</span><span>Included</span></div><div class="row t"><span>To pay</span><span>${money(total + gstOf(total))}</span></div><a class="btn" href="${state.user ? '#checkout' : '#account?next=checkout'}">Checkout ${icon('arrow', 20)}</a>` : `<div class="empty">${icon('bag', 36)}<h2>Your cart is empty</h2></div>`}`;
}
function bindSteppers(root, after) {
  $$('[data-sig]', root).forEach((b) => b.onclick = () => {
    const l = state.cart.find((x) => x.signature === b.dataset.sig); if (!l) return;
    l.qty = Math.min(20, l.qty + Number(b.dataset.d)); if (l.qty < 1) state.cart.splice(state.cart.indexOf(l), 1);
    persist(); after();
  });
}
function restaurantBody(rest, items) {
  const groups = [...new Set(items.map(itemCat))].map((c) => [c, items.filter((i) => itemCat(i) === c)]);
  const ctl = (i) => {
    if (i.available === false) return `<span class="tag">Unavailable</span>`;
    const l = !needsChoices(i) && lineSimple(i);
    if (l) return `<div class="step"><button data-sig='${h(l.signature)}' data-d="-1" aria-label="Fewer ${h(i.name)}">${icon('minus', 16)}</button><b>${l.qty}</b><button data-sig='${h(l.signature)}' data-d="1" aria-label="More ${h(i.name)}">${icon('plus', 16)}</button></div>`;
    return `<button class="addb" data-add="${h(i._id)}">ADD</button>`;
  };
  return `<div class="rest"><nav class="cats" aria-label="Menu sections">${groups.map(([c], n) => `<a href="#" data-goto="g${n}" class="${n === 0 ? 'on' : ''}">${icon('list', 18)}${h(c)}</a>`).join('')}</nav><div>${groups.map(([c, list], n) => `<section class="grp" id="g${n}"><h2>${h(c)}</h2>${list.map((i) => `<div class="item rv ${i.available === false ? 'off' : ''}">${i.image ? `<div class="th" style="background-image:url('${h(i.image)}')" role="img" aria-label="${h(i.name)}"></div>` : ''}<div><h4>${(i.tags || []).includes('veg') ? vegMark(true) + ' ' : (i.tags || []).includes('non-veg') ? vegMark(false) + ' ' : ''}${h(i.name)}</h4><div class="pr">${i.sizes ? 'From ' : ''}${money(i.basePrice ?? i.sizes?.[0]?.price ?? 0)}</div>${i.description ? `<p>${h(i.description)}</p>` : ''}</div><div class="ctl">${ctl(i)}</div></div>`).join('')}</section>`).join('')}</div><aside class="cartp" id="cartp">${cartPanelHtml(rest)}</aside></div>`;
}
async function renderRestaurant(id) {
  await loadEtas();
  main.innerHTML = '<div class="skel" style="margin-top:20px"></div>';
  const [{ restaurant: rest, items }] = await Promise.all([api(`/restaurants/${encodeURIComponent(id)}`), loadQueues()]);
  state.rest = { rest, items };
  const cover = rest.image ? `<div class="cover" style="background-image:url('${h(rest.image)}')">` : `<div class="cover plain ${rest.logo ? '' : 'bare'}">${rest.logo ? `<div class="logo-tile"><img src="${h(rest.logo)}" alt="${h(rest.name)} logo"></div>` : `<span class="mk bigmk" aria-hidden="true">g.</span>`}`;
  const body = items.length ? restaurantBody(rest, items) : `<div class="empty">${icon('clock', 40)}<h2>No menu yet</h2></div>`;
  main.innerHTML = `<div style="margin:18px 0 14px">${backHtml()}</div>${cover}<div class="t"><h1>${h(rest.name)}</h1><div class="m"><span>${icon('pin', 16)}${h(rest.area)}</span>${(() => { const q = queueOf(rest._id); const e = etaOf(rest); if (e) return `<span title="Kitchen time plus ${e.source === 'tomtom' ? 'live traffic' : 'estimated'} ride">${icon('clock', 16)}About ${e.totalMin} min</span><span>${icon('navi', 16)}${km(e.distanceM)} away</span>${q ? `<span class="qn ${q.ahead ? 'busy' : ''}">${icon('receipt', 16)}${queueText(q)}</span>` : ''}`; return q ? `<span>${icon('clock', 16)}About ${q.etaMin} min</span><span class="qn ${q.ahead ? 'busy' : ''}">${icon('receipt', 16)}${queueText(q)}</span>` : rest.prepMinutes ? `<span>${icon('clock', 16)}${rest.prepMinutes} min</span>` : ''; })()}<span>${dietMark(dietOfR(rest))}</span></div><div class="acts">${items.length ? `<button class="btn sec sm together" id="together">${icon('users', 18)}Order together</button>` : ''}${heartBtn(rest._id, true)}${mapsBtn(rest)}</div></div></div>${rest.rating || rest.costForTwo ? `<div class="stats">${rest.rating ? `<span class="sx g">${icon('star', 16).replace('<svg ', '<svg class="fl" ')}${rest.rating.toFixed(1)}</span><span class="sx">${rest.ratingCount.toLocaleString('en-IN')} ratings on ${h(rest.ratingSource || 'magicpin')}</span>` : ''}${rest.costForTwo ? `<span class="sx">${icon('tag', 16)}${money(rest.costForTwo)} for two</span>` : ''}<span class="sx">${icon('list', 16)}${items.length} dishes</span></div>` : ''}${rest.imageCredit ? `<p class="credit">${h(rest.imageCredit)}</p>` : ''}${rest.description ? `<p class="hint" style="margin-top:14px">${h(rest.description)}</p>` : ''}${body}<div id="rvs"></div><div class="mbar" id="mbar" style="display:none"></div>`;
  if (!items.length) return;
  $('#together').onclick = async (ev) => {
    if (!state.user) { location.hash = `account?next=${encodeURIComponent('r/' + rest._id)}`; return; }
    ev.currentTarget.disabled = true;
    try { const g = await api('/groups', { method: 'POST', body: { restaurantId: rest._id } }); location.hash = `g/${g.code}`; } catch (err) { toast(err.message); ev.currentTarget.disabled = false; }
  };
  const refresh = () => { const sc = scrollY; $('#cartp').innerHTML = cartPanelHtml(rest); bindSteppers($('#cartp'), refresh); $$('.item .ctl').forEach((c) => { const i = items.find((x) => x._id === c.closest('.item').querySelector('[data-add],[data-sig]')?.dataset.add) || null; void i; }); rebuildControls(); mobileBar(rest); scrollTo(0, sc); };
  const rebuildControls = () => {
    const flat = [...new Set(items.map(itemCat))].flatMap((c) => items.filter((i) => itemCat(i) === c));
    $$('.item').forEach((el, n) => {
      const i = flat[n]; if (!i) return;
      const l = !needsChoices(i) && lineSimple(i);
      el.querySelector('.ctl').innerHTML = i.available === false ? '<span class="tag">Unavailable</span>' : l ? `<div class="step"><button data-sig='${h(l.signature)}' data-d="-1" aria-label="Fewer ${h(i.name)}">${icon('minus', 16)}</button><b>${l.qty}</b><button data-sig='${h(l.signature)}' data-d="1" aria-label="More ${h(i.name)}">${icon('plus', 16)}</button></div>` : `<button class="addb" data-add="${h(i._id)}">ADD</button>`;
    });
    bindMenu();
  };
  const bindMenu = () => {
    bindSteppers(main, refresh);
    $$('[data-add]', main).forEach((b) => b.onclick = () => {
      flyToCart(b);
      const item = items.find((i) => i._id === b.dataset.add);
      guardRestaurant(rest, () => needsChoices(item) ? customize(item, rest, refresh) : (addLine(item, rest, [], 1, item.basePrice), refresh()));
    });
  };
  bindMenu();
  $$('[data-goto]').forEach((a) => a.onclick = (ev) => { ev.preventDefault(); $('#' + a.dataset.goto).scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); });
  const spy = new IntersectionObserver((entries) => entries.forEach((en) => { if (en.isIntersecting) $$('[data-goto]').forEach((a) => a.classList.toggle('on', a.dataset.goto === en.target.id)); }), { rootMargin: '-30% 0px -60% 0px' });
  $$('.grp').forEach((g) => spy.observe(g));
  mobileBar(rest); bindFavs(main); loadReviewsFor(id); reveal(main);
}
function mobileBar(rest) {
  const bar = $('#mbar'); if (!bar) return;
  const mine = state.cart.filter((l) => l.restaurantId === rest._id), n = mine.reduce((a, l) => a + l.qty, 0), t = mine.reduce((a, l) => a + l.qty * l.unitMinor, 0);
  bar.style.display = n ? '' : 'none';
  bar.innerHTML = `<span>${n} ${n === 1 ? 'item' : 'items'} · ${money(t)}</span><a href="#cart" style="display:flex;gap:8px;align-items:center">View cart ${icon('arrow', 18)}</a>`;
}
function customize(item, rest, done, onAdd) {
  const groups = item.type === 'drink' ? [{ name: 'Size', required: true, max: 1, options: item.sizes.map((s) => ({ id: String(s.ml), label: `${s.ml} ml`, priceDelta: s.price })) }] : (item.modifierGroups || []);
  openModal(`<h2>${h(item.name)}</h2><form id="cf">${groups.map((g, idx) => `<fieldset class="og"><legend>${h(g.name)}${g.required ? '' : ` <span class="tag">Optional</span>`}</legend>${g.options.map((o, n) => `<label class="opt2"><span><input type="${g.max === 1 ? 'radio' : 'checkbox'}" name="g${idx}" value="${h(o.id)}" ${g.required && n === 0 ? 'checked' : ''}>${h(o.label)}</span><span>${o.priceDelta ? `${item.type === 'drink' ? '' : '+ '}${money(o.priceDelta)}` : ''}</span></label>`).join('')}</fieldset>`).join('')}<div class="mb"><div class="step"><button type="button" id="less" aria-label="Fewer">${icon('minus', 16)}</button><b id="cq">1</b><button type="button" id="more" aria-label="More">${icon('plus', 16)}</button></div><button class="btn" id="cadd" type="submit"></button></div><p class="err" id="cerr" role="alert"></p></form>`);
  let qty = 1;
  const price = () => { let p = item.type === 'drink' ? 0 : item.basePrice || 0; groups.forEach((g, idx) => $$(`[name="g${idx}"]:checked`, modal).forEach((i) => { p += g.options.find((o) => o.id === i.value).priceDelta || 0; })); return p; };
  const upd = () => { $('#cq').textContent = qty; $('#cadd').innerHTML = `Add ${icon('bag', 18)} ${money(price() * qty)}`; };
  $('#less').onclick = () => { qty = Math.max(1, qty - 1); upd(); }; $('#more').onclick = () => { qty = Math.min(20, qty + 1); upd(); };
  $$('input', modal).forEach((i) => i.addEventListener('change', upd)); upd();
  $('#cf').onsubmit = (ev) => {
    ev.preventDefault(); const mods = [];
    for (let idx = 0; idx < groups.length; idx++) { const g = groups[idx], sel = $$(`[name="g${idx}"]:checked`, modal); if ((g.required && sel.length < 1) || sel.length > (g.max || 20)) { $('#cerr').textContent = `Check ${g.name}.`; return; } sel.forEach((i) => mods.push({ group: g.name, optionId: i.value })); }
    if (onAdd) { Promise.resolve(onAdd(mods, qty)).then(() => { modal.close(); toast(`${item.name} added`); }).catch((err) => { $('#cerr').textContent = err.message; }); return; }
    flyToCart($('#cadd')); addLine(item, rest, mods, qty, price()); modal.close(); done?.(); toast(`${item.name} added`);
  };
}

/* ---------- cart & checkout ---------- */
function renderCart() {
  if (!state.cart.length) { main.innerHTML = `<h1 class="page-title">Cart</h1><div class="empty">${icon('bag', 44)}<h2>Your cart is empty</h2><a class="btn" href="#home">${icon('pin', 18)}Places</a></div>`; return; }
  const cr = cartRest();
  main.innerHTML = `<h1 class="page-title"><small>${h(cr.name)}</small>Cart</h1><div class="two"><div class="cartp" id="cartp" style="position:static">${cartPanelHtml({ _id: cr.id })}</div><div><a class="btn sec" href="#r/${h(cr.id)}">${icon('plus', 18)}Add more</a></div></div>`;
  const refresh = () => { renderCart(); };
  bindSteppers(main, refresh);
}
const geoBlock = (a = {}, label = 'Use my location') => `<button type="button" class="btn sec sm" id="locate" style="margin-bottom:8px">${icon('pin', 18)}${label}</button><div class="mapv" id="mapv" hidden><div class="mapc" id="mapc"></div></div><p class="hint" id="lhint" style="margin-bottom:8px">${Number.isFinite(Number(a.lat)) && a.lat !== '' && a.lat != null ? 'Location set.' : ''}</p><details class="more"><summary>Enter coordinates instead</summary><div class="cols"><label class="fld"><span>Latitude</span><input name="lat" type="number" step="any" min="-90" max="90" value="${h(a.lat ?? '')}"></label><label class="fld"><span>Longitude</span><input name="lng" type="number" step="any" min="-180" max="180" value="${h(a.lng ?? '')}"></label></div></details>`;
const HERE_KEY = 'gather.here';
const here = () => { try { const p = JSON.parse(localStorage.getItem(HERE_KEY) || 'null'); return p && Number.isFinite(p.lat) && Number.isFinite(p.lng) ? p : null; } catch { return null; } };
const saveHere = (p) => { try { localStorage.setItem(HERE_KEY, JSON.stringify(p)); } catch { /* storage off */ } };
const ADDR_KEY = 'gather.addr';
const selAddr = () => { try { const a = JSON.parse(localStorage.getItem(ADDR_KEY) || 'null'); return a && Number.isFinite(a.lat) && Number.isFinite(a.lng) ? a : null; } catch { return null; } };
const saveSelAddr = (a) => { try { if (a) localStorage.setItem(ADDR_KEY, JSON.stringify(a)); else localStorage.removeItem(ADDR_KEY); } catch { /* storage off */ } };
const curLoc = () => { const a = selAddr(); return a ? { lat: a.lat, lng: a.lng, area: a.label, line: a.line } : here(); };
const addrLabelIcon = (l) => l === 'Home' ? 'home' : l === 'Work' ? 'bag' : 'pin';
const pickAddr = (a) => { saveSelAddr(a); if (a) saveHere({ lat: a.lat, lng: a.lng, area: a.label, line: a.line }); drawChip(); dispatchEvent(new Event('gather:here')); };
const hasPin = (form) => form.elements.lat.value !== '' && form.elements.lng.value !== '' && Number.isFinite(Number(form.elements.lat.value)) && Number.isFinite(Number(form.elements.lng.value));
const addressFields = (a = {}) => `<label class="fld"><span>${icon('pin', 18)}Address</span><textarea name="line" required minlength="8" maxlength="300" autocomplete="street-address">${h(a.line || '')}</textarea></label><label class="fld"><span>${icon('phone', 18)}Phone</span><input name="phone" type="tel" inputmode="tel" required pattern="[0-9+ \\x2d]{8,20}" autocomplete="tel" value="${h(a.phone || '')}"></label>${geoBlock(a)}<label class="fld"><span>${icon('edit', 18)}Note <small class="opt">Optional</small></span><input name="note" maxlength="200" value="${h(a.note || '')}"></label>`;
async function showPin(form) {
  if (form._sideMap) { form._sideMap.sync(); return; }
  const box = $('#mapv', form) || $('#mapv'); if (!box || !hasPin(form)) return;
  const { lat, lng } = form.elements;
  const point = () => ({ lat: Number(lat.value), lng: Number(lng.value) });
  box.hidden = false;
  if (box._picker) { box._picker.set(point()); box._picker.map.jumpTo({ center: [point().lng, point().lat], zoom: 17 }); return; }
  const holder = $('#mapc', box) || box;
  const m = await osmMap(holder, point(), 17, () => staticMapFallback(box, point()));
  if (!m || !document.contains(box)) { if (!box._picker) staticMapFallback(box, point()); return; }
  const { map } = m;
  new ResizeObserver(() => map.resize()).observe(holder);
  const pinGeo = (pt) => ({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [pt.lng, pt.lat] } });
  const set = (pt) => { const src = map.getSource('gt-pick'); if (src) src.setData(pinGeo(pt)); };
  const update = (ll) => { lat.value = ll.lat.toFixed(6); lng.value = ll.lng.toFixed(6); saveHere({ lat: ll.lat, lng: ll.lng }); form.dispatchEvent(new Event('gather:pin')); };
  const ready = () => {
    if (map.getSource('gt-pick')) return;
    map.addSource('gt-pick', { type: 'geojson', data: pinGeo(point()) });
    map.addLayer({ id: 'gt-pick-l', type: 'circle', source: 'gt-pick', paint: { 'circle-radius': 9, 'circle-color': '#d93025', 'circle-stroke-color': '#FFFFFF', 'circle-stroke-width': 3 } });
  };
  m.ready.then(ready);
  map.on('click', (ev) => { set({ lat: ev.lngLat.lat, lng: ev.lngLat.lng }); update(ev.lngLat); });
  box._picker = { map, set };
}
function bindLocate(form) {
  showPin(form);
  form.dispatchEvent(new Event('gather:pin'));
  form.elements.lat.addEventListener('change', () => showPin(form));
  form.elements.lng.addEventListener('change', () => showPin(form));
  const hint = $('#lhint');
  $('#locate').onclick = () => {
    if (!navigator.geolocation) { hint.textContent = 'Location is not available. Enter the coordinates.'; return; }
    hint.textContent = 'Finding you…';
    navigator.geolocation.getCurrentPosition(async (p) => {
      form.elements.lat.value = p.coords.latitude.toFixed(6); form.elements.lng.value = p.coords.longitude.toFixed(6);
      saveHere({ lat: p.coords.latitude, lng: p.coords.longitude });
      showPin(form); hint.textContent = 'Pin set.';
      try {
        const g = await api(`/geo/reverse?lat=${p.coords.latitude}&lng=${p.coords.longitude}`);
        const field = form.elements.line || form.elements.address;
        if (field && g.line && !field.value.trim()) field.value = g.line;
        if (form.elements.area && g.area && !form.elements.area.value.trim()) form.elements.area.value = g.area;
        if (g.line) hint.textContent = 'Pin set. Address filled in.';
      } catch { /* address stays as typed */ }
      form.dispatchEvent(new Event('gather:pin'));
    }, () => { hint.textContent = 'Could not get your location. Enter the coordinates.'; }, { enableHighAccuracy: true, timeout: 10000 });
  };
}
const readAddress = (form) => { const f = new FormData(form); return { line: f.get('line'), phone: f.get('phone'), note: f.get('note'), lat: Number(f.get('lat')), lng: Number(f.get('lng')) }; };
function renderCheckout() {
  if (!state.user) { location.hash = 'account?next=checkout'; return; }
  if (!state.cart.length) { location.hash = 'cart'; return; }
  const cr = cartRest(), total = cartTotal(), due = total + gstOf(total);
  const payPref = state.user.prefs?.payment === 'cod' ? 'cod' : 'mock';
  const addrs = state.user.addresses || [];
  let sel = selAddr();
  if (sel && addrs.length && !addrs.some((a) => a.id === sel.id)) sel = null;
  if (!sel && addrs.length) sel = addrs[0];
  if (sel) saveSelAddr(sel);
  const addrRow = (a) => `<label class="acard pick ${sel?.id === a.id ? 'on' : ''}"><input type="radio" name="addr" value="${h(a.id)}" ${sel?.id === a.id ? 'checked' : ''} hidden><span class="aic">${icon(addrLabelIcon(a.label), 20)}</span><div class="ab"><b>${h(a.label)}</b><small>${h(a.line)}</small></div><i class="ck">${icon('check', 16)}</i></label>`;
  main.innerHTML = `<h1 class="page-title"><small>${h(cr.name)}</small>Checkout</h1><div class="two"><form class="panel" id="co"><h3 class="sub">${icon('pin', 20)}Deliver to</h3><div id="coaddr">${addrs.length ? addrs.map(addrRow).join('') : `<p class="hint">No saved addresses yet. Add one to your account first.</p>`}<a class="lnk" href="#account?next=checkout">${icon('plus', 14)}Add a new address</a></div>${prefsCards(state.user.prefs || {})}<label class="fld" style="margin-top:14px"><span>${icon('edit', 18)}Delivery note <small class="opt">Optional</small></span><input name="prefnote" maxlength="200" placeholder="For example: the gate is shared with the next house" value="${h(state.user.prefs?.note || '')}"></label><p class="err" id="coerr" role="alert"></p></form><div>${receiptHtml({ lines: state.cart, total: due, tax: gstOf(total), stage: 'CONFIRMED', flat: true, head: cr.name.toUpperCase(), rail: false, extra: '<div id="rqueue"></div>', eta: true })}<div class="payrow" id="payrow"><label class="payc ${payPref === 'mock' ? 'on' : ''}"><input type="radio" name="payment" value="mock" ${payPref === 'mock' ? 'checked' : ''} hidden><span>${icon('card', 20)}Pay now</span></label><label class="payc ${payPref === 'cod' ? 'on' : ''}"><input type="radio" name="payment" value="cod" ${payPref === 'cod' ? 'checked' : ''} hidden><span>${icon('cash', 20)}Cash on delivery</span></label></div><button class="btn big" id="place" type="button">${icon(payPref === 'cod' ? 'cash' : 'card', 20)}Place order · ${money(due)}</button></div></div>`;
  const form = $('#co'); bindPrefCards(form);
  const paintPay = () => { const v = $('#payrow input:checked')?.value || 'mock'; $$('#payrow .payc').forEach((l) => l.classList.toggle('on', l.querySelector('input').checked)); $('#place').innerHTML = `${icon(v === 'cod' ? 'cash' : 'card', 20)}Place order · ${money(due)}`; };
  $$('#payrow input[name=payment]').forEach((r) => r.addEventListener('change', paintPay));
  const etaPill = async () => {
    const el = $('#reta'); if (!el) return;
    const a = selAddr(); if (!a) { el.hidden = true; el.innerHTML = ''; return; }
    try { const e = await api(`/eta?restaurantId=${encodeURIComponent(cr.id)}&lat=${a.lat}&lng=${a.lng}`); if ($('#reta')) { el.hidden = false; el.innerHTML = `${icon('clock', 15)}<span><b>${e.totalMin} min</b></span>`; } } catch { el.hidden = true; el.innerHTML = ''; }
  };
  const queueSec = (q) => !q ? '' : q.ahead === 0
    ? `<div class="qsec ok">${icon('flame', 20)}<div><b>No wait at the kitchen</b><small>Food ready in about ${q.etaMin} min once you order</small></div></div>`
    : `<div class="qsec ${q.ahead <= 2 ? 'mid' : 'busy'}">${icon('receipt', 20)}<div><b>${q.ahead} ${q.ahead === 1 ? 'order' : 'orders'} ahead of you</b><small>Ready in about ${q.etaMin} min</small></div></div>`;
  loadQueues().then(() => { const el = $('#rqueue'); if (el) el.innerHTML = queueSec(queueOf(cr.id)); });
  $$('#coaddr input[name=addr]').forEach((r) => r.addEventListener('change', () => {
    const a = addrs.find((x) => x.id === r.value); if (!a) return;
    $$('#coaddr .acard').forEach((l) => l.classList.toggle('on', l.querySelector('input').checked));
    pickAddr(a); etaPill();
  }));
  etaPill();
  $('#place').onclick = async (ev) => {
    const b = ev.currentTarget; b.disabled = true;
    try {
      const a = selAddr();
      if (!a) throw new Error('Choose a delivery address first.');
      await savePrefs(form);
      state.checkoutKey ||= crypto.randomUUID();
      const address = { line: a.line, phone: a.phone, lat: a.lat, lng: a.lng, note: a.note || '' };
      const d = await api('/orders', { method: 'POST', headers: { 'Idempotency-Key': state.checkoutKey }, body: { restaurantId: cr.id, items: state.cart.map((l) => ({ itemId: l.itemId, qty: l.qty, modifiers: l.modifiers })), address, payment: $('#payrow input:checked')?.value || 'mock' } });
      state.cart = []; state.checkoutKey = null; persist(); location.hash = `order/${d.orderId}`;
    } catch (err) { $('#coerr').textContent = err.message; b.disabled = false; }
  };
}

/* ---------- account ---------- */
const parts0 = () => location.hash.slice(1).split('?')[0].split('/')[1];
function nextAfterAuth() { const next = new URLSearchParams(location.hash.split('?')[1]).get('next'); location.hash = ['checkout', 'settings', 'home'].includes(next) ? next : /^(g\/[A-Z0-9]{6}|r\/[\w-]+)$/.test(next || '') ? next : (state.user.role === 'business' ? 'business/dashboard' : 'home'); }
function renderForgot() {
  const token = new URLSearchParams(location.hash.split('?')[1]).get('token');
  if (token) {
    main.innerHTML = `<div class="panel" style="max-width:480px;margin:40px auto"><h1 style="font-size:28px;letter-spacing:-.04em;margin-bottom:14px">Set a new password</h1><form id="rf"><label class="fld"><span>${icon('lock', 18)}New password</span><input name="password" type="password" required minlength="10" maxlength="128" autocomplete="new-password"></label><p class="err" id="rerr" role="alert"></p><button class="btn" type="submit">Save password</button></form></div>`;
    $('#rf').onsubmit = async (ev) => { ev.preventDefault(); try { await api('/auth/reset', { method: 'POST', body: { token, password: new FormData(ev.target).get('password') } }); toast('Password changed. Sign in with it.'); location.hash = 'account'; } catch (err) { $('#rerr').textContent = err.message; } };
    return;
  }
  main.innerHTML = `<div class="panel" style="max-width:480px;margin:40px auto"><h1 style="font-size:28px;letter-spacing:-.04em;margin-bottom:14px">Forgot your password?</h1><form id="ff"><label class="fld"><span>Email</span><input name="email" type="email" required autocomplete="email" spellcheck="false"></label><p class="err" id="ferr" role="alert"></p><div id="fok"></div><button class="btn" type="submit">Send reset link</button></form><p class="hint" style="text-align:center;margin-top:18px"><a class="lnk" href="#account">${icon('back', 18)}Back to sign in</a></p></div>`;
  $('#ff').onsubmit = async (ev) => { ev.preventDefault(); try { const d = await api('/auth/forgot', { method: 'POST', body: { email: new FormData(ev.target).get('email') } }); $('#ferr').textContent = ''; $('#fok').innerHTML = d.devResetToken ? `<p class="hint">This local build has no mail service.</p><a class="btn sec" id="rlink" href="#account/forgot?token=${h(d.devResetToken)}">Set a new password</a>` : '<p class="hint">If that email has an account, a reset link is on its way.</p>'; } catch (err) { $('#ferr').textContent = err.message; } };
}
function addrSideMap(addrs) {
  const pts = addrs.filter((a) => Number.isFinite(Number(a.lat)) && Number.isFinite(Number(a.lng))).map((a) => ({ lat: Number(a.lat), lng: Number(a.lng) }));
  const fc = (list) => ({ type: 'FeatureCollection', features: list.map((p) => ({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [p.lng, p.lat] } })) });
  const formPt = (f) => ({ lat: Number(f.elements.lat.value), lng: Number(f.elements.lng.value) });
  const ctl = {
    form: null, map: null, ml: null, ready: false,
    fit() {
      if (!this.map) return;
      if (pts.length > 1) { const b = new this.ml.LngLatBounds(); pts.forEach((p) => b.extend([p.lng, p.lat])); this.map.fitBounds(b, { padding: 70, maxZoom: 15, duration: 0 }); }
      else if (pts.length === 1) this.map.jumpTo({ center: [pts[0].lng, pts[0].lat], zoom: 15 });
    },
    sync() {
      if (!this.ready) return;
      const f = this.form, on = !!f && hasPin(f), src = this.map.getSource('gt-pick');
      if (src) src.setData(fc(on ? [formPt(f)] : []));
      if (on) this.map.flyTo({ center: [formPt(f).lng, formPt(f).lat], zoom: 16, duration: 600 });
      else if (!f) this.fit();
    },
    attach(f) {
      f.querySelector('#mapv')?.remove();
      const x = $('#amapx');
      if (x) { x.innerHTML = ''; ['#locate', '#lhint', 'details.more'].forEach((s) => { const el = f.querySelector(s); if (el) x.append(el); }); $$('input', x).forEach((i) => i.setAttribute('form', f.id)); }
      this.form = f; f._sideMap = this; this.sync();
    },
    detach() { if (this.form) this.form._sideMap = null; this.form = null; const x = $('#amapx'); if (x) x.innerHTML = ''; this.sync(); },
  };
  const box = $('#amapc'); if (!box) return ctl;
  const start = pts[0] || (typeof here === 'function' ? here() : null) || { lat: 18.5204, lng: 73.8567 };
  (async () => {
    const m = await osmMap(box, start, 13, () => staticMapFallback($('#amapv'), start));
    if (!m) { staticMapFallback($('#amapv'), start); return; }
    const { map } = m; ctl.map = map; ctl.ml = m.ml;
    new ResizeObserver(() => map.resize()).observe(box);
    map.on('click', (ev) => {
      const f = ctl.form; if (!f) return;
      f.elements.lat.value = ev.lngLat.lat.toFixed(6); f.elements.lng.value = ev.lngLat.lng.toFixed(6);
      map.getSource('gt-pick')?.setData(fc([{ lat: ev.lngLat.lat, lng: ev.lngLat.lng }]));
      saveHere({ lat: ev.lngLat.lat, lng: ev.lngLat.lng }); f.dispatchEvent(new Event('gather:pin'));
    });
    m.ready.then(() => {
      map.addSource('gt-saved', { type: 'geojson', data: fc(pts) });
      map.addLayer({ id: 'gt-saved-l', type: 'circle', source: 'gt-saved', paint: { 'circle-radius': 8, 'circle-color': '#FFFFFF', 'circle-stroke-color': MAP_INK, 'circle-stroke-width': 4 } });
      map.addSource('gt-pick', { type: 'geojson', data: fc([]) });
      map.addLayer({ id: 'gt-pick-l', type: 'circle', source: 'gt-pick', paint: { 'circle-radius': 9, 'circle-color': '#d93025', 'circle-stroke-color': '#FFFFFF', 'circle-stroke-width': 3 } });
      ctl.ready = true; ctl.fit(); ctl.sync();
    });
  })();
  return ctl;
}
function renderAccount() {
  if (parts0() === 'forgot' && !state.user) return renderForgot();
  if (state.user) {
    const addrCard = (a) => `<div class="acard"><span class="aic">${icon(addrLabelIcon(a.label), 20)}</span><div class="ab"><b>${h(a.label)}</b><small>${h(a.line)}</small><small>${h(a.phone)}</small></div><button type="button" class="ib" data-aed="${h(a.id)}" aria-label="Edit ${h(a.label)}">${icon('edit', 18)}</button><button type="button" class="ib del" data-adel="${h(a.id)}" aria-label="Delete ${h(a.label)}">${icon('trash', 18)}</button></div>`;
    const addrFormHtml = (a = {}) => `<form id="addrf" class="aform"><div class="seg segs">${['Home', 'Work', 'Other'].map((l) => `<button type="button" class="${(a.label || 'Home') === l ? 'on' : ''}" data-lbl="${l}">${icon(addrLabelIcon(l), 16)}${l}</button>`).join('')}</div><input type="hidden" name="label" value="${h(a.label || 'Home')}">${addressFields(a)}<p class="err" id="adrerr" role="alert"></p><div class="rvacts"><button class="btn sm" type="submit">${a.id ? 'Save changes' : 'Save address'}</button><button type="button" class="btn sm sec" id="adrcancel">Cancel</button></div></form>`;
    main.innerHTML = `<h1 class="page-title"><small>${h(state.user.email)}</small>Hello, ${h(state.user.name.split(' ')[0])}</h1><div class="addrgrid"><div class="panel"><h3 class="sub">${icon('pin', 20)}Saved addresses</h3><div id="alist">${(state.user.addresses || []).length ? state.user.addresses.map(addrCard).join('') : `<p class="hint">No saved addresses yet. Add one for one-tap checkout.</p>`}</div><button class="btn sec sm" id="aadd" style="margin-top:10px">${icon('plus', 18)}Add a new address</button><div id="aform"></div></div><div class="panel mapside"><h3 class="sub">${icon('pin', 20)}Map</h3><div class="mapv" id="amapv"><div class="mapc" id="amapc"></div></div><div class="amapx" id="amapx"></div></div></div>${state.user.role === 'business' ? `<div class="panel" style="max-width:680px"><a class="btn sec" href="#business/dashboard">${icon('store', 18)}My restaurant</a></div>` : ''}`;
    const wantsCheckout = new URLSearchParams(location.hash.split('?')[1]).get('next') === 'checkout';
    const side = addrSideMap(state.user.addresses || []);
    const bindAddrForm = (a) => {
      const f = $('#addrf'); if (!f) return;
      side.attach(f);
      $$('#addrf [data-lbl]').forEach((b) => b.onclick = () => { $$('#addrf [data-lbl]').forEach((x) => x.classList.toggle('on', x === b)); f.elements.label.value = b.dataset.lbl; });
      bindLocate(f);
      $('#adrcancel').onclick = () => { side.detach(); $('#aform').innerHTML = ''; };
      f.onsubmit = async (ev) => {
        ev.preventDefault();
        try {
          if (!hasPin(f)) throw new Error('Tap "Use my location" so we can find you.');
          const body = { label: f.elements.label.value, ...readAddress(f) };
          const d = await api(a.id ? `/me/addresses/${a.id}` : '/me/addresses', { method: a.id ? 'PUT' : 'POST', body });
          state.user.addresses = d.addresses;
          const sel = selAddr();
          if (sel?.id === d.address.id) pickAddr(d.address);
          toast(a.id ? 'Address updated' : 'Address saved');
          if (!a.id && wantsCheckout) { pickAddr(d.address); location.hash = 'checkout'; return; }
          renderAccount();
        } catch (err) { $('#adrerr').textContent = err.message; }
      };
    };
    $('#aadd').onclick = () => { const legacy = state.user.address && !(state.user.addresses || []).length ? { ...state.user.address, label: 'Home' } : {}; $('#aform').innerHTML = addrFormHtml(legacy); bindAddrForm(legacy); };
    $$('#alist [data-aed]').forEach((b) => b.onclick = () => { const a = (state.user.addresses || []).find((x) => x.id === b.dataset.aed); if (!a) return; $('#aform').innerHTML = addrFormHtml(a); bindAddrForm(a); });
    $$('#alist [data-adel]').forEach((b) => b.onclick = async () => {
      if (!confirm('Delete this address?')) return;
      try {
        const d = await api(`/me/addresses/${b.dataset.adel}`, { method: 'DELETE', body: {} });
        state.user.addresses = d.addresses;
        if (selAddr()?.id === b.dataset.adel) { saveSelAddr(null); drawChip(); dispatchEvent(new Event('gather:here')); }
        toast('Address deleted'); renderAccount();
      } catch (err) { toast(err.message, 'bad'); }
    });
    return;
  }
  let reg = false;
  main.innerHTML = `<div class="panel" style="max-width:480px;margin:40px auto"><div class="seg"><button class="on" id="t1">${icon('user', 18)}Sign in</button><button id="t2">${icon('plus', 18)}Create account</button></div><form id="auth"><label class="fld" id="nf" hidden><span>${icon('user', 18)}Name</span><input name="name" autocomplete="name" minlength="2" maxlength="80"></label><label class="fld"><span>Email</span><input name="email" type="email" required autocomplete="email" spellcheck="false"></label><label class="fld"><span>${icon('lock', 18)}Password</span><input name="password" type="password" required minlength="10" maxlength="128" autocomplete="current-password"></label><p class="err" id="err" role="alert"></p><button class="btn" id="go" type="submit">Sign in</button></form><p class="hint" style="text-align:center;margin-top:18px"><a class="lnk" href="#account/forgot">Forgot your password?</a></p><p class="hint" style="text-align:center;margin-top:10px"><a class="lnk" href="#business">${icon('store', 18)}Register a restaurant</a></p></div>`;
  const tab = (v) => { reg = v; $('#nf').hidden = !v; $('#nf input').required = v; $('#t1').classList.toggle('on', !v); $('#t2').classList.toggle('on', v); $('#go').textContent = v ? 'Create account' : 'Sign in'; $('#err').textContent = ''; };
  $('#t1').onclick = () => tab(false); $('#t2').onclick = () => tab(true);
  $('#auth').onsubmit = async (ev) => { ev.preventDefault(); const b = $('#go'); b.disabled = true; try { state.user = (await api(`/auth/${reg ? 'register' : 'login'}`, { method: 'POST', body: Object.fromEntries(new FormData(ev.target)) })).user; shell('account'); nextAfterAuth(); } catch (err) { $('#err').textContent = err.message; } finally { b.disabled = false; } };
}

/* ---------- orders ---------- */
async function renderOrders() {
  if (!state.user) { main.innerHTML = `<h1 class="page-title">Orders</h1><div class="empty">${icon('receipt', 44)}<h2>Sign in to see your orders</h2><a class="btn" href="#account">${icon('user', 18)}Sign in</a></div>`; return; }
  main.innerHTML = '<div class="skel" style="margin-top:20px"></div>';
  const [{ orders }, gr] = await Promise.all([api('/orders'), api('/groups').catch(() => ({ groups: [] }))]);
  await loadMyReviews();
  const gl = gr.groups.filter((g) => g.status !== 'PLACED');
  main.innerHTML = `<h1 class="page-title">Orders</h1>${gl.length ? `<div class="sech" style="font-size:22px">${icon('users', 24)}Group orders</div><div class="olist" style="margin-bottom:26px">${gl.map((g) => `<div class="o rv"><div><span class="statebar live">${g.status === 'LOCKED' ? 'Waiting for payments' : 'Open'}</span><b>${h(g.restaurantName)}</b><small>Hosted by ${h(g.hostName)} · ${g.memberCount} ${g.memberCount === 1 ? 'person' : 'people'}</small></div><a class="btn sm sec" href="#g/${h(g.code)}" aria-label="Open group order">${icon('arrow', 18)}</a></div>`).join('')}</div>` : ''}<div class="olist">${orders.length ? orders.map((o) => orderCardHtml(o)).join('') : `<div class="empty">${icon('receipt', 44)}<h2>No orders yet</h2><a class="btn" href="#home">${icon('pin', 18)}Places</a></div>`}</div>`;
  $$('[data-rvw]').forEach((b) => b.onclick = () => { const o = orders.find((x) => x.orderId === b.dataset.rvw); if (!o) return; openModal(reviewFormHtml(o, state.reviews?.[o.orderId])); bindReview(modalBody, o.orderId, () => { modal.close(); renderOrders(); }); });
  $$('[data-reord]').forEach((b) => b.onclick = () => {
    const o = orders.find((x) => x.orderId === b.dataset.reord); if (!o) return;
    guardRestaurant({ _id: o.restaurantId, name: o.restaurantName }, () => {
      state.cart = o.items.map((i) => { const iid = i.itemId || i._id || i.id; const mods = i.modifiers || []; return { signature: JSON.stringify({ itemId: iid, modifiers: mods }), itemId: iid, name: i.name, restaurantId: o.restaurantId, restaurantName: o.restaurantName, modifiers: mods, qty: i.qty || 1, unitMinor: i.unitMinor ?? i.priceMinor ?? i.price ?? 0, veg: i.veg !== false }; });
      persist(); toast('Your order is in the cart'); location.hash = 'cart';
    });
  });
  $$('[data-rvdel]').forEach((b) => b.onclick = async () => {
    if (!b.dataset.arm) { b.dataset.arm = '1'; b.innerHTML = `${icon('trash', 14)}Tap again to delete`; setTimeout(() => { if (b.isConnected) { delete b.dataset.arm; b.innerHTML = `${icon('trash', 14)}Delete review`; } }, 3000); return; }
    b.disabled = true;
    try { await api(`/orders/${b.dataset.rvdel}/review`, { method: 'DELETE', body: {} }); toast('Review deleted'); await loadMyReviews(); renderOrders(); } catch (err) { toast(err.message, 'bad'); b.disabled = false; }
  });
  reveal(main);
}
const restOf = (o) => state.restaurants.find((r) => r._id === o.restaurantId);
const thumbFor = (o) => { const r = restOf(o); if (r?.image) return `<div class="oth" style="background-image:url('${h(r.image)}')" role="img" aria-label="${h(o.restaurantName || 'Restaurant')}"></div>`; if (r?.logo) return `<div class="oth lg"><img src="${h(r.logo)}" alt="" loading="lazy"></div>`; return `<div class="oth lt" aria-hidden="true">${h((o.restaurantName || 'g').trim()[0].toUpperCase())}</div>`; };
function fmtOrderWhen(ts) {
  const d = new Date(ts); const now = new Date();
  const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  if (d.toDateString() === now.toDateString()) return `Today, ${time}`;
  if (now - d < 6 * 864e5) return `${d.toLocaleDateString('en-US', { weekday: 'long' })}, ${time}`;
  return `${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}, ${time}`;
}
const orderNum = (o) => String(o.orderId || '').replace(/-/g, '').slice(0, 4).toUpperCase();

function orderCardHtml(o) {
  const rv = state.reviews?.[o.orderId];
  const cancelled = o.status === 'CANCELLED' || o.stage === 'CANCELLED';
  const delivered = o.stage === 'DELIVERED';
  const pill = `<span class="statebar ${cancelled ? 'bad' : delivered ? '' : 'live'}">${delivered ? icon('check', 14) : cancelled ? '' : icon('bike', 14)}${h(delivered ? 'Delivered' : cancelled ? 'Cancelled' : o.stage === 'OUT_FOR_DELIVERY' ? 'On its way' : stageLabel[o.stage] || o.stage)}</span>`;
  const meta = `<a class="onm" href="#order/${o.orderId}">${h(o.restaurantName || 'Gather Kitchen')}</a><div class="ometa">Order #${orderNum(o)} · ${fmtOrderWhen(o.createdAt)} · ${money(o.totalMinor)}</div><div class="oitems">${h(o.items.map((i) => `${i.qty}x ${i.name}`).join(' · '))}</div>`;
  const rvBlock = delivered && rv ? `<div class="orv"><div class="orvh"><span class="orvl">Your review</span>${starsRow(rv.rating, 16)}</div>${rv.text ? `<p class="orvq">"${h(rv.text)}"</p>` : ''}<div class="oacts"><button class="btn sm sec" data-rvw="${o.orderId}">${icon('edit', 14)}Update review</button><button class="btn sm warn" data-rvdel="${o.orderId}">${icon('trash', 14)}Delete review</button></div></div>` : '';
  let acts = '';
  if (delivered && !rv) acts = `<div class="oacts"><button class="btn sm sec" data-rvw="${o.orderId}">${icon('star', 16)}Write a review</button><button class="btn sm sec" data-reord="${o.orderId}">Reorder</button></div>`;
  else if (!delivered && !cancelled) acts = `<div class="oacts"><a class="btn sm" href="#order/${o.orderId}">${icon('navi', 16)}Track order</a><a class="btn sm sec" href="${o.driver?.phone ? `tel:${h(o.driver.phone)}` : `#order/${o.orderId}`}">${icon('bell', 16)}Contact rider</a></div>`;
  return `<div class="o rv oc">${thumbFor(o)}<div class="ob">${meta}${rvBlock}${acts}</div>${pill}</div>`;
}
function renderFavorites() {
  if (!state.user) { location.hash = 'account?next=favorites'; return; }
  const fav = state.restaurants.filter((r) => favs().has(r._id));
  main.innerHTML = `<h1 class="page-title"><small>${h((state.user.name || '').split(' ')[0])}</small>My favorites</h1>${fav.length ? `<div class="olist">${fav.map((r) => `<div class="o rv">${thumbFor({ restaurantId: r._id, restaurantName: r.name })}<div class="ob"><b>${h(r.name)}</b><small>${h((r.cuisine || []).join(', '))} · ${h(r.area)}</small></div><div class="acts2">${heartBtn(r._id, true)}<a class="btn sm sec" href="#r/${h(r._id)}" aria-label="Open ${h(r.name)}">${icon('arrow', 18)}</a></div></div>`).join('')}</div>` : `<div class="empty">${icon('heart', 44)}<h2>No favorites yet</h2><p class="hint">Tap the heart on any restaurant to save it here.</p><a class="btn" href="#home">${icon('pin', 18)}Places</a></div>`}`;
  bindFavs(main, () => renderFavorites());
  reveal(main);
}
let mlPromise;
async function maplibre() {
  if (window.maplibregl) return window.maplibregl;
  mlPromise ||= new Promise((resolve) => {
    const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = '/assets/vendor/maplibre-gl.css'; document.head.append(css);
    const sc = document.createElement('script'); sc.src = '/assets/vendor/maplibre-gl.js';
    sc.onload = () => resolve(window.maplibregl); sc.onerror = () => resolve(null);
    document.head.append(sc); setTimeout(() => resolve(window.maplibregl || null), 12000);
  });
  return mlPromise;
}
/* Maps are drawn the same way as Waypoint and CoLive: MapLibre GL with OpenFreeMap's
   "liberty" vector style (OpenStreetMap data, OpenMapTiles schema, no API key),
   ring-dot pins and route lines as GeoJSON layers, and a small credit line in the
   corner instead of the built-in attribution control. */
const MAP_STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty';
const MAP_INK = '#211B17';
const mapCredit = () => { const c = document.createElement('div'); c.className = 'mapcredit'; c.innerHTML = '<a href="https://openfreemap.org/" target="_blank" rel="noopener">OpenFreeMap</a> &middot; <a href="https://www.openmaptiles.org/" target="_blank" rel="noopener">OpenMapTiles</a> &middot; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a>'; return c; };
async function osmMap(el, center, zoom = 14, onFail = null) {
  const ml = await maplibre();
  if (!ml || !el.isConnected) return null;
  const map = new ml.Map({ container: el, style: MAP_STYLE_URL, center: [center.lng, center.lat], zoom, attributionControl: false });
  map.addControl(new ml.NavigationControl({ showCompass: false }), 'top-right');
  el.append(mapCredit());
  if (onFail) setTimeout(() => { if (!map.loaded() && el.isConnected) { map.remove(); onFail(); } }, 10000);
  // 'load' fires only once per style and loaded() flips false while tiles stream,
  // so every overlay must gate on this one promise, never on a fresh 'load' wait.
  const ready = new Promise((res) => { if (map.loaded()) res(); else map.once('load', res); });
  return { ml, map, ready };
}
function staticMapFallback(el, point) {
  if (!el) return;
  el.hidden = false; el.innerHTML = '';
  const img = new Image(); img.className = 'smap'; img.alt = 'Map around the delivery address';
  img.onerror = () => { el.innerHTML = `<div class="pinc">${icon('pin', 40)}</div>`; };
  img.src = `/api/geo/map?lat=${point.lat}&lng=${point.lng}&zoom=15&w=800&h=480`;
  const pm = document.createElement('i'); pm.className = 'pinm'; pm.innerHTML = icon('pin', 34);
  el.append(img, pm);
}
/* Swiggy-style rider: an original top-down red scooter-with-helmeted-rider
   figure, drawn on a canvas with two-tone shading, glossy highlights and a soft
   ground shadow for a 3D look; bold shapes stay crisp at map size. The figure
   points up, so map rotation equals the bearing of travel. */
const riderBadge = (map, ready) => new Promise((resolve) => {
  // Images can only be registered after the style has loaded.
  if (map.hasImage('rider')) return resolve();
  if (!ready) return resolve();
  Promise.race([ready, new Promise((r) => setTimeout(r, 12000))]).then(() => {
  if (map.hasImage('rider')) return resolve();
  const size = 64, cv = document.createElement('canvas'); cv.width = cv.height = size;
  const x = cv.getContext('2d');
  x.scale(size / 24, size / 24);
  const rr = (a, b, w, ht, r) => { x.beginPath(); x.roundRect(a, b, w, ht, r); x.fill(); };
  const ell = (cx, cy, rx, ry) => { x.beginPath(); x.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); x.fill(); };
  const body = (tl, br) => { const g = x.createLinearGradient(tl[0], tl[1], br[0], br[1]); g.addColorStop(0, '#ff5a45'); g.addColorStop(1, '#c22415'); return g; };
  // soft ground shadow, offset down-right like a low sun
  x.save(); x.fillStyle = 'rgba(20,10,8,.26)'; x.filter = 'blur(1.6px)'; ell(12.9, 14.3, 6.7, 7.9); x.restore();
  x.fillStyle = body([5, 3.5], [19, 7]);
  rr(4.6, 4.1, 14.8, 2.3, 1.15);                                     // handlebar
  x.fillStyle = '#8f1a0f';
  ell(5.1, 4.5, 1.25, 1.25); ell(18.9, 4.5, 1.25, 1.25);             // mirrors
  x.fillStyle = body([10, 5], [14, 10]);
  rr(10.1, 5.2, 3.8, 4.6, 1.9);                                      // front apron
  x.fillStyle = body([7, 8], [17, 17]);
  ell(9.1, 11.6, 1.7, 3.1); ell(14.9, 11.6, 1.7, 3.1);               // legs on the floorboard
  x.fillStyle = body([7, 9], [17, 16]);
  ell(12, 13.2, 4.9, 3.9);                                           // rider shoulders
  const hg = x.createRadialGradient(11, 9.4, .4, 12, 10.4, 2.9);
  hg.addColorStop(0, '#ff7a63'); hg.addColorStop(.55, '#e53220'); hg.addColorStop(1, '#b01e10');
  x.fillStyle = hg;
  ell(12, 10.4, 2.7, 2.7);                                           // helmet
  x.fillStyle = 'rgba(255,255,255,.5)';
  ell(11.1, 9.5, .75, .55);                                          // helmet glint
  x.fillStyle = body([8, 16], [16, 22]);
  rr(7.6, 16.2, 8.8, 5.2, 1.5);                                      // delivery box
  x.fillStyle = 'rgba(255,255,255,.22)';
  rr(8.4, 16.9, 7.2, 1.1, .55);                                      // box lid highlight
  try { if (!map.hasImage('rider')) map.addImage('rider', x.getImageData(0, 0, size, size), { pixelRatio: 2 }); } catch { /* rider stays a plain dot */ }
  resolve();
  });
});
/* Walk a road polyline by fraction of its length, with the bearing of the segment
   under the rider. Flat-earth math is fine at city scale. */
const lineNav = (coords) => {
  const seg = []; let total = 0;
  for (let i = 1; i < coords.length; i++) {
    const dy = (coords[i][1] - coords[i - 1][1]) * 111000, dx = (coords[i][0] - coords[i - 1][0]) * 111000 * Math.cos(coords[i - 1][1] * Math.PI / 180);
    const d = Math.hypot(dx, dy); seg.push({ d, dx, dy }); total += d;
  }
  const at = (frac) => {
    let want = Math.max(0, Math.min(1, frac)) * total;
    for (let i = 1; i < coords.length; i++) {
      const g = seg[i - 1];
      if (want <= g.d || i === coords.length - 1) {
        const t = g.d ? Math.min(1, want / g.d) : 0;
        const bearing = (Math.atan2(g.dx, g.dy) * 180 / Math.PI + 360) % 360;
        return { lat: coords[i - 1][1] + (coords[i][1] - coords[i - 1][1]) * t, lng: coords[i - 1][0] + (coords[i][0] - coords[i - 1][0]) * t, bearing };
      }
      want -= g.d;
    }
    return { lat: coords.at(-1)[1], lng: coords.at(-1)[0], bearing: 0 };
  };
  // Distance along the line of the nearest point on any segment (not just the nearest vertex,
  // which snapped to a point behind the rider and made it hop back on every poll).
  const project = (p) => {
    const cy = Math.cos(p.lat * Math.PI / 180) * 111000;
    let best = Infinity, bestAt = 0, acc = 0;
    for (let i = 1; i < coords.length; i++) {
      const ax = coords[i - 1][0] * cy, ay = coords[i - 1][1] * 111000, bx = coords[i][0] * cy, by = coords[i][1] * 111000;
      const vx = bx - ax, vy = by - ay, l2 = vx * vx + vy * vy;
      const t = l2 ? Math.max(0, Math.min(1, ((p.lng * cy - ax) * vx + (p.lat * 111000 - ay) * vy) / l2)) : 0;
      const d = Math.hypot(ax + vx * t - p.lng * cy, ay + vy * t - p.lat * 111000);
      if (d < best) { best = d; bestAt = acc + t * seg[i - 1].d; }
      acc += seg[i - 1].d;
    }
    return total ? bestAt / total : 0;
  };
  return { at, project };
};
/* Tracking map, drawn like Waypoint's Today map: the driver starts at the restaurant,
   the road path is the real route between restaurant and dropoff (a dashed line when
   only a straight estimate is available), pins are ring dots, and the ETA comes from
   live traffic. */
async function mountTrackMap(el, o) {
  // The order's recorded pickup is the truth for where this order is cooked;
  // the boot-cached restaurant list can hold a stale location after the owner
  // moves the pin, so never use it for the route origin.
  let from = o.pickup && Number.isFinite(o.pickup.lat) && Number.isFinite(o.pickup.lng) ? { lat: o.pickup.lat, lng: o.pickup.lng } : null;
  if (!from) {
    const rest = await api(`/restaurants/${encodeURIComponent(o.restaurantId)}`).then((d) => d.restaurant).catch(() => state.restaurants.find((r) => r._id === o.restaurantId));
    from = rest && Number.isFinite(rest.lat) && Number.isFinite(rest.lng) ? { lat: rest.lat, lng: rest.lng } : null;
  }
  el.hidden = false; el.innerHTML = '';
  const m = await osmMap(el, from || o.address, 14, () => staticMapFallback(el, o.address));
  if (!m) { staticMapFallback(el, o.address); return null; }
  const { ml, map, ready } = m;
  new ResizeObserver(() => map.resize()).observe(el);
  await riderBadge(map, ready);
  const dpos = Number.isFinite(o.driver?.lat) ? { lat: o.driver.lat, lng: o.driver.lng } : from;
  const pt = (pnt, k, extra = {}) => ({ type: 'Feature', properties: { k, ...extra }, geometry: { type: 'Point', coordinates: [pnt.lng, pnt.lat] } });
  const anim = { nav: null, outAt: 0, driveSec: 0, timer: 0, shown: 0, targetOut: null };
  const setDriver = (pnt, bearing = 0) => { const src = map.getSource('gt-driver'); if (src) src.setData(pt(pnt, 'driver', { bearing })); };
  const tick = () => {
    if (!document.contains(el)) return;
    // A poll can only pull the rider forward, and it eases there; the shown progress never goes back.
    if (anim.targetOut != null) {
      const gap = anim.outAt - anim.targetOut;
      if (gap > 250) anim.outAt -= gap * 0.06; else { anim.outAt = anim.targetOut; anim.targetOut = null; }
    }
    const f = Math.max(anim.shown, Math.min(1, (Date.now() - anim.outAt) / (anim.driveSec * 1000)));
    anim.shown = f;
    const p = anim.nav.at(f);
    setDriver(p, p.bearing);
    if (f < 1) anim.timer = setTimeout(tick, 100);
  };
  const draw = () => {
    if (!map.getSource('gt-pins')) {
      const pins = [pt(o.address, 'drop')]; if (from) pins.push(pt(from, 'rest'));
      map.addSource('gt-pins', { type: 'geojson', data: { type: 'FeatureCollection', features: pins } });
      map.addLayer({ id: 'gt-pins-l', type: 'circle', source: 'gt-pins', paint: { 'circle-radius': 8, 'circle-color': '#FFFFFF', 'circle-stroke-color': MAP_INK, 'circle-stroke-width': 4 } });
    }
    if (dpos && !map.getSource('gt-driver')) {
      map.addSource('gt-driver', { type: 'geojson', data: pt(dpos, 'driver', { bearing: 0 }) });
      map.addLayer({ id: 'gt-driver-l', type: 'symbol', source: 'gt-driver', layout: { 'icon-image': 'rider', 'icon-size': 1, 'icon-rotate': ['get', 'bearing'], 'icon-rotation-alignment': 'map', 'icon-allow-overlap': true, 'icon-ignore-placement': true } });
    }
  };
  ready.then(draw);
  // MapLibre can miss a runtime addImage in the icon atlas it already built, so
  // once the map first goes idle, re-add the rider to force the atlas to refresh.
  map.once('idle', () => { const img = map.getImage('rider'); if (img) { map.removeImage('rider'); map.addImage('rider', img.data, { pixelRatio: 2 }); } });
  if (from) {
    try {
      const rt = await api(`/geo/route?fromLat=${from.lat}&fromLng=${from.lng}&toLat=${o.address.lat}&toLng=${o.address.lng}`);
      const drawRoute = () => {
        if (!map.getSource('gt-route')) map.addSource('gt-route', { type: 'geojson', data: rt.line });
        if (!map.getLayer('gt-route-l')) map.addLayer({ id: 'gt-route-l', type: 'line', source: 'gt-route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: rt.source === 'tomtom' ? { 'line-color': MAP_INK, 'line-width': 5 } : { 'line-color': '#C94A1B', 'line-width': 4, 'line-dasharray': [2, 2] } }, map.getLayer('gt-pins-l') ? 'gt-pins-l' : undefined);
        map.fitBounds(new ml.LngLatBounds([from.lng, from.lat], [o.address.lng, o.address.lat]), { padding: 80, maxZoom: 15 });
      };
      ready.then(drawRoute);
      // Real-time ride: the rider's clock starts when the order went out, the route
      // time is the same estimate the customer saw, and each server position poll
      // re-anchors the animation so it can never drift.
      if (o.stage === 'OUT_FOR_DELIVERY') {
        anim.nav = lineNav(rt.line.coordinates);
        anim.driveSec = Math.max(60, rt.driveMin * 60);
        const outEv = (o.events || []).find((e) => e.stage === 'OUT_FOR_DELIVERY');
        anim.outAt = outEv ? new Date(outEv.at).getTime() : Date.now() - anim.nav.project(dpos || from) * anim.driveSec * 1000;
        tick();
      }
    } catch { /* the pins still show where it is */ }
  }
  return { map, moveDriver: (lat2, lng2) => { if (anim.nav) { const target = Date.now() - anim.nav.project({ lat: lat2, lng: lng2 }) * anim.driveSec * 1000; if (target < anim.outAt) anim.targetOut = target; } else setDriver({ lat: lat2, lng: lng2 }); } };
}
async function renderOrder(id) {
  main.innerHTML = '<div class="skel" style="margin-top:20px"></div>';
  let mm = null, built = false, lastStage = null, typeTimer = 0;
  const setHeading = (o) => {
    const sm = $('#osmall'), hd = $('#otitle');
    if (!sm || !hd) return;
    const small = o.restaurantName || 'Gather Kitchen', text = o.stage === 'CONFIRMED' ? 'Order placed' : stageLabel[o.stage] || 'Order';
    if (sm.textContent !== small) sm.textContent = small;
    if (hd.dataset.txt === text) return;
    hd.dataset.txt = text;
    clearInterval(typeTimer);
    // Fade and blur out, then type the new status in, sharpening as it lands.
    hd.classList.add('swap');
    setTimeout(() => {
      if (!document.contains(hd)) return;
      hd.textContent = '';
      hd.classList.remove('swap');
      hd.classList.add('typing');
      let i = 0;
      typeTimer = setInterval(() => {
        i += 1;
        hd.textContent = text.slice(0, i);
        if (i >= text.length) { clearInterval(typeTimer); typeTimer = 0; hd.classList.remove('typing'); }
      }, 36);
    }, 190);
  };
  // Waypoint-style pill floating on the map: one element, text swapped in place.
  const pill = (htmlText) => {
    const el = $('#teta');
    if (!el) return;
    if (!htmlText) { el.hidden = true; el.innerHTML = ''; el.dataset.txt = ''; return; }
    el.hidden = false;
    if (el.dataset.txt !== htmlText) { el.dataset.txt = htmlText; el.innerHTML = htmlText; }
  };
  const refreshEta = async (o) => {
    if (o.status === 'CANCELLED' || o.stage === 'DELIVERED') return pill('');
    if (o.stage === 'OUT_FOR_DELIVERY' && Number.isFinite(o.driver?.lat)) {
      try {
        const e = await api(`/geo/route?fromLat=${o.driver.lat}&fromLng=${o.driver.lng}&toLat=${o.address.lat}&toLng=${o.address.lng}`);
        pill(`${icon('bike', 16)}<span><b>${h(o.driver.name || 'Your partner')}</b> · about ${e.driveMin} min away</span>`);
      } catch { /* keep the last estimate */ }
    } else {
      try {
        const e = await api(`/eta?restaurantId=${encodeURIComponent(o.restaurantId)}&lat=${o.address.lat}&lng=${o.address.lng}`);
        pill(`${icon('clock', 16)}<span>Arriving in about <b>${e.totalMin} min</b> · ${km(e.distanceM)}</span>`);
      } catch { /* keep the last estimate */ }
    }
  };
  const renderDetails = (o) => {
    const bad = o.status === 'CANCELLED';
    const d = $('#odetails');
    if (!d) return;
    d.innerHTML = `${receiptHtml({ lines: o.items.map((i) => ({ ...i })), total: o.totalMinor, tax: o.taxMinor ?? null, stage: bad ? 'CONFIRMED' : o.stage, flat: true, head: `ORDER ${id.slice(0, 8).toUpperCase()}`, group: o.group || null })}<div class="oinfo"><div class="oin">${icon('pin', 20)}<b>Delivering to</b><span class="ov">${h(addrPlace(o))}</span></div><div class="oin">${icon('bike', 20)}<b>Partner</b><span class="ov">${h(o.driver?.name || '—')}</span></div><div class="oin">${icon(o.payment?.method === 'cod' ? 'cash' : 'card', 20)}<b>Payment</b><span class="ov">${h(o.payment?.status === 'REFUNDED' ? 'Refunded' : o.payment?.status === 'VOIDED' ? 'Not charged' : o.payment?.label || '—')}</span></div></div>${o.stage === 'CONFIRMED' ? `<button class="btn sec sm" id="cancel" style="margin-top:16px">${icon('x', 18)}Cancel order</button>` : ''}</div>${o.stage === 'DELIVERED' ? '<div class="panel" id="rvpanel" style="margin-top:18px"></div>' : ''}`;
    const cb = $('#cancel');
    if (cb) cb.onclick = async () => { if (!confirm('Cancel this order?')) return; cb.disabled = true; try { await api(`/orders/${id}/cancel`, { method: 'POST', body: { reason: 'Changed my mind' } }); toast('Order cancelled'); await refresh(); } catch (err) { toast(err.message); cb.disabled = false; } };
    const fillReview = () => { const p2 = $('#rvpanel'); if (!p2) return; p2.innerHTML = reviewFormHtml(o, state.reviews?.[o.orderId]); bindReview(p2, o.orderId, fillReview); };
    if ($('#rvpanel')) loadMyReviews().then(fillReview);
  };
  const refresh = async () => {
    const o = await api(`/orders/${encodeURIComponent(id)}`);
    if (!location.hash.startsWith(`#order/${id}`)) return;
    const bad = o.status === 'CANCELLED';
    if (!built) {
      built = true;
      main.innerHTML = `<h1 class="page-title" style="margin-top:18px"><small id="osmall"></small><span id="otitle" data-txt=""></span></h1><p class="qline big" id="oq" hidden></p><div class="two"><div id="odetails"></div><div class="mapw"><div id="tmap" class="map"></div><div class="etapill" id="teta" hidden></div></div></div>`;
      mm = await mountTrackMap($('#tmap'), o);
      renderDetails(o);
    }
    setHeading(o);
    const oq = $('#oq');
    if (oq) { const show = o.ahead > 0 && !bad; oq.hidden = !show; if (show) oq.innerHTML = `${icon('receipt', 20)}<span>${o.ahead} ${o.ahead === 1 ? 'order is' : 'orders are'} ahead of yours.</span>`; }
    if (o.stage !== lastStage) {
      if (lastStage !== null) renderDetails(o);
      lastStage = o.stage;
    }
    refreshEta(o);
    if (mm?.moveDriver && Number.isFinite(o.driver?.lat)) mm.moveDriver(o.driver.lat, o.driver.lng);
  };
  await refresh();
  state.poller = setInterval(() => { if (!document.hidden) refresh().catch(() => toast('Could not refresh. Retrying.')); }, 5000);
}

/* ---------- restaurants: register + dashboard ---------- */
const uploader = (name, label, ic, value, logo) => `<div class="upl" data-up="${name}"><div class="pv ${logo ? 'logo' : ''}" style="${value ? `background-image:url('${h(value)}')` : ''}">${value ? '' : icon(ic, 26)}</div><label class="btn sec" tabindex="0" for="f-${name}">${icon('upload', 18)}${label}</label><input id="f-${name}" type="file" accept="image/*"><input type="hidden" name="${name}" value="${h(value || '')}"></div>`;
function bindUploads(root) {
  $$('.upl', root).forEach((u) => {
    const file = $('input[type=file]', u), hid = $('input[type=hidden]', u), pv = $('.pv', u);
    file.onchange = async () => {
      try { const data = await readImage(file.files[0], u.dataset.up === 'logo' ? 500 : 1100); hid.value = data; pv.style.backgroundImage = `url('${data}')`; pv.innerHTML = ''; }
      catch (err) { toast(err.message); }
    };
  });
}
const CUISINES = ['North Indian', 'South Indian', 'Maharashtrian', 'Chinese', 'Pizza', 'Burgers', 'Biryani', 'Cafe', 'Bakery', 'Desserts', 'Street food', 'Barbecue', 'Fast food', 'Beverages'];
const cuisineField = (cur = []) => { const one = cur.length === 1 && CUISINES.includes(cur[0]); const custom = cur.length > 0 && !one; return `<label class="fld"><span>${icon('grill', 18)}Cuisine</span><select name="cuisineSel" id="cuisineSel"><option value="">Choose a cuisine</option>${CUISINES.map((c) => `<option ${one && cur[0] === c ? 'selected' : ''}>${c}</option>`).join('')}<option value="__custom" ${custom ? 'selected' : ''}>Custom</option></select></label><label class="fld" id="cuisineBox" ${custom ? '' : 'hidden'}><span>Your cuisine</span><input name="cuisineCustom" maxlength="90" placeholder="For example Goan, Jain" value="${custom ? h(cur.join(', ')) : ''}"></label>`; };
const bindCuisine = (form) => { const sel = form.elements.cuisineSel, box = $('#cuisineBox', form); if (!sel) return; sel.onchange = () => { box.hidden = sel.value !== '__custom'; if (!box.hidden) form.elements.cuisineCustom.focus(); }; };
const readCuisine = (form) => form.elements.cuisineSel?.value === '__custom' ? String(form.elements.cuisineCustom.value || '').split(',').map((x) => x.trim()).filter(Boolean) : (form.elements.cuisineSel?.value ? [form.elements.cuisineSel.value] : []);
const restaurantFields = (r = {}) => `<h3 class="sub">${icon('store', 20)}Basics</h3><label class="fld"><span>Restaurant name</span><input name="name" required minlength="2" maxlength="80" value="${h(r.name || '')}"></label>${cuisineField(r.cuisine || [])}<div class="cols"><label class="fld"><span>Area</span><input name="area" required minlength="2" maxlength="60" value="${h(r.area || '')}"></label><label class="fld"><span>Prep minutes</span><input name="prepMinutes" type="number" min="5" max="120" required value="${h(r.prepMinutes || 25)}"></label></div><label class="fld"><span>About <small class="opt">Optional</small></span><textarea name="description" maxlength="280">${h(r.description || '')}</textarea></label><label class="chk"><input type="checkbox" name="veg" ${r.veg ? 'checked' : ''}><span>Pure veg</span></label><h3 class="sub">${icon('pin', 20)}Contact and location</h3><label class="fld"><span>Address</span><textarea name="address" required minlength="8" maxlength="300">${h(r.address || '')}</textarea></label><label class="fld"><span>Phone</span><input name="phone" type="tel" inputmode="tel" required pattern="[0-9+ \\x2d]{8,20}" value="${h(r.phone || '')}"></label>${geoBlock(r, 'Pin my location')}<h3 class="sub">${icon('image', 20)}Photos</h3>${uploader('image', 'Cover photo', 'image', r.image)}<div style="height:12px"></div>${uploader('logo', 'Logo', 'store', r.logo, true)}`;
const readRestaurant = (form) => { const f = new FormData(form); return { name: f.get('name'), cuisine: readCuisine(form), area: f.get('area'), prepMinutes: Number(f.get('prepMinutes') || 25), address: f.get('address'), phone: f.get('phone'), description: f.get('description'), lat: Number(f.get('lat')), lng: Number(f.get('lng')), veg: !!form.elements.veg?.checked, image: f.get('image') || undefined, logo: f.get('logo') || undefined }; };
function renderBusiness() {
  if (state.user?.role === 'business') { location.hash = 'business/dashboard'; return; }
  const steps = ['You', 'Your place', 'Find you'];
  const fld = (ic, label, inner) => `<label class="fld"><span>${ic ? icon(ic, 18) : ''}${label}</span>${inner}</label>`;
  main.innerHTML = `<h1 class="page-title">Open your kitchen</h1><div class="wiz panel"><ol class="wsteps" id="ws">${steps.map((t, n) => `<li data-n="${n}"><b>${n + 1}</b><span>${t}</span></li>`).join('')}</ol><div class="wbar"><i id="wbar"></i></div>
  <form id="bf" novalidate>
  <section data-step="0">${fld('user', 'Your name', '<input name="owner" required minlength="2" maxlength="80" autocomplete="name">')}${fld('', 'Email', '<input name="email" type="email" required autocomplete="email" spellcheck="false">')}${fld('lock', 'Password', '<input name="password" type="password" required minlength="10" maxlength="128" autocomplete="new-password">')}</section>
  <section data-step="1" hidden>${fld('store', 'Restaurant name', '<input name="name" required minlength="2" maxlength="80">')}${cuisineField([])}${fld('pin', 'Area', '<input name="area" required minlength="2" maxlength="60">')}<label class="chk"><input type="checkbox" name="veg"><span>Pure veg</span></label></section>
  <section data-step="2" hidden>${fld('home', 'Address', '<textarea name="address" required minlength="8" maxlength="300"></textarea>')}${fld('phone', 'Phone', '<input name="phone" type="tel" inputmode="tel" required pattern="[0-9+ \\x2d]{8,20}">')}${geoBlock({}, 'Pin my location')}</section>
  <p class="err" id="berr" role="alert"></p>
  <div class="wnav"><button type="button" class="btn sec" id="wback" hidden>${icon('back', 18)}Back</button><button class="btn" type="submit" id="wnext">Next${icon('arrow', 18)}</button></div></form></div>`;
  const f = $('#bf'); bindLocate(f); bindCuisine(f);
  let step = 0;
  const show = () => {
    $$('section[data-step]', f).forEach((el) => { el.hidden = Number(el.dataset.step) !== step; });
    $$('#ws li').forEach((li) => { const n = Number(li.dataset.n); li.className = n < step ? 'done' : n === step ? 'now' : ''; });
    $('#wbar').style.width = `${((step + 1) / steps.length) * 100}%`;
    $('#wback').hidden = step === 0;
    $('#wnext').innerHTML = step === steps.length - 1 ? `${icon('store', 20)}Open my kitchen` : `Next${icon('arrow', 18)}`;
    $('#berr').textContent = '';
    const first = $('section:not([hidden]) input, section:not([hidden]) textarea', f); if (first && step > 0) first.focus({ preventScroll: true });
  };
  $('#wback').onclick = () => { step = Math.max(0, step - 1); show(); };
  show();
  f.onsubmit = async (ev) => {
    ev.preventDefault();
    const cur = $(`section[data-step="${step}"]`, f);
    for (const el of $$('input,textarea', cur)) { if (!el.checkValidity()) { el.reportValidity(); return; } }
    if (step < steps.length - 1) { step += 1; show(); return; }
    if (!hasPin(f)) { $('#berr').textContent = 'Tap "Pin my location" so customers and riders can find you.'; return; }
    const b = $('#wnext'); b.disabled = true;
    try { const fd = new FormData(f); state.user = (await api('/business/register', { method: 'POST', body: { name: fd.get('owner'), email: fd.get('email'), password: fd.get('password'), restaurant: readRestaurant(f) } })).user; shell('dashboard'); state.dash.tab = 'menu'; location.hash = 'business/dashboard'; }
    catch (err) { $('#berr').textContent = err.message; b.disabled = false; }
  };
}
async function renderDashboard() {
  if (state.user?.role !== 'business') { location.hash = state.user ? 'home' : 'account'; return; }
  const draw = async () => {
    const tab = state.dash.tab;
    const { restaurant: rest, items } = await api('/business/restaurant');
    const tabs = [['orders', 'receipt', 'Orders'], ['menu', 'list', 'Menu'], ['listing', 'store', 'Listing'], ['reviews', 'star', 'Reviews']];
    main.innerHTML = `<h1 class="page-title"><small>${h(rest.area)}</small>${h(rest.name)}</h1><div class="dash"><nav class="cats">${tabs.map(([k, ic, l]) => `<a href="#" data-tab="${k}" class="${tab === k ? 'on' : ''}">${icon(ic, 18)}${l}</a>`).join('')}<a href="#r/${h(rest._id)}">${icon('eye', 18)}View page</a></nav><div id="pane"></div></div>`;
    $$('[data-tab]').forEach((a) => a.onclick = (ev) => { ev.preventDefault(); state.dash.tab = a.dataset.tab; draw(); });
    const pane = $('#pane');
    if (tab === 'orders') await drawOrders(pane, draw);
    else if (tab === 'menu') drawMenu(pane, rest, items, draw);
    else if (tab === 'reviews') await drawReviews(pane);
    else drawListing(pane, rest, draw);
  };
  await draw();
  state.poller = setInterval(() => { if (!document.hidden && state.dash.tab === 'orders' && $('#pane') && !document.activeElement?.closest('#pane form')) drawOrders($('#pane'), null).catch(() => {}); }, 15000);
}
const NEXT = { CONFIRMED: ['PREPARING', 'Start cooking', 'pan'], PREPARING: ['READY', 'Ready', 'box'] };
async function drawOrders(pane, draw) {
  const { orders } = await api('/business/orders');
  const live = orders.filter((o) => !['DELIVERED', 'CANCELLED'].includes(o.stage));
  pane.innerHTML = live.length ? live.map((o) => `<div class="ticket"><div class="tp"><span>${icon('receipt', 16)} ${o.orderId.slice(0, 8).toUpperCase()}</span><span class="statebar live">${h(stageLabel[o.stage] || o.stage)}</span></div><b>${h(o.customerName)}</b>${prefTags(o.prefs)}${o.items.map((i) => `<div class="l"><span>${i.qty} × ${h(i.name)}</span><b>${money(i.qty * i.unitMinor)}</b></div>`).join('')}${o.taxMinor != null ? `<div class="l"><span>GST</span><b>${money(o.taxMinor)}</b></div>` : ''}<div class="l" style="border:0"><b>Total</b><b>${money(o.totalMinor)}</b></div>${NEXT[o.stage] ? `<button class="bt" data-adv="${o.orderId}" data-next="${NEXT[o.stage][0]}">${icon(NEXT[o.stage][2], 18)}${NEXT[o.stage][1]}</button>` : ''}</div>`).join('') : `<div class="empty">${icon('receipt', 44)}</div>`;
  $$('[data-adv]', pane).forEach((b) => b.onclick = async () => { b.disabled = true; try { await api(`/operator/orders/${b.dataset.adv}/advance`, { method: 'POST', body: { stage: b.dataset.next } }); toast('Updated'); await drawOrders(pane, draw); } catch (err) { toast(err.message); b.disabled = false; } });
}
function itemForm(i = {}) {
  return `<form id="itf"><label class="fld"><span>${icon('edit', 18)}Name</span><input name="name" required minlength="2" maxlength="80" value="${h(i.name || '')}"></label><div class="cols"><label class="fld"><span>${icon('cash', 18)}Price (₹)</span><input name="price" type="number" min="1" max="100000" step="1" required value="${i.basePrice ? i.basePrice / 100 : ''}"></label><label class="fld"><span>${icon('list', 18)}Section</span><input name="category" required minlength="2" maxlength="40" value="${h(i.category || '')}"></label></div><label class="fld"><span>${icon('edit', 18)}Description</span><textarea name="description" maxlength="200">${h(i.description || '')}</textarea></label><label class="fld"><span>${icon('leaf', 18)}Type</span><select name="diet"><option value="veg" ${(i.tags || []).includes('veg') ? 'selected' : ''}>Veg</option><option value="non-veg" ${(i.tags || []).includes('non-veg') ? 'selected' : ''}>Non-veg</option><option value="egg" ${(i.tags || []).includes('egg') ? 'selected' : ''}>Egg</option></select></label>${uploader('image', 'Photo', 'image', i.image)}<p class="err" id="ierr" role="alert"></p><div class="mb"><button class="btn" type="submit">${icon('check', 18)}Save</button></div></form>`;
}
function openItemModal(item, done) {
  openModal(`<h2>${item?._id ? 'Edit item' : 'New item'}</h2>${itemForm(item || {})}`);
  const f = $('#itf', modal); bindUploads(f);
  f.onsubmit = async (ev) => {
    ev.preventDefault(); const fd = new FormData(f), b = f.querySelector('[type=submit]'); b.disabled = true;
    const body = { name: fd.get('name'), basePrice: Math.round(Number(fd.get('price')) * 100), category: fd.get('category'), description: fd.get('description'), tags: [fd.get('diet')], image: fd.get('image'), available: item?.available !== false };
    try { await api(item?._id ? `/business/items/${encodeURIComponent(item._id)}` : '/business/items', { method: item?._id ? 'PUT' : 'POST', body }); modal.close(); done(); }
    catch (err) { $('#ierr', modal).textContent = err.message; b.disabled = false; }
  };
}
function drawMenu(pane, rest, items, draw) {
  pane.innerHTML = `<div class="panel"><div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px"><h3 style="font-size:22px">${icon('list', 22)} Menu</h3><button class="btn sm" id="new">${icon('plus', 18)}Add item</button></div>${items.length ? items.map((i) => `<div class="mi">${(i.tags || []).includes('non-veg') ? vegMark(false) : vegMark(true)}<div class="nm"><b>${h(i.name)}</b><small>${h(itemCat(i))} · ${money(i.basePrice ?? 0)}</small></div><div class="acts"><button class="ib" data-av="${h(i._id)}" aria-label="${i.available === false ? 'Mark available' : 'Mark unavailable'}">${icon(i.available === false ? 'eye' : 'check', 18)}</button><button class="ib" data-ed="${h(i._id)}" aria-label="Edit">${icon('edit', 18)}</button><button class="ib del" data-rm="${h(i._id)}" aria-label="Remove">${icon('trash', 18)}</button></div></div>`).join('') : `<ul class="todo"><li class="done">${icon('check', 18)}Register your restaurant</li><li>${icon('plus', 18)}Add your first dish</li><li class="${rest.image ? 'done' : ''}">${icon(rest.image ? 'check' : 'image', 18)}Add a cover photo in Listing</li></ul>`}</div>`;
  $('#new').onclick = () => openItemModal(null, draw);
  $$('[data-ed]', pane).forEach((b) => b.onclick = () => openItemModal(items.find((i) => i._id === b.dataset.ed), draw));
  $$('[data-av]', pane).forEach((b) => b.onclick = async () => { const i = items.find((x) => x._id === b.dataset.av); try { await api(`/business/items/${encodeURIComponent(i._id)}`, { method: 'PUT', body: { ...i, available: i.available === false } }); draw(); } catch (err) { toast(err.message); } });
  $$('[data-rm]', pane).forEach((b) => b.onclick = async () => { if (!confirm('Remove this item?')) return; try { await api(`/business/items/${encodeURIComponent(b.dataset.rm)}`, { method: 'DELETE', body: {} }); draw(); } catch (err) { toast(err.message); } });
}
async function drawReviews(pane) {
  const d = await api('/business/reviews');
  pane.innerHTML = `<div class="panel"><h3 style="font-size:22px;display:flex;align-items:center;gap:8px">${icon('star', 22)} Reviews</h3><div style="margin-top:10px">${reviewListHtml(d, 'No reviews yet. Reviews appear here after customers rate their delivered orders.')}</div></div>`;
}

function drawListing(pane, rest, draw) {
  pane.innerHTML = `<form class="panel" id="lf">${restaurantFields(rest)}<p class="err" id="lerr" role="alert"></p><div class="acts"><button class="btn" type="submit">${icon('check', 18)}Save</button>${rest.lat != null ? `<a class="btn sec" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(rest.lat + ',' + rest.lng)}" target="_blank" rel="noopener">${icon('navi', 18)}View in Maps</a>` : ''}</div></form>`;
  const f = $('#lf'); bindLocate(f); bindUploads(f); bindCuisine(f);
  f.onsubmit = async (ev) => { ev.preventDefault(); const b = f.querySelector('[type=submit]'); b.disabled = true; try { await api('/business/restaurant', { method: 'PUT', body: readRestaurant(f) }); toast('Saved'); draw(); } catch (err) { $('#lerr').textContent = err.message; b.disabled = false; } };
}


/* ---------- settings ---------- */
async function renderSettings() {
  if (!state.user) { location.hash = 'account?next=settings'; return; }
  const p = state.user.prefs || {}, pay = p.payment === 'cod' ? 'cod' : 'mock';
  main.innerHTML = `<h1 class="page-title"><small>${h(state.user.email)}</small>Settings</h1><form class="panel" id="pf" style="max-width:720px">${prefsCards(p)}<label class="fld" style="margin-top:14px"><span>${icon('edit', 18)}Delivery note <small class="opt">Optional</small></span><input name="prefnote" maxlength="200" placeholder="For example: the gate is shared with the next house" value="${h(p.note || '')}"></label><h3 class="sub" style="margin-top:20px">${icon('card', 20)}Preferred payment</h3><div class="payrow" id="pfpay"><label class="payc ${pay === 'mock' ? 'on' : ''}"><input type="radio" name="paypref" value="mock" ${pay === 'mock' ? 'checked' : ''} hidden><span>${icon('card', 20)}Pay now</span></label><label class="payc ${pay === 'cod' ? 'on' : ''}"><input type="radio" name="paypref" value="cod" ${pay === 'cod' ? 'checked' : ''} hidden><span>${icon('cash', 20)}Cash on delivery</span></label></div><p class="err" id="prerr" role="alert"></p><button class="btn" type="submit">${icon('check', 18)}Save preferences</button></form><details class="more credits"><summary>${icon('pin', 18)}Map and data credits</summary><p class="hint">Map data © OpenStreetMap contributors, available under the Open Database License (ODbL). Tile schema and cartography © OpenMapTiles (CC BY 4.0). Tiles provided by OpenFreeMap. Rendering by MapLibre GL JS (vendored in assets/vendor). Routing, traffic and arrival estimates by TomTom. Restaurant photos supplied by the project owner. Craving photos from Wikimedia Commons, see assets/crave/CREDITS.json.</p><p class="hint clinks"><a class="lnk" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap data and copyright</a> &middot; <a class="lnk" href="https://opendatacommons.org/licenses/odbl/1-0/" target="_blank" rel="noopener">Open Database License (ODbL)</a> &middot; <a class="lnk" href="https://github.com/openmaptiles/openmaptiles/blob/master/LICENSE.md" target="_blank" rel="noopener">OpenMapTiles attribution and license</a> &middot; <a class="lnk" href="https://openfreemap.org/" target="_blank" rel="noopener">OpenFreeMap tile provider</a> &middot; <a class="lnk" href="https://github.com/maplibre/maplibre-gl-js/blob/main/LICENSE.txt" target="_blank" rel="noopener">MapLibre GL JS license</a></p></details>`;
  const f = $('#pf'); bindPrefCards(f);
  $$('#pfpay input[name=paypref]').forEach((r) => r.addEventListener('change', () => $$('#pfpay .payc').forEach((l) => l.classList.toggle('on', l.querySelector('input').checked))));
  f.onsubmit = async (ev) => { ev.preventDefault(); try { await savePrefs(f); toast('Preferences saved'); } catch (err) { $('#prerr').textContent = err.message; } };
  reveal(main);
}

/* ---------- group order ---------- */
const GROUP_STATUS = { OPEN: 'Open', LOCKED: 'Waiting for payments', PLACED: 'Placed', CANCELLED: 'Cancelled' };
const shareUrl = (code) => `${location.origin}${location.pathname}#g/${code}`;
function groupMenu(items, g) {
  const open = g.status === 'OPEN', mine = (id) => g.shares.find((s) => s.userId === g.me)?.lines.filter((l) => l.itemId === id).reduce((n, l) => n + l.qty, 0) || 0;
  const cats = [...new Set(items.map(itemCat))];
  return cats.map((c) => `<section class="grp"><h2>${h(c)}</h2>${items.filter((i) => itemCat(i) === c).map((i) => `<div class="item ${i.available === false ? 'off' : ''}">${i.image ? `<div class="th" style="background-image:url('${h(i.image)}')" role="img" aria-label="${h(i.name)}"></div>` : ''}<div><h4>${(i.tags || []).includes('veg') ? vegMark(true) + ' ' : (i.tags || []).includes('non-veg') ? vegMark(false) + ' ' : ''}${h(i.name)}</h4><div class="pr">${i.sizes ? 'From ' : ''}${money(i.basePrice ?? i.sizes?.[0]?.price ?? 0)}</div>${i.description ? `<p>${h(i.description)}</p>` : ''}</div><div class="ctl">${i.available === false ? '<span class="tag">Unavailable</span>' : open ? `${mine(i._id) ? `<span class="tag">Added ×${mine(i._id)}</span>` : ''}<button class="addb" data-gadd="${h(i._id)}">ADD</button>` : ''}</div></div>`).join('')}</section>`).join('');
}
function invitePanel(g) {
  const url = shareUrl(g.code);
  return `<div class="invite"><h4>${icon('link', 18)}Invite friends and family</h4>${/^(localhost|127\.|10\.|192\.168\.|\[?::1)/.test(location.hostname) ? '' : `<input class="lnk-in" id="glink" readonly value="${h(url)}" aria-label="Invite link">`}<div class="irow"><button class="btn sec sm" id="gcopy">${icon('link', 18)}Copy link</button>${navigator.share ? `<button class="btn sec sm" id="gshare">${icon('share', 18)}Share</button>` : ''}</div></div>`;
}
let groupPay = null;
function payOptions() {
  const v = groupPay || (state.user?.prefs?.payment === 'cod' ? 'cod' : 'mock');
  return `<div class="payrow" id="gpayrow"><label class="payc ${v === 'mock' ? 'on' : ''}"><input type="radio" name="gpay" value="mock" ${v === 'mock' ? 'checked' : ''} hidden><span>${icon('card', 20)}Pay now</span></label><label class="payc ${v === 'cod' ? 'on' : ''}"><input type="radio" name="gpay" value="cod" ${v === 'cod' ? 'checked' : ''} hidden><span>${icon('cash', 20)}Cash on delivery</span></label></div>`;
}
function groupPanel(g) {
  const me = g.shares.find((s) => s.userId === g.me), host = g.me === g.hostId, locked = g.status === 'LOCKED', open = g.status === 'OPEN';
  const paidN = g.shares.filter((s) => s.subtotalMinor && s.paid).length, owingN = g.shares.filter((s) => s.subtotalMinor).length;
  const people = g.shares.map((s) => `<div class="gm"><div class="gh"><b>${icon('user', 16)}${s.userId === g.me ? 'You' : h(s.name)}${s.host ? ' <span class="tag">Host</span>' : ''}</b>${g.status !== 'OPEN' && s.subtotalMinor ? `<span class="tag ${s.paid ? '' : 'wait'}">${s.paid ? 'Paid' : 'Not paid'}</span>` : ''}</div>${s.lines.length ? s.lines.map((l) => `<div class="cl"><span class="nm">${vegMark(l.veg)}<span>${l.qty > 1 ? `${l.qty} × ` : ''}${h(l.name)}${l.modifiers.length ? `<br><small class="hint">${h(l.modifiers.map((m) => modLabel(state.rest?.items, l.itemId, m)).join(', '))}</small>` : ''}</span></span>${open && s.userId === g.me ? `<div class="step"><button data-lid="${h(l.id)}" data-q="${l.qty - 1}" aria-label="Fewer ${h(l.name)}">${icon('minus', 16)}</button><b>${l.qty}</b><button data-lid="${h(l.id)}" data-q="${l.qty + 1}" aria-label="More ${h(l.name)}">${icon('plus', 16)}</button></div>` : ''}<b>${money(l.qty * l.unitMinor)}</b></div>`).join('') : `<p class="hint" style="padding:6px 0 4px">Nothing added yet.</p>`}${s.lines.length ? `<div class="row sub"><span>${s.userId === g.me ? 'Your share' : 'Share'}</span><span>${money(s.subtotalMinor)}</span></div>` : ''}</div>`).join('');
  let action = '';
  if (open) action = host ? `<button class="btn" id="glock" ${g.totalMinor ? '' : 'disabled'}>Lock order and collect shares ${icon('arrow', 20)}</button><button class="btn sec sm danger" id="gcancel">Cancel group order</button>` : `<p class="hint">${h(g.hostName)} will lock the order when everyone has added their items.</p><button class="btn sec sm danger" id="gleave">Leave group</button>`;
  else if (locked) action = `${me?.subtotalMinor && !me.paid ? `${payOptions()}<button class="btn" id="gpay">Pay my share · ${money(me.subtotalMinor)}</button>` : me?.paid ? `<p class="qline">${icon('check', 18)}<span>You paid ${money(me.subtotalMinor)}.</span></p>` : `<p class="hint">You have no items in this order.</p>`}${host && paidN === 0 ? `<button class="btn sec sm" id="gunlock">Unlock to edit</button>` : ''}${host ? `<button class="btn sec sm danger" id="gcancel">Cancel group order</button>` : ''}`;
  else if (g.status === 'CANCELLED') action = `<p class="qline">${icon('x', 18)}<span>This group order was cancelled. Nothing was charged.</span></p>`;
  else if (g.order) {
    const o = g.order, bad = o.status === 'CANCELLED';
    action = `<div class="railw">${railHtml(bad ? 'CONFIRMED' : o.stage)}</div><p class="qline big">${bad ? `${icon('x', 20)}<span>The order was cancelled. Everyone is refunded.</span>` : o.ahead > 0 ? `${icon('receipt', 20)}<span>${o.ahead} ${o.ahead === 1 ? 'order is' : 'orders are'} ahead of yours.</span>` : `${icon('check', 20)}<span>${h(stageLabel[o.stage] || 'Placed')}${o.driver ? ` · ${h(o.driver.name)} is your driver` : ''}</span>`}</p>${o.isHost ? `<a class="btn sec sm" href="#order/${h(o.orderId)}" style="margin-top:12px;width:100%">${icon('arrow', 18)}Full tracking</a>` : ''}`;
  }
  groupPanel.people = people;
  const sumHead = `<h3>${icon('users', 22)}Group order${locked || (g.status === 'PLACED' && owingN) ? `<span class="tag gcount ${owingN && paidN === owingN ? 'ok' : ''}" id="gcount" aria-label="${paidN} of ${owingN} paid">${paidN}/${owingN}</span>` : `<span class="tag" style="margin-left:auto">${GROUP_STATUS[g.status]}</span>`}</h3>`;
  const total = `<div class="row t"><span>Group total</span><span>${money(g.totalMinor)}</span></div>`;
  if (!open) return `${sumHead}${locked ? invitePanel(g) : ''}${total}${g.queue && locked ? `<p class="qline">${icon('clock', 18)}<span>${queueText(g.queue)}. Ready in about ${g.queue.etaMin} min.</span></p>` : ''}${action}`;
  return `${sumHead}${invitePanel(g)}<div class="gms">${people}</div>${total}${g.queue && (open || locked) ? `<p class="qline">${icon('clock', 18)}<span>${queueText(g.queue)}. Ready in about ${g.queue.etaMin} min.</span></p>` : ''}${action}`;
}
function groupPeople(g) {
  const ad = g.address, det = ad ? `<div class="gpeople gdet"><h3>${icon('pin', 22)}Delivery</h3><div class="drow"><b>${h(ad.line)}</b>${ad.phone ? `<span>${h(ad.phone)}</span>` : ''}${ad.note ? `<span>${h(ad.note)}</span>` : ''}</div></div>` : '';
  return `<div class="gpeople"><h3>${icon('users', 22)}Participants</h3><div class="gms">${groupPanel.people}</div></div>${det}`;
}
function liftGroupAction() {
  const gp = $('#gp'), bar = $('#gact'); if (!gp || !bar || !$('#gm')) return;
  const ids = ['glock', 'gpay', 'gunlock', 'gcancel', 'gleave'];
  const nodes = [];
  ids.forEach((i) => { const b = gp.querySelector('#' + i); if (b) nodes.push(b); });
  const hints = [];
  nodes.forEach((b) => { const nx = b.nextElementSibling; if (nx && nx.classList.contains('hint')) hints.push(nx); });
  if (!nodes.length) { bar.remove(); return; }
  bar.innerHTML = `<div class="gin">${nodes.map((b) => b.outerHTML).join('')}</div>${hints.length ? `<p class="hint" style="text-align:center;margin:8px 0 0">${hints.map((x) => x.textContent).join(' ')}</p>` : ''}`;
  nodes.concat(hints).forEach((b) => b.remove());
}
async function renderGroup(code) {
  code = String(code || '').toUpperCase();
  if (!state.user) { location.hash = `account?next=${encodeURIComponent('g/' + code)}`; return; }
  main.classList.add('wide');
  main.innerHTML = '<div class="skel" style="margin-top:20px"></div>';
  let g = await api(`/groups/${encodeURIComponent(code)}`), items = null, shown = null;
  const act = async (path, method = 'POST', body = {}) => { try { g = await api(`/groups/${code}${path}`, { method, body }); paint(true); } catch (err) { toast(err.message); } };
  const bindPanel = () => {
    const el = $('#gp'); if (!el) return;
    const copy = $('#gcopy'); if (copy) copy.onclick = async () => { try { await navigator.clipboard.writeText(shareUrl(code)); toast('Link copied'); } catch { toast('Could not copy the link'); } };
    const sh = $('#gshare'); if (sh) sh.onclick = () => navigator.share({ title: `Order at ${g.restaurantName}`, text: 'Join my order on gather.', url: shareUrl(code) }).catch(() => {});
    $$('[data-lid]', el).forEach((b) => b.onclick = () => act(`/lines/${b.dataset.lid}`, 'PUT', { qty: Number(b.dataset.q) }));
    const on = (id, fn) => { const b = $(id); if (b) b.onclick = fn; };
    $$('#gpayrow input').forEach((r) => r.addEventListener('change', () => { groupPay = r.value; $$('#gpayrow .payc').forEach((l) => l.classList.toggle('on', l.querySelector('input').checked)); }));
    on('#gpay', () => act('/pay', 'POST', { payment: groupPay || (state.user?.prefs?.payment === 'cod' ? 'cod' : 'mock') }));
    on('#gunlock', () => act('/unlock'));
    on('#gcancel', () => { if (confirm('Cancel this group order for everyone?')) act('/cancel'); });
    on('#gleave', async () => { if (!confirm('Leave this group order?')) return; try { await api(`/groups/${code}/leave`, { method: 'POST', body: {} }); location.hash = 'orders'; } catch (err) { toast(err.message); } });
    on('#glock', () => {
      openModal(`<h2>Where should it go?</h2><form id="lf">${addressFields(state.user.address || {})}<p class="err" id="lerr" role="alert"></p><button class="btn" type="submit">Lock order ${icon('lock', 18)}</button></form>`);
      const f = $('#lf'); bindLocate(f); bindCuisine(f);
      f.onsubmit = async (ev) => { ev.preventDefault(); try { if (!hasPin(f)) throw new Error('Tap "Use my location" so we can find you.'); g = await api(`/groups/${code}/lock`, { method: 'POST', body: { address: readAddress(f) } }); modal.close(); paint(true); } catch (err) { $('#lerr').textContent = err.message; } };
    });
  };
  const bindMenu = () => $$('[data-gadd]').forEach((b) => b.onclick = () => {
    const item = items.find((i) => i._id === b.dataset.gadd);
    const add = async (modifiers, qty) => { g = await api(`/groups/${code}/lines`, { method: 'POST', body: { itemId: item._id, modifiers, qty } }); paint(true); };
    if (needsChoices(item)) customize(item, state.rest?.rest || {}, null, add); else add([], 1).catch((err) => toast(err.message));
  });
  const paint = (force) => {
    if (!location.hash.startsWith(`#g/${code}`)) return;
    if (!g.member) {
      main.innerHTML = `<div class="panel" style="max-width:480px;margin:40px auto;text-align:center"><span class="tile-ic" style="color:var(--g)">${icon('users', 40)}</span><h1 style="font-size:28px;letter-spacing:-.04em;margin:12px 0 6px">${h(g.hostName)} invited you</h1><p class="hint">Order together from ${h(g.restaurantName)}. You add your own items and pay only your share.</p><p class="hint" style="margin-top:6px">${g.memberCount} ${g.memberCount === 1 ? 'person' : 'people'} so far</p>${g.status === 'OPEN' ? `<button class="btn" id="gjoin">Join the order ${icon('arrow', 20)}</button>` : `<p class="err" style="margin-top:16px">This group order is no longer taking new people.</p>`}</div>`;
      const j = $('#gjoin'); if (j) j.onclick = async () => { j.disabled = true; try { g = await api(`/groups/${code}/join`, { method: 'POST', body: {} }); await load(); } catch (err) { toast(err.message); j.disabled = false; } };
      return;
    }
    if (force || shown !== g.status || !$('#gp')) {
      shown = g.status;
      main.innerHTML = `<div style="margin-top:18px"><a class="lnk" href="#orders">${icon('back', 18)}Orders</a></div><div class="t" style="margin-top:14px"><h1>${h(g.restaurantName)}</h1><div class="meta"><span>${icon('users', 16)}Hosted by ${h(g.hostId === g.me ? 'you' : g.hostName)}</span></div></div><div class="gwrap ${g.status === 'OPEN' ? 'gopen' : 'gdone'}">${g.status === 'OPEN' ? `<div class="gmenu" id="gm">${groupMenu(items, g)}</div>` : `<div class="gleft" id="gl"></div>`}<aside class="gpanel" id="gp">${groupPanel(g)}</aside></div><div class="gactbar" id="gact"></div>`;
      if ($('#gl')) $('#gl').innerHTML = groupPeople(g);
      liftGroupAction();
      bindMenu();
    } else {
      const sc = scrollY; $('#gp').innerHTML = groupPanel(g); if ($('#gl')) $('#gl').innerHTML = groupPeople(g); liftGroupAction(); scrollTo(0, sc);
    }
    bindPanel(); reveal(main);
  };
  async function load() {
    if (g.member && !items) { const d = await api(`/restaurants/${encodeURIComponent(g.restaurantId)}`); items = d.items; state.rest = { rest: d.restaurant, items }; }
    paint(true);
  }
  await load();
  state.poller = setInterval(async () => {
    if (document.hidden || modal.open || !location.hash.startsWith(`#g/${code}`)) return;
    try { const n = await api(`/groups/${code}`); if (JSON.stringify(n) !== JSON.stringify(g)) { g = n; if (g.member && !items) await load(); else paint(false); } } catch { /* retried on the next beat */ }
  }, 4000);
}

/* ---------- router ---------- */
const scrollMem = new Map();
let lastPage = null;
const backLabels = { home: 'Places', orders: 'Orders', cart: 'Cart', checkout: 'Checkout', account: 'Account', settings: 'Settings', business: 'For restaurants', 'business/dashboard': 'My restaurant' };
function backHtml() {
  const cur = location.hash.slice(1) || 'home';
  const to = lastPage && lastPage !== cur ? lastPage : 'home';
  const label = backLabels[to] || (to.startsWith('r/') ? 'Restaurant' : to.startsWith('order/') ? 'Order' : 'Places');
  return `<a class="lnk backl" href="#${h(to)}">${icon('back', 18)}${label}</a>`;
}
async function route() {
  main.classList.remove('wide');
  clearInterval(liveTimer);
  clearInterval(state.poller);
  const raw = location.hash.slice(1) || 'home', parts = raw.split('?')[0].split('/'), page = parts[0];
  if (route.prev && route.prev !== raw) { scrollMem.set(route.prev, scrollY); lastPage = route.prev; }
  const key = { home: 'home', r: 'home', orders: 'orders', order: 'orders', account: 'account', settings: 'account', favorites: 'account', business: parts[1] === 'dashboard' ? 'dashboard' : 'business', cart: 'cart', checkout: 'cart', g: 'home' }[page] || 'home';
  shell(key);
  if (modal.open) modal.close();
  $('#accmenu')?.classList.remove('open');
  $('#locmenu')?.classList.remove('open');
  const go = async () => {
    try {
      if (page === 'r') await renderRestaurant(decodeURIComponent(parts[1] || ''));
      else if (page === 'cart') renderCart();
      else if (page === 'checkout') renderCheckout();
      else if (page === 'account') renderAccount();
      else if (page === 'settings') await renderSettings();
      else if (page === 'favorites') renderFavorites();
      else if (page === 'g') await renderGroup(parts[1]);
      else if (page === 'orders') await renderOrders();
      else if (page === 'order') await renderOrder(parts[1]);
      else if (page === 'business') parts[1] === 'dashboard' ? await renderDashboard() : renderBusiness();
      else await renderHome();
    } catch (err) {
      main.innerHTML = `<div class="empty">${icon('clock', 44)}<h2>${h(err.message)}</h2><a class="btn" href="#home">${icon('pin', 18)}Places</a></div>`;
    }
    scrollTo({ top: scrollMem.get(raw) ?? 0, behavior: 'instant' });
    route.prev = raw;
    reveal(main);
  };
  await go();
}
addEventListener('hashchange', route);
addEventListener('storage', (ev) => { if (ev.key === 'gather-cart') { state.cart = read('gather-cart', []); persist(); } if (ev.key === 'gather-logout') { state.user = null; route(); } });

async function init() {
  persist();
  main.innerHTML = '<div class="skel" style="margin-top:30px"></div>';
  try {
    state.config = await api('/config');
    document.title = 'gather';
    state.restaurants = (await api('/restaurants')).restaurants;
    try { state.user = (await api('/me')).user; } catch { /* browsing signed out */ }
    await route();
  } catch (err) {
    main.innerHTML = `<div class="empty">${icon('clock', 44)}<h2>${h(err.message)}</h2><button class="btn" id="retry">${icon('arrow', 18)}Retry</button></div>`;
    $('#retry').onclick = init;
  }
}
init();
