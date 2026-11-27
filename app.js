(() => {
"use strict";

const CFG = window.ADVENT;
const $ = s => document.querySelector(s);
const pad = n => String(n).padStart(2, "0");

/* ---------- Дати й памʼять ---------- */
// Тестовий режим працює лише локально: ?date=2026-12-05 та ?reset
const LOCAL = ["localhost", "127.0.0.1", ""].includes(location.hostname);
const params = new URLSearchParams(location.search);
// пробний режим для перевірки на телефоні: адреса з ?proba7k
// удає, що зараз 5 грудня, і не чіпає справжні відкриті листи
const TRIAL = params.has("proba7k");
const KEY = TRIAL ? "advent-proba" : "advent-" + CFG.year;

function now() {
  if (TRIAL) return new Date(CFG.year, 11, 5, 12);
  const d = LOCAL && params.get("date");
  return d ? new Date(d + "T12:00:00") : new Date();
}
const dayKey = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

let opened = {};
try {
  if (TRIAL || (LOCAL && params.has("reset"))) localStorage.removeItem(KEY);
  opened = JSON.parse(localStorage.getItem(KEY)) || {};
} catch (e) {}
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(opened)); } catch (e) {} };

const started = () => now() >= new Date(CFG.year, 11, 1);
const usedToday = () => Object.values(opened).includes(dayKey(now()));

// з 1 грудня можна обрати будь-який лист, але лише один новий на день
function status(n) {
  if (opened[n]) return "opened";
  if (!started() || (CFG.onePerDay && usedToday())) return "locked";
  return "ready";
}

/* ---------- Конверт з фото ---------- */
// контур клапана у відсотках, зліва направо
const FLAP = [[0.4,1.9],[1.7,8.1],[4.2,19.3],[9.8,25.5],[10.1,30.8],[14.7,31.7],[16.0,37.0],[21.3,39.9],[26.8,51.6],[33.4,57.3],[41.1,62.1],[44.2,70.2],[49.9,73.9],[55.9,71.1],[58.7,63.3],[66.4,58.7],[73.0,52.5],[78.7,40.4],[83.5,39.1],[85.7,31.4],[89.7,30.8],[90.1,26.1],[95.6,22.1],[99.4,8.1]];
const poly = pts => "polygon(" + pts.map(([x, y]) => `${x.toFixed(2)}% ${y.toFixed(2)}%`).join(",") + ")";
const RATIO = 802 / 598;
const flapShape = [...FLAP, [100, 0], [0, 0]];

const scene = $("#scene"), caption = $("#caption"), viewer = $("#viewer"), sheet = viewer.querySelector(".sheet");
scene.style.setProperty("--flap", poly(flapShape));
scene.style.setProperty("--flapMirror", poly(flapShape.map(([x, y]) => [x, 100 - y])));
scene.style.setProperty("--front", poly([[0, 0], ...FLAP, [100, 0], [100, 100], [0, 100]]));

const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const LAST = 23;

/* ---------- Пружини ---------- */
const spring = (x, k, zeta) => ({ x, v: 0, to: x, k, zeta });
function tick(s, dt) {
  const z = calm ? 1 : s.zeta;
  s.v += (s.k * (s.to - s.x) - 2 * z * Math.sqrt(s.k) * s.v) * dt;
  s.x += s.v * dt;
}

let seed = 5;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

// який день у якому за рахунком листі (згори вниз); розкидано один раз і назавжди
const ORDER = [17,6,22,3,14,9,24,1,19,11,5,16,2,21,8,13,23,4,18,10,15,7,20,12];

const items = ORDER.map((day, i) => {
  const el = document.createElement("div");
  el.className = "env";
  el.tabIndex = 0;
  el.setAttribute("role", "button");
  el.innerHTML = '<div class="back"></div><div class="letter"><div class="ph"></div></div><div class="front"></div>' +
    '<div class="flap"><div class="face inner"></div><div class="face outer"></div></div>' +
    '<div class="shade"></div>';
  el.dataset.i = i;
  el.dataset.day = day;
  scene.appendChild(el);
  return {
    el, i, day,
    flapEl: el.querySelector(".flap"), letterEl: el.querySelector(".letter"), shadeEl: el.querySelector(".shade"),
    jr: rnd() - .5, jx: rnd() - .5,
    // кожен лист трохи різний за "вагою", тому стос не рухається як одне ціле
    heavy: .85 + rnd() * .3,
    p: spring(0, 300, .7),      // положення в стосі
    tilt: spring(0, 150, .22),  // хитання на нижньому згині
    side: spring(0, 210, .24),  // боковий зсув
    flap: spring(0, 62, .5),    // кут клапана, градуси
    slide: spring(0, 55, .68),  // наскільки витягнута картка, %
    lift: spring(0, 90, .75)    // відкритий лист опускається, щоб картці було місце
  };
});

