/*
 * Liquid glass behaviour, adapted from the Smiline dashboard (assets/glass.js).
 *  - A selection pill that slides between nav items, tabs, segmented buttons and chips,
 *    swells into a clear lens while pressed, and can be dragged along a bar (the lens then
 *    shows a refracted copy of the items under it).
 *  - Phones: the tab bar shrinks while scrolling down.
 *  - Mouse: light on buttons follows the pointer.
 *  - Top bar: marks itself "stuck" once the page scrolls, for the soft scroll edge.
 * The look is in styles.css under html.lg. The class is set before first paint (index.html).
 */

type Host = HTMLElement & {
  _lgPress?: HTMLElement | null;
  _lgWatch?: HTMLElement | null;
  _lgSeen?: boolean;
  _lgAxis?: 'x' | 'y' | null;
  _lgScroller?: HTMLElement | null;
};

interface Slot {
  el: HTMLElement;
  a: number; // offset along the bar
  s: number; // size along the bar
  c: number; // offset across
  cs: number; // size across
}

interface Drag {
  host: Host;
  pill: HTMLElement;
  item: HTMLElement;
  id: number;
  mouse: boolean;
  axis: 'x' | 'y';
  x0: number;
  y0: number;
  p: number;
  active: boolean;
  items?: Slot[];
  lo?: number;
  hi?: number;
  grab?: number;
  under?: Slot;
  size?: number;
  cs?: number;
  cc?: number;
  v?: number;
  t?: number;
  view?: HTMLElement | null;
  copy?: HTMLElement | null;
  copyOf?: (el: HTMLElement) => HTMLElement | null;
}

const doc = document;
const root = doc.documentElement;
const HOSTS = '.side-nav, .tab-bar, .seg, .chips';
const PICKED = '.active, [aria-selected="true"], [aria-checked="true"]';
const ITEMS = '.side-nav > a, .tab-bar > a, .seg > button, .chips > button';
const isOn = () => root.classList.contains('lg');
const calm = matchMedia('(prefers-reduced-motion: reduce)');

// ---------------------------------------------------------------- sliding pill
let frame = 0;
let ro: ResizeObserver | null = null;
let drag: Drag | null = null;

function schedule() {
  if (frame || !isOn()) return;
  frame = requestAnimationFrame(() => {
    frame = 0;
    syncAll();
  });
}

function pillOf(host: Element): HTMLElement | null {
  for (const k of Array.from(host.children)) if (k.classList.contains('lg-pill')) return k as HTMLElement;
  return null;
}

function selectedOf(host: Element): HTMLElement | null {
  for (const k of Array.from(host.children)) if (!k.classList.contains('lg-pill') && k.matches(PICKED)) return k as HTMLElement;
  return null;
}

function picked(host: Host) {
  if (host._lgPress && host.contains(host._lgPress)) return host._lgPress;
  return selectedOf(host);
}

function lensBox(w: number, h: number, axis: Host['_lgAxis'], host?: Host): [number, number] {
  if (axis === 'y') return [w + 8, h + 8];
  let H = Math.round(h * 1.22 + 2);
  const sc = host?._lgScroller;
  if (sc) H = Math.max(h, Math.min(H, sc.clientHeight - 2));
  return [Math.round(Math.max(w * 1.25, H * 1.45)), H];
}

