import { demoData } from './demo.js';
import { EN } from './lang.js';
import { addMonths, balance, diffDays, emptyData, isoToday, monthStats, periodStats, periodView, addDays, parseLei, rollIncomes, sum, summary } from './calc.js';

// Cu ?demo în adresă, aplicația pornește cu date de probă, ținute separat de cele reale.
const DEMO = new URLSearchParams(location.search).has('demo');
const KEY = DEMO ? 'bani-demo' : 'bani';
const CATEGORIES = ['Mâncare', 'Transport', 'Benzină', 'Ieșiri', 'Haine', 'Casă', 'Facturi', 'Sănătate', 'Cadouri', 'Altele'];
// Pozițiile culorilor --c0 … --c9 din styles.css. Categoriile folosesc ordinea din CATEGORIES.
const BILL_COLORS = [6, 5, 7, 3, 0, 1, 4, 2];
// Secțiunile din Plan. Veniturile și plățile lunare există mereu; pe celelalte le pune utilizatorul.
const PRESETS = {
  incomes: { name: 'Venituri', color: 1, add: 'income-new', fixed: true },
  bills: { name: 'Plăți lunare', color: 6, add: 'bill-new', fixed: true },
  cadouri: { name: 'Cadouri', color: 8, add: 'goal-new' },
  ocazie: { name: 'Ocazii', color: 4, add: 'goal-new' },
  economii: { name: 'Economii', color: 7, add: 'goal-new' },
  once: { name: 'Plăți unice', color: 9, add: 'once-new' },
};

// Bucățile din care e făcut fiecare ecran. Utilizatorul alege ce apare, în ce ordine și cu ce nume.
const LAYOUTS = {
  azi: {
    key: 'home',
    start: ['hero', 'pay', 'period', 'goals', 'today'],
    all: {
      hero: { name: 'Suma de azi', fixed: true }, pay: { name: 'De plătit și plătite' }, goals: { name: 'Strânși până acum' }, period: { name: 'Cât ai cheltuit' }, ring: { name: 'Diagrama' },
      today: { name: 'Cheltuielile de azi' }, cats: { name: 'Pe ce s-au dus' }, chart: { name: 'Grafic' }, stats: { name: 'Statistici' },
    },
  },
  cheltuieli: {
    key: 'spent',
    start: ['ring', 'cats', 'chart', 'stats', 'compare', 'list'],
    all: {
      ring: { name: 'Diagrama' }, period: { name: 'Cât ai cheltuit' }, cats: { name: 'Pe ce s-au dus' }, chart: { name: 'Grafic' }, stats: { name: 'Statistici' },
      compare: { name: 'Planificat și real' }, list: { name: 'Lista cumpărăturilor' },
    },
  },
};

const $ = (sel) => document.querySelector(sel);
const view = $('#view');
const sheet = $('#sheet');
const form = $('#form');

// Textele din cod sunt în română; engleza vine din lang.js și e limba implicită.
let lang = localStorage.getItem('bani-limba') === 'ro' ? 'ro' : 'en';
const t = (ro) => (lang === 'ro' ? ro : EN[ro] ?? ro);
const locale = () => (lang === 'ro' ? 'ro-RO' : 'en-GB');
const catName = (c) => (CATEGORIES.includes(c) ? t(c) : c);

let today = isoToday();
let data; // se încarcă la sfârșitul fișierului, după ce sunt definite toate funcțiile
let tab = 'azi';
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const liquid = () => document.documentElement.dataset.glass !== 'off'; // pusă de applyTheme din index.html
let month = today.slice(0, 7);
let payView = 'due'; // pe ecranul Azi: 'due' = de plătit, 'paid' = plătite
let chartView = 'days'; // la grafic: 'days', 'weeks' sau 'months'
let page = ''; // pagina deschisă din Setări
let editing = false; // ecranul e în modul „Modifică”: cardurile tremură și se pot muta
let onSubmit = null;
let lastBig = 0;
let countFrame;

// ---------- ajutoare ----------
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const ask = (question) => DEMO || confirm(question); // la probă nu e nimic de pierdut
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const plain = (bani) => (bani / 100).toLocaleString(locale(), {
  minimumFractionDigits: bani % 100 ? 2 : 0, maximumFractionDigits: 2, useGrouping: 'always',
});
const lei = (bani) => `${plain(bani)} lei`;
const leiRound = (bani) => lei(Math.floor(bani / 100) * 100);
const input = (bani) => (bani == null ? '' : (bani / 100).toFixed(bani % 100 ? 2 : 0).replace('.', lang === 'ro' ? ',' : '.'));
const fmtDate = (iso, opts = { day: 'numeric', month: 'short' }) =>
  new Date(iso + 'T12:00').toLocaleDateString(locale(), opts);
const zile = (n) => (lang === 'en' ? `${n} ${n === 1 ? 'day' : 'days'}` : n === 1 ? 'o zi' : `${n} ${n % 100 > 0 && n % 100 < 20 ? '' : 'de '}zile`);
const byId = (list, id) => list.find((x) => x.id === id);
const same = (s) => s.trim().toLocaleLowerCase('ro').normalize('NFD').replace(/[\u0300-\u036f]/g, '');

function load() {
  const raw = localStorage.getItem(KEY);
  if (raw) return JSON.parse(raw);
  return DEMO ? demoData(today, t) : emptyData();
}
function store(message) {
  rollIncomes(data, today, newId);
  withSections(data);
  try {
    localStorage.setItem(KEY, JSON.stringify(data));
    if (message) toast(message);
  } catch {
    toast(t('Nu s-a putut salva. Fă o copie din Setări.'));
  }
}
function save(message) {
  store(message);
  render();
}

// ---------- secțiunile din Plan ----------
const isPreset = (id) => Object.hasOwn(PRESETS, id);
const sectionInfo = (s) => {
  const preset = isPreset(s.id) ? PRESETS[s.id] : { add: 'goal-new' };
  return { ...preset, name: s.name ?? t(preset.name), color: s.color ?? preset.color };
};
// Lista care descrie ecranul curent și descrierea unei bucăți din ea.
const listKey = () => (tab === 'plan' ? 'sections' : LAYOUTS[tab].key);
function pieceInfo(item) {
  if (tab === 'plan') return sectionInfo(item);
  const base = LAYOUTS[tab].all[item.id];
  return { ...base, name: item.name ?? t(base.name), color: item.color };
}
const missingPieces = () => Object.entries(tab === 'plan' ? PRESETS : LAYOUTS[tab].all).filter(([id]) => !byId(data[listKey()], id));
const goalSection = (g) => g.section ?? g.kind;
const expenseSection = (e, d = data) => d.sections.find((s) => !isPreset(s.id) && s.name === e.category)?.id ?? 'once';

// Se asigură că tot ce influențează suma pe zi are o secțiune în care se vede.
function withSections(d) {
  // Bucățile noi apar o singură dată la cine folosea deja aplicația; dacă le scoate, rămân scoase.
  if ((d.layout ?? 1) < 2) {
    if (d.home && !byId(d.home, 'period')) d.home.splice(d.home.findIndex((x) => x.id === 'pay') + 1 || 1, 0, { id: 'period' });
    if (d.spent && !byId(d.spent, 'ring')) d.spent.unshift({ id: 'ring' });
    d.layout = 2;
  }
  for (const { key, start, all } of Object.values(LAYOUTS)) {
    d[key] = (d[key] ?? start.map((id) => ({ id }))).filter((x) => Object.hasOwn(all, x.id));
    for (const [id, piece] of Object.entries(all)) if (piece.fixed && !byId(d[key], id)) d[key].unshift({ id });
  }
  d.sections ??= [];
  const need = (id) => { if (!d.sections.some((s) => s.id === id)) d.sections.push({ id }); };
  need('incomes');
  need('bills');
  for (const g of d.goals) {
    if (!d.sections.some((s) => s.id === goalSection(g))) {
      delete g.section;
      need(g.kind);
    }
  }
  if (d.expenses.some((e) => !e.paid && expenseSection(e, d) === 'once')) need('once');
  return d;
}
let toastTimer;
function toast(text) {
  $('#toast').textContent = text;
  $('#toast').classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('#toast').classList.remove('on'), 2500);
}

// ---------- ecrane ----------
function render(enter = false) {
  const before = blockPositions();
  $('#tabs').hidden = !data.start;
  for (const b of document.querySelectorAll('[data-tab]')) {
    if (b.dataset.tab === tab) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  }
  view.innerHTML = data.start && editing ? viewEdit() : data.start ? { azi: viewToday, cheltuieli: viewSpent, plan: viewPlan, setari: viewSettings }[tab]() : viewWelcome();
  document.documentElement.lang = lang;
  for (const [id, label] of [['azi', 'Azi'], ['cheltuieli', 'Cheltuieli'], ['plan', 'Plan'], ['setari', 'Setări']]) $(`[data-tab=${id}]`).textContent = t(label);
  lens.show();
  $('#menu').innerHTML = `<button data-act="category-new">${t('Adaugă categorie')}</button><button data-act="edit-start">${t('Modifică')}</button>`;
  view.classList.remove('enter', 'deeper', 'back-out');
  view.classList.toggle('morph', enter === 'morph');
  if (enter === 'morph') return countUp();
  if (enter) {
    void view.offsetWidth; // repornește animațiile CSS
    view.classList.add('enter');
  } else moveBlocks(before);
  countUp();
}

function openTab(id) {
  tab = id;
  page = '';
  editing = false;
  scrollTo(0, 0);
  render(true);
}

// ---------- bara de jos ----------
// Lentila de sticlă: se ridică la atingere, alunecă elastic spre fila aleasă și se întinde cât merge repede.
// Se poate și trage cu degetul; la ridicare se așază pe fila cea mai apropiată.
const lens = (() => {
  const bar = $('#tabs');
  const row = $('#tabrow');
  const glass = $('#lens');
  const copy = glass.firstElementChild;
  const buttons = [...row.children];
  let x = null; // mijlocul lentilei, în pixeli de la marginea rândului
  let [speed, lift, liftSpeed, frame, last] = [0, 0, 0, 0, 0];
  let press = null; // { id, start, at, drag }

  const cell = () => row.offsetWidth / buttons.length;
  const middle = (i) => (i + 0.5) * cell();
  const nearest = (at) => Math.min(buttons.length - 1, Math.max(0, Math.floor(at / cell())));
  const chosen = () => buttons.findIndex((b) => b.dataset.tab === tab);
  const goal = () => {
    if (!press) return middle(chosen());
    return press.drag ? Math.min(middle(buttons.length - 1), Math.max(middle(0), press.at)) : middle(nearest(press.at));
  };

  function draw() {
    const stretch = Math.min(1, Math.abs(speed) / 1600) * lift;
    const [w, h] = [cell() + lift * 10 + stretch * 26, row.offsetHeight + lift * 16 - stretch * 9];
    const top = (row.offsetHeight - h) / 2;
    let left = x - w / 2;
    if (!lift && !speed) left = Math.round(left); // în repaus stă pe pixeli întregi, ca literele să fie clare
    glass.style.width = `${w}px`;
    glass.style.height = `${h}px`;
    glass.style.transform = `translate(${row.offsetLeft + left}px, ${row.offsetTop + top}px)`;
    glass.style.setProperty('--lift', lift.toFixed(3));
    copy.style.width = `${row.offsetWidth}px`;
    copy.style.height = `${row.offsetHeight}px`;
    copy.style.transformOrigin = `${x}px 50%`;
    copy.style.transform = `translate(${-left}px, ${-top}px) scale(${1 + lift * 0.16})`;
    row.style.setProperty('--from', `${left}px`);
    row.style.setProperty('--to', `${left + w}px`);
  }

  function step(now) {
    let time = Math.min(0.05, (now - last) / 1000);
    last = now;
    const to = goal();
    const up = liquid() && (press || Math.abs(to - x) > cell() * 0.12) ? 1 : 0;
    const [pull, brake] = press?.drag ? [900, 52] : [170, 20];
    for (; time > 0; time -= 0.004) {
      const dt = Math.min(0.004, time);
      speed += ((to - x) * pull - speed * brake) * dt;
      x += speed * dt;
      liftSpeed += ((up - lift) * 420 - liftSpeed * 34) * dt;
      lift = Math.min(1.15, Math.max(0, lift + liftSpeed * dt));
    }
    const still = !press && Math.abs(to - x) < 0.2 && Math.abs(speed) < 4 && lift < 0.004;
    if (still) [x, speed, lift, liftSpeed] = [to, 0, 0, 0];
    draw();
    frame = still ? 0 : requestAnimationFrame(step);
  }
  function show(jump = false) {
    if (bar.hidden || !row.offsetWidth) return;
    if (x === null || jump || calm.matches) {
      [x, speed, lift, liftSpeed] = [goal(), 0, 0, 0];
      return draw();
    }
    if (frame) return;
    last = performance.now();
    frame = requestAnimationFrame(step);
  }

  const place = (ev) => ev.clientX - row.getBoundingClientRect().left;
  bar.addEventListener('pointerdown', (ev) => {
    if (press || ev.button) return;
    press = { id: ev.pointerId, start: ev.clientX, at: place(ev), drag: false };
    show();
  });
  bar.addEventListener('pointermove', (ev) => {
    if (ev.pointerId !== press?.id) return;
    if (!press.drag && Math.abs(ev.clientX - press.start) > 6) {
      press.drag = true;
      bar.setPointerCapture(ev.pointerId);
    }
    press.at = place(ev);
    show();
  });
  const release = (ev) => {
    if (ev.pointerId !== press?.id) return;
    const { drag, at } = press;
    press = null;
    const id = buttons[nearest(at)].dataset.tab;
    // O atingere simplă ajunge oricum la butonul ei, prin click.
    if (drag && ev.type === 'pointerup' && id !== tab) openTab(id);
    else show();
  };
  addEventListener('pointerup', release);
  addEventListener('pointercancel', release);
  // Când bara de derulare apare sau dispare, rândul își schimbă lățimea chiar în timpul drumului: lentila merge mai departe.
  let width = row.offsetWidth;
  new ResizeObserver(() => {
    const before = width;
    width = row.offsetWidth;
    if (frame && before && width) x *= width / before;
    else if (!press) show(true);
  }).observe(row);

  return {
    show() {
      buttons.forEach((b, i) => { copy.children[i].textContent = b.textContent; });
      show();
    },
  };
})();