/* ---------- Стан ---------- */
let pos = 0, vel = 0, goal = 0;           // прокрутка стосу
let free = true;                          // true, коли палець не тримає
let drag = null, moved = false;
let open = null;                          // відкритий зараз лист
let W = 0, H = 0, VW = 0, VH = 0;
let lastSaid = "";
const lean = spring(0, 170, .3);          // нахил переднього листа за пальцем
const press = spring(0, 420, .55);        // натискання

function measure() {
  VW = innerWidth; VH = innerHeight;
  W = Math.min(VW * .9, 460, VH * .38 * RATIO);
  H = W / RATIO;
  scene.style.setProperty("--w", W + "px");
  scene.style.setProperty("--h", H + "px");
}

function say() {
  const it = items[clamp(Math.round(pos), 0, LAST)], s = status(it.day);
  const text = open ? ""
    : s === "opened" ? "прочитати ще раз"
    : s === "ready" ? "обери лист і торкнись"
    : !started() ? "відкривати можна з 1 грудня"
    : "наступний лист можна завтра";
  if (text !== lastSaid) caption.textContent = lastSaid = text;
}

function setLetter(it) {
  if (it.letterEl.dataset.loaded) return;
  it.letterEl.dataset.loaded = 1;
  it.letterEl.firstChild.textContent = `день ${it.day}`;
  findImage(it.day).then(url => {
    if (!url) return;
    const img = new Image();
    img.src = url;
    img.alt = "";
    img.draggable = false;
    it.letterEl.replaceChildren(img);
  });
}

function refresh() {
  items.forEach(it => {
    const s = status(it.day);
    it.el.classList.toggle("ready", s === "ready");
    it.el.classList.toggle("opened", s === "opened");
    it.el.setAttribute("aria-label", s === "opened" ? `Лист ${it.day}, відкритий` : "Закритий лист");
    if (s === "opened") setLetter(it);
  });
  lastSaid = null;
  say();
}

/* ---------- Кадр ---------- */
function simulate(dt) {
  const before = vel;
  if (free) {
    // пружина тягне стос до найближчого листа, інерція зберігається
    vel += (90 * (goal - pos) - 2 * .86 * Math.sqrt(90) * vel) * dt;
    pos += vel * dt;
  }
  const accel = free ? (vel - before) / dt : 0;

  items.forEach(it => {
    const far = Math.min(Math.abs(it.i - pos), 7);
    it.p.k = (430 - far * 38) * it.heavy;
    it.p.to = pos;
    tick(it.p, dt);
    // нахил: від швидкості та від різких ривків
    it.tilt.to = calm ? 0 : clamp(it.p.v * 3.2 * it.heavy, -17, 17);
    it.tilt.v += clamp(accel, -60, 60) * .9 * dt * (calm ? 0 : 1);
    tick(it.tilt, dt);
    tick(it.side, dt);
    tick(it.flap, dt);
    // клапан вдаряється об упор і трохи відскакує
    if (it.flap.x > 180) { it.flap.x = 180; it.flap.v *= -.32; }
    if (it.flap.x < 0) { it.flap.x = 0; it.flap.v *= -.25; }
    tick(it.slide, dt);
    tick(it.lift, dt);
  });
  tick(lean, dt);
  tick(press, dt);
}