function place(host: Host) {
  let pill = pillOf(host);
  let fresh = false;
  if (!pill) {
    pill = doc.createElement('span');
    pill.className = 'lg-pill lg-pill-instant';
    pill.setAttribute('aria-hidden', 'true');
    host.appendChild(pill);
    fresh = true;
  }
  host.classList.add('lg-has-pill');
  markDrag(host);
  if (drag?.active && drag.host === host) return;
  const el = picked(host);
  if (ro && host._lgWatch !== el) {
    if (host._lgWatch) ro.unobserve(host._lgWatch);
    if (el) ro.observe(el);
    host._lgWatch = el;
  }
  if (!el || !el.offsetWidth || !el.offsetHeight) {
    pill.style.opacity = '0';
    return;
  }
  const jump = fresh || pill.style.opacity !== '1';
  if (jump) pill.classList.add('lg-pill-instant');
  const w = el.offsetWidth;
  const h = el.offsetHeight;
  const box = pill.classList.contains('lens') ? lensBox(w, h, host._lgAxis, host) : [w, h];
  pill.style.width = box[0] + 'px';
  pill.style.height = box[1] + 'px';
  pill.style.transform = `translate3d(${el.offsetLeft - (box[0] - w) / 2}px, ${el.offsetTop - (box[1] - h) / 2}px, 0)`;
  pill.style.opacity = '1';
  if (pill.classList.contains('lg-pill-instant')) {
    void pill.offsetWidth;
    pill.classList.remove('lg-pill-instant');
  }
}

const watched: Host[] = [];
function syncAll() {
  if (!isOn()) return;
  for (let i = watched.length - 1; i >= 0; i--) {
    const h = watched[i];
    if (h.isConnected) continue;
    ro?.unobserve(h);
    if (h._lgWatch) ro?.unobserve(h._lgWatch);
    watched.splice(i, 1);
  }
  doc.querySelectorAll<Host>(HOSTS).forEach((h) => {
    if (h.classList.contains('lg-lens-copy')) return;
    if (!h._lgSeen) {
      h._lgSeen = true;
      watched.push(h);
      ro?.observe(h);
    }
    place(h);
  });
}

// ---------------------------------------------------------------- refraction in the lens
const SVGNS = 'http://www.w3.org/2000/svg';
const REFRACT = 44;
let refractImg: SVGFEImageElement | null = null;
let refractKey = '';
let maps: Record<string, string> = {};
let mapCount = 0;

function refractFilter() {
  if (refractImg) return refractImg;
  const svg = doc.createElementNS(SVGNS, 'svg');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('width', '0');
  svg.setAttribute('height', '0');
  svg.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none';
  const f = doc.createElementNS(SVGNS, 'filter');
  f.setAttribute('id', 'lg-refract');
  f.setAttribute('x', '-35%');
  f.setAttribute('y', '-45%');
  f.setAttribute('width', '170%');
  f.setAttribute('height', '190%');
  f.setAttribute('color-interpolation-filters', 'sRGB');
  f.setAttribute('primitiveUnits', 'userSpaceOnUse');
  const img = doc.createElementNS(SVGNS, 'feImage') as SVGFEImageElement;
  img.setAttribute('x', '0');
  img.setAttribute('y', '0');
  img.setAttribute('preserveAspectRatio', 'none');
  img.setAttribute('result', 'lgmap');
  const dm = doc.createElementNS(SVGNS, 'feDisplacementMap');
  dm.setAttribute('in', 'SourceGraphic');
  dm.setAttribute('in2', 'lgmap');
  dm.setAttribute('scale', String(REFRACT));
  dm.setAttribute('xChannelSelector', 'R');
  dm.setAttribute('yChannelSelector', 'G');
  f.append(img, dm);
  svg.append(f);
  doc.body.appendChild(svg);
  return (refractImg = img);
}

