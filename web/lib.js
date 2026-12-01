export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const h = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const money = (n) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: n % 100 ? 2 : 0, maximumFractionDigits: n % 100 ? 2 : 0 }).format(n / 100);
export const when = (s) => new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(s));
export const read = (k, fallback) => { try { return JSON.parse(localStorage.getItem(k)) ?? fallback; } catch { return fallback; } };

const P = {
  pause: '<path d="M9 5v14M15 5v14"/>',
  play: '<path d="M8 5v14l11-7L8 5Z"/>',
  fort: '<path d="M3 21V9h3v2h2V9h3v2h2V9h3v2h2V9h3v12H3Z"/><path d="M10 21v-5a2 2 0 0 1 4 0v5"/>',
  tree: '<path d="M12 21v-6"/><path d="M12 15c-4 0-6-2.500-6-5.500 0-2 1.500-3.500 3-3.800C9.500 4 10.800 3 12 3s2.500 1 3 2.700c1.500.3 3 1.800 3 3.800 0 3-2 5.500-6 5.500Z"/>',
  hill: '<path d="M2 20 9 7l4 7 3-4 6 10H2Z"/><path d="M9 7l1.500 2.500"/>',
  tower: '<rect x="6" y="3" width="12" height="18" rx="1"/><path d="M10 7h1M13 7h1M10 11h1M13 11h1M10 15h1M13 15h1M3 21h18"/>',
  cap: '<path d="M2 9l10-5 10 5-10 5L2 9Z"/><path d="M6 11.500V16c0 1.500 3 3 6 3s6-1.500 6-3v-4.500M22 9v6"/>',
  road: '<path d="M8 3 5 21M16 3l3 18M12 4v3M12 10v4M12 17v3"/>',
  temple: '<path d="M12 3c2 2 3 4 3 6H9c0-2 1-4 3-6Z"/><path d="M5 21V12h14v9M3 21h18M10 21v-4h4v4"/>',
  heart: '<path d="M12 20s-8-5-8-11a4.500 4.500 0 0 1 8-2.800A4.500 4.500 0 0 1 20 9c0 6-8 11-8 11Z"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.900 4.900l2.100 2.100M17 17l2.100 2.100M4.900 19.100 7 17M17 7l2.100-2.100"/>',
  navi: '<path d="M4 11 20 4l-7 16-2-7-7-2Z"/>',
  hosp: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M12 8v8M8 12h8"/>',
  leaf: '<path d="M5 19c0-9 5-14 14-14 0 9-5 14-14 14Z"/><path d="M5 19 13 11"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  pin: '<path d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/>',
  bag: '<path d="M5 7h14l1 14H4L5 7Z"/><path d="M8 8V6a4 4 0 0 1 8 0v2"/>',
  search: '<circle cx="10" cy="10" r="6"/><path d="m15 15 5 5"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-5 4-7 8-7s7 2 8 7"/>',
  receipt: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2V3Z"/><path d="M9 8h6M9 12h6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', minus: '<path d="M5 12h14"/>',
  check: '<path d="m5 12 4 4L19 6"/>', arrow: '<path d="M5 12h14m-5-5 5 5-5 5"/>', back: '<path d="M19 12H5m5-5-5 5 5 5"/>',
  flame: '<path d="M12 22c4 0 7-3 7-7 0-4-3-6-4-10-3 2-4 4-4 6-1-1-2-2-2-4-3 3-4 6-4 8 0 4 3 7 7 7Z"/>',
  cup: '<path d="M5 9h12v5a5 5 0 0 1-5 5h-2a5 5 0 0 1-5-5V9Z"/><path d="M17 10h2a2 2 0 0 1 0 5h-2M8 3v3M12 3v3"/>',
  bread: '<path d="M4 14c0-5 4-8 8-8s8 3 8 8v4H4v-4Z"/><path d="M9 11l1 3m4-3 1 3"/>',
  pizza: '<path d="M3 7c6-4 12-4 18 0L12 21 3 7Z"/><circle cx="10" cy="10" r="1"/><circle cx="14" cy="11" r="1"/><circle cx="12" cy="15" r="1"/>',
  burger: '<path d="M4 11c0-4 4-6 8-6s8 2 8 6H4Z"/><path d="M3 14h18M4 17h16v1a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-1Z"/>',
  bowl: '<path d="M3 11h18a9 9 0 0 1-18 0Z"/><path d="M9 8c0-2 2-2 2-4M14 8c0-2 2-2 2-4"/>',
  grill: '<path d="M5 10h14M7 10l-2 9m12-9 2 9M9 6v4m3-6v6m3-6v6"/>',
  bike: '<circle cx="6" cy="16" r="3.5"/><circle cx="18" cy="16" r="3.5"/><path d="M6 16l4-8h4l4 8M10 8H8M13 12h-5"/>',
  home: '<path d="M3 11l9-8 9 8M5 10v10h14V10"/><path d="M10 20v-5h4v5"/>',
  pan: '<circle cx="10" cy="13" r="6"/><path d="M16 11l6-4M10 10v1"/>',
  spice: '<path d="M7 20c-3-6 0-13 8-16 2 4 1 9-2 12-1 2-3 3-6 4Z"/>',
  lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  cash: '<rect x="3" y="7" width="18" height="11" rx="2"/><circle cx="12" cy="12.5" r="2.5"/>',
  card: '<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18"/>',
  box: '<path d="M3 8l9-5 9 5v9l-9 5-9-5V8Z"/><path d="M3 8l9 5 9-5M12 13v9"/>',
  grid: '<rect x="4" y="4" width="7" height="7" rx="2"/><rect x="13" y="4" width="7" height="7" rx="2"/><rect x="4" y="13" width="7" height="7" rx="2"/><rect x="13" y="13" width="7" height="7" rx="2"/>',
  store: '<path d="M4 9l1.5-5h13L20 9"/><path d="M4 9a2.7 2.7 0 0 0 5.3 0 2.7 2.7 0 0 0 5.4 0A2.7 2.7 0 0 0 20 9"/><path d="M5 12v8h14v-8M10 20v-5h4v5"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16v4Z"/><path d="m13.5 6.5 4 4"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="1.7"/><path d="m4 18 5-5 4 4 3-3 4 4"/>',
  upload: '<path d="M12 16V4m-5 5 5-5 5 5M5 20h14"/>',
  phone: '<path d="M6 3h4l2 5-2.5 1.5a11 11 0 0 0 5 5L16 12l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 4 6a2 2 0 0 1 2-3Z"/>',
  logout: '<path d="M10 4H5v16h5M15 8l4 4-4 4M19 12H9"/>',
  list: '<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>',
  tag: '<path d="M3 12V4h8l10 10-8 8L3 12Z"/><circle cx="7.5" cy="8.5" r="1.2"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2 20c.8-4.5 3.5-6.5 7-6.5s6.2 2 7 6.5M16 4.8a3.5 3.5 0 0 1 0 6.4M18 14c2.2.6 3.6 2.6 4 6"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  share: '<path d="M12 15V3m-4 4 4-4 4 4M5 12v8h14v-8"/>',
  star: '<path d="M12 2.5l2.9 6.2 6.7.8-5 4.6 1.4 6.7L12 17.4l-6 3.4 1.4-6.7-5-4.6 6.7-.8L12 2.5Z"/>',
  eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
  bell: '<path d="M18 9a6 6 0 1 0-12 0c0 6-2 7-2 7h16s-2-1-2-7Z"/><path d="M10 20a2 2 0 0 0 4 0"/>',
  bellx: '<path d="M18 9a6 6 0 1 0-12 0c0 6-2 7-2 7h16s-2-1-2-7Z"/><path d="M10 20a2 2 0 0 0 4 0"/><path d="M3 3l18 18"/>',
  phonex: '<path d="M6 3h4l2 5-2.5 1.5a11 11 0 0 0 5 5L16 12l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 4 6a2 2 0 0 1 2-3Z"/><path d="M3 3l18 18"/>',
  cutlery: '<path d="M6 3v6a2 2 0 0 0 2 2 2 2 0 0 0 2-2V3"/><path d="M8 11v10M8 3v4"/><path d="M17 3c-1.7 0-3 2-3 5 0 2.5 1 4 3 4v9"/>',
  door: '<rect x="6" y="3" width="12" height="18" rx="1"/><circle cx="15" cy="12" r="1.2"/>',

};
export const icon = (n, s = 20) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" aria-hidden="true">${P[n] || P.bag}</svg>`;
export const vegMark = (veg) => `<span class="veg ${veg ? '' : 'nv'}" title="${veg ? 'Veg' : 'Non-veg'}" role="img" aria-label="${veg ? 'Veg' : 'Non-veg'}"><i></i></span>`;
export const dietMark = (d) => d === 'mixed' ? `<span class="vegp" title="Veg and non-veg" role="img" aria-label="Veg and non-veg">${vegMark(true)}${vegMark(false)}</span>` : vegMark(d === 'veg');

