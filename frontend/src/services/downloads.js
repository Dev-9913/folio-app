// Store download manager — app-wide, not tied to any screen.
//
// • Leaving the book page does NOT cancel a download; it keeps going and the
//   library / book page pick its progress back up from this store.
// • Asking for a book that is already downloading (or queued) returns the same
//   job instead of starting a second copy.
// • At most MAX_ACTIVE downloads run at once; the rest wait in a queue.
// • Every job reports bytes, total, speed and ETA, and can be cancelled.
import { create } from 'zustand'
import * as api from './api'
import { queryClient } from '../lib/queryClient'
import { useUIStore } from '../stores/uiStore'
import {
  saveBook, epubExists, randomCoverColor, storeBookId, findStoreBook,
  downloadEpubFromUrl, epubUri,
} from '../utils/bookStore'

const MAX_ACTIVE = 2
const LIBRARY_KEY = ['books', 'library']

// jobs: { [slug]: { slug, title, status, loaded, total, speed, error, bookId } }
// status: queued → resolving → downloading → saving → done | error | cancelled
export const useDownloads = create(() => ({ jobs: {} }))

const promises = {}   // slug → Promise of the running/queued job
const aborters = {}   // slug → abort() for the in-flight request
const queue    = []   // slugs waiting for a free slot
let active = 0

const log = (...a) => console.log('[DOWNLOAD]', ...a)

const patch = (slug, changes) =>
  useDownloads.setState((s) => ({ jobs: { ...s.jobs, [slug]: { ...s.jobs[slug], ...changes } } }))

export const ACTIVE_STATUSES = ['queued', 'resolving', 'downloading', 'saving']
export const isActive = (job) => !!job && ACTIVE_STATUSES.includes(job.status)

/** Start (or join) the download of a Store book. Resolves to { bookId, alreadyOwned }. */
export function downloadStoreBook(book) {
  const { slug } = book
  if (promises[slug]) {                               // already running or queued
    log(`join existing job: ${slug}`)
    return promises[slug]
  }
  log(`queued: ${slug} (active ${active}/${MAX_ACTIVE}, waiting ${queue.length})`)

  patch(slug, { slug, title: book.title, status: 'queued', loaded: 0, total: 0, speed: 0, error: null })
  promises[slug] = new Promise((resolve, reject) => {
    queue.push({ book, resolve, reject })
    pump()
  }).finally(() => { delete promises[slug] })
  return promises[slug]
}

/** Cancel a queued or running download. */
export function cancelDownload(slug) {
  const i = queue.findIndex((q) => q.book.slug === slug)
  if (i >= 0) {
    const [q] = queue.splice(i, 1)
    log(`cancelled while queued: ${slug}`)
    const e = new Error('Download cancelled'); e.cancelled = true
    patch(slug, { status: 'cancelled' })
    q.reject(e)
    return
  }
  log(`cancel requested: ${slug}`)
  aborters[slug]?.()
}

/** Forget a finished/failed job (hides it from progress UI). */
export function dismissDownload(slug) {
  useDownloads.setState((s) => {
    const jobs = { ...s.jobs }
    delete jobs[slug]
    return { jobs }
  })
}

function pump() {
  while (active < MAX_ACTIVE && queue.length) {
    const next = queue.shift()
    active++
    run(next.book)
      .then(next.resolve, next.reject)
      .finally(() => { active--; pump() })
  }
}

