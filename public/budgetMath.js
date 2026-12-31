import { budgetLook } from './budgetLooks.js';

// How much of each budget is used. Budgets only read expenses: every budget counts
// on its own, so one expense can appear in several budgets without changing any total.

// The budget form uses short names; expenses are saved under these full category names.
export const FULL_CATEGORY_NAMES = {
  'Cleaning': 'Cleaning Supplies',
  'Grooming': 'Grooming Items',
  'Papers / Reg': 'Registration Papers'
};

const toCents = (php) => Math.round(Number(php || 0) * 100);
const localIso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// Today and the 6 days before it, in the owner's own time
export function weekRange(now = new Date()) {
  return { from: localIso(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6)), to: localIso(now) };
}

// "Spring Fold Litter" -> "Spring Fold"
export const shortLitterName = (name) => String(name || '').replace(/\s+litter$/i, '') || name;

// The part of one expense that belongs to the chosen cats or litters, and to which of them.
// The litter rules are the same as in Per-Litter Profit: shares follow the litter a cat is
// in now, and an expense that was not split belongs to the litter it was tagged to.
function countedPart(t, scope, chosen, litterOfCat) {
  const shares = t.allocations || [];
  if (shares.length === 0) {
    const id = scope === 'cats' ? t.cat_id : t.litter_id;
    return chosen.has(id) ? { cents: toCents(t.amount_php), ids: [id] } : { cents: 0, ids: [] };
  }
  let cents = 0;
  const ids = new Set();
  for (const share of shares) {
    const id = scope === 'cats' ? share.cat_id : litterOfCat.get(share.cat_id);
    if (!chosen.has(id)) continue;
    cents += toCents(share.allocated_amount_php);
    ids.add(id);
  }
  return { cents, ids: [...ids] };
}

// Adds up what each budget has spent in its period
export function summarizeBudgets(budgets, transactions, { cats: allCats = [], litters = [], now = new Date() } = {}) {
  const curMonth = localIso(now).slice(0, 7);
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const daysLeft = Math.max(1, daysInMonth - now.getDate() + 1);
  const week = weekRange(now);
  const litterOfCat = new Map(allCats.map((c) => [c.id, c.litter_id]));
  const names = {
    cats: new Map(allCats.map((c) => [c.id, c.name])),
    litters: new Map(litters.map((l) => [l.id, shortLitterName(l.litter_name)]))
  };

  const activeExpenses = (transactions || []).filter((t) => t.tx_type === 'Expense' && !t.is_void);

  return (budgets || []).map((b) => {
    const cats = Array.isArray(b.categories) ? b.categories : ['ALL'];
    const isAll = cats.includes('ALL');
    const categories = new Set(cats.map((c) => FULL_CATEGORY_NAMES[c] || c));
    const scope = names[b.scope] ? b.scope : 'all';
    // A deleted cat or litter is no longer in the lists
    const who = scope === 'all' ? [] : (b.scope_ids || []).filter((id) => names[scope].has(id)).map((id) => ({ id, name: names[scope].get(id) }));
    const chosen = new Set(who.map((x) => x.id));

    const expenses = [];
    let spentCents = 0;
    for (const t of activeExpenses) {
      const date = t.tx_date || '';
      const inPeriod = b.period === 'Weekly' ? date >= week.from && date <= week.to : date.startsWith(curMonth);
      if (!inPeriod || !(isAll || categories.has(t.category))) continue;
      const part = scope === 'all' ? { cents: toCents(t.amount_php), ids: [] } : countedPart(t, scope, chosen, litterOfCat);
      if (part.cents === 0) continue;
      spentCents += part.cents;
      expenses.push({
        ...t,
        counted_php: part.cents / 100,
        // Whose share this is, when it is not the full price
        shareOf: part.cents < toCents(t.amount_php) ? part.ids.map((id) => names[scope].get(id)) : []
      });
    }

    const spent = spentCents / 100;
    const limit = Number(b.limit_php || 1);
    const usedPct = Math.round((spent / limit) * 100);
    const pct = Math.min(100, usedPct);
    const left = Math.max(0, limit - spent);
    const over = spent > limit;
    const periodDays = b.period === 'Weekly' ? 7 : daysLeft;
    const perDay = left / periodDays;
    // Weekly budgets always look at the last 7 days, so only monthly ones have a reset date
    const resetText = b.period === 'Weekly'
      ? 'Counts the last 7 days'
      : `Next reset in ${daysLeft} day${daysLeft === 1 ? '' : 's'}`;
    return {
      ...b, cats, scope, who, whoMissing: scope !== 'all' && who.length === 0,
      expenses, spent, limit, usedPct, pct, left, over, perDay, resetText, look: budgetLook(b)
    };
  });
}

// "Matcha's share", "Matcha and Pudding's share", "3 cats' share"
export function shareLabel(names, scope) {
  if (names.length > 2) return `${names.length} ${scope}' share`;
  const text = names.join(' and ');
  return `${text}${/s$/i.test(text) ? "'" : "'s"} share`;
}

// How Record Expense opens from a linked budget, so the new expense counts in it
export function linkedExpenseFields(b, allCats) {
  if (b.scope === 'all') return null;
  const ids = b.who.map((x) => x.id);
  if (b.scope === 'cats') {
    return ids.length === 1 ? { grouping_mode: 'None', cat_id: ids[0] } : { grouping_mode: 'Activity', cat_ids: ids };
  }
  const members = allCats.filter((c) => ids.includes(c.litter_id)).map((c) => c.id);
  if (members.length === 0) return { grouping_mode: 'None', litter_id: ids[0] };
  return ids.length === 1 ? { grouping_mode: 'Litter', litter_id: ids[0] } : { grouping_mode: 'Activity', cat_ids: members };
}