export async function api(path, options = {}) {
  const r = await fetch(`/api${path}`, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...options.headers },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  let d = {};
  try { d = await r.json(); } catch { /* empty body */ }
  if (!r.ok) throw new Error(d.message || 'That did not work. Please try again.');
  return d;
}

export function toast(text, kind) {
  const t = $('#toast');
  t.textContent = text; t.classList.toggle('bad', kind === 'bad'); t.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.remove('show'), 3000);
}

let observer;
export function reveal(root = document) {
  const items = $$('.rv:not(.in)', root);
  if (!('IntersectionObserver' in window) || matchMedia('(prefers-reduced-motion: reduce)').matches) { items.forEach((i) => i.classList.add('in')); return; }
  observer ||= new IntersectionObserver((entries) => {
    entries.forEach((en) => { if (en.isIntersecting) { en.target.classList.add('in'); observer.unobserve(en.target); } });
  }, { threshold: 0.08, rootMargin: '0px 0px -30px 0px' });
  items.forEach((el, i) => { el.style.transitionDelay = `${Math.min(i % 6, 5) * 60}ms`; observer.observe(el); });
}

/** Downscale a chosen image to a JPEG data URL under ~300 KB. */
export function readImage(file, maxSide = 1100) {
  return new Promise((resolve, reject) => {
    if (!file) return reject(new Error('Choose an image file.'));
    // Accept anything the browser can decode (converted to JPEG below); some
    // Windows files carry an empty or odd MIME type, so fall back to extension.
    const okType = /^image\//.test(file.type || '') || /\.(jpe?g|jfif|pjpeg|pjp|png|webp|gif|avif|bmp)$/i.test(file.name || '');
    if (!okType) return reject(new Error('Choose an image file: JPEG, PNG or WebP work best.'));
    // Load via FileReader data URL: the site's Content-Security-Policy allows
    // data: images but not blob: object URLs, which silently blocked uploads.
    const rd = new FileReader();
    rd.onerror = () => reject(new Error('That image could not be read.'));
    rd.onload = () => {
    const img = new Image();
    img.onload = () => {
      let side = maxSide, q = 0.85, out = '';
      for (let i = 0; i < 8; i++) {
        const k = Math.min(1, side / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
        out = c.toDataURL('image/jpeg', q);
        if (out.length < 300000) break;
        q -= 0.1; side = Math.round(side * 0.82);
      }
      out.length < 410000 ? resolve(out) : reject(new Error('That image is too large. Try a smaller one.'));
    };
    img.onerror = () => reject(new Error('That image format is not supported here. Save it as JPEG or PNG and try again.'));
    img.src = String(rd.result);
    };
    rd.readAsDataURL(file);
  });
}
