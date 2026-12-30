import { useEffect, useState } from 'react'
import { useBikes } from '../context/BikeContext'
import { useTable } from '../hooks/useTable'
import Sheet from '../components/Sheet.jsx'
import Empty from '../components/Empty.jsx'
import { BackHeader } from '../components/Header.jsx'
import ConfirmDialog from '../components/ConfirmDialog.jsx'
import { removeVaultFiles, signVaultFiles } from '../lib/files'
import AddDocumentModal from '../components/modals/AddDocumentModal.jsx'
import { daysUntil, formatDay } from '../lib/format'
import { ShieldIcon, DocumentIcon, LeafIcon, IdCardIcon, FolderIcon, ChevronRightIcon } from '../components/icons/Icon.jsx'

const DOC_ICON = { Insurance: ShieldIcon, RC: DocumentIcon, PUC: LeafIcon, License: IdCardIcon, Other: FolderIcon }
export default function Vault() {
  const { activeBike, isOwner } = useBikes()
  const docs = useTable('documents', activeBike?.id)
  const [showModal, setShowModal] = useState(false)
  const [viewing, setViewing] = useState(null)
  const [links, setLinks] = useState({})

  // The photos are private. Each visit asks for links that expire in minutes.
  const files = docs.rows.map((d) => d.file_url).filter(Boolean).join('\n')
  useEffect(() => {
    if (!files) return
    let active = true
    signVaultFiles(files.split('\n')).then((urls) => { if (active) setLinks(urls) })
    return () => { active = false }
  }, [files])

  const deleteDocument = async (doc) => {
    const { error } = await docs.remove(doc.id)
    if (!error) removeVaultFiles([doc.file_url])
    return { error }
  }

  if (!activeBike) return null

  if (!isOwner) {
    return (
      <>
        <BackHeader title="Vault" to="/" />
        <Empty title="Only the owner can open this">Papers for a shared bike stay private to its owner. Switch to your own bike in the Garage to see yours.</Empty>
      </>
    )
  }

  return (
    <>
      <BackHeader title="Vault" to="/">
        <button onClick={() => setShowModal(true)} className="tap h-11 text-link font-medium">Add</button>
      </BackHeader>

      <div className="px-4 py-4">
        <p className="text-muted mb-3">Papers for {activeBike.name}</p>
        {docs.rows.length === 0 ? (
          <Empty title="No papers yet" action={<button onClick={() => setShowModal(true)} className="btn-primary px-6 w-auto">Add a document</button>}>
            Keep photos of your RC, insurance, PUC and licence here, and get a reminder before they expire.
          </Empty>
        ) : (
          <div className="list">
            {docs.rows.map((d) => {
              const Icon = DOC_ICON[d.doc_type] || FolderIcon
              const { text, tone } = validity(d.expiry_date)
              return (
                <button key={d.id} type="button" onClick={() => setViewing(d)} className="row tap">
                  {links[d.file_url]
                    ? <img src={links[d.file_url]} alt="" className="w-14 h-14 rounded-lg object-cover shrink-0" />
                    : <span className="w-14 h-14 rounded-lg bg-ground flex items-center justify-center shrink-0"><Icon size={24} className="text-muted" /></span>}
                  <span className="flex-1 min-w-0">
                    <span className="block font-semibold">{d.doc_type}</span>
                    {d.doc_number && <span className="block text-sm text-muted truncate">{d.doc_number}</span>}
                    {text && <span className={`block text-sm ${tone}`}>{text}</span>}
                  </span>
                  <ChevronRightIcon />
                </button>
              )
            })}
          </div>
        )}
      </div>

      {viewing && <DocumentSheet doc={viewing} onClose={() => setViewing(null)} onDelete={deleteDocument} />}

      {showModal && (
        <AddDocumentModal bikeName={activeBike.name} onClose={() => setShowModal(false)} onSave={(row) => docs.add(row)} />
      )}
    </>
  )
}

function validity(expiry) {
  const left = daysUntil(expiry)
  if (left == null) return {}
  if (left < 0) return { text: `Expired ${formatDay(expiry)}`, tone: 'text-alert font-medium' }
  if (left <= 30) return { text: left === 0 ? 'Expires today' : `Expires in ${left} day${left === 1 ? '' : 's'}`, tone: 'text-link font-medium' }
  return { text: `Valid until ${formatDay(expiry)}`, tone: 'text-muted' }
}

function DocumentSheet({ doc, onClose, onDelete }) {
  const [url, setUrl] = useState(null)
  const [state, setState] = useState(doc.file_url ? 'loading' : 'none')
  const [confirming, setConfirming] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!doc.file_url) return
    let active = true
    signVaultFiles([doc.file_url]).then((urls) => {
      if (!active) return
      setUrl(urls[doc.file_url] || null)
      setState(urls[doc.file_url] ? 'ready' : 'failed')
    })
    return () => { active = false }
  }, [doc.file_url])

  const remove = async () => {
    setDeleting(true)
    const { error: deleteError } = await onDelete(doc)
    setDeleting(false)
    setConfirming(false)
    if (deleteError) return setError('Could not delete this document. Check your connection and try again.')
    onClose()
  }

  const details = [doc.doc_number, validity(doc.expiry_date).text].filter(Boolean).join(', ')
  return (
    <Sheet title={doc.doc_type} subtitle={details} onClose={onClose}>
      {state === 'ready' && <img src={url} alt={doc.doc_type} onError={() => setState('failed')} className="w-full rounded-2xl" />}
      {state !== 'ready' && (
        <p className="text-muted">
          {{ loading: 'Opening photo…', none: 'No photo was added.', failed: "Couldn't open the photo. Check your connection and try again." }[state]}
        </p>
      )}
      {error && <p role="alert" className="text-sm text-alert mt-4">{error}</p>}
      <button onClick={() => setConfirming(true)} className="tap w-full text-sm text-alert font-semibold mt-6 py-2">Delete document</button>
      {confirming && (
        <ConfirmDialog title={`Delete this ${doc.doc_type} document?`} message="The details and the photo are permanently removed." onCancel={() => setConfirming(false)} onConfirm={remove} busy={deleting} />
      )}
    </Sheet>
  )
}
