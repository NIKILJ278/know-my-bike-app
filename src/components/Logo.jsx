/** The name in the logo's own lettering: dark letters on light, white on dark. */
export default function Logo({ width = 210, className = '' }) {
  const size = { width, height: Math.round((width * 96) / 651) }
  return (
    <span className={`block shrink-0 ${className}`}>
      <img src="/letters-light.png" alt="Know My Bike" {...size} className="dark:hidden" />
      <img src="/letters-dark.png" alt="Know My Bike" {...size} className="hidden dark:block" />
    </span>
  )
}
