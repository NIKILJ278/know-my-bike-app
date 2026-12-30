/** The logo's lettering on one line, for black bars. The white words vanish on a light page. */
export default function Wordmark({ height = 26, className = '' }) {
  return <img src="/logo-line.png" alt="Know My Bike" height={height} style={{ height }} className={`w-auto ${className}`} />
}