/** Displacement map for a W x H capsule: magnified in the middle, bent hard near the rim */
function refractMap(W: number, H: number) {
  const key = W + 'x' + H;
  if (maps[key]) return maps[key];
  const c = doc.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  if (!g) return '';
  const im = g.createImageData(W, H);
  const px = im.data;
  const r = H / 2;
  const cx = W / 2;
  const cy = H / 2;
  const band = Math.min(r * 0.75, 18);
  const pull = band * 0.46;
  const mag = 0.1;
  const k = 255 / REFRACT;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const fx = x + 0.5;
      const fy = y + 0.5;
      const sx = Math.max(r, Math.min(W - r, fx));
      const dx = fx - sx;
      const dy = fy - cy;
      const len = Math.sqrt(dx * dx + dy * dy) || 0.0001;
      const inside = r - len;
      let ox = -(fx - cx) * mag;
      let oy = -(fy - cy) * mag;
      if (inside < band) {
        let t = 1 - Math.max(0, inside) / band;
        t *= t;
        ox -= (dx / len) * pull * t;
        oy -= (dy / len) * pull * t;
      }
      const i = (y * W + x) * 4;
      px[i] = Math.max(0, Math.min(255, Math.round(128 + ox * k)));
      px[i + 1] = Math.max(0, Math.min(255, Math.round(128 + oy * k)));
      px[i + 2] = 128;
      px[i + 3] = 255;
    }
  }
  g.putImageData(im, 0, 0);
  if (++mapCount > 40) {
    maps = {};
    mapCount = 1;
  }
  return (maps[key] = c.toDataURL('image/png'));
}

function lensViewOn(d: Drag) {
  if (d.axis !== 'x' || d.view) return;
  try {
    refractFilter();
    const view = doc.createElement('span');
    const layer = doc.createElement('span');
    const copy = d.host.cloneNode(true) as HTMLElement;
    view.className = 'lg-lens-view';
    view.setAttribute('aria-hidden', 'true');
    layer.className = 'lg-lens-refract';
    copy.querySelectorAll(':scope > .lg-pill, [id]').forEach((n) => {
      if (n.classList.contains('lg-pill')) n.remove();
      else n.removeAttribute('id');
    });
    copy.classList.add('lg-lens-copy');
    copy.setAttribute('inert', '');
    copy.style.width = Math.max(d.host.scrollWidth, d.host.offsetWidth) + 'px';
    copy.style.height = d.host.offsetHeight + 'px';
    layer.appendChild(copy);
    view.appendChild(layer);
    d.pill.appendChild(view);
    const real = Array.from(d.host.children).filter((k) => !k.classList.contains('lg-pill'));
    const ck = copy.children;
    d.copyOf = (el) => {
      const n = real.indexOf(el);
      return n >= 0 ? (ck[n] as HTMLElement) : null;
    };
    d.view = view;
    d.copy = copy;
  } catch {
    d.view = null;
  }
}

function lensViewMove(d: Drag, left: number, top: number, w: number, h: number) {
  if (!d.view || !d.copy || !refractImg) return;
  d.copy.style.transform = `translate3d(${-left}px, ${-top}px, 0)`;
  const W = Math.max(8, Math.round(w / 2) * 2);
  const H = Math.max(8, Math.round(h / 2) * 2);
  refractImg.setAttribute('width', String(w));
  refractImg.setAttribute('height', String(h));
  const key = W + 'x' + H;
  if (key !== refractKey) {
    const url = refractMap(W, H);
    refractImg.setAttribute('href', url);
    refractKey = key;
  }
}

function lensViewOff(d: Drag) {
  if (d.view) {
    d.view.remove();
    d.view = null;
    d.copy = null;
  }
}

// ---------------------------------------------------------------- press and drag
let pressed: Host | null = null;
let releasing: Host | null = null;
let releaseTimer = 0;
let dragFrame = 0;
let allowClick = false;
let eatClick: Drag | null = null;
let eatUntil = 0;

function finishRelease() {
  clearTimeout(releaseTimer);
  if (!releasing) return;
  releasing._lgPress = null;
  releasing = null;
  schedule();
}

function release() {
  if (!pressed) return;
  const host = pressed;
  pressed = null;
  pillOf(host)?.classList.remove('lens');
  finishRelease();
  releasing = host;
  releaseTimer = window.setTimeout(finishRelease, 160);
}

function itemsOf(host: Element): HTMLElement[] {
  return Array.from(host.children).filter(
    (k): k is HTMLElement =>
      !k.classList.contains('lg-pill') && k.matches(ITEMS) && !(k as HTMLButtonElement).disabled && !!(k as HTMLElement).offsetWidth,
  );
}