async function run({ slug, epubUrl, title, author, coverUrl }) {
  const toast = useUIStore.getState().addToast
  const started = Date.now()
  log('──── START ────')
  log(`Target : ${title} — ${author ?? '?'}`)
  log(`Slug   : ${slug}`)
  log(`URL    : ${epubUrl}`)
  try {
    if (!epubUrl) throw new Error('No EPUB available for this book')

    // Reuse the ID of an existing library entry for this slug (keeps progress)
    const found  = await findStoreBook(slug)
    const bookId = found?.id ?? await storeBookId(slug)
    patch(slug, { bookId })
    log(`Book ID: ${bookId}${found ? ' (existing library entry)' : ' (new)'}`)

    if (found && epubExists(bookId)) {
      log('EPUB already on device — nothing to download')
      patch(slug, { status: 'done' })
      toast('Already in your library', 'info')
      return { bookId, alreadyOwned: true }
    }

    // Speed: bytes over a sliding ~1.5s window, refreshed at most 4×/second
    let samples = []
    let lastPaint = 0
    await downloadEpubFromUrl(bookId, epubUrl, {
      headers: { Referer: 'https://standardebooks.org/' },
      onStart: (abort) => { aborters[slug] = abort },
      onPhase: (status) => { log(`phase → ${status}`); patch(slug, { status }) },
      onProgress: (loaded, total) => {
        const now = Date.now()
        samples.push([now, loaded])
        samples = samples.filter(([t]) => now - t <= 1500)
        if (now - lastPaint < 250 && loaded !== total) return
        lastPaint = now
        const [t0, b0] = samples[0]
        const speed = now > t0 ? ((loaded - b0) * 1000) / (now - t0) : 0
        patch(slug, { loaded, total, speed })
      },
    })
    const { loaded, total } = useDownloads.getState().jobs[slug] ?? {}
    log(`saved file: ${formatBytes(total || loaded)} in ${((Date.now() - started) / 1000).toFixed(1)}s → ${epubUri(bookId)}`)

    await saveBook({
      id: bookId, title, author,
      coverColor: randomCoverColor(),
      coverUri: coverUrl || null,
      addedAt: new Date().toISOString(),
      seSlug: slug,
    })
    // seSlug lets other devices re-download from Standard Ebooks without a cloud copy
    log('registering with backend…')
    await api.registerBook(bookId, { title, author, seSlug: slug, coverUrl: coverUrl || undefined })
      .then(() => log('registered ✓'))
      .catch((e) => log(`register failed: ${e?.message || e?.error || e}`))

    patch(slug, { status: 'done' })
    queryClient.invalidateQueries({ queryKey: LIBRARY_KEY })
    toast(`“${title}” added to your library`, 'success')
    log(`──── DONE in ${((Date.now() - started) / 1000).toFixed(1)}s ────`)

    // Cloud copy in the background — lets other devices open it. Never blocks
    // the reader and never fails the download.
    backupToCloud(bookId)
    return { bookId, alreadyOwned: false }
  } catch (err) {
    log(`──── ${err.cancelled ? 'CANCELLED' : 'FAILED'}: ${err.message || err} ────`)
    if (err.cancelled) {
      patch(slug, { status: 'cancelled' })
      toast('Download cancelled', 'info')
    } else {
      patch(slug, { status: 'error', error: err.message || 'Download failed' })
      toast(err.message || 'Download failed', 'error')
    }
    throw err
  } finally {
    delete aborters[slug]
  }
}

async function backupToCloud(bookId) {
  try {
    const formData = new FormData()
    formData.append('epub', { uri: epubUri(bookId), type: 'application/epub+zip', name: `${bookId}.epub` })
    log(`cloud backup: uploading ${bookId}…`)
    await api.uploadEpub(bookId, formData)
    log(`cloud backup ✓ ${bookId}`)
  } catch (e) {
    log(`cloud backup failed for ${bookId}: ${e?.message || e?.error || e}`)
  }
}

// ── Formatting helpers for the UI ─────────────────────────────────────────────
export function formatBytes(n) {
  if (!n) return '0 KB'
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`
  return `${(n / (1024 * 1024)).toFixed(1)} MB`
}
export function formatSpeed(bps) {
  if (!bps) return '—'
  if (bps < 1024 * 1024) return `${Math.round(bps / 1024)} KB/s`
  return `${(bps / (1024 * 1024)).toFixed(1)} MB/s`
}
export function formatEta(job) {
  if (!job?.total || !job.speed) return ''
  const s = Math.max(0, Math.round((job.total - job.loaded) / job.speed))
  return s < 60 ? `${s}s left` : `${Math.ceil(s / 60)} min left`
}