// ---------- animații ----------
const blockKey = (el) => [el.dataset.act, el.dataset.id, el.dataset.month, el.dataset.section].join('|');
const MOVING = '.block, .card, #order + .second';
const blockPositions = () => new Map([...view.querySelectorAll(MOVING)].map((el) => [blockKey(el), el.getBoundingClientRect()]));

// Comutatorul: capsula alunecă din locul opțiunii vechi; cu sticla pornită se și ridică și se întinde pe drum.
function slideSeg(act, old) {
  const seg = view.querySelector(`[data-act=${act}]`)?.parentElement;
  if (!seg || calm.matches) return;
  const buttons = [...seg.children];
  const place = (found) => `${buttons.findIndex(found) * 100}% 0`;
  const [from, to] = [place((b) => b.dataset.id === old), place((b) => b.getAttribute('aria-pressed') === 'true')];
  const knob = { pseudoElement: '::before', duration: 480 };
  seg.animate({ translate: [from, to] }, { ...knob, easing: 'cubic-bezier(.3, 1.25, .5, 1)' });
  if (liquid()) seg.animate({ scale: ['1', '1.12 1.08', '1.03 .97', '1'] }, { ...knob, easing: 'ease-in-out' });
  const bright = getComputedStyle(seg.querySelector('[aria-pressed=true]')).color;
  const soft = getComputedStyle(seg.querySelector('[aria-pressed=false]')).color;
  for (const b of buttons) {
    const on = b.getAttribute('aria-pressed') === 'true';
    if (!on && b.dataset.id !== old) continue;
    b.animate({ color: on ? [soft, bright] : [bright, soft] }, { duration: 260 });
  }
}

// După o salvare, fiecare pătrățel sau card alunecă din locul vechi în cel nou.
function moveBlocks(before) {
  if (calm.matches || !before.size) return;
  for (const el of view.querySelectorAll(MOVING)) {
    const old = before.get(blockKey(el));
    const now = el.getBoundingClientRect();
    if (old && old.x === now.x && old.y === now.y) continue;
    el.animate(old
      ? [{ transform: `translate(${old.x - now.x}px, ${old.y - now.y}px)` }, { transform: 'none' }]
      : [{ opacity: 0, transform: 'scale(.82)' }, { opacity: 1, transform: 'none' }],
    { duration: 450, easing: 'cubic-bezier(.2, .8, .2, 1)' });
  }
}

// Intrarea și ieșirea din „Modifică”: fiecare secțiune se transformă în cardul ei și invers.
function setEditing(on) {
  const change = (mode) => { editing = on; scrollTo(0, 0); render(mode); };
  if (!document.startViewTransition || calm.matches || document.hidden) return change(true);
  // Numele leagă secțiunea de card; le punem doar cât ține animația.
  const name = (clear) => {
    for (const el of view.querySelectorAll('[data-section]')) el.style.viewTransitionName = clear ? '' : `s-${el.dataset.section.replace(/\W/g, '')}`;
  };
  name();
  const moving = document.startViewTransition(() => { change('morph'); name(); });
  moving.ready.catch(() => {}); // sărită, de exemplu dacă apeși iar între timp
  moving.finished.finally(() => name(true));
}

// Suma mare numără de la valoarea văzută ultima dată la cea nouă.
function countUp() {
  cancelAnimationFrame(countFrame);
  const el = view.querySelector('.big');
  if (!el) return;
  const from = lastBig;
  const to = +el.dataset.value;
  lastBig = to;
  if (calm.matches || document.hidden || from === to) return;
  if ((from < 0) !== (to < 0)) alarm(to < 0);
  const number = el.firstChild;
  const start = performance.now();
  const step = (now) => {
    const part = Math.min(1, Math.max(0, (now - start) / 700));
    const value = from + (to - from) * (1 - (1 - part) ** 3);
    number.data = plain(Math.abs(part === 1 ? to : Math.round(value / 100) * 100));
    if (part < 1) countFrame = requestAnimationFrame(step);
  };
  step(start);
  // Dacă pagina nu desenează cadre (de exemplu în fundal), suma corectă apare oricum.
  setTimeout(() => { if (lastBig === to) number.data = plain(Math.abs(to)); }, 900);
}

// La depășire, blocul trece din albastru în roșu și tresare; la revenire se liniștește înapoi în albastru.
function alarm(over) {
  const hero = view.querySelector('.hero');
  const style = getComputedStyle(document.documentElement);
  const [blue, red] = ['--blue', '--alarm'].map((name) => style.getPropertyValue(name).trim());
  hero.animate({ backgroundColor: over ? [blue, red] : [red, blue] }, { duration: 700, easing: 'ease-in-out' });
  if (over) hero.animate({ transform: ['none', 'translateX(-7px)', 'translateX(6px)', 'translateX(-4px)', 'translateX(2px)', 'none'] }, { duration: 450, delay: 350 });
}

const WORDMARK = $('#splash .wordmark').outerHTML;
// Deschiderea: după ce se scrie numele, din litere țâșnesc pătrate care zboară și devin blocurile de pe ecran.
// Dacă aplicația se încarcă prea târziu, rămâne varianta simplă din CSS.
async function openingShow() {
  const splash = $('#splash');
  let over = false;
  const end = () => {
    if (over) return;
    over = true;
    view.classList.remove('landing');
    splash.remove();
    lastBig = 0;
    countUp();
  };
  if (calm.matches || document.hidden || getComputedStyle(splash).opacity < 1) return end();
  splash.classList.add('live');
  splash.addEventListener('click', end);
  setTimeout(end, 8000); // orice s-ar întâmpla, aplicația se deschide
  const strokes = [...splash.querySelectorAll('.wordmark path')];
  await Promise.all(strokes.flatMap((p) => p.getAnimations()).map((x) => x.finished.catch(() => {})));
  if (over) return;

  render();
  cancelAnimationFrame(countFrame);
  view.classList.add('landing');
  // Șapte locuri de-a lungul literelor, de unde pornesc pătratele.
  const from = Array.from({ length: 7 }, (_, i) => strokes[Math.floor(((i + 0.5) / 7) * strokes.length * 0.85)].getBoundingClientRect());
  const word = splash.querySelector('.wordmark').getBoundingClientRect();
  const center = (r) => [r.x + r.width / 2, r.y + r.height / 2];
  const [wx, wy] = center(word);
  const targets = [...view.querySelectorAll('.hero, .block')].map((el) => ({ box: el.getBoundingClientRect(), color: getComputedStyle(el).backgroundColor, radius: getComputedStyle(el).borderRadius }))
    .filter(({ box }) => box.top < innerHeight - 60).slice(0, 8);
  // Pe un ecran cu puține blocuri, restul pătratelor doar sar și dispar.
  const spare = Array.from({ length: Math.max(0, 7 - targets.length) }, (_, i) => ({ box: new DOMRect(wx - 30, wy - 30, 60, 60), color: `var(--c${[5, 6, 7, 3, 4, 8, 2][i]})`, spare: true }));
  const squares = [...targets, ...spare];
  const glow = document.documentElement.dataset.theme === 'dark' ? 'brightness(1.8)' : 'none'; // pe negru, culorile sunt mai vii cât zboară
  const flights = squares.map(({ box, color, radius = '18px', spare: extra }, i) => {
    const el = document.createElement('i');
    el.style.cssText = `left:${box.x}px;top:${box.y}px;width:${box.width}px;height:${box.height}px;background:${color};border-radius:${radius}`;
    splash.append(el);
    const [x, y] = center(box);
    const at = (px, py, size, turn) => `translate(${px - x}px, ${py - y}px) rotate(${turn}deg) scale(${size / box.width}, ${size / box.height})`;
    const [lx, ly] = center(from[i % from.length]);
    // Pe rând deasupra și dedesubtul numelui, ca să nu acopere literele.
    const rows = Math.ceil(squares.length / 2);
    const angle = (i % 2 ? 1 : -1) * (0.22 + 0.56 * (Math.floor(i / 2) / Math.max(1, rows - 1))) * Math.PI;
    const [sx, sy] = [wx + Math.cos(angle) * Math.min(130, innerWidth * 0.36), wy + Math.sin(angle) * (135 + (i % 3) * 18)];
    const spin = i % 2 ? 24 : -20;
    return el.animate([
      { transform: at(lx, ly, 2, 0), filter: 'none', easing: 'cubic-bezier(.2, 1.3, .5, 1)' },
      { transform: at(sx, sy, 30 + (i % 3) * 7, spin), filter: glow, offset: 0.4, easing: 'ease-in-out' },
      { transform: at(sx, sy + 7, 30 + (i % 3) * 7, spin * 0.6), filter: glow, offset: 0.52, easing: 'cubic-bezier(.6, 0, .15, 1)' },
      { transform: extra ? at(sx + (sx - wx) * 0.5, sy + (sy - wy) * 0.5, 1, spin * 3) : 'none', filter: 'none' },
    ], { duration: 1500, delay: i * 40, fill: 'both' }).finished.catch(() => {});
  });
  splash.querySelector('.wordmark').animate([
    { transform: 'none' }, { transform: 'scale(.93)', offset: 0.08 }, { transform: 'scale(1.06)', offset: 0.24 }, { transform: 'none', opacity: 1, offset: 0.5 },
    { transform: 'translateY(-26px) scale(.9)', opacity: 0, offset: 0.78 }, { transform: 'translateY(-26px) scale(.9)', opacity: 0 },
  ], { duration: 1500, easing: 'ease-in-out', fill: 'both' });
  splash.querySelector('.hexes').animate({ opacity: [1, 0] }, { duration: 420, delay: 700, fill: 'both' });
  splash.animate({ backgroundColor: [getComputedStyle(splash).backgroundColor, 'transparent'] }, { duration: 520, delay: 800, fill: 'both' });
  await Promise.all(flights);
  if (over) return;
  // Au aterizat: blocurile adevărate apar dedesubt, iar pătratele se topesc în ele.
  view.classList.remove('landing');
  lastBig = 0;
  countUp();
  await splash.animate({ opacity: [1, 0] }, { duration: 240, fill: 'both' }).finished.catch(() => {});
  over = true;
  splash.remove();
}

function viewWelcome() {
  return `<div class="welcome">${WORDMARK}</div><h1>${t('Cât poți cheltui azi?')}</h1>
    <p>${t('Spune câți bani ai acum și când mai primești. Facturile, cadourile și economiile le adaugi după aceea.')}</p>
    <p class="soft">${t('Datele rămân doar pe acest dispozitiv.')}</p>
    <button class="primary" data-act="setup">${t('Începe')}</button>
    <button class="second" data-act="import">${t('Am o copie de rezervă')}</button>`;
}

const row = (act, id, title, note, amount, extra = '') =>
  `<button class="row" data-act="${act}" data-id="${esc(id)}" ${extra}>
    <span>${esc(title)}${note ? `<small>${esc(note)}</small>` : ''}</span><b>${amount}</b></button>`;
const list = (rows, empty) => (rows.length ? `<div class="list">${rows.join('')}</div>` : `<div class="empty">${empty}</div>`);
const bar = (part, whole) => `<div class="bar"><i style="width:${whole > 0 ? Math.min(100, (part / whole) * 100) : 0}%"></i></div>`;