function scrollerOf(host: HTMLElement, axis: 'x' | 'y'): HTMLElement | null {
  let el: HTMLElement | null = host;
  for (let n = 0; el && n < 2; el = el.parentElement, n++) {
    const ov = getComputedStyle(el)[axis === 'x' ? 'overflowX' : 'overflowY'];
    const scrolls = axis === 'x' ? el.scrollWidth > el.clientWidth + 1 : el.scrollHeight > el.clientHeight + 1;
    if ((ov === 'auto' || ov === 'scroll') && scrolls) return el;
  }
  return null;
}

function markDrag(host: Host) {
  const items = itemsOf(host);
  let axis: Host['_lgAxis'] = null;
  if (items.length > 1) {
    const [a, b] = items;
    axis = Math.abs(b.offsetLeft - a.offsetLeft) >= Math.abs(b.offsetTop - a.offsetTop) ? 'x' : 'y';
  }
  const sc = axis ? scrollerOf(host, axis) : null;
  host._lgAxis = axis;
  host._lgScroller = sc;
  host.classList.toggle('lg-ax-x', axis === 'x');
  host.classList.toggle('lg-ax-y', axis === 'y');
  host.classList.toggle('lg-drag-all', !!axis && !sc);
}

function onDown(e: PointerEvent) {
  if (!isOn() || e.button !== 0) return;
  const item = (e.target as Element).closest?.(ITEMS) as HTMLElement | null;
  if (!item || (item as HTMLButtonElement).disabled) return;
  const host = item.parentElement as Host;
  if (!host.classList.contains('lg-has-pill')) return;
  if (drag) endDrag(false);
  release();
  finishRelease();
  pressed = host;
  host._lgPress = item;
  const pill = pillOf(host);
  pill?.classList.add('lens');
  place(host);
  const axis = host._lgAxis;
  if (!pill || !axis || (host._lgScroller && item !== selectedOf(host))) return;
  drag = {
    host,
    pill,
    item,
    id: e.pointerId,
    mouse: e.pointerType === 'mouse',
    axis,
    x0: e.clientX,
    y0: e.clientY,
    p: axis === 'x' ? e.clientX : e.clientY,
    active: false,
  };
}

function along(d: Drag, client: number) {
  const r = d.host.getBoundingClientRect();
  return d.axis === 'x'
    ? client - r.left - d.host.clientLeft + d.host.scrollLeft
    : client - r.top - d.host.clientTop + d.host.scrollTop;
}

function startDrag() {
  const d = drag!;
  const x = d.axis === 'x';
  d.active = true;
  d.items = itemsOf(d.host).map((el) => ({
    el,
    a: x ? el.offsetLeft : el.offsetTop,
    s: x ? el.offsetWidth : el.offsetHeight,
    c: x ? el.offsetTop : el.offsetLeft,
    cs: x ? el.offsetHeight : el.offsetWidth,
  }));
  if (!d.items.length) {
    drag = null;
    return;
  }
  d.lo = Math.min(...d.items.map((i) => i.a));
  d.hi = Math.max(...d.items.map((i) => i.a + i.s));
  const from = d.items.find((i) => i.el === d.item) || d.items[0];
  d.grab = along(d, x ? d.x0 : d.y0) - (from.a + from.s / 2);
  d.under = from;
  d.size = from.s;
  d.cs = from.cs;
  d.cc = from.c;
  d.v = 0;
  d.t = performance.now();
  d.host.classList.add('lg-dragging');
  d.pill.classList.add('lens', 'lg-pill-drag');
  lensViewOn(d);
  if (d.mouse) {
    try {
      d.host.setPointerCapture(d.id);
    } catch {
      /* released */
    }
  }
  tick();
}

