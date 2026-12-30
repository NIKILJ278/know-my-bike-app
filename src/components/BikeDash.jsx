import { useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { useBikes } from '../context/BikeContext'
import { removeBikePhotos, uploadBikePhoto } from '../lib/files'
import { pickPhoto } from '../lib/pickPhoto'
import { formatOdometer } from '../lib/odometer'
import Odometer from './Odometer.jsx'
import { CameraIcon, ChevronDownIcon } from './icons/Icon.jsx'

/** The bike's photo, with its two dashboard figures underneath. */
export default function BikeDash({ bike, mileage, onOdometer, onMileage, onSwitch }) {
  const { user } = useAuth()
  const { updateBike, isOwner } = useBikes()
  const [uploading, setUploading] = useState(false)
  const [photoError, setPhotoError] = useState('')

  const choosePhoto = async () => {
    setPhotoError('')
    let file
    try {
      file = await pickPhoto()
    } catch (err) {
      if (err.code === 'unreadable-photo') setPhotoError(err.message) // otherwise the rider just cancelled
      return
    }
    setUploading(true)
    try {
      const old = bike.photo_url
      const photo_url = await uploadBikePhoto(user.id, file)
      const { error } = await updateBike(bike.id, { photo_url })
      await removeBikePhotos([error ? photo_url : old])
      if (error) throw error
    } catch {
      setPhotoError('Photo not saved. Try again.')
    }
    setUploading(false)
  }

  const estimate = mileage?.estimate?.kmpl
  const average = bike.avg_mileage || estimate
  const isEstimate = !bike.avg_mileage && !!estimate

  return (
    <section aria-label={bike.name} className="bg-ink text-white">
      <div className="px-4 pt-2 pb-1">
        <h1 className="text-[1.75rem] leading-none font-display font-semibold">
          <button onClick={onSwitch} className="tap max-w-full flex items-center gap-1 py-1">
            <span className="truncate">{bike.name}</span>
            <ChevronDownIcon size={24} className="shrink-0" />
            <span className="sr-only">Switch bike</span>
          </button>
        </h1>
        {bike.make && bike.make !== bike.name && <p className="text-[15px] text-white/75 truncate">{bike.make}</p>}
      </div>
      {bike.photo_url && (
        <div className="relative mt-3">
          <img src={bike.photo_url} alt={bike.name} className="w-full h-60 object-cover" />
          {isOwner && (
            <button onClick={choosePhoto} disabled={uploading} aria-label="Change photo" className="tap absolute bottom-3 right-3 w-11 h-11 rounded-lg bg-black/60 flex items-center justify-center">
              {uploading ? <span className="text-sm">…</span> : <CameraIcon size={20} />}
            </button>
          )}
        </div>
      )}
      <div className="flex items-end justify-between gap-3 px-4 pt-5 pb-4">
        <button onClick={onOdometer} aria-label={`Odometer ${formatOdometer(bike)}. Update`} className="tap text-left">
          <Odometer km={bike.odometer_km} />
          <span className="block text-sm text-white/75 mt-2">{bike.odometer_estimated ? 'km, estimated from GPS' : 'km on the odometer'}</span>
        </button>
        <button onClick={onMileage} className="tap text-right">
          <span className="block font-display font-semibold text-[2.125rem] leading-[2.75rem] tabular-nums">{average ? `${isEstimate ? '≈ ' : ''}${average}` : '–'}</span>
          <span className="block text-sm text-white/75 mt-2">{isEstimate ? 'km/l, estimated' : 'km/l average'}</span>
        </button>
      </div>
      {!bike.photo_url && isOwner && (
        <button onClick={choosePhoto} disabled={uploading} className="tap w-full border-t border-white/15 px-4 h-12 flex items-center gap-2.5 text-[15px]">
          <CameraIcon /> {uploading ? 'Uploading…' : 'Add a photo of your bike'}
        </button>
      )}
      {photoError && <p role="alert" className="px-4 pb-3 text-sm text-[#FF8A80]">{photoError}</p>}
    </section>
  )
}