// Împarte dreptunghiul în două jumătăți cât mai egale ca sumă, apoi repetă.
// Plățile mici primesc totuși destul loc cât să poată fi citite și apăsate.
// Primele cele mai mari, cu culorile lor, și restul. Același rezultat pentru pătrate și pentru inel.
function tints(items) {
  const isPicked = (x) => pickedColor(x.paint) != null;
  const sorted = [...items].sort((a, b) => b.amount - a.amount);
  const shown = sorted.slice(0, sorted.length > 5 ? 4 : 5);
  const floor = sum(shown) * 0.16;
  // Culorile alese de utilizator rămân cum sunt; cele automate se feresc de ele și una de alta.
  const used = new Set(shown.filter(isPicked).map((x) => x.color));
  const tiles = shown.map((x, i) => {
    let color = x.color;
    while (!isPicked(x) && used.has(color)) color = (color + 1) % 10;
    used.add(color);
    return { ...x, color, n: i, first: i === 0, weight: Math.max(x.amount, floor) };
  });
  return { tiles, others: sorted.slice(shown.length) };
}
function blocks(items) {
  const { tiles, others } = tints(items);
  const draw = (part, w, h) => {
    const total = sum(part, (x) => x.weight);
    if (part.length === 1) {
      const [x] = part;
      const tag = x.act ? 'button' : 'div';
      return `<${tag} class="block ${x.first ? 'first' : ''}" style="flex-grow:${total};background:var(--c${x.color});--n:${x.n}" ${x.act ? `data-act="${x.act}" data-id="${esc(x.id)}" ${x.extra ?? ''}` : ''}>
        <span>${esc(x.title)}${x.note ? `<small>${esc(x.note)}</small>` : ''}</span><b>${lei(x.amount)}</b></${tag}>`;
    }
    let cut = 1;
    const left = (n) => sum(part.slice(0, n), (x) => x.weight);
    while (cut < part.length - 1 && Math.abs(left(cut + 1) - total / 2) < Math.abs(left(cut) - total / 2)) cut++;
    const share = left(cut) / total;
    const wide = w > h;
    const a = draw(part.slice(0, cut), wide ? w * share : w, wide ? h : h * share);
    const b = draw(part.slice(cut), wide ? w * (1 - share) : w, wide ? h : h * (1 - share));
    return `<div class="split ${wide ? '' : 'col'}" style="flex-grow:${total}">${a}${b}</div>`;
  };
  const rest = others.map((x) => (x.act ? row(x.act, x.id, x.title, x.note, lei(x.amount), x.extra)
    : `<div class="row"><span>${esc(x.title)}</span><b>${lei(x.amount)}</b></div>`));
  return `<div class="blocks">${draw(tiles, 340, 250)}</div>${rest.length ? `<div class="list">${rest.join('')}</div>` : ''}`;
}

const categoryColor = (name) => {
  if (data.colors && Object.hasOwn(data.colors, name)) return data.colors[name];
  const i = CATEGORIES.indexOf(name);
  return i >= 0 ? i : data.sections.find((s) => !isPreset(s.id) && s.name === name)?.color ?? 9;
};
// Categoriile pentru formulare: cele standard, cele făcute de utilizator și cea veche a cheltuielii, dacă a fost ștearsă.
const categoryOptions = (current) => [...new Set([...CATEGORIES.slice(0, -1), ...data.sections.filter((s) => !isPreset(s.id)).map((s) => s.name), current].filter((c) => c !== 'Altele')), 'Altele']
  .filter(Boolean).map((c) => [c, catName(c)]);
const billColor = (id) => byId(data.bills, id)?.color ?? BILL_COLORS[data.bills.findIndex((b) => b.id === id) % BILL_COLORS.length];
const expenseColor = (e) => e.color ?? categoryColor(e.category);
const paidColor = (e) => (byId(data.bills, e.billId) ? billColor(e.billId) : expenseColor(e));

// Ce anume se colorează când alegi culoarea unui pătrat: „bill:id”, „goal:id”, „expense:id” sau „category:nume”.
function paintTarget(paint) {
  const [, kind, id] = paint.match(/^(\w+):(.*)$/s);
  if (kind !== 'category') return byId({ bill: data.bills, goal: data.goals, expense: data.expenses }[kind], id);
  return data.sections.find((s) => !isPreset(s.id) && s.name === id) ?? {
    get color() { return data.colors?.[id]; },
    set color(c) { data.colors = { ...data.colors, [id]: c }; if (c == null) delete data.colors[id]; },
  };
}
const pickedColor = (paint) => paintTarget(paint)?.color;
function paintColor(paint) {
  const [, kind, id] = paint.match(/^(\w+):(.*)$/s);
  if (kind === 'category') return categoryColor(id);
  return { bill: () => billColor(id), goal: () => goalColor(byId(data.goals, id)), expense: () => expenseColor(byId(data.expenses, id)) }[kind]();
}

// Facturile și plățile planificate achitate în ultimele 30 de zile.
const recentlyPaid = () => data.expenses.filter((e) => e.paid && e.planned != null && diffDays(e.date, today) <= 30);
const goalColor = (g) => g.color ?? sectionInfo(byId(data.sections, goalSection(g))).color;

// Pătratele de pe „Azi”: ce urmează de plătit și ce s-a plătit.
const dueSquares = (s) => [
  ...s.bills.map((b) => ({ act: 'bill-pay', paint: `bill:${b.billId}`, id: b.billId, color: billColor(b.billId), title: b.name, note: dueText(b.date), amount: b.amount, extra: `data-month="${esc(b.month)}"` })),
  ...s.planned.map((e) => ({ act: 'planned-pay', paint: `expense:${e.id}`, id: e.id, color: expenseColor(e), title: e.name || catName(e.category), note: dueText(e.date), amount: e.amount })),
  ...s.goals.filter((g) => g.share > 0).map((g) => ({ act: 'goal-deposit', paint: `goal:${g.goal.id}`, id: g.goal.id, color: goalColor(g.goal), title: g.goal.name, note: t('de pus deoparte'), amount: g.share })),
];
const paidSquares = () => recentlyPaid().map((e) => ({
  act: 'paid-open', paint: byId(data.bills, e.billId) ? `bill:${e.billId}` : `expense:${e.id}`, id: e.id, color: paidColor(e), title: e.name || catName(e.category), note: `✓ ${fmtDate(e.date)}`, amount: e.amount,
}));

