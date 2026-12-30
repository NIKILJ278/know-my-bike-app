// Works in whole paise so shares always add up to exactly what was paid.

/**
 * Who is owed and who owes, from a ride's expenses.
 * Returns { [userId]: paise }: positive = is owed money, negative = owes it.
 * When a cost doesn't divide evenly, the leftover paise go to the first
 * riders in id order, so every phone shows the same numbers.
 */
export function balancesFor(expenses) {
  const balances = {}
  const add = (id, paise) => { balances[id] = (balances[id] || 0) + paise }
  for (const e of expenses) {
    const riders = [...(e.split_among || [])].sort()
    if (!riders.length) continue
    const total = Math.round(Number(e.amount) * 100)
    const share = Math.floor(total / riders.length)
    const leftover = total - share * riders.length
    add(e.paid_by, total)
    riders.forEach((id, i) => add(id, -(share + (i < leftover ? 1 : 0))))
  }
  return balances
}

/** A short list of payments that clears every balance: [{ from, to, paise }] */
export function settleUp(balances) {
  const bySize = (a, b) => b.paise - a.paise || (a.id < b.id ? -1 : 1)
  const list = (sign) => Object.entries(balances)
    .filter(([, p]) => p * sign > 0)
    .map(([id, p]) => ({ id, paise: p * sign }))
    .sort(bySize)
  const owed = list(1)
  const owing = list(-1)
  const payments = []
  while (owed.length && owing.length) {
    const paise = Math.min(owed[0].paise, owing[0].paise)
    payments.push({ from: owing[0].id, to: owed[0].id, paise })
    owed[0].paise -= paise
    owing[0].paise -= paise
    if (!owed[0].paise) owed.shift()
    if (!owing[0].paise) owing.shift()
  }
  return payments
}

export function formatPaise(paise) {
  const whole = paise % 100 === 0
  return '₹' + (paise / 100).toLocaleString('en-IN', {
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: 2,
  })
}