function tick() {
  dragFrame = 0;
  const d = drag;
  if (!d || !d.active || !d.items) return;
  const x = d.axis === 'x';
  const now = performance.now();
  if (now - d.t! > 60) d.v! *= 0.7;
  const sc = d.host._lgScroller;
  if (sc) {
    const r = sc.getBoundingClientRect();
    const lo = x ? r.left : r.top;
    const hi = x ? r.right : r.bottom;
    let step = 0;
    if (d.p < lo + 44) step = -Math.ceil((lo + 44 - d.p) / 4);
    else if (d.p > hi - 44) step = Math.ceil((d.p - (hi - 44)) / 4);
    if (step) {
      if (x) sc.scrollLeft += step;
      else sc.scrollTop += step;
    }
  }
  const center = along(d, d.p) - d.grab!;
  let best = d.under!;
  let dist = Infinity;
  for (const it of d.items) {
    const m = Math.abs(it.a + it.s / 2 - center);
    if (m < dist) {
      dist = m;
      best = it;
    }
  }
  if (best !== d.under) {
    d.under!.el.classList.remove('lg-under');
    d.copyOf?.(d.under!.el)?.classList.remove('lg-under');
    d.under = best;
  }
  best.el.classList.add('lg-under');
  d.copyOf?.(best.el)?.classList.add('lg-under');
  const ease = calm.matches ? 1 : 0.35;
  d.size! += (best.s - d.size!) * ease;
  d.cs! += (best.cs - d.cs!) * ease;
  d.cc! += (best.c - d.cc!) * ease;
  let pos = center - d.size! / 2;
  if (pos < d.lo!) pos = d.lo! - Math.min(12, (d.lo! - pos) * 0.3);
  else if (pos + d.size! > d.hi!) pos = d.hi! - d.size! + Math.min(12, (pos + d.size! - d.hi!) * 0.3);
  const k = calm.matches ? 0 : Math.min(0.2, Math.abs(d.v!) * 0.08);
  const sMain = 1 + k;
  const sCross = 1 - k * 0.45;
  const [lw, lh] = lensBox(x ? d.size! : d.cs!, x ? d.cs! : d.size!, d.axis, d.host);
  const lMain = x ? lw : lh;
  const lCross = x ? lh : lw;
  pos -= (lMain - d.size!) / 2;
  const cc = d.cc! - (lCross - d.cs!) / 2;
  const p = d.pill;
  p.style.width = lw + 'px';
  p.style.height = lh + 'px';
  p.style.transform = `translate3d(${x ? pos : cc}px, ${x ? cc : pos}px, 0) scale(${x ? sMain : sCross}, ${x ? sCross : sMain})`;
  lensViewMove(d, x ? pos : cc, x ? cc : pos, lw, lh);
  p.style.opacity = '1';
  dragFrame = requestAnimationFrame(tick);
}

function onDragMove(e: PointerEvent) {
  const d = drag;
  if (!d || e.pointerId !== d.id) return;
  const x = d.axis === 'x';
  const main = x ? e.clientX - d.x0 : e.clientY - d.y0;
  const cross = x ? e.clientY - d.y0 : e.clientX - d.x0;
  if (!d.active) {
    if (Math.abs(main) < (d.mouse ? 5 : 8)) return;
    if (Math.abs(cross) > Math.abs(main)) {
      drag = null;
      return;
    }
    startDrag();
    if (!drag) return;
  }
  const now = performance.now();
  const p = x ? e.clientX : e.clientY;
  const dt = Math.max(8, now - d.t!);
  d.v = d.v! * 0.5 + ((p - d.p) / dt) * 0.5;
  d.p = p;
  d.t = now;
  if (!dragFrame) dragFrame = requestAnimationFrame(tick);
}

