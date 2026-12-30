/** The app's own logo, the same picture as its icon on the home screen. */
export default function Logo({ size = 96, className = '' }) {
  return <img src="/icon.png" alt="Know My Bike" width={size} height={size} className={`shrink-0 rounded-[22%] dark:ring-1 dark:ring-white/15 ${className}`} />
}
