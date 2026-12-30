/** What a list says before it has anything in it. */
export default function Empty({ title, children, action }) {
  return (
    <div className="px-6 py-14 text-center">
      <p className="section-title">{title}</p>
      <p className="text-muted mt-1 max-w-xs mx-auto">{children}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  )
}
