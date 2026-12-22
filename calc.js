// Calculele aplicației. Fără interfață, ca să poată fi testate separat (calc.test.js).
// Toate sumele sunt în bani (1 leu = 100), ca să nu apară erori de rotunjire.
// Toate datele sunt text "AAAA-LL-ZZ", deci se pot compara direct cu < și >.

const pad = (n) => String(n).padStart(2, '0');
const toUTC = (iso) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));

export function isoToday(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export const diffDays = (from, to) => Math.round((toUTC(to) - toUTC(from)) / 86400000);

export const addDays = (iso, n) => new Date(toUTC(iso) + n * 86400000).toISOString().slice(0, 10);
// Săptămâna începe luni.
export const weekStart = (iso) => addDays(iso, -((new Date(toUTC(iso)).getUTCDay() + 6) % 7));

// Ziua `day` din luna aflată la `n` luni distanță; 31 devine 28/30 în lunile scurte.
export function addMonths(iso, n, day = +iso.slice(8, 10)) {
  const months = +iso.slice(0, 4) * 12 + (+iso.slice(5, 7) - 1) + n;
  const y = Math.floor(months / 12);
  const m = (months % 12) + 1;
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${y}-${pad(m)}-${pad(Math.min(day, last))}`;
}

// "1.600,50", "1,600.50", "1600.5", "1 600" -> bani. Întoarce null dacă nu e o sumă validă.
// Ultimul separator e cel zecimal, în afară de grupele de câte trei cifre (1.600 sau 1,600).
export function parseLei(text) {
  let s = String(text).replace(/\s|lei|ron/gi, '');
  if (/^\d{1,3}(\.\d{3})+(,\d*)?$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(,\d{3})+(\.\d*)?$/.test(s)) s = s.replace(/,/g, '');
  else s = s.replace(',', '.');
  if (!/^\d+(\.\d*)?$/.test(s)) return null;
  const bani = Math.round(parseFloat(s) * 100);
  return bani <= 1e11 ? bani : null;
}

export const sum = (list, f = (x) => x.amount) => list.reduce((t, x) => t + f(x), 0);

export function emptyData() {
  return { v: 1, start: null, incomes: [], bills: [], goals: [], expenses: [] };
}

// Un venit lunar are mereu o singură apariție viitoare. Când îi vine data,
// rămâne în istoric ca venit primit și se creează cel de luna următoare.
export function rollIncomes(data, today, newId) {
  let changed = false;
  for (const inc of [...data.incomes]) {
    let head = inc;
    while (head.repeat && head.date <= today) {
      const day = head.day || +head.date.slice(8, 10);
      const next = { ...head, id: newId(), day, date: addMonths(head.date, 1, day) };
      head.repeat = false;
      data.incomes.push(next);
      head = next;
      changed = true;
    }
  }
  return changed;
}

// Banii pe care îi ai în total acum, inclusiv cei puși deoparte.
// Ce e dinainte de start e deja inclus în suma de început.
export function balance(data, today) {
  if (!data.start) return 0;
  const counts = (x) => x.date >= data.start.date && x.date <= today;
  return data.start.amount
    + sum(data.incomes.filter(counts))
    - sum(data.expenses.filter((e) => e.paid && counts(e)));
}

export function nextIncome(data, today) {
  const dates = data.incomes.map((i) => i.date).filter((d) => d > today).sort();
  if (dates.length) return { date: dates[0], known: true };
  return { date: addMonths(today, 1, 1), known: false };
}

// Facturile neplătite cu scadența înainte de `until`, inclusiv restanțele.
export function unpaidBills(data, until) {
  const out = [];
  for (const b of data.bills) {
    for (let n = 0; ; n++) {
      const date = addMonths(b.start, n);
      if (date >= until) break;
      const month = date.slice(0, 7);
      if (data.expenses.some((e) => e.billId === b.id && e.month === month)) continue;
      const amount = b.overrides?.[month] ?? b.amount;
      if (amount > 0) out.push({ billId: b.id, name: b.name, category: b.category, month, date, amount });
    }
  }
  return out;
}

// Starea unui obiectiv: cât e strâns, cât s-a cheltuit din el, cât mai trebuie pus acum.
export function goalStatus(data, goal, today) {
  const next = nextIncome(data, today);
  const oneMonthBefore = addMonths(next.date, -1);
  const lastIncome = data.incomes.map((i) => i.date).filter((d) => d <= today).sort().pop();
  const periodStart = next.known && lastIncome && lastIncome < oneMonthBefore ? lastIncome : oneMonthBefore;

  const spentList = data.expenses.filter((e) => e.paid && e.goalId === goal.id);
  const covered = (keep) =>
    Math.max(sum(goal.deposits.filter(keep)), sum(spentList.filter(keep)), 0);
  const all = covered(() => true);
  const before = covered((x) => x.date < periodStart);
  const spent = sum(spentList);

  let share = 0;
  let periods = 0;
  if (goal.date >= today) {
    periods = 1; // perioada curentă + câte una pentru fiecare venit lunar de dinaintea datei
    while (addMonths(next.date, periods - 1) < goal.date) periods++;
    const quota = Math.ceil(Math.max(0, goal.target - before) / periods);
    share = Math.min(Math.max(0, quota - (all - before)), Math.max(0, goal.target - all));
  }
  return { saved: all, spent, reserved: Math.max(0, all - spent), share, periods, past: goal.date < today };
}

// Suma pe zi = (bani rămași − plăți planificate − economii) ÷ zile până la următorul venit
export function summary(data, today) {
  const next = nextIncome(data, today);
  const days = Math.max(1, diffDays(today, next.date));
  const total = balance(data, today);
  const bills = unpaidBills(data, next.date);
  const planned = data.expenses.filter((e) => !e.paid && e.date < next.date);
  const goals = data.goals.map((goal) => ({ goal, ...goalStatus(data, goal, today) }));

  const reserved = sum(goals, (g) => g.reserved);
  const free = total - reserved - sum(bills) - sum(planned) - sum(goals, (g) => g.share);

  // Doar cheltuielile neplanificate consumă din suma de azi; ce era planificat e scăzut deja.
  const spentToday = sum(data.expenses.filter((e) =>
    e.paid && e.date === today && !e.billId && !e.goalId && e.planned == null && e.date >= (data.start?.date ?? today)));
  const perDay = Math.floor((free + spentToday) / days);

  // Cât poți cheltui până la capătul perioadei alese, cu aceeași sumă pe zi; dacă venitul vine mai repede, până în ziua dinaintea lui.
  const chosen = periodDates(data, today);
  let period = null;
  if (chosen.to >= today) {
    const length = Math.min(days, diffDays(today, chosen.to) + 1);
    period = { days: length, end: addDays(today, length - 1), left: Math.max(0, perDay * length - spentToday) };
  }

  return {
    period,
    next, days, total, bills, planned, goals, reserved, free, spentToday, perDay,
    leftToday: perDay - spentToday,
    fromTomorrow: days > 1 ? Math.floor(free / (days - 1)) : null,
  };
}

// Statistica unei luni ("AAAA-LL"): totaluri pe zile, media, comparația cu luna dinainte, ultimele 6 luni.
export function monthStats(data, month, today) {
  const paid = data.expenses.filter((e) => e.paid);
  const inMonth = (m) => paid.filter((e) => e.date.startsWith(m));
  const items = inMonth(month);
  const first = month + '-01';
  const length = diffDays(first, addMonths(first, 1));
  const current = today.startsWith(month);
  const elapsed = current ? +today.slice(8) : length;

  // Media începe de când există date, ca prima lună de folosire să nu pară mai ieftină decât e.
  const known = paid.map((e) => e.date).concat(data.start?.date ?? []).sort()[0];
  const from = known > first ? +known.slice(8) : 1;
  const total = sum(items);

  const previousItems = inMonth(addMonths(first, -1).slice(0, 7));
  const previous = previousItems.length
    ? sum(previousItems.filter((e) => !current || +e.date.slice(8) <= elapsed)) : null; // aceeași perioadă, comparație corectă

  return {
    total, elapsed, current, previous,
    average: Math.round(total / Math.max(1, elapsed - from + 1)),
    biggest: items.reduce((top, e) => (!top || e.amount > top.amount ? e : top), null),
    days: Array.from({ length }, (_, i) => {
      const date = `${month}-${pad(i + 1)}`;
      return { date, amount: sum(items.filter((e) => e.date === date)) };
    }),
    months: Array.from({ length: 6 }, (_, i) => {
      const date = addMonths(first, i - 5);
      return { date, amount: sum(inMonth(date.slice(0, 7))) };
    }),
    weeks: Array.from({ length: 6 }, (_, i) => {
      const date = addDays(weekStart(current ? today : addDays(first, length - 1)), (i - 5) * 7);
      return { date, amount: sum(paid.filter((e) => e.date >= date && e.date < addDays(date, 7))) };
    }),
  };
}

// Ce urmărește utilizatorul: ziua de azi, săptămâna (implicit) sau zilele alese de el.
export const periodView = (data) => data.periodView ?? (data.period ? 'custom' : 'week');

// Zilele alese de utilizator: din ziua `from` (ziua salariului, implicit 1) până în ziua `to`, cel mult finalul lunii.
// Înainte de ziua `from`, perioada e cea începută luna trecută.
export function periodDates(data, today) {
  const view = periodView(data);
  if (view === 'day') return { from: today, to: today };
  if (view === 'week') return { from: weekStart(today), to: addDays(weekStart(today), 6) };
  const { from = 1, to = 31 } = data.period ?? {};
  const now = addMonths(today, 0, from);
  const start = now <= today ? now : addMonths(today, -1, from);
  return { from: start, to: addMonths(start, 0, to) };
}

// Cheltuielile din perioada aleasă și comparația cu aceleași zile din perioada dinainte.
export function periodStats(data, today) {
  const paid = data.expenses.filter((e) => e.paid);
  const { from, to } = periodDates(data, today);
  const between = (a, b) => sum(paid.filter((e) => e.date >= a && e.date <= b));
  const active = to >= today;
  const old = periodDates(data, addDays(from, -1)); // ieri, săptămâna trecută sau luna dinainte
  const same = addDays(old.from, diffDays(from, today));
  const known = paid.map((e) => e.date).concat(data.start?.date ?? []).sort()[0];
  // La „pe zi” barele arată ultimele 7 zile, ca să ai cu ce compara.
  const first = from === to && periodView(data) === 'day' ? addDays(today, -6) : from;
  return {
    from, to, active,
    total: between(from, active ? today : to),
    previous: known <= old.from ? between(old.from, active && same < old.to ? same : old.to) : null,
    days: Array.from({ length: diffDays(first, to) + 1 }, (_, i) => ({ date: addDays(first, i), amount: between(addDays(first, i), addDays(first, i)) })),
  };
}
