import { Capacitor } from '@capacitor/core'
import { Filesystem, Directory } from '@capacitor/filesystem'
import { Share } from '@capacitor/share'
import { safeFilename, toCSV } from './csv'

/**
 * Exports rows to CSV. On the native Android/iOS app this writes the file
 * to app storage and opens the native share sheet (a plain browser-style
 * download doesn't work inside a Capacitor WebView). In a regular browser
 * it falls back to a normal file download.
 */
export async function exportToCSV(name, rows) {
  if (!rows || rows.length === 0) return
  const filename = safeFilename(name)
  const csv = `\ufeff${toCSV(rows)}` // the mark tells Excel this is UTF-8, so notes in any language survive

  if (Capacitor.isNativePlatform()) {
    try {
      const result = await Filesystem.writeFile({
        path: filename,
        data: csv,
        directory: Directory.Cache,
        encoding: 'utf8',
      })
      await Share.share({
        title: filename,
        url: result.uri,
        dialogTitle: 'Export logbook',
      })
    } catch {
      // user cancelled the share sheet, or write failed — nothing else to do
    }
    return
  }

  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}