function draw() {
  const front = clamp(Math.round(pos), 0, LAST);
  items.forEach(it => {
    const d = it.i - it.p.x, a = Math.abs(d), t = clamp(d, -1, 1), near = Math.min(1, a);
    const s = it.el.style;
    if (a > 8) { s.visibility = "hidden"; return; }
    s.visibility = "";
    const isFront = it.i === front, focus = Math.max(0, 1 - a);
    const y = VH * .5 + t * H * .66 + Math.sign(d) * Math.max(0, a - 1) * H * .15 + it.lift.x * H;
    const rx = -t * 60 + it.tilt.x * (.55 + near * .45);
    const ry = isFront ? lean.x : 0;
    const k = Math.max(.6, 1 - a * .04) * (1 - (isFront ? press.x * .035 : 0)) * (1 + it.lift.x * .05);
    const x = it.side.x + it.jx * 12 * near;
    const rz = it.jr * 2.6 * near + it.side.x * .05;
    s.transform = `translate3d(${x}px,${y - H / 2}px,0) perspective(900px) rotateX(${rx}deg) rotateY(${ry}deg) rotate(${rz}deg) scale(${k})`;
    s.zIndex = open === it ? 400 : 200 - Math.round(a * 6);
    s.opacity = clamp(8 - a, 0, 1);

    const f = it.flap.x;
    it.flapEl.style.transform = `rotateX(${f}deg)`;
    it.flapEl.style.zIndex = f > 90 ? 0 : 3;
    // світло на клапані змінюється з кутом
    it.flapEl.style.filter = f > 1 && f < 179 ? `brightness(${1 - Math.sin(f * Math.PI / 180) * .35})` : "";
    it.letterEl.style.transform = `translateY(${-it.slide.x}%) rotate(${it.slide.v * .006}deg)`;
    // у закритому конверті картки не видно зовсім
    it.letterEl.style.visibility = open === it && f > 90 && !it.away ? "visible" : "hidden";
    // тінь: дальні темніші, нахилені ловлять менше світла
    it.shadeEl.style.opacity = clamp(a * .12 + Math.abs(it.tilt.x) * .006 * focus, 0, .82);
  });
}

let last = performance.now();
function frame(now_) {
  let dt = Math.min(Math.max((now_ - last) / 1000, 0), .05);
  last = now_;
  while (dt > 0) {
    const step = Math.min(dt, 1 / 120);
    simulate(step);
    dt -= step;
  }
  draw();
  say();
  requestAnimationFrame(frame);
}

/* ---------- Відкривання ---------- */
const timers = [];
const later = (ms, fn) => timers.push(setTimeout(fn, ms));
const cancel = () => timers.splice(0).forEach(clearTimeout);

function openLetter(it) {
  const s = status(it.day);
  if (s === "locked") {
    // запечатаний лист смикається і гойдається
    it.side.v += 520;
    it.tilt.v += 90;
    return;
  }
  cancel();
  open = it;
  if (s === "ready") { opened[it.day] = dayKey(now()); save(); }
  setLetter(it);
  refresh();
  it.el.classList.add("open");
  it.lift.to = .3;
  it.flap.to = 180;
  it.flap.v = 120;
  later(520, () => { it.slide.to = 90; });
  later(1500, () => showCard(it));
}

/* картка вилітає з конверта на весь екран тією ж пружиною */
const fly = spring(0, 75, .72);
let flying = 0, from = null;
const swayX = spring(0, 90, .3), swayY = spring(0, 90, .3);

function showCard(it) {
  const url = findImage(it.day);
  url.then(src => {
    if (open !== it) return;
    const img = sheet.querySelector("img"), ph = sheet.querySelector(".ph");
    img.hidden = !src;
    ph.hidden = !!src;
    if (src) img.src = src;
    ph.textContent = `день ${it.day}`;
    viewer.querySelector("figcaption").textContent = (CFG.TEXTS || {})[it.day] || "";
    const start = () => {
      if (open !== it) return;
      from = it.letterEl.getBoundingClientRect();
      viewer.hidden = false;
      viewer.classList.remove("closing");
      it.away = true;
      fly.x = 0; fly.v = 0; fly.to = 1;
      run();
    };
    if (src && !img.complete) img.onload = start; else start();
  });
}

function run() {
  cancelAnimationFrame(flying);
  let prev = performance.now();
  const step = t => {
    let dt = Math.min(Math.max((t - prev) / 1000, 0), .05);
    prev = t;
    while (dt > 0) {
      const h = Math.min(dt, 1 / 120);
      tick(fly, h); tick(swayX, h); tick(swayY, h);
      dt -= h;
    }
    sheet.style.transform = "none";
    const to = sheet.getBoundingClientRect();
    const p = fly.x, q = 1 - p;
    const dx = (from.left + from.width / 2 - to.left - to.width / 2) * q;
    const dy = (from.top + from.height / 2 - to.top - to.height / 2) * q;
    const k = from.width / to.width * q + p;
    sheet.style.transform = `translate(${dx}px,${dy}px) perspective(1000px) rotateX(${swayX.x + fly.v * 3}deg) rotateY(${swayY.x}deg) rotate(${fly.v * -.8}deg) scale(${k})`;

    if (fly.to === 0 && p < .015 && Math.abs(fly.v) < .3) return tuckIn();
    flying = requestAnimationFrame(step);
  };
  step(prev);
}

function closeViewer() {
  if (!open || viewer.hidden || fly.to === 0) return;
  from = open.letterEl.getBoundingClientRect();
  viewer.classList.add("closing");
  fly.to = 0;
}