function viewToday() {
  const s = summary(data, today);
  const over = s.leftToday < 0;
  const until = s.next.known ? `${t('până la venitul din ')}${fmtDate(s.next.date)}` : t('până la sfârșitul lunii');
  let note = `${leiRound(s.free)} ${t('pentru')} ${zile(s.days)}, ${until}`;
  if (over && s.free < 0) note = `${t('Îți lipsesc ')}${lei(-s.free)}${t(' pentru ce ai planificat, ')}${until}.`;
  else if (over) note = `${t('Ai cheltuit azi peste suma pe zi. ')}${s.fromTomorrow == null ? '' : `${t('De mâine rămân ')}${leiRound(s.fromTomorrow)}${t(' pe zi.')}`}`;

  const due = dueSquares(s);
  const paid = paidSquares();
  const big = over ? Math.ceil(-s.leftToday / 100) * 100 : Math.floor(s.leftToday / 100) * 100;
  const todays = data.expenses.filter((e) => e.paid && e.date === today).map(expenseRow).reverse();

  const month6 = monthStats(data, today.slice(0, 7), today);
  const pieces = {
    hero: () => `<div class="hero ${over ? 'over' : ''}">
      <div>${over ? `<svg class="warn" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 22 20.500H2Z"/><path d="M12 10v5M12 17.800v.2"/></svg>${t('Azi ai depășit cu')}` : t('Azi mai poți cheltui')}</div>
      <div class="big ${big >= 1000000 ? 'long' : ''}" data-value="${over ? -big : big}">${plain(big)}<small>lei</small></div>
      <p>${esc(note)}</p>
      ${s.period?.days > 1 && s.period.left > 0 ? `<div class="until"><span>${t('Până pe ')}${fmtDate(s.period.end)}</span><b>${leiRound(s.period.left)}</b></div>` : ''}
    </div>
    ${s.next.known ? '' : `<div class="empty gap">${t('Nu știu când mai primești bani.')} <button class="link" data-act="income-new">${t('Adaugă următorul venit')}</button></div>`}`,
    pay: () => `<div class="seg" style="--i:${payView === 'due' ? 0 : 1}">
        <button data-act="pay-view" data-id="due" aria-pressed="${payView === 'due'}">${t('De plătit')}<b>${lei(sum(due))}</b></button>
        <button data-act="pay-view" data-id="paid" aria-pressed="${payView === 'paid'}">${t('Plătite')}<b>${lei(sum(paid))}</b></button></div>
      ${payView === 'due'
    ? (due.length ? blocks(due) : `<div class="empty">${t('Nicio plată până la următorul venit. Facturile și cadourile se adaugă în Plan.')}</div>`)
    : (paid.length ? `${blocks(paid)}<p class="soft hint">${t('Din ultimele 30 de zile. Restul cumpărăturilor sunt în Cheltuieli.')}</p>` : `<div class="empty">${t('Nicio factură plătită în ultimele 30 de zile.')}</div>`)}`,
    period: periodCard,
    ring: () => categoryBlocks(today.slice(0, 7), month6.total, ring),
    goals: () => (s.goals.length ? `<div class="list">${s.goals.map(goalRow).join('')}</div>` : ''),
    today: () => list(todays, t('Nicio cheltuială trecută azi.')),
    cats: () => categoryBlocks(today.slice(0, 7), month6.total),
    chart: () => chart(month6),
    stats: () => statistics(month6),
  };
  const right = { period: periodLink(), today: `<span class="soft">${t('Ai în total ')}${lei(s.total)}</span>` };
  return `${topbar(fmtDate(today, { weekday: 'long', day: 'numeric', month: 'short' }))}${DEMO ? `<p class="soft">${t('Date de probă. Poți apăsa și schimba orice.')}</p>` : ''}
    ${screen(pieces, ['hero', 'pay', 'chart'], right)}`;
}

// Pune bucățile în ordinea aleasă. Cele din `bare` au titlu doar dacă utilizatorul le-a dat nume sau culoare.
function screen(pieces, bare, right = {}) {
  return data[listKey()].map((item) => {
    const html = pieces[item.id]();
    if (!html) return '';
    const info = pieceInfo(item);
    const titled = !bare.includes(item.id) || item.name || item.color != null;
    return `<section class="sec" data-section="${esc(item.id)}">${titled ? `<div class="head"><h2>${item.color == null ? '' : dot(item.color)}${esc(info.name)}</h2>${right[item.id] ?? ''}</div>` : ''}${html}</section>`;
  }).join('');
}
function categoryBlocks(inMonth, total, draw = blocks) {
  const items = data.expenses.filter((e) => e.paid && e.date.startsWith(inMonth));
  if (!items.length) return `<div class="empty">${t('Nicio cheltuială în luna asta.')}</div>`;
  return draw([...new Set(items.map((e) => e.category))].map((name) => {
    const amount = sum(items.filter((e) => e.category === name));
    return { act: 'category', paint: `category:${name}`, id: name, extra: `data-month="${inMonth}"`, color: categoryColor(name), title: catName(name), note: `${Math.round((amount / total) * 100)}%`, amount };
  }));
}
const dueText = (d) => (d < today ? `${t('restantă din ')}${fmtDate(d)}` : d === today ? t('azi') : fmtDate(d));

const expenseRow = (e) => row('expense-edit', e.id, e.name || catName(e.category),
  e.name ? catName(e.category) + (e.liters ? `, ${e.liters.toLocaleString(locale())} l` : '') : '', lei(e.amount));

const goalRow = ({ goal, saved, spent, past }) =>
  `<button class="row" data-act="goal-open" data-id="${esc(goal.id)}"><span class="grow">${esc(goal.name)}: ${plain(saved)} ${t('din')} ${lei(goal.target)}
    <small>${past ? t('data a trecut') : t('până pe')} ${past ? '' : fmtDate(goal.date, { day: 'numeric', month: 'short', year: 'numeric' })}${spent ? `${t(', cheltuiți ')}${lei(spent)}` : ''}</small>${bar(saved, goal.target)}</span></button>`;

// Inelul: cât la sută ia fiecare categorie, cu aceleași culori ca pătratele.
function ring(items) {
  const { tiles, others } = tints(items);
  const total = sum(items);
  const slices = [...tiles, ...(others.length ? [{ title: t('Restul'), amount: sum(others), fill: 'var(--soft)' }] : [])];
  const gap = slices.length > 1 ? 1 : 0;
  // Feliile foarte mici primesc puțin loc în plus, ca să se vadă.
  const sizes = slices.map((x) => Math.max(x.amount / total, 0.025));
  const all = sizes.reduce((x, y) => x + y, 0);
  let from = 0;
  const arcs = slices.map((x, i) => {
    const size = (sizes[i] / all) * 100;
    const arc = `<circle cx="50" cy="50" r="41" pathLength="100" style="stroke:${x.fill ?? `var(--c${x.color})`};--n:${i}" stroke-dasharray="${(size - gap).toFixed(2)} 100" stroke-dashoffset="${(-from - gap / 2).toFixed(2)}" ${x.act ? `data-act="${x.act}" data-id="${esc(x.id)}" ${x.extra}` : ''}/>`;
    from += size;
    return arc;
  });
  const legend = slices.map((x) => {
    const inside = `<i style="background:${x.fill ?? `var(--c${x.color})`}"></i><span>${esc(x.title)}</span><small>${Math.round((x.amount / total) * 100)}%</small><b>${lei(x.amount)}</b>`;
    return x.act ? `<button class="key" data-act="${x.act}" data-id="${esc(x.id)}" ${x.extra}>${inside}</button>` : `<div class="key">${inside}</div>`;
  });
  return `<div class="ring"><div class="donut"><svg viewBox="0 0 100 100" aria-hidden="true">${arcs.join('')}</svg>
      <div><b>${plain(Math.round(total / 100) * 100)}</b><span>lei</span></div></div>${legend.join('')}</div>`;
}

const periodName = ({ from, to }) => `${fmtDate(from)} – ${fmtDate(to)}`;
const periodLink = () => {
  const p = periodStats(data, today);
  const view = periodView(data);
  return view === 'custom' ? `<button class="link" data-act="period">${periodName(p)}</button>`
    : `<span class="soft">${view === 'day' ? fmtDate(today) : periodName(p)}</span>`;
};
function periodCard() {
  const p = periodStats(data, today);
  const view = periodView(data);
  const d = p.previous == null ? 0 : p.total - p.previous;
  const [none, same, more, less] = {
    day: [t('Comparația cu ziua de ieri apare de mâine.'), t('La fel ca ieri.'), t('în plus față de ieri.'), t('în minus față de ieri.')],
    week: [t('Comparația apare după o săptămână întreagă de folosire.'), t('La fel ca în aceleași zile din săptămâna trecută.'),
      t('în plus față de aceleași zile din săptămâna trecută.'), t('în minus față de aceleași zile din săptămâna trecută.')],
    custom: [t('Comparația cu luna dinainte apare după o perioadă întreagă de folosire.'), t('La fel ca în aceleași zile din luna dinainte.'),
      t('în plus față de aceleași zile din luna dinainte.'), t('în minus față de aceleași zile din luna dinainte.')],
  }[view];
  const compared = p.previous == null ? none : d === 0 ? same : `${lei(Math.round(Math.abs(d) / 100) * 100)} ${d > 0 ? more : less}`;
  const few = p.days.length <= 10;
  const names = [['day', t('Azi')], ['week', t('Săptămâna')], ['custom', t('Zilele mele')]];
  return `<div class="seg small" style="--of:3;--i:${names.findIndex(([id]) => id === view)}">${names.map(([id, label]) =>
    `<button data-act="period-view" data-id="${id}" aria-pressed="${id === view}">${label}</button>`).join('')}</div>${bars(p.days, {
    label: t('Cheltuieli în perioada aleasă'), wide: few, start: p.active ? p.days.findIndex((x) => x.date === today) : p.days.length - 1,
    name: (x) => (x.date === today ? t('Azi') : fmtDate(x.date, { weekday: 'long', day: 'numeric', month: 'long' })),
    tick: (x, i) => (view !== 'custom' ? fmtDate(x.date, { weekday: 'short' }).replace('.', '') : few || i % 7 === 0 ? +x.date.slice(8) : ''),
  }, `<p class="soft">${compared}</p>`, `<div class="total"><span>${view === 'day' ? t('Cheltuit azi') : p.active ? t('Cheltuit până azi') : t('Cheltuit în total')}</span><b>${lei(p.total)}</b></div>`)}`;
}
function periodForm() {
  const { from = 1, to = 31 } = data.period ?? {};
  const days = (name, chosen, last) => `<select id="f-${name}" name="${name}">${Array.from({ length: 31 }, (_, i) => i + 1).map((n) =>
    `<option value="${n}" ${n === chosen ? 'selected' : ''}>${n === 31 && last ? t('Finalul lunii') : n}</option>`).join('')}</select>`;
  openSheet(t('Zilele mele'), `<p class="soft">${t('Alege zilele din lună pe care vrei să le urmărești. Se repetă în fiecare lună.')}</p>
    <label for="f-from">${t('Din ziua (când iei salariul)')}</label>${days('from', from)}
    <label for="f-to">${t('Până în ziua')}</label>${days('to', to, true)}`, t('Salvează'), () => {
    const next = { from: +form.elements.from.value, to: +form.elements.to.value };
    if (next.to < next.from) throw new FormError(t('Ziua de sfârșit trebuie să fie după cea de început.'));
    data.period = next;
    data.periodView = 'custom';
    save(t('Salvat'));
  });
}

function chart(s) {
  const weekName = (p) => `${fmtDate(p.date)} – ${fmtDate(addDays(p.date, 6))}`;
  const view = {
    days: { points: s.days, label: t('Cheltuieli pe zile'), start: s.days.reduce((top, p, i) => (p.amount > s.days[top].amount ? i : top), 0),
      name: (p) => fmtDate(p.date, { weekday: 'long', day: 'numeric', month: 'long' }), tick: (p, i) => (i % 7 === 0 ? i + 1 : '') },
    weeks: { points: s.weeks, label: t('Cheltuieli pe săptămâni'), wide: true, start: 5, name: weekName, tick: (p) => fmtDate(p.date).replace('.', '') },
    months: { points: s.months, label: t('Cheltuieli pe luni'), wide: true, start: 5,
      name: (p) => fmtDate(p.date, { month: 'long', year: 'numeric' }), tick: (p) => fmtDate(p.date, { month: 'short' }).replace('.', '') },
  };
  const names = [['days', t('Pe zile')], ['weeks', t('Pe săptămâni')], ['months', t('Pe luni')]];
  return `<div class="seg small" style="--of:3;--i:${names.findIndex(([id]) => id === chartView)}">${names.map(([id, label]) =>
    `<button data-act="chart-view" data-id="${id}" aria-pressed="${id === chartView}">${label}</button>`).join('')}</div>
    ${bars(view[chartView].points, view[chartView])}`;
}

// Bare cu o singură culoare. Atingi sau tragi cu degetul (ori folosești săgețile) ca să vezi suma.
function bars(points, { label, name, tick, start, wide }, after = '', before = '') {
  const max = Math.max(...points.map((p) => p.amount), 1);
  return `<div class="chart" tabindex="0" role="slider" aria-label="${label}"
      aria-valuemin="1" aria-valuemax="${points.length}" aria-valuenow="${start + 1}" aria-valuetext="${name(points[start])}, ${lei(points[start].amount)}">${before}
      <div class="readout"><span>${name(points[start])}</span><b>${lei(points[start].amount)}</b></div>
      <div class="bars ${wide ? 'wide' : ''}">${points.map((p, i) =>
    `<div class="${i === start ? 'on' : ''}" data-name="${name(p)}" data-value="${lei(p.amount)}"><i style="height:${p.amount ? Math.max(2, (p.amount / max) * 100) : 0}%"></i></div>`).join('')}</div>
      <div class="ticks ${wide ? 'wide' : ''}" aria-hidden="true">${points.map((p, i) => `<span>${tick(p, i)}</span>`).join('')}</div>${after}
    </div>`;
}
function pickBar(chartEl, index) {
  const bars = [...chartEl.querySelectorAll('.bars > div')];
  const bar = bars[Math.max(0, Math.min(bars.length - 1, index))];
  for (const b of bars) b.classList.toggle('on', b === bar);
  chartEl.querySelector('.readout span').textContent = bar.dataset.name;
  chartEl.querySelector('.readout b').textContent = bar.dataset.value;
  chartEl.setAttribute('aria-valuenow', bars.indexOf(bar) + 1);
  chartEl.setAttribute('aria-valuetext', `${bar.dataset.name}, ${bar.dataset.value}`);
}
for (const type of ['pointerdown', 'pointermove']) {
  view.addEventListener(type, (ev) => {
    const el = ev.target.closest('.chart');
    if (!el) return;
    const box = el.querySelector('.bars').getBoundingClientRect();
    const count = el.querySelectorAll('.bars > div').length;
    pickBar(el, Math.floor(((ev.clientX - box.left) / box.width) * count));
  });
}
view.addEventListener('keydown', (ev) => {
  const step = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[ev.key];
  if (!step || !ev.target.matches('.chart')) return;
  ev.preventDefault();
  pickBar(ev.target, Math.max(0, +ev.target.getAttribute('aria-valuenow') - 1 + step));
});

function statistics(s) {
  const tile = (label, value, note) => `<div class="stat"><span>${label}</span><b>${value}</b><small>${note}</small></div>`;
  const d = s.previous == null ? 0 : s.total - s.previous;
  if (!s.biggest) return `<div class="empty">${t('Nicio cheltuială în luna asta.')}</div>`;
  return `<div class="stats">
    ${tile(t('Media pe zi'), leiRound(s.average), s.current ? t('luna asta, până azi') : t('în toată luna'))}
    ${s.previous == null ? tile(t('Față de luna dinainte'), t('fără date'), t('apare după o lună de folosire'))
    : tile(t('Față de luna dinainte'), d === 0 ? t('la fel') : `${lei(Math.round(Math.abs(d) / 100) * 100)} ${d > 0 ? t('în plus') : t('în minus')}`, s.current ? `${t('comparat cu primele ')}${zile(s.elapsed)}` : t('comparat cu toată luna'))}
    ${tile(t('Cea mai mare'), lei(s.biggest.amount), `${esc(s.biggest.name || catName(s.biggest.category))}, ${fmtDate(s.biggest.date)}`)}
  </div>`;
}

function viewSpent() {
  const items = data.expenses.filter((e) => e.paid && e.date.startsWith(month)).sort((a, b) => (a.date < b.date ? 1 : -1));
  const stats = monthStats(data, month, today);
  const compared = items.filter((e) => e.planned != null);
  const days = [...new Set(items.map((e) => e.date))];
  const pieces = {
    ring: () => categoryBlocks(month, stats.total, ring),
    period: periodCard,
    cats: () => categoryBlocks(month, stats.total),
    chart: () => chart(stats),
    stats: () => statistics(stats),
    compare: () => (compared.length ? `<div class="list">${compared.map((e) => {
      const d = e.amount - e.planned;
      return `<div class="row"><span>${esc(e.name || catName(e.category))}<small>${t('planificat')} ${lei(e.planned)}, ${t('plătit')} ${lei(e.amount)}</small></span>
        <b class="${d > 0 ? 'red' : ''}">${d === 0 ? t('exact') : `${d > 0 ? '+' : '−'}${lei(Math.abs(d))}`}</b></div>`;
    }).join('')}</div>` : ''),
    list: () => days.map((d) => `<h3>${fmtDate(d, { weekday: 'long', day: 'numeric', month: 'long' })}</h3>
      <div class="list">${items.filter((e) => e.date === d).map(expenseRow).join('')}</div>`).join(''),
  };
  return `${topbar(t('Cheltuieli'))}
    <div class="months"><button data-act="month" data-id="-1" aria-label="${t('Luna anterioară')}">‹</button>
      <b>${fmtDate(month + '-01', { month: 'long', year: 'numeric' })}</b>
      <button data-act="month" data-id="1" aria-label="${t('Luna următoare')}" ${month >= today.slice(0, 7) ? 'disabled' : ''}>›</button></div>
    ${screen(pieces, ['chart', 'ring'], { period: periodLink(), cats: `<b class="num">${lei(stats.total)}</b>` })}`;
}

const topbar = (title) => `<div class="top"><h1>${title}</h1>${editing
  ? `<button class="done" data-act="edit-done">${t('Gata')}</button>`
  : `<div class="tools"><button class="plus" data-act="expense-new" aria-label="${t('Adaugă cheltuială')}"><i></i><i></i></button><button class="burger" popovertarget="menu" aria-label="${t('Meniu')}"><i></i><i></i><i></i></button></div>`}</div>`;

function sectionRows(section, s) {
  if (section.id === 'incomes') {
    return [...data.incomes].sort((a, b) => (a.date < b.date ? 1 : -1)).map((i) => row('income-edit', i.id, i.name || t('Venit'),
      `${fmtDate(i.date, { day: 'numeric', month: 'short', year: 'numeric' })}${i.repeat ? t(', lunar') : ''}`, lei(i.amount)));
  }
  if (section.id === 'bills') return data.bills.map((b) => row('bill-edit', b.id, b.name, `${t('în fiecare lună, pe ')}${+b.start.slice(8)}`, lei(b.amount)));
  return [
    ...s.goals.filter((g) => goalSection(g.goal) === section.id).map(goalRow),
    ...data.expenses.filter((e) => !e.paid && expenseSection(e) === section.id).sort((a, b) => (a.date < b.date ? -1 : 1))
      .map((e) => row('expense-edit', e.id, e.name || catName(e.category), fmtDate(e.date), lei(e.amount))),
  ];
}
const sectionHint = (id) => ({
  incomes: t('Salariu, bursă, bani cash. Pot fi și neregulate.'),
  bills: t('Telefon, gaze, chirie. Le pui o dată și se repetă.'),
  cadouri: t('Pui persoanele și bugetul, iar aplicația împarte suma pe luni.'),
  once: t('O plată viitoare care nu se repetă.'),
}[id] ?? t('Pui suma și data, iar aplicația o împarte pe lunile rămase.'));

// Același mod „Modifică” pentru Azi, Cheltuieli și Plan.
function viewEdit() {
  const s = summary(data, today);
  const title = { azi: t('Azi'), cheltuieli: t('Cheltuieli'), plan: t('Plan') }[tab];
  const canAdd = tab === 'plan' || missingPieces().length;
  return `${topbar(title)}<p class="soft">${t('Trage ca să muți, apasă ca să schimbi numele sau culoarea, minus ca să scoți.')}</p>
    <div id="order">${data[listKey()].map((item, i) => {
    const info = pieceInfo(item);
    const n = tab === 'plan' ? `<small>${sectionRows(item, s).length || t('gol')}</small>` : '';
    return `<div class="card" data-section="${esc(item.id)}"><div class="wiggle" style="--n:${i}">
        ${info.fixed ? '' : `<button class="minus" data-act="section-del" data-id="${esc(item.id)}" aria-label="${t('Șterge')} ${esc(info.name)}"></button>`}
        <span class="grow">${info.color == null ? '' : dot(info.color)}${esc(info.name)}</span>${n}
        <button class="grip" aria-label="${t('Mută')} ${esc(info.name)}"><i></i><i></i><i></i></button></div></div>`;
  }).join('')}</div>
    ${canAdd ? `<button class="second" data-act="section-new">+ ${t(tab === 'plan' ? 'Adaugă categorie' : 'Adaugă pe ecran')}</button>` : ''}
    ${editSquares(s)}`;
}

// În „Modifică”, aceleași pătrate ca pe ecran, dar apăsarea le schimbă culoarea.
function editSquares(s) {
  if (tab === 'plan') return '';
  const paint = (items) => (items.length ? blocks(items.map((x) => ({ ...x, act: 'paint', id: x.paint, extra: '' }))) : '');
  const inMonth = tab === 'azi' ? today.slice(0, 7) : month;
  const parts = [];
  if (tab === 'azi' && byId(data.home, 'pay')) parts.push([t('De plătit'), paint(dueSquares(s))], [t('Plătite'), paint(paidSquares())]);
  const { total } = monthStats(data, inMonth, today);
  if ((byId(data[listKey()], 'cats') ?? byId(data[listKey()], 'ring')) && total) parts.push([t('Pe ce s-au dus'), categoryBlocks(inMonth, total, paint)]);
  const shown = parts.filter(([, html]) => html);
  return shown.length ? `<section class="paints"><h2>${t('Culorile pătratelor')}</h2><p class="soft">${t('Apasă pe un pătrat ca să-i alegi culoarea.')}</p>
    ${shown.map(([title, html]) => `<h3>${esc(title)}</h3>${html}`).join('')}</section>` : '';
}
function paintSheet(paint, el) {
  const title = el.querySelector('span').firstChild.textContent;
  openSheet(dot(paintColor(paint)) + esc(title), `<div class="label">${t('Culoare')}</div>${swatches(paintColor(paint))}`, null, () => {},
    pickedColor(paint) == null || (paint.startsWith('category:') && !data.colors?.[paint.slice(9)] && data.colors?.[paint.slice(9)] !== 0) ? ''
      : `<button type="button" class="second" data-act="paint-reset" data-id="${esc(paint)}">${t('Revino la varianta inițială')}</button>`);
  form.dataset.paint = paint;
}

function viewPlan() {
  const s = summary(data, today);
  return topbar(t('Plan')) + data.sections.map((section) => {
    const info = sectionInfo(section);
    return `<section class="sec" data-section="${esc(section.id)}"><div class="head"><h2>${dot(info.color)}${esc(info.name)}</h2>
      <button class="link" data-act="${info.add}" data-id="${esc(section.id)}">${t('Adaugă')}</button></div>${list(sectionRows(section, s), sectionHint(section.id))}</section>`;
  }).join('');
}

// Nuanțe gata alese (grade pe cercul culorilor). Fără roșu și portocaliu, ca avertizarea să iasă în evidență.
const ACCENTS = [['263', 'Albastru'], ['230', 'Azur'], ['190', 'Turcoaz'], ['150', 'Verde'], ['300', 'Violet'], ['gray', 'Gri']];
const accent = () => localStorage.getItem('bani-culoare') ?? '263';
const accentPicker = () => `<div class="swatches accents">${ACCENTS.map(([v, name]) =>
  `<label><input type="radio" name="accent" value="${v}" aria-label="${t(name)}" ${accent() === v ? 'checked' : ''}><span style="--h:${parseFloat(v) || 0};--c:${v === 'gray' ? 0 : 1}"></span></label>`).join('')}</div>
  <label for="f-hue">${t('Sau alege nuanța ta')}</label><input class="hue" id="f-hue" name="hue" type="range" min="135" max="315" value="${parseFloat(accent()) || 263}">
  <p class="soft">${t('Roșul nu e în listă: apare doar când depășești limita.')}</p>`;
function setAccent(value) {
  localStorage.setItem('bani-culoare', value);
  window.applyTheme();
}
view.addEventListener('input', (ev) => {
  if (ev.target.name === 'accent') {
    setAccent(ev.target.value);
    if (ev.target.value !== 'gray') $('#f-hue').value = ev.target.value;
  } else if (ev.target.name === 'hue') {
    setAccent(ev.target.value);
    for (const r of view.querySelectorAll('[name=accent]')) r.checked = r.value === ev.target.value;
  }
});

// Setările sunt împărțite pe pagini: lista de aici, apoi fiecare cu săgeată înapoi.
const VERSION = '1.0';
const PAGES = {
  look: { title: () => t('Aspect'), note: () => t('temă, culoare, Liquid glass'), color: 1, icon: '<circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 1 0 16Z" fill="currentColor"/>', view: lookPage },
  language: { title: () => t('Limbă'), note: () => (lang === 'ro' ? 'Română' : 'English'), color: 7, icon: '<circle cx="12" cy="12" r="8"/><path d="M4 12h16M12 4c5 5 5 11 0 16M12 4c-5 5-5 11 0 16"/>', view: languagePage },
  account: { title: () => t('Cont'), note: () => t('bani, copie de rezervă, ștergere'), color: 5, icon: '<circle cx="12" cy="8.500" r="3.500"/><path d="M5 19.500c.8-4 3.500-5.500 7-5.500s6.200 1.500 7 5.500"/>', view: accountPage },
  help: { title: () => t('Ajutor'), note: () => t('cum funcționează aplicația'), color: 3, icon: '<path d="M8.500 9a3.500 3.500 0 1 1 5 3.200c-1 .6-1.500 1.200-1.500 2.300M12 18.500v.1"/>', view: helpPage },
  about: { title: () => t('Despre'), note: () => `Enough ${VERSION}`, color: 9, icon: '<circle cx="12" cy="12" r="8"/><path d="M12 11v5M12 8v.1"/>', view: aboutPage },
};
function viewSettings() {
  const open = PAGES[page];
  if (open) {
    return `<div class="top sub"><button class="burger back" data-act="page" data-id="" aria-label="${t('Înapoi')}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14.500 5.500 8 12l6.500 6.500"/></svg></button><h1>${open.title()}</h1></div>
      ${open.view()}`;
  }
  const line = (id) => `<button class="row" data-act="page" data-id="${id}"><i class="tile" style="background:var(--c${PAGES[id].color})"><svg viewBox="0 0 24 24" aria-hidden="true">${PAGES[id].icon}</svg></i>
    <span>${PAGES[id].title()}<small>${PAGES[id].note()}</small></span><svg class="go" viewBox="0 0 24 24" aria-hidden="true"><path d="M9.500 6l6 6-6 6"/></svg></button>`;
  return `${topbar(t('Setări'))}
    <div class="list">${['look', 'language'].map(line).join('')}</div>
    <div class="list gap">${line('account')}</div>
    <div class="list gap">${['help', 'about'].map(line).join('')}</div>`;
}
function lookPage() {
  return `<section><div class="head"><h2>${t('Temă')}</h2></div>
      ${chips('theme', [['', t('Ca telefonul')], ['light', t('Deschis')], ['dark', t('Întunecat')]], localStorage.getItem('bani-tema') ?? '')}</section>
    <section><div class="head"><h2>${t('Culoarea aplicației')}</h2></div>${accentPicker()}</section>
    <section><div class="head"><h2>${t('Efecte')}</h2></div>
      <label class="switch"><span>Liquid glass<small>${t('reflexii pe bara de jos, butoane și ferestre')}</small></span><input type="checkbox" role="switch" name="glass" ${liquid() ? 'checked' : ''}></label></section>`;
}
function languagePage() {
  return `<section>${chips('lang', [['en', 'English'], ['ro', 'Română']], lang)}</section>`;
}
function accountPage() {
  return `<p class="soft">${t('Nu ai nevoie de cont sau parolă. Datele rămân doar pe acest dispozitiv.')}</p>
    <section><div class="head"><h2>${t('Banii tăi')}</h2></div>
      <div class="list">${row('fix-balance', '', t('Corectează banii pe care îi ai'), t('dacă ai uitat să treci ceva'), lei(balance(data, today)))}</div></section>
    ${DEMO ? '' : `<section><div class="head"><h2>${t('Copie de rezervă')}</h2></div>
      <p class="soft">${t('Datele stau doar pe acest dispozitiv. Dacă ștergi aplicația, se pierd. ')}${data.backup ? `${t('Ultima copie: ')}${fmtDate(data.backup)}.` : t('Nu ai făcut încă nicio copie.')}</p>
      <button class="primary" data-act="export">${t('Salvează o copie')}</button>
      <button class="second" data-act="import">${t('Încarcă o copie')}</button></section>`}
    <section><button class="second red" data-act="wipe">${t('Șterge toate datele')}</button></section>`;
}
function helpPage() {
  const answers = [
    [t('Cum se calculează suma de azi?'), t('Din banii pe care îi ai se scad facturile, cumpărăturile planificate și economiile. Restul se împarte la zilele rămase până la următorul venit. Din partea de azi se scade ce ai cheltuit deja.')],
    [t('Cum adaug o cheltuială?'), t('Apasă butonul + de sus, scrie suma și alege categoria.')],
    [t('Cum marchez o factură plătită?'), t('Apasă pe pătrățelul ei din „De plătit”, apoi pe „Am plătit”.')],
    [t('De ce s-a făcut roșu?'), t('Ai cheltuit azi mai mult decât suma pe zi. Zilele următoare se recalculează singure, iar dedesubt vezi cât îți rămâne de mâine.')],
    [t('Cum schimb ordinea, culorile sau secțiunile?'), t('Apasă meniul cu trei linii, apoi „Modifică”. Tragi cardurile, le ștergi sau le alegi culoarea.')],
    [t('Suma nu se potrivește cu banii mei. Ce fac?'), t('Intră în Setări, Cont și corectează banii pe care îi ai.')],
    [t('Ce fac când îmi schimb telefonul?'), t('Salvează o copie din Setări, Cont, apoi încarc-o pe telefonul nou.')],
  ];
  return `<div class="list faq">${answers.map(([q, a]) => `<details name="faq"><summary>${q}<svg class="go" viewBox="0 0 24 24" aria-hidden="true"><path d="M9.500 6l6 6-6 6"/></svg></summary><p>${a}</p></details>`).join('')}</div>`;
}
function aboutPage() {
  return `<div class="about"><div class="welcome">${WORDMARK}</div>
      <p>${t('Îți arată cât poți cheltui azi, fără să rămâi fără bani până la următorul venit.')}</p></div>
    <div class="list"><div class="row"><span>${t('Versiune')}</span><b>${VERSION}</b></div>
      <div class="row"><span>${t('Datele tale')}<small>${t('rămân doar pe acest dispozitiv')}</small></span></div></div>`;
}

// ---------- formulare ----------
function openSheet(title, body, submitLabel, submit, extra = '') {
  form.innerHTML = `<div class="head"><h2>${title}</h2><button type="button" class="link" data-act="close">${submitLabel ? t('Renunță') : t('Închide')}</button></div>
    ${body}<div class="error" role="alert"></div>
    ${submitLabel ? `<button class="primary">${submitLabel}</button>` : ''}${extra}`;
  onSubmit = submit;
  delete form.dataset.paint;
  if (!sheet.open) sheet.showModal();
  sheet.scrollTop = 0;
}
const field = (name, label, value, attrs = '') =>
  `<label for="f-${name}">${label}</label><input id="f-${name}" name="${name}" value="${esc(value)}" ${attrs}>`;
const money = (name, label, value, attrs = '') => field(name, label, input(value), `inputmode="decimal" placeholder="0" ${attrs}`);
const check = (name, label, on) => `<label class="check"><input type="checkbox" name="${name}" ${on ? 'checked' : ''}>${label}</label>`;
const chips = (name, options, chosen) => `<div class="chips">${options.map(([v, text]) =>
  `<label><input type="radio" name="${name}" value="${esc(v)}" ${v === chosen ? 'checked' : ''}><span>${esc(text)}</span></label>`).join('')}</div>`;
const swatches = (chosen) => `<div class="swatches">${Array.from({ length: 10 }, (_, i) =>
    `<label><input type="radio" name="color" value="${i}" aria-label="${t('Culoarea')} ${i + 1}" ${i === chosen ? 'checked' : ''}><span style="background:var(--c${i})"></span></label>`).join('')}</div>`;
const del = (act, id, text = t('Șterge')) => `<button type="button" class="second red" data-act="${act}" data-id="${esc(id)}">${text}</button>`;
const text = (name) => form.elements[name].value.trim();

class FormError extends Error {}
function readMoney(name, what = t('suma'), allowZero = false) {
  const v = parseLei(text(name));
  if (v == null || (!allowZero && v === 0)) { form.elements[name].focus(); throw new FormError(`${t('Scrie')} ${what}${t(', de exemplu 25 sau 25,50.')}`); }
  return v;
}
function readText(name, message) {
  if (!text(name)) { form.elements[name].focus(); throw new FormError(message); }
  return text(name);
}
const readDate = (name) => readText(name, t('Alege data.'));

form.addEventListener('submit', (ev) => {
  ev.preventDefault();
  try {
    onSubmit();
    sheet.close();
  } catch (err) {
    if (!(err instanceof FormError)) throw err;
    form.querySelector('.error').textContent = err.message;
  }
});

function setupForm() {
  openSheet(t('Începem'), `
    ${money('amount', t('Câți bani ai acum, cu tot cu cash?'), null, 'class="amount"')}
    ${field('date', t('Când mai primești bani?'), '', `type="date" min="${addDay(today)}"`)}
    ${money('income', t('Cam cât?'), null)}
    ${check('repeat', t('Vine în fiecare lună'), true)}`, t('Gata'), () => {
    const amount = readMoney('amount', t('câți bani ai'), true);
    const date = readDate('date');
    if (date <= today) throw new FormError(t('Data următorului venit trebuie să fie după azi.'));
    const income = readMoney('income', t('cât primești'));
    data.start = { amount, date: today };
    data.incomes.push({ id: newId(), name: '', amount: income, date, repeat: form.elements.repeat.checked });
    navigator.storage?.persist?.();
    save();
  });
}
function addDay(iso) {
  const d = new Date(iso + 'T12:00');
  d.setDate(d.getDate() + 1);
  return isoToday(d);
}

function expenseForm(e, later = false) {
  const goals = data.goals;
  openSheet(e ? t('Modifică cheltuiala') : t('Cheltuială nouă'), `
    ${money('amount', t('Suma'), e?.amount, 'class="amount"')}
    ${field('name', t('Ce ai cumpărat? (opțional)'), e?.name, `placeholder="${t('de exemplu cafea')}"`)}
    <div id="found" class="chips" style="margin-top:8px"></div>
    <div class="label">${t('Categorie')}</div>${chips('category', categoryOptions(e?.category), e?.category ?? 'Mâncare')}
    <div id="fuel" class="two">
      <div>${field('liters', t('Litri'), e?.liters ? String(e.liters).replace('.', ',') : '', 'inputmode="decimal" placeholder="0"')}</div>
      <div>${field('perLiter', t('Preț pe litru'), '', 'inputmode="decimal" placeholder="0"')}</div></div>
    ${field('date', t('Data'), e?.date ?? today, 'type="date"')}
    ${goals.length ? `<label for="f-goal">${t('Din banii strânși pentru')}</label><select id="f-goal" name="goal"><option value="">${t('Nimic, e o cheltuială obișnuită')}</option>
      ${goals.flatMap((g) => [[g.id, g.name], ...g.people.map((p) => [`${g.id}/${p.id}`, `${g.name}: ${p.name}`])])
        .map(([v, label]) => `<option value="${esc(v)}" ${v === [e?.goalId, e?.personId].filter(Boolean).join('/') ? 'selected' : ''}>${esc(label)}</option>`).join('')}</select>` : ''}
    ${check('paid', t('E plătită deja'), e ? e.paid : !later)}
    ${e ? '' : check('repeat', t('Se repetă în fiecare lună'), false)}`, t('Salvează'), () => {
    const amount = readMoney('amount');
    const date = readDate('date');
    const paid = form.elements.paid.checked;
    if (paid && date > today) throw new FormError(t('Data e în viitor. Debifează „E plătită deja” ca să o planifici.'));
    const category = form.elements.category.value;
    const liters = category === 'Benzină' ? parseFloat(text('liters').replace(',', '.')) || undefined : undefined;
    const [goalId, personId] = (form.elements.goal?.value ?? '').split('/').map((x) => x || undefined);
    const next = { ...e, id: e?.id ?? newId(), name: text('name'), amount, category, date, paid, liters, goalId, personId };
    if (form.elements.repeat?.checked) {
      if (goalId) throw new FormError(t('O plată lunară nu se poate lua din banii strânși. Alege una din ele.'));
      const bill = { id: newId(), name: next.name || catName(category), amount, category, start: date, overrides: {} };
      data.bills.push(bill);
      if (!paid) return save(t('Plata lunară e salvată'));
      Object.assign(next, { billId: bill.id, month: date.slice(0, 7), planned: amount });
    }
    // O plată planificată care tocmai a fost plătită păstrează estimarea, pentru comparație.
    if (e && !e.paid && paid && next.planned == null) Object.assign(next, { planned: e.amount, due: e.date });
    if (e) data.expenses[data.expenses.indexOf(e)] = next;
    else data.expenses.push(next);
    save(t('Salvat'));
  }, e ? del('expense-del', e.id) : '');
  expenseHints();
  if (!e) form.elements.amount.focus();
}

// Caută articolul în cumpărăturile tale: cel mai recent preț pentru fiecare nume.
function expenseHints(changed) {
  const f = form.elements;
  if (!f.liters) return;
  const fuel = f.category.value === 'Benzină';
  $('#fuel').hidden = !fuel;
  const known = [...data.expenses].sort((a, b) => (a.date < b.date ? 1 : -1));
  if (fuel) {
    const last = known.find((x) => x.liters);
    if (!f.perLiter.value && last && changed === 'category') f.perLiter.value = input(Math.round(last.amount / last.liters));
    const liters = parseFloat(f.liters.value.replace(',', '.'));
    const price = parseLei(f.perLiter.value);
    if ((changed === 'liters' || changed === 'perLiter') && liters && price) f.amount.value = input(Math.round(liters * price));
  }
  if (changed !== 'name') return;
  const q = same(f.name.value);
  const seen = new Set();
  const hits = q.length < 2 ? [] : known.filter((x) => {
    const n = same(x.name);
    if (!n.includes(q) || seen.has(n)) return false;
    return seen.add(n);
  }).slice(0, 4);
  $('#found').innerHTML = hits.length
    ? hits.map((x) => `<button type="button" data-act="use" data-id="${esc(x.id)}">${esc(x.name)}, ${lei(x.amount)}</button>`).join('')
    : q.length >= 2 ? `<p class="soft">${t('Nu l-ai mai cumpărat. Pune tu prețul, iar data viitoare îl știu.')}</p>` : '';
}
form.addEventListener('input', (ev) => expenseHints(ev.target.name));

function incomeForm(i) {
  openSheet(i ? t('Modifică venitul') : t('Venit nou'), `
    ${money('amount', t('Suma'), i?.amount, 'class="amount"')}
    ${field('name', t('De unde? (opțional)'), i?.name, `placeholder="${t('salariu, bursă, cash')}"`)}
    ${field('date', t('Data'), i?.date ?? today, 'type="date"')}
    ${check('repeat', t('Vine în fiecare lună'), i?.repeat)}`, t('Salvează'), () => {
    const amount = readMoney('amount');
    const date = readDate('date');
    const next = { id: i?.id ?? newId(), name: text('name'), amount, date, repeat: form.elements.repeat.checked };
    if (i?.day && i.date === date) next.day = i.day;
    if (i) data.incomes[data.incomes.indexOf(i)] = next;
    else data.incomes.push(next);
    save(date < data.start.date ? t('Salvat. E dinainte de start, deci nu schimbă banii de acum.') : t('Salvat'));
  }, i ? del('income-del', i.id) : '');
}

function billForm(b) {
  openSheet(b ? t('Modifică plata lunară') : t('Plată lunară nouă'), `
    ${field('name', t('Nume'), b?.name, `placeholder="${t('de exemplu telefon')}"`)}
    ${money('amount', t('Suma (estimată, dacă variază)'), b?.amount)}
    ${b ? '' : field('start', t('Prima plată'), today, 'type="date"')}
    <div class="label">${t('Categorie')}</div>${chips('category', categoryOptions(b?.category), b?.category ?? 'Facturi')}
    <div class="label">${t('Culoare')}</div>${swatches(b ? billColor(b.id) : BILL_COLORS[data.bills.length % BILL_COLORS.length])}`, t('Salvează'), () => {
    const next = {
      id: b?.id ?? newId(), name: readText('name', t('Scrie numele plății.')), amount: readMoney('amount'),
      category: form.elements.category.value, start: b?.start ?? readDate('start'), overrides: b?.overrides ?? {}, color: +form.elements.color.value,
    };
    if (b) data.bills[data.bills.indexOf(b)] = next;
    else data.bills.push(next);
    save(t('Salvat'));
  }, b ? del('bill-del', b.id) : '');
}

const fact = (label, value) => `<div class="row"><span>${label}</span><b>${value}</b></div>`;
const facts = (rows) => `<div class="list facts">${rows.join('')}</div>`;
const dot = (color) => `<i class="dot" style="background:var(--c${color})"></i>`;
const longDate = (iso) => fmtDate(iso, { day: 'numeric', month: 'long', year: 'numeric' });

function categorySheet(name, { dataset: { month: inMonthId } }) {
  const inMonth = (m) => data.expenses.filter((e) => e.paid && e.category === name && e.date.startsWith(m));
  const items = inMonth(inMonthId).sort((a, b) => (a.date < b.date ? 1 : -1));
  const total = sum(items);
  const all = sum(data.expenses.filter((e) => e.paid && e.date.startsWith(inMonthId)));
  const previous = sum(inMonth(addMonths(inMonthId + '-01', -1).slice(0, 7)));
  openSheet(dot(categoryColor(name)) + esc(catName(name)), `${facts([
    fact(t('Total luna asta'), lei(total)),
    fact(t('Din toate cheltuielile'), `${Math.round((total / all) * 100)}%`),
    fact(t('Luna dinainte'), lei(previous)),
  ])}
    <div class="head"><h2>${t('Cumpărături')}</h2></div>
    <div class="list">${items.map((e) => row('expense-edit', e.id, e.name || catName(e.category), fmtDate(e.date), lei(e.amount))).join('')}</div>
    <div class="head"><h2>${t('Culoare')}</h2></div>${swatches(categoryColor(name))}`, null, () => {});
  form.dataset.paint = `category:${name}`;
}

function payBillForm(bill, m) {
  const amount = bill.overrides?.[m] ?? bill.amount;
  const paid = data.expenses.filter((e) => e.billId === bill.id).sort((a, b) => (a.date < b.date ? 1 : -1));
  openSheet(dot(billColor(bill.id)) + esc(bill.name), `${facts([
    fact(t('Scadentă'), longDate(addMonths(m + '-01', 0, +bill.start.slice(8)))),
    fact(t('Estimată'), lei(bill.amount)),
    ...paid.slice(0, 3).map((e) => fact(`${t('Plătită pe ')}${fmtDate(e.date)}`, lei(e.amount))),
  ])}
    <p class="soft" style="margin-top:12px">${t('Schimbă suma dacă factura e alta.')}</p>
    ${money('amount', t('Suma'), amount, 'class="amount"')}`, t('Am plătit'), () => {
    data.expenses.push({
      id: newId(), name: bill.name, amount: readMoney('amount'), category: bill.category, date: today, paid: true,
      billId: bill.id, month: m, planned: bill.amount,
    });
    save(t('Plătită'));
  }, `<button type="button" class="second" data-act="bill-amount" data-id="${esc(bill.id)}" data-month="${esc(m)}">${t('Doar schimbă suma, plătesc mai târziu')}</button>
      <button type="button" class="second" data-act="bill-skip" data-id="${esc(bill.id)}" data-month="${esc(m)}">${t('Nu plătesc luna asta')}</button>`);
}

function paidSheet(e) {
  const d = e.amount - e.planned;
  const canUndo = !e.billId || byId(data.bills, e.billId);
  openSheet(dot(paidColor(e)) + esc(e.name || catName(e.category)), facts([
    fact(t('Plătită pe'), longDate(e.date)),
    fact(t('Planificat'), lei(e.planned)),
    fact(t('Plătit'), lei(e.amount)),
    fact(t('Diferență'), d === 0 ? t('exact') : `${d > 0 ? '+' : '−'}${lei(Math.abs(d))}`),
  ]), null, () => {}, `<button type="button" class="second" data-act="expense-edit" data-id="${esc(e.id)}">${t('Modifică')}</button>
    ${canUndo ? `<button type="button" class="second" data-act="unpay" data-id="${esc(e.id)}">${t('Nu am plătit-o încă')}</button>` : ''}`);
}

// Pune plata înapoi la „De plătit”.
function unpay(id) {
  const e = byId(data.expenses, id);
  if (e.billId) data.expenses = data.expenses.filter((x) => x !== e); // factura reapare din plata lunară
  else {
    Object.assign(e, { paid: false, amount: e.planned, date: e.due ?? today });
    delete e.planned;
    delete e.due;
  }
  payView = 'due';
  sheet.close();
  save(t('Mutată la „De plătit”'));
}

function payPlannedForm(e) {
  openSheet(dot(expenseColor(e)) + esc(e.name || catName(e.category)), `${facts([fact(t('Data'), longDate(e.date)), fact(t('Categorie'), esc(catName(e.category))), fact(t('Planificat'), lei(e.amount))])}${money('amount', t('Cât ai plătit?'), e.amount, 'class="amount"')}`, t('Am plătit'), () => {
    Object.assign(e, { due: e.date, planned: e.amount, amount: readMoney('amount'), paid: true, date: today });
    save(t('Plătită'));
  }, `<button type="button" class="second" data-act="expense-edit" data-id="${esc(e.id)}">${t('Modifică')}</button>`);
}

const personRow = (p = {}) => `<div class="person" data-person="${esc(p.id ?? newId())}">
  <input aria-label="${t('Persoana')}" placeholder="${t('Nume')}" value="${esc(p.name)}"><input aria-label="${t('Buget')}" inputmode="decimal" placeholder="lei" value="${input(p.budget)}">
  <button type="button" data-act="person-del" aria-label="${t('Scoate persoana')}">✕</button></div>`;

function goalForm(g, sectionId = goalSection(g)) {
  const options = data.sections.filter((s) => sectionInfo(s).add === 'goal-new').map((s) => [s.id, sectionInfo(s).name]);
  openSheet(g ? t('Modifică') : t('Pentru ce strângi?'), `
    ${g && options.length > 1 ? chips('section', options, sectionId) : `<input type="hidden" name="section" value="${esc(sectionId)}">`}
    ${field('name', t('Nume'), g?.name, `placeholder="${t('de exemplu cadouri de Crăciun')}"`)}
    <div id="people"><div class="label">${t('Pentru cine și cât')}</div><div id="rows">${(g?.people.length ? g.people : [{}]).map(personRow).join('')}</div>
      <button type="button" class="link" data-act="person-add">${t('+ Încă o persoană')}</button></div>
    <div id="target">${money('target', t('Suma de strâns'), g?.target)}</div>
    ${field('date', t('Până când?'), g?.date, `type="date" min="${today}"`)}`, t('Salvează'), () => {
    const section = form.elements.section.value;
    const k = isPreset(section) ? section : 'ocazie';
    const name = readText('name', t('Scrie un nume.'));
    let people = [];
    if (k === 'cadouri') {
      people = [...form.querySelectorAll('.person')].map((r) => {
        const [n, b] = r.querySelectorAll('input');
        return { id: r.dataset.person, name: n.value.trim(), budget: parseLei(b.value), touched: n.value.trim() || b.value.trim() };
      }).filter((p) => p.touched).map(({ touched, ...p }) => p);
      if (!people.length || people.some((p) => !p.name || !p.budget)) throw new FormError(t('Pune numele și bugetul pentru fiecare persoană.'));
    }
    const target = k === 'cadouri' ? sum(people, (p) => p.budget) : readMoney('target');
    const next = { id: g?.id ?? newId(), kind: k, section, name, target, date: readDate('date'), people, deposits: g?.deposits ?? [], color: g?.color };
    if (g) data.goals[data.goals.indexOf(g)] = next;
    else data.goals.push(next);
    save(t('Salvat'));
  }, g ? del('goal-del', g.id, t('Șterge și eliberează banii strânși')) : '');
  goalKind();
}
function goalKind() {
  const gifts = form.elements.section.value === 'cadouri';
  $('#people').hidden = !gifts;
  $('#target').hidden = gifts;
}
form.addEventListener('change', (ev) => {
  if (ev.target.name === 'section') goalKind();
  // În fereastra unei categorii sau a unui pătrat, culoarea se schimbă pe loc.
  const { paint } = form.dataset;
  if (ev.target.name === 'color' && paint) {
    paintTarget(paint).color = +ev.target.value;
    form.querySelector('.head .dot').style.background = `var(--c${ev.target.value})`;
    save();
  }
});

function goalSheet(g) {
  const s = summary(data, today).goals.find((x) => x.goal === g);
  const spentFor = (p) => sum(data.expenses.filter((e) => e.paid && e.goalId === g.id && e.personId === p.id));
  openSheet(dot(goalColor(g)) + esc(g.name), `
    <p>${plain(s.saved)} ${t('din')} ${lei(g.target)}${s.spent ? `${t(', din care ai cheltuit ')}${lei(s.spent)}` : ''}</p>${bar(s.saved, g.target)}
    <p class="soft" style="margin-top:12px">${s.past ? t('Data a trecut. Dacă ai terminat, șterge-l ca să eliberezi banii rămași.') : s.share ? `${t('Acum mai pui ')}${lei(s.share)}${t(' ca să ajungi la timp.')}` : t('Ești la zi.')}</p>
    ${g.people.length ? `<div class="list">${g.people.map((p) => `<div class="row"><span class="grow">${esc(p.name)}${bar(spentFor(p), p.budget)}</span><b>${plain(spentFor(p))} ${t('din')} ${lei(p.budget)}</b></div>`).join('')}</div>` : ''}
    ${money('amount', t('Pune deoparte'), s.share || null, 'class="amount"')}`, t('Pune deoparte'), () => {
    g.deposits.push({ amount: readMoney('amount'), date: today });
    save(t('Pus deoparte'));
  }, `<button type="button" class="second" data-act="goal-withdraw" data-id="${esc(g.id)}">${t('Scoate suma asta înapoi')}</button>
      <button type="button" class="second" data-act="goal-edit" data-id="${esc(g.id)}">${t('Modifică')}</button>`);
}

function balanceForm() {
  const now = balance(data, today);
  openSheet(t('Câți bani ai de fapt?'), `<p class="soft">${t('Aplicația crede că ai ')}${lei(now)}. ${t('Adună contul și cash-ul și scrie suma reală.')}</p>
    ${money('amount', t('Bani acum'), Math.max(0, now), 'class="amount"')}`, t('Corectează'), () => {
    data.start.amount += readMoney('amount', t('câți bani ai'), true) - now;
    save(t('Corectat'));
  });
}

// ---------- categorii: adăugare, ștergere, mutare ----------
const freeColor = () => {
  const used = data.sections.map((x) => sectionInfo(x).color);
  return [2, 5, 3, 0, 4, 7, 8].find((c) => !used.includes(c)) ?? 2;
};
const nameTaken = (name, except) => [...CATEGORIES, ...CATEGORIES.map(catName), ...Object.values(PRESETS).flatMap((p) => [p.name, t(p.name)]),
  ...data.sections.filter((x) => x !== except && x.name).map((x) => x.name)].some((x) => same(x) === same(name));

// „Altele” dintr-un formular: o fereastră peste el, unde scrii numele. Ce ai completat dedesubt rămâne neatins.
const naming = $('#naming');
const namingForm = naming.firstElementChild;
form.addEventListener('click', (ev) => {
  if (!ev.target.matches('input[name=category][value=Altele]')) return;
  namingForm.innerHTML = `<div class="head"><h2 id="naming-title">${t('Cum se numește?')}</h2></div>
    ${field('category-name', t('Numele categoriei'), '', `maxlength="28" placeholder="${t('de exemplu Mașină')}"`)}
    <div class="label">${t('Culoare')}</div>${swatches(freeColor())}
    <div class="error" role="alert"></div>
    <button class="primary">${t('Adaugă')}</button>
    <button type="button" class="second" data-act="naming-close">${t('Lasă la Altele')}</button>`;
  naming.showModal();
  namingForm.elements['category-name'].focus();
});
namingForm.addEventListener('submit', (ev) => {
  ev.preventDefault();
  const input = namingForm.elements['category-name'];
  const name = input.value.trim();
  const fail = (message) => { namingForm.querySelector('.error').textContent = message; input.focus(); };
  if (!name) return fail(t('Scrie un nume.'));
  // Dacă există deja, o alege pe aceea.
  let value = categoryOptions(form.elements.category.value).find((option) => option.some((x) => same(x) === same(name)))?.[0];
  if (value === undefined) {
    if (nameTaken(name)) return fail(t('Numele ăsta e folosit deja în Plan. Alege altul.'));
    value = name;
    data.sections.push({ id: newId(), name, color: +namingForm.elements.color.value });
    save();
    form.querySelector('input[name=category][value=Altele]').parentElement
      .insertAdjacentHTML('beforebegin', `<label><input type="radio" name="category" value="${esc(name)}"><span>${esc(name)}</span></label>`);
  }
  form.elements.category.value = value;
  expenseHints('category');
  naming.close();
});

function sectionForm(s) {
  const plan = tab === 'plan';
  const custom = plan && (!s || !isPreset(s.id));
  const missing = s ? [] : missingPieces();
  const color = s ? pieceInfo(s).color : freeColor();
  const ready = missing.length ? `<div class="label">${t('Gata făcute')}</div><div class="chips">${missing.map(([id, p]) =>
    `<button type="button" data-act="section-add" data-id="${id}">${p.color == null ? '' : dot(p.color)}${t(p.name)}</button>`).join('')}</div>` : '';
  if (!s && !plan) return openSheet(t('Adaugă pe ecran'), ready, null, () => {});
  return openSheet(s ? t('Modifică') : t('Categorie nouă'), `${ready}
    ${field('name', s ? t('Nume') : t('Sau fă una nouă'), s ? pieceInfo(s).name : '', `maxlength="28" placeholder="${t('de exemplu Mașină')}"`)}
    <div class="label">${t('Culoare')}</div>${swatches(color)}`,
  s ? t('Salvează') : t('Adaugă'), () => {
    const name = readText('name', t('Scrie un nume.'));
    const picked = form.elements.color.value;
    if (custom) {
      if (nameTaken(name, s)) throw new FormError(t('Există deja o categorie cu numele ăsta.'));
      if (s) for (const x of [...data.expenses, ...data.bills]) if (x.category === s.name) x.category = name;
    }
    const next = { id: s?.id ?? newId(), color: picked === '' ? undefined : +picked };
    // Un nume neschimbat rămâne legat de limba aplicației.
    next.name = !custom && name === pieceInfo({ id: s.id }).name ? undefined : name;
    if (s) Object.assign(s, next);
    else addSection(next);
    save(t('Salvat'));
  }, s && !custom ? `<button type="button" class="second" data-act="section-reset" data-id="${esc(s.id)}">${t('Revino la varianta inițială')}</button>` : '');
}
function addSection(section) {
  data[listKey()].push(section);
  requestAnimationFrame(() => (view.querySelector('.card:last-child') ?? view.lastElementChild).scrollIntoView({ behavior: calm.matches ? 'auto' : 'smooth', block: 'center' }));
}
async function deleteSection(id) {
  const plan = tab === 'plan';
  const goals = plan ? data.goals.filter((g) => goalSection(g) === id) : [];
  const planned = plan ? data.expenses.filter((e) => !e.paid && expenseSection(e) === id) : [];
  const n = goals.length + planned.length;
  const { name } = pieceInfo(byId(data[listKey()], id));
  if (n && !ask(`${t('Ștergi')} ${name}? ${t('Se șterg și lucrurile din ea')} (${n}). ${t('Banii strânși se întorc la banii de cheltuit.')}`)) return;
  const key = listKey();
  const card = view.querySelector(`[data-section="${CSS.escape(id)}"]`);
  if (!calm.matches) await Promise.race([card.animate([{}, { opacity: 0, transform: 'scale(.6)' }], { duration: 200 }).finished, new Promise((r) => { setTimeout(r, 300); })]);
  data.goals = data.goals.filter((g) => !goals.includes(g));
  data.expenses = data.expenses.filter((e) => !planned.includes(e));
  data[key] = data[key].filter((s) => s.id !== id);
  save(plan ? t('Șters') : t('Scos de pe ecran. Îl poți pune înapoi oricând.'));
}
function startEditing() {
  if (tab === 'setari') tab = 'plan';
  setEditing(true);
}

// Apăsare lungă pe o secțiune, ca pe ecranul principal de la iPhone.
let press;
let swallowClick = false;
const endPress = () => clearTimeout(press?.timer);
view.addEventListener('pointerdown', (ev) => {
  swallowClick = false;
  if (editing || ev.button || !ev.target.closest('.sec') || ev.target.closest('.chart')) return;
  press = { x: ev.clientX, y: ev.clientY, timer: setTimeout(() => { swallowClick = true; startEditing(); }, 500) };
});
addEventListener('pointermove', (ev) => { if (press && Math.hypot(ev.clientX - press.x, ev.clientY - press.y) > 10) endPress(); });
for (const type of ['pointerup', 'pointercancel']) addEventListener(type, endPress);
view.addEventListener('contextmenu', (ev) => { if (ev.target.closest('.sec, .card')) ev.preventDefault(); });
document.addEventListener('click', (ev) => {
  if (!swallowClick) return;
  swallowClick = false;
  ev.stopPropagation();
  ev.preventDefault();
}, true);

// Schimbă locul cu vecinul; vecinul alunecă, cardul tras rămâne sub deget.
function swapWith(card, other) {
  // Pornim din poziția văzută acum, chiar dacă vecinul încă alunecă dintr-o mutare anterioară.
  const from = other.getBoundingClientRect().top;
  for (const old of other.getAnimations()) old.cancel();
  if (other === card.nextElementSibling) card.before(other); else card.after(other);
  if (!calm.matches) other.animate([{ transform: `translateY(${from - other.getBoundingClientRect().top}px)` }, { transform: 'none' }], { duration: 320, easing: 'cubic-bezier(.2, .8, .2, 1)' });
}
function storeOrder() {
  const key = listKey();
  data[key] = [...$('#order').children].map((el) => byId(data[key], el.dataset.section));
  store();
}
view.addEventListener('pointerdown', (ev) => {
  const card = ev.target.closest('.card');
  if (!card || ev.button || ev.target.closest('.minus')) return;
  let origin = ev.clientY;
  let moved = false;
  card.setPointerCapture(ev.pointerId);
  card.classList.add('drag');
  const move = (e) => {
    let dy = e.clientY - origin;
    if (Math.abs(dy) > 5) moved = true;
    for (const other of [card.previousElementSibling, card.nextElementSibling]) {
      if (!other) continue;
      const before = card.offsetTop;
      const passed = other.offsetTop < before ? before + dy < other.offsetTop + other.offsetHeight / 2 : before + dy + card.offsetHeight > other.offsetTop + other.offsetHeight / 2;
      if (!passed) continue;
      swapWith(card, other);
      origin += card.offsetTop - before;
      dy = e.clientY - origin;
      break;
    }
    card.style.transform = `translateY(${dy}px)`;
  };
  const end = (e) => {
    card.removeEventListener('pointermove', move);
    card.removeEventListener('pointerup', end);
    card.removeEventListener('pointercancel', end);
    const from = card.style.transform;
    card.style.transform = '';
    card.classList.remove('drag');
    if (from && !calm.matches) card.animate([{ transform: from }, { transform: 'none' }], { duration: 260, easing: 'cubic-bezier(.3, 1.35, .5, 1)' });
    if (moved) storeOrder();
    else if (e.type === 'pointerup' && card.dataset.section !== 'hero') sectionForm(byId(data[listKey()], card.dataset.section));
  };
  card.addEventListener('pointermove', move);
  card.addEventListener('pointerup', end);
  card.addEventListener('pointercancel', end);
});
view.addEventListener('keydown', (ev) => {
  const card = ev.target.closest('.grip')?.closest('.card');
  const other = { ArrowUp: card?.previousElementSibling, ArrowDown: card?.nextElementSibling }[ev.key];
  if (!other) return;
  ev.preventDefault();
  swapWith(card, other);
  storeOrder();
  ev.target.focus();
});

// Meniul din dreapta sus se deschide sub butonul cu trei linii.
$('#menu').addEventListener('beforetoggle', (ev) => {
  if (ev.newState !== 'open') return;
  const box = $('.burger').getBoundingClientRect();
  $('#menu').style.top = `${box.bottom + 8}px`;
  $('#menu').style.right = `${document.documentElement.clientWidth - box.right}px`;
});

// ---------- copie de rezervă ----------
async function exportData() {
  const name = `enough-${today}.json`;
  const file = new File([JSON.stringify({ ...data, backup: today }, null, 2)], name, { type: 'application/json' });
  const phone = matchMedia('(pointer: coarse)').matches;
  if (phone && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); } catch { return; }
  } else {
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(file), download: name });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  }
  data.backup = today;
  save(t('Copie făcută'));
}

function validBackup(d) {
  const amount = (n) => Number.isSafeInteger(n) && n >= 0;
  const date = (s) => /^\d{4}-\d\d-\d\d$/.test(s);
  const item = (x) => x && typeof x.id === 'string' && amount(x.amount);
  const day = (n) => Number.isInteger(n) && n >= 1 && n <= 31;
  return d?.v === 1 && [undefined, 'day', 'week', 'custom'].includes(d.periodView) && (d.period === undefined || (day(d.period?.from) && day(d.period.to) && d.period.from <= d.period.to)) && Number.isSafeInteger(d.start?.amount) && date(d.start.date)
    && [d.incomes, d.bills, d.goals, d.expenses].every(Array.isArray)
    && [d.sections, d.home, d.spent].every((l) => l === undefined || (Array.isArray(l) && l.every((s) => typeof s?.id === 'string'
      && (s.name === undefined || typeof s.name === 'string') && (s.color === undefined || (Number.isInteger(s.color) && s.color >= 0 && s.color < 10)))))
    && [...Object.values(d.colors ?? {}), ...[...d.bills, ...d.goals, ...d.expenses].map((x) => x?.color ?? 0)].every((x) => Number.isInteger(x) && x >= 0 && x < 10)
    && (d.sections ?? []).every((s) => isPreset(s.id) || (s.name && s.color !== undefined))
    && d.incomes.every((x) => item(x) && date(x.date))
    && d.bills.every((x) => item(x) && date(x.start))
    && d.expenses.every((x) => item(x) && date(x.date) && typeof x.category === 'string' && typeof x.name === 'string')
    && d.goals.every((g) => typeof g?.id === 'string' && ['cadouri', 'ocazie', 'economii'].includes(g.kind) && amount(g.target) && date(g.date) && Array.isArray(g.people)
      && Array.isArray(g.deposits) && g.deposits.every((x) => Number.isSafeInteger(x?.amount) && date(x.date)));
}
function importData() {
  const pick = Object.assign(document.createElement('input'), { type: 'file', accept: '.json,application/json' });
  pick.onchange = async () => {
    let d;
    try { d = JSON.parse(await pick.files[0].text()); } catch { /* tratat mai jos */ }
    if (!validBackup(d)) return toast(t('Fișierul nu e o copie făcută de aplicație.'));
    if (data.start && !ask(t('Datele de acum vor fi înlocuite cu cele din copie. Continui?'))) return;
    data = withSections(d);
    save(t('Copie încărcată'));
  };
  pick.click();
}

// ---------- acțiuni ----------
function remove(key, id, question) {
  if (!ask(question)) return;
  data[key] = data[key].filter((x) => x.id !== id);
  sheet.close();
  save(t('Șters'));
}
const actions = {
  setup: setupForm,
  'category-new': () => { $('#menu').hidePopover(); tab = 'plan'; render(true); sectionForm(); },
  'section-new': () => sectionForm(),
  'section-reset': (id) => {
    const s = byId(data[listKey()], id);
    delete s.name;
    delete s.color;
    sheet.close();
    save(t('Salvat'));
  },
  'section-add': (id) => { addSection({ id }); sheet.close(); save(t('Salvat')); },
  'section-del': deleteSection,
  paint: paintSheet,
  'paint-reset': (paint) => {
    paintTarget(paint).color = undefined;
    sheet.close();
    save(t('Salvat'));
  },
  'edit-start': () => { $('#menu').hidePopover(); startEditing(); },
  'edit-done': () => setEditing(false),
  close: () => sheet.close(),
  'naming-close': () => naming.close(),
  'expense-new': () => expenseForm(),
  'expense-edit': (id) => expenseForm(byId(data.expenses, id)),
  'expense-del': (id) => remove('expenses', id, t('Ștergi cheltuiala?')),
  'planned-pay': (id) => payPlannedForm(byId(data.expenses, id)),
  'pay-view': (which) => { if (payView !== which) { const from = payView; payView = which; render(); slideSeg('pay-view', from); } },
  'period-view': (which) => {
    const from = periodView(data);
    if (from === which) return;
    data.periodView = which;
    save();
    slideSeg('period-view', from);
    if (which === 'custom' && !data.period) periodForm(); // prima dată întreabă ce zile
  },
  'chart-view': (which) => { if (chartView !== which) { const from = chartView; chartView = which; render(); slideSeg('chart-view', from); } },
  'paid-open': (id) => paidSheet(byId(data.expenses, id)),
  unpay,
  category: categorySheet,
  use: (id) => {
    const e = byId(data.expenses, id);
    form.elements.name.value = e.name;
    form.elements.amount.value = input(e.amount);
    form.elements.category.value = e.category;
    $('#found').innerHTML = '';
    expenseHints('category');
  },
  'income-new': () => incomeForm(),
  'income-edit': (id) => incomeForm(byId(data.incomes, id)),
  'income-del': (id) => remove('incomes', id, t('Ștergi venitul?')),
  'bill-new': () => billForm(),
  'bill-edit': (id) => billForm(byId(data.bills, id)),
  'bill-del': (id) => remove('bills', id, t('Ștergi plata lunară? Ce ai plătit deja rămâne în istoric.')),
  'bill-pay': (id, el) => payBillForm(byId(data.bills, id), el.dataset.month),
  'bill-amount': (id, el) => {
    try {
      const amount = readMoney('amount');
      const bill = byId(data.bills, id);
      bill.overrides = { ...bill.overrides, [el.dataset.month]: amount };
    } catch (err) {
      form.querySelector('.error').textContent = err.message;
      return;
    }
    sheet.close();
    save(t('Suma e schimbată'));
  },
  'bill-skip': (id, el) => {
    const bill = byId(data.bills, id);
    bill.overrides = { ...bill.overrides, [el.dataset.month]: 0 };
    sheet.close();
    save(t('Sărită luna asta'));
  },
  'goal-new': (section) => goalForm(undefined, section),
  'once-new': () => expenseForm(undefined, true),
  'goal-open': (id) => goalSheet(byId(data.goals, id)),
  'goal-deposit': (id) => goalSheet(byId(data.goals, id)),
  'goal-edit': (id) => goalForm(byId(data.goals, id)),
  'goal-del': (id) => remove('goals', id, t('Ștergi? Banii strânși se întorc la banii de cheltuit.')),
  'goal-withdraw': (id) => {
    const g = byId(data.goals, id);
    const amount = parseLei(text('amount'));
    const max = summary(data, today).goals.find((x) => x.goal === g).reserved;
    if (!amount || amount > max) {
      form.querySelector('.error').textContent = `${t('Poți scoate cel mult ')}${lei(max)}.`;
      return;
    }
    g.deposits.push({ amount: -amount, date: today });
    sheet.close();
    save(t('Scoși înapoi'));
  },
  'person-add': () => {
    $('#rows').insertAdjacentHTML('beforeend', personRow());
    $('#rows').lastElementChild.querySelector('input').focus();
  },
  'person-del': (_, el) => el.closest('.person').remove(),
  month: (n) => { month = addMonths(month + '-01', +n).slice(0, 7); render(true); },
  period: periodForm,
  page: (id) => {
    page = id;
    scrollTo(0, 0);
    render(true);
    view.classList.add(id ? 'deeper' : 'back-out');
  },
  'fix-balance': balanceForm,
  export: exportData,
  import: importData,
  wipe: () => {
    if (!ask(t('Ștergi toate datele de pe acest dispozitiv? Nu se pot recupera fără o copie.'))) return;
    data = withSections(emptyData());
    tab = 'azi';
    lastBig = 0;
    save(t('Totul a fost șters'));
  },
};

document.addEventListener('click', (ev) => {
  const tabButton = ev.target.closest('[data-tab]');
  if (tabButton) return openTab(tabButton.dataset.tab);
  const el = ev.target.closest('[data-act]');
  if (el) actions[el.dataset.act](el.dataset.id, el);
});

view.addEventListener('change', (ev) => {
  if (ev.target.name === 'lang') {
    lang = ev.target.value;
    localStorage.setItem('bani-limba', lang);
    render();
  }
  if (ev.target.name === 'glass') {
    if (ev.target.checked) localStorage.removeItem('bani-sticla');
    else localStorage.setItem('bani-sticla', 'off');
    window.applyTheme();
  }
  if (ev.target.name !== 'theme') return;
  if (ev.target.value) localStorage.setItem('bani-tema', ev.target.value);
  else localStorage.removeItem('bani-tema');
  window.applyTheme(); // definită în index.html
});

// Telefonul ține aplicația deschisă în fundal: la revenire verificăm dacă s-a schimbat ziua.
document.addEventListener('visibilitychange', () => {
  if (document.hidden || isoToday() === today) return;
  today = isoToday();
  month = today.slice(0, 7);
  if (data.start) save(); else render();
});
// Aceeași aplicație deschisă în alt tab: preluăm ce s-a salvat acolo.
addEventListener('storage', (ev) => { if (ev.key === KEY) { data = withSections(load()); render(); } });

data = withSections(load());
if (data.start) save();
lastBig = 0;
render(true);
openingShow();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
