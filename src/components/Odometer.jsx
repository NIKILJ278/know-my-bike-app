const DIGITS = '0123456789'

/** The bike's odometer as the counter it has on the dash. The wheels roll when it changes. */
export default function Odometer({ km }) {
  const digits = String(Math.floor(Number(km) || 0)).padStart(5, '0')
  return (
    <span aria-hidden="true" className="inline-flex gap-[3px] font-display font-semibold text-[2.125rem] leading-none tabular-nums">
      {[...digits].map((digit, i) => (
        // Keyed from the right, so the units wheel stays the units wheel.
        <span key={digits.length - i} className="relative block w-[1.625rem] h-11 overflow-hidden rounded-[3px] bg-black text-white ring-1 ring-white/20">
          <span className="odometer-wheel block" style={{ transform: `translateY(${digit * -2.75}rem)` }}>
            {[...DIGITS].map((d) => <span key={d} className="flex h-11 items-center justify-center pt-[3px]">{d}</span>)}
          </span>
        </span>
      ))}
    </span>
  )
}
