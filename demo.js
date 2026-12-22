// Date de probă pentru ?demo. Datele sunt relative la ziua de azi, ca să arate mereu bine.
import { addMonths, isoToday } from './calc.js';

export function demoData(today, t) {
  const day = (n) => {
    const d = new Date(today + 'T12:00');
    d.setDate(d.getDate() + n);
    return isoToday(d);
  };
  const lei = (n) => Math.round(n * 100);
  const spent = [
    [0, 'Cafea', 12.5, 'Mâncare'], [-1, 'Kaufland', 143, 'Mâncare'], [-2, 'OMV', 255, 'Benzină', { liters: 30 }],
    [-3, 'Tricou', 89, 'Haine'], [-5, 'Film', 45, 'Ieșiri'], [-6, 'Metrou', 15, 'Transport'], [-7, 'Vitamine', 30, 'Sănătate'],
    // Lunile dinainte de start apar în grafice, dar nu schimbă banii de acum.
    [-42, 'Lidl', 210, 'Mâncare'], [-46, 'OMV', 240, 'Benzină'], [-50, 'Pantofi', 279, 'Haine'], [-63, 'Kaufland', 380, 'Mâncare'],
    [-75, 'OMV', 235, 'Benzină'], [-92, 'Concert', 190, 'Ieșiri'], [-104, 'Lidl', 345, 'Mâncare'], [-125, 'OMV', 260, 'Benzină'],
    [-133, 'Kaufland', 290, 'Mâncare'], [-155, 'Dentist', 420, 'Sănătate'],
  ];
  return {
    v: 1,
    start: { amount: lei(2600), date: day(-40) },
    incomes: [{ id: 'venit', name: t('Venit'), amount: lei(2000), date: day(19), repeat: true }],
    bills: [
      { id: 'telefon', name: t('Telefon'), amount: lei(50), category: 'Facturi', start: day(6), overrides: {} },
      { id: 'gaze', name: t('Gaze'), amount: lei(150), category: 'Facturi', start: addMonths(day(8), -1), overrides: {} },
      { id: 'net', name: t('Internet'), amount: lei(45), category: 'Facturi', start: day(10), overrides: {} },
    ],
    goals: [{
      id: 'cadouri', kind: 'cadouri', name: t('Cadouri'), target: lei(600), date: day(60),
      people: [{ id: 'mama', name: t('Mama'), budget: lei(350) }, { id: 'ana', name: t('Ana'), budget: lei(250) }],
      deposits: [{ amount: lei(150), date: day(-30) }],
    }],
    expenses: [
      ...spent.map(([n, name, amount, category, extra], i) => ({ id: `d${i}`, name: t(name), amount: lei(amount), category, date: day(n), paid: true, ...extra })),
      { id: 'sala', name: t('Sală'), amount: lei(100), planned: lei(100), due: day(-4), category: 'Sănătate', paid: true, date: day(-4) },
      {
        id: 'gaze-1', name: t('Gaze'), amount: lei(162), planned: lei(150), category: 'Facturi', paid: true,
        date: addMonths(day(8), -1), billId: 'gaze', month: addMonths(day(8), -1).slice(0, 7),
      },
    ],
  };
}
