import { useState } from 'react'
import Sheet from '../Sheet.jsx'
import { useAuth } from '../../context/AuthContext'
import { removeVaultFiles, uploadVaultFile } from '../../lib/files'
import { pickPhoto } from '../../lib/pickPhoto'

export const DOC_TYPES = ['Insurance', 'RC', 'PUC', 'License', 'Other']

export default function AddDocumentModal({ bikeName, onClose, onSave }) {
  const { user } = useAuth()
  const [type, setType] = useState('Insurance')
  const [number, setNumber] = useState('')
  const [expiry, setExpiry] = useState('')
  const [file, setFile] = useState(null)
  const [preview, setPreview] = useState(null)
  const [busy, setBusy] = useState(false)
  const [uploadPct, setUploadPct] = useState(0)
  const [error, setError] = useState('')

  const choosePhoto = async () => {
    setError('')
    try {
      const f = await pickPhoto()
      setFile(f)
      setPreview(URL.createObjectURL(f))
    } catch (err) {
      if (err.code === 'unreadable-photo') setError(err.message) // otherwise the rider just cancelled
    }
  }

  const submit = async (e) => {
    e.preventDefault()
    setError(''); setBusy(true)

    let file_url = null
    try {
      if (file) {
        setUploadPct(10)
        file_url = await uploadVaultFile(user.id, file)
        setUploadPct(100)
      }
    } catch (err) {
      setBusy(false)
      return setError(err.message || 'Photo upload failed. You can still save without it.')
    }

    const { error } = await onSave({ doc_type: type, doc_number: number, expiry_date: expiry || null, file_url })
    setBusy(false)
    if (error) {
      if (file_url) removeVaultFiles([file_url]) // don't leave a photo behind that no document points to
      return setError(error.message)
    }
    onClose()
  }

  return (
    <Sheet title="Add Document" subtitle={`For ${bikeName}`} onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-6">
        <div className="flex gap-2 overflow-x-auto -mx-1 px-1 pb-1">
          {DOC_TYPES.map((t) => (
            <button type="button" key={t} onClick={() => setType(t)}
              className={`chip ${type === t ? 'chip-on' : 'border-line'}`}>
              {t}
            </button>
          ))}
        </div>

        <div>
          <label className="block text-sm font-medium text-muted mb-2">Upload document photo</label>
          {preview ? (
            <button type="button" onClick={choosePhoto} className="relative w-full rounded-2xl overflow-hidden border border-line">
              <img src={preview} alt="Document preview" className="w-full h-44 object-cover" />
              <span className="absolute bottom-2 right-2 bg-black/70 text-white text-xs font-semibold px-2.5 py-1 rounded-full">Retake / choose another</span>
            </button>
          ) : (
            <button type="button" onClick={choosePhoto}
              className="tap w-full rounded-2xl border-2 border-dashed border-line py-8 flex flex-col items-center gap-2 text-muted">
              <CameraIcon />
              <span className="text-sm font-semibold">Take a photo or choose from gallery</span>
              <span className="text-xs text-muted">A photo of your RC, insurance, PUC or licence</span>
            </button>
          )}
          {busy && file && (
            <div className="h-1.5 rounded-full bg-line mt-3 overflow-hidden">
              <div className="h-full bg-accent transition-all" style={{ width: `${uploadPct}%` }} />
            </div>
          )}
        </div>

        <div>
          <label className="block text-sm font-medium text-muted mb-2">Document / policy number</label>
          <input className="input" placeholder="As printed on the document" value={number} onChange={(e) => setNumber(e.target.value)} />
        </div>
        <div>
          <label className="block text-sm font-medium text-muted mb-2">Expiry date</label>
          <input className="input" type="date" value={expiry} onChange={(e) => setExpiry(e.target.value)} />
          <p className="text-xs text-muted mt-1.5">We'll remind you a few days before this expires.</p>
        </div>
        {error && <p className="text-sm text-alert">{error}</p>}
        <button className="btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save Document'}</button>
      </form>
    </Sheet>
  )
}

function CameraIcon() {
  return (
    <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
      <circle cx="12" cy="13" r="4" />
    </svg>
  )
}
