import Sheet from '../Sheet.jsx'

const km = (n) => `${Number(n).toLocaleString('en-IN', { maximumFractionDigits: 1 })} km`
const fillCount = (n) => `${n} fill${n === 1 ? '' : 's'}`

export default function MileageSheet({ bikeName, mileage, onClose }) {
  const { tanks, confirmed, recent, pending, estimate } = mileage
  const usable = tanks.filter((t) => !t.missed).length

  return (
    <Sheet title="How your mileage is worked out" subtitle={`For ${bikeName}`} onClose={onClose}>
      {confirmed ? (
        <div className="mb-6">
          <p className="text-4xl font-display font-extrabold">{confirmed.kmpl} km/l</p>
          <p className="mt-2">{km(confirmed.km)} ÷ {confirmed.litres} L</p>
          {usable > 3 && <p className="text-sm text-ink/50 dark:text-white/50 mt-1">Your last 3 tanks: {recent.kmpl} km/l</p>}
        </div>
      ) : estimate ? (
        <div className="mb-6">
          <p className="text-4xl font-display font-extrabold">≈ {estimate.kmpl} km/l</p>
          <p className="mt-2">This is an estimate. Fill the tank to the brim twice to get your real mileage.</p>
        </div>
      ) : (
        <p className="mb-6">Fill the tank to the brim twice, logging every fill in between, and your real mileage appears here.</p>
      )}

      {pending && (
        <p className="card px-4 py-3.5 mb-6 text-sm">
          <span className="font-semibold">{pending.litres} L from {fillCount(pending.fills)} is saved</span> and will be counted at your next full tank. Part of it is still in the tank, so it can't be matched to a distance yet.
        </p>
      )}

      <p className="text-sm text-ink/60 dark:text-white/60 mb-6">
        A full tank is the only time we know exactly how much fuel is in the bike. So we take the distance between full tanks and divide it by every litre you added on the way, even a 1 litre top-up.
      </p>

      {tanks.length > 0 && (
        <>
          <h2 className="font-display font-bold text-lg mb-1">Tank by tank</h2>
          <ul>
            {[...tanks].reverse().map((t) => (
              <li key={t.toKm} className="flex items-center justify-between gap-3 py-3 border-b border-black/5 dark:border-white/10 last:border-0">
                <div>
                  <p className="font-semibold">{km(t.km)} ÷ {t.litres} L</p>
                  <p className="text-sm text-ink/50 dark:text-white/50">{km(t.fromKm)} to {km(t.toKm)} · {fillCount(t.fills)}</p>
                </div>
                <p className="font-bold whitespace-nowrap">{t.missed ? 'Left out' : `${t.kmpl} km/l`}</p>
              </li>
            ))}
          </ul>
          {tanks.some((t) => t.missed) && (
            <p className="text-sm text-ink/50 dark:text-white/50 mt-3">Tanks with a fill you missed logging are left out, because their litres aren't complete.</p>
          )}
        </>
      )}
    </Sheet>
  )
}