function endDrag(done: boolean) {
  const d = drag;
  drag = null;
  if (dragFrame) {
    cancelAnimationFrame(dragFrame);
    dragFrame = 0;
  }
  if (!d || !d.active) return;
  if (d.mouse) {
    try {
      d.host.releasePointerCapture(d.id);
    } catch {
      /* gone */
    }
  }
  lensViewOff(d);
  d.host.classList.remove('lg-dragging');
  d.pill.classList.remove('lg-pill-drag');
  d.items?.forEach((i) => i.el.classList.remove('lg-under'));
  const target = done && d.under ? d.under.el : selectedOf(d.host);
  d.host._lgPress = target;
  place(d.host);
  eatClick = d;
  eatUntil = performance.now() + 400;
  if (done && target && target !== selectedOf(d.host)) {
    allowClick = true;
    try {
      target.click();
    } finally {
      allowClick = false;
    }
  }
}

function onUp(e: PointerEvent) {
  if (drag && e.pointerId === drag.id) endDrag(e.type === 'pointerup');
  release();
}

function onClick(e: MouseEvent) {
  if (allowClick || !eatClick) return;
  if (performance.now() > eatUntil) {
    eatClick = null;
    return;
  }
  const t = e.target as Node;
  if (t === eatClick.host || eatClick.item.contains(t)) {
    e.preventDefault();
    e.stopPropagation();
    eatClick = null;
  }
}

// ---------------------------------------------------------------- scrolling
let lastY = 0;
function onScroll(e: Event) {
  const main = e.target as HTMLElement;
  if (!(main instanceof HTMLElement) || !main.classList.contains('main')) return;
  const y = main.scrollTop;
  doc.querySelector('.topbar')?.classList.toggle('stuck', y > 2);
  if (!isOn() || innerWidth > 760 || y < 80) {
    root.classList.remove('lg-min');
    lastY = y;
    return;
  }
  const dy = y - lastY;
  if (Math.abs(dy) < 8) return;
  root.classList.toggle('lg-min', dy > 0);
  lastY = y;
}

// ---------------------------------------------------------------- pointer light
let lightEl: HTMLElement | null = null;
let lightX = 0;
let lightY = 0;
let lightFrame = 0;
function onMove(e: PointerEvent) {
  if (!isOn()) return;
  const t = (e.target as Element).closest?.('.btn, .icon-btn, .chip') as HTMLElement | null;
  if (!t) return;
  lightEl = t;
  lightX = e.clientX;
  lightY = e.clientY;
  if (lightFrame) return;
  lightFrame = requestAnimationFrame(() => {
    lightFrame = 0;
    if (!lightEl) return;
    const r = lightEl.getBoundingClientRect();
    lightEl.style.setProperty('--lg-x', Math.round(lightX - r.left) + 'px');
    lightEl.style.setProperty('--lg-y', Math.round(lightY - r.top) + 'px');
  });
}

let started = false;
export function initGlass() {
  if (started) return;
  started = true;
  ro = new ResizeObserver(schedule);
  new MutationObserver(schedule).observe(doc.body, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['class', 'aria-selected', 'aria-checked'],
  });
  addEventListener('resize', schedule, { passive: true });
  doc.addEventListener('scroll', onScroll, { capture: true, passive: true });
  doc.addEventListener('pointerdown', onDown, true);
  doc.addEventListener('pointermove', onDragMove, { capture: true, passive: true });
  doc.addEventListener('pointerup', onUp, true);
  doc.addEventListener('pointercancel', onUp, true);
  doc.addEventListener('click', onClick, true);
  doc.addEventListener('dragstart', (e) => {
    if (isOn() && (e.target as Element).closest?.('.lg-has-pill')) e.preventDefault();
    release();
  }, true);
  // Safari on iPhone only shows :active (the press swell) when a touch listener exists
  doc.addEventListener('touchstart', () => {}, { passive: true });
  if (matchMedia('(hover: hover) and (pointer: fine)').matches) doc.addEventListener('pointermove', onMove, { passive: true });
  doc.fonts?.ready.then(schedule);
  schedule();
}

/** Call after turning glass on so pills appear without waiting for a change */
export const refreshGlass = schedule;