function tuckIn() {
  const it = open;
  viewer.hidden = true;
  it.away = false;
  it.slide.to = 0;
  later(650, () => { it.flap.to = 0; it.lift.to = 0; it.el.classList.remove("open"); });
  later(950, () => { open = null; lastSaid = null; });
}

// картка в руці трохи гнеться за пальцем або мишкою
viewer.addEventListener("pointermove", e => {
  if (calm) return;
  swayY.to = (e.clientX / VW - .5) * 16;
  swayX.to = -(e.clientY / VH - .5) * 12;
});
viewer.addEventListener("pointerleave", () => { swayX.to = swayY.to = 0; });
viewer.addEventListener("pointerup", () => { swayX.to = swayY.to = 0; });

/* ---------- Жести ---------- */
const rubber = v => (v < 0 ? v * .3 : v > LAST ? LAST + (v - LAST) * .3 : v);

scene.addEventListener("pointerdown", e => {
  moved = false;
  if (open) return;
  drag = { x: e.clientX, y: e.clientY, from: pos, trail: [[performance.now(), pos]] };
  free = false;
  vel = 0;
  if (e.target.closest(".env")) press.to = 1;
});
addEventListener("pointermove", e => {
  if (!drag) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
  if (Math.hypot(dx, dy) > 8) { moved = true; press.to = 0; }
  if (!moved) return;
  const next = rubber(drag.from - dy / (H * .3));
  const t = performance.now();
  drag.trail.push([t, next]);
  while (drag.trail.length > 2 && t - drag.trail[0][0] > 90) drag.trail.shift();
  pos = next;
  lean.to = clamp(dx * .12, -22, 22);
});
function endDrag() {
  press.to = 0;
  lean.to = 0;
  if (!drag) return;
  const first = drag.trail[0], dt = (performance.now() - first[0]) / 1000;
  vel = moved && dt > 0 && dt < .25 ? clamp((pos - first[1]) / dt, -28, 28) : 0;
  // сильний помах пролітає кілька листів
  goal = clamp(Math.round(pos + vel * .22), 0, LAST);
  free = true;
  drag = null;
}
addEventListener("pointerup", endDrag);
addEventListener("pointercancel", endDrag);

let wheelSum = 0, wheelTimer;
scene.addEventListener("wheel", e => {
  e.preventDefault();
  if (open) return;
  wheelSum = clamp(wheelSum || goal, 0, LAST) + e.deltaY / 160;
  goal = clamp(Math.round(wheelSum), 0, LAST);
  clearTimeout(wheelTimer);
  wheelTimer = setTimeout(() => (wheelSum = 0), 220);
}, { passive: false });

function activate(el) {
  if (open) return;
  const it = items[+el.dataset.i];
  if (it.i !== Math.round(pos)) goal = it.i;
  else openLetter(it);
}
scene.addEventListener("click", e => {
  const el = e.target.closest(".env");
  if (el && !moved) activate(el);
});
addEventListener("keydown", e => {
  if (e.key === "Escape") return closeViewer();
  if (open) return;
  if (e.key === "ArrowUp" || e.key === "ArrowDown") {
    e.preventDefault();
    goal = clamp(goal + (e.key === "ArrowUp" ? -1 : 1), 0, LAST);
    return;
  }
  const el = document.activeElement;
  if ((e.key === "Enter" || e.key === " ") && el && el.classList.contains("env")) { e.preventDefault(); activate(el); }
});
$("#viewerClose").addEventListener("click", closeViewer);
sheet.addEventListener("click", closeViewer);
addEventListener("resize", measure);

/* ---------- Пошук картки ---------- */
const cardCache = {};
function findImage(day) {
  return cardCache[day] ||= new Promise(resolve => {
    const exts = ["jpg", "png", "webp", "jpeg", "JPG", "PNG"];
    const next = i => {
      if (i >= exts.length) return resolve(null);
      const img = new Image();
      img.onload = () => resolve(img.src);
      img.onerror = () => next(i + 1);
      img.src = `cards/${pad(day)}.${exts[i]}`;
    };
    next(0);
  });
}

/* ---------- Сніг ---------- */
function snow() {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const cv = $("#snow"), x = cv.getContext("2d");

  // кілька неправильних мʼяких пластівців, щоб не було однакових кружечків
  const sprite = soft => {
    const c = document.createElement("canvas");
    c.width = c.height = 64;
    const s = c.getContext("2d");
    const blob = (cx, cy, r, a) => {
      const g = s.createRadialGradient(cx, cy, 0, cx, cy, r);
      g.addColorStop(0, `rgba(255,255,255,${a})`);
      g.addColorStop(soft ? .2 : .55, `rgba(244,248,255,${a * (soft ? .6 : .85)})`);
      g.addColorStop(1, "rgba(235,243,255,0)");
      s.fillStyle = g;
      s.fillRect(cx - r, cy - r, r * 2, r * 2);
    };
    if (soft) blob(32, 32, 30, .8);
    else {
      blob(32, 32, 20, 1);
      for (let i = 0; i < 6; i++) {
        const a = Math.random() * 6.28, d = 8 + Math.random() * 13;
        blob(32 + Math.cos(a) * d, 32 + Math.sin(a) * d, 6 + Math.random() * 9, .8);
      }
    }
    return c;
  };
  const crisp = Array.from({ length: 8 }, () => sprite(false));
  const blurred = sprite(true);

  let W, H, flakes = [];
  const rand = (a, b) => a + Math.random() * (b - a);
  const flake = anyY => {
    const r = Math.random();
    // далекі дрібні, середні, поодинокі близькі не в фокусі
    const f = r < .62 ? { size: rand(.9, 1.9), vy: rand(9, 18), a: rand(.25, .6), img: crisp }
      : r < .97 ? { size: rand(2, 3.6), vy: rand(20, 34), a: rand(.55, .95), img: crisp }
      : { size: rand(7, 12), vy: rand(40, 60), a: rand(.12, .28), img: null };
    return {
      size: f.size, vy: f.vy, a: f.a,
      img: f.img ? f.img[Math.floor(Math.random() * f.img.length)] : blurred,
      x: Math.random() * W, y: anyY ? Math.random() * H : -14,
      p1: rand(0, 6.28), p2: rand(0, 6.28), f1: rand(.4, 1.1), f2: rand(1.3, 2.8), sway: rand(4, 16), rot: rand(0, 6.28), spin: rand(-.8, .8)
    };
  };
  const resize = () => {
    const dpr = Math.min(devicePixelRatio || 1, 3);
    W = innerWidth; H = innerHeight;
    cv.width = W * dpr; cv.height = H * dpr;
    cv.dpr = dpr;
    flakes = Array.from({ length: Math.min(520, Math.round(W * H / 1300)) }, () => flake(true));
  };
  resize();
  addEventListener("resize", resize);

  let last = performance.now();
  (function frame(t) {
    const dt = Math.min(Math.max((t - last) / 1000, 0), .05);
    last = t;
    // повільний вітер із поривами
    const wind = Math.sin(t / 6100) * 8 + Math.sin(t / 2300 + 1.7) * 4;
    const d = cv.dpr;
    x.setTransform(1, 0, 0, 1, 0, 0);
    x.clearRect(0, 0, cv.width, cv.height);
    flakes.forEach((f, i) => {
      f.p1 += f.f1 * dt;
      f.p2 += f.f2 * dt;
      f.rot += f.spin * dt;
      f.y += (f.vy + Math.sin(f.p2) * 3) * dt;
      f.x += (wind * (.35 + f.size / 6) + Math.sin(f.p1) * f.sway + Math.cos(f.p2) * 3) * dt;
      if (f.y > H + 14) flakes[i] = f = flake(false);
      if (f.x > W + 14) f.x = -14; else if (f.x < -14) f.x = W + 14;
      const c = Math.cos(f.rot) * d, s = Math.sin(f.rot) * d;
      x.setTransform(c, s, -s, c, f.x * d, f.y * d);
      x.globalAlpha = f.a;
      const size = f.size * 1.5;
      x.drawImage(f.img, -size / 2, -size / 2, size, size);
    });
    requestAnimationFrame(frame);
  })(last);
}

measure();
refresh();

// стартуємо на сьогоднішньому листі; якщо сьогодні вже відкрито, на останньому відкритому
// якщо сьогодні вже відкривали, стаємо на той лист, інакше посередині стосу
const today = Object.keys(opened).find(n => opened[n] === dayKey(now()));
const start = today ? ORDER.indexOf(+today) : 11;
pos = Math.max(0, start - (calm ? 0 : 3.5));
goal = start;
items.forEach(it => { it.p.x = it.p.to = pos; it.slide.x = it.slide.to; });
requestAnimationFrame(frame);
draw();
snow();

// якщо вкладка лишилась відкритою через північ
const midnight = () => { if (!open) refresh(); };
setInterval(midnight, 60000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) midnight(); });
})();
