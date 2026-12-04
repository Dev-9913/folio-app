import { File, Directory, Paths } from 'expo-file-system'
import * as Crypto from 'expo-crypto'
import AsyncStorage from '@react-native-async-storage/async-storage'

// ── User scoping ──────────────────────────────────────────────────────────────
// CRITICAL: every user on the same device must have an isolated library.
// initBookStore(clerkId) must be called on sign-in (and with null on sign-out)
// before any read/write touches AsyncStorage — see App.jsx UserSyncBridge.
let _userId = null

export function initBookStore(clerkId) {
  _userId = clerkId ?? null
}

function getBooksKey() {
  // Falls back to an "anonymous" bucket only if something reads before
  // sign-in resolves — should never persist real data under this key.
  return _userId ? `folio_books_${_userId}` : 'folio_books_anonymous'
}

// ── Paths ─────────────────────────────────────────────────────────────────────
// Pass Paths.document directly as the first argument, followed by the folder name
function booksDir()        { return new Directory(Paths.document, 'books') }
function coversDir()       { return new Directory(Paths.document, 'covers') }

// You can chain off the directory object, or pass multiple segments
function epubFile(bookId)  { return new File(Paths.document, 'books', `${bookId}.epub`) }
function coverFile(bookId) { return new File(Paths.document, 'covers', `${bookId}.jpg`) }

function ensureDir(dir) {
  if (!dir.exists) dir.create()
}

// ── File existence check (sync) ───────────────────────────────────────────────
export function epubUri(bookId) { return epubFile(bookId).uri }

export function epubExists(bookId) {
  try { return epubFile(bookId).exists } catch { return false }
}

// ── AsyncStorage ──────────────────────────────────────────────────────────────
export async function getAllBooks() {
  const raw = await AsyncStorage.getItem(getBooksKey())
  return raw ? JSON.parse(raw) : []
}

export async function saveBook(meta) {
  const existing = await getAllBooks()
  const updated  = [meta, ...existing.filter(b => b.id !== meta.id)]
  await AsyncStorage.setItem(getBooksKey(), JSON.stringify(updated))
}

export async function updateBookMeta(bookId, updates) {
  const existing = await getAllBooks()
  const updated  = existing.map(b => b.id === bookId ? { ...b, ...updates } : b)
  await AsyncStorage.setItem(getBooksKey(), JSON.stringify(updated))
}

export async function deleteBook(bookId) {
  const existing = await getAllBooks()
  await AsyncStorage.setItem(getBooksKey(), JSON.stringify(existing.filter(b => b.id !== bookId)))
  try { epubFile(bookId).delete()  } catch {}
  try { coverFile(bookId).delete() } catch {}
  try { await AsyncStorage.removeItem(`folio_locs_${bookId}`) } catch {}
}

// Free up space: delete only the EPUB file. The book stays in the library
// (progress, highlights, shelves untouched) and re-downloads on next open.
export async function removeEpubFile(bookId) {
  try { epubFile(bookId).delete() } catch {}
  try { await AsyncStorage.removeItem(`folio_locs_${bookId}`) } catch {}
}

// Standard Ebooks download URL for a catalog slug ("author/title[/translator]")
export function seEpubUrl(slug) {
  return `https://standardebooks.org/ebooks/${slug}/downloads/${slug.split('/').join('_')}.epub`
}

export async function clearAllBooks() {
  await AsyncStorage.removeItem(getBooksKey())
}

// ── EPUB file ─────────────────────────────────────────────────────────────────
export async function saveEpub(bookId, sourceUri) {
  ensureDir(booksDir())
  const src  = new File(sourceUri)
  const dest = epubFile(bookId)

  // FIX: delete destination first if it already exists.
  // expo-file-system SDK 54 copy() throws if destination exists — unlike the
  // legacy copyAsync which silently overwrites. This happens when:
  // 1. Same book uploaded by two different accounts on the same device
  // 2. Book re-uploaded after a failed previous attempt
  if (dest.exists) {
    dest.delete()
  }

  src.copy(dest)
  return dest.uri
}



export function getEpubPath(bookId) {
  return epubFile(bookId).uri
}

export async function readEpubBase64(bookId) {
  const file = epubFile(bookId)
  if (!file.exists) throw new Error(`EPUB not found: ${file.uri}`)
  
  // Use the native base64 method available in SDK 54
  const base64 = await file.base64()
  return base64.replace(/^data:[^;]+;base64,/, '')
}

// ── Cover image ───────────────────────────────────────────────────────────────
export async function saveCoverFromDataUrl(bookId, dataUrl) {
  try {
    ensureDir(coversDir())
    const base64 = dataUrl.replace(/^data:image\/[a-z+]+;base64,/, '')
    const bytes  = base64ToUint8Array(base64)
    const file   = coverFile(bookId)
    file.write(bytes)
    await updateBookMeta(bookId, { coverUri: file.uri })
    return file.uri
  } catch (e) {
    console.error('Failed to save cover:', e)
    return null
  }
}

export function getCoverPath(bookId) {
  return coverFile(bookId).uri
}

// ── Book IDs ──────────────────────────────────────────────────────────────────
// books.id is a GLOBAL primary key in Postgres (VarChar 16). IDs must therefore
// be unique per user: two users with the same EPUB or the same store book must
// get different IDs, otherwise the second user's register/progress/highlights
// are rejected. Every ID is sha256(clerkId + ':' + seed), first 16 hex chars.
// Same user + same seed → same ID on every device, so cross-device sync holds.
async function sha16(input) {
  const hash = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, input)
  return hash.slice(0, 16)
}

function requireUserId() {
  if (!_userId) throw new Error('Not signed in — cannot create a book ID')
  return _userId
}

// Store (Standard Ebooks) book → ID from the full slug, so two books by the
// same author can never collide (the old truncated-slug IDs did).
export async function storeBookId(slug) {
  return sha16(`${requireUserId()}:store:${slug}`)
}

// Uploaded EPUB → ID from the first ~64KB of the file.
// Returns { id, legacyId }: legacyId is the pre-per-user ID (content hash
// only), used to recognise books uploaded before this change so they aren't
// added a second time.
export async function hashEpubFile(uri) {
  const file   = new File(uri)
  const base64 = await file.base64()
  const raw    = base64.replace(/^data:[^;]+;base64,/, '')
  // Hash first ~64KB (87380 base64 chars ≈ 65536 bytes)
  const chunk  = raw.slice(0, 87380)
  const [id, legacyId] = await Promise.all([
    sha16(`${requireUserId()}:upload:${chunk}`),
    sha16(chunk),
  ])
  return { id, legacyId }
}

// Find a store book already in this user's local library — by its slug
// (covers books saved under old-style IDs) or by its current ID.
export async function findStoreBook(slug) {
  const [books, id] = await Promise.all([getAllBooks(), storeBookId(slug)])
  return books.find(b => b.seSlug === slug) || books.find(b => b.id === id) || null
}

export async function getBookLocations(bookId) {
  try {
    return await AsyncStorage.getItem(`folio_locs_${bookId}`)
  } catch {
    return null
  }
}

export async function saveBookLocations(bookId, locations) {
  try {
    await AsyncStorage.setItem(`folio_locs_${bookId}`, locations)
  } catch {}
}

// ── Download EPUB from URL (lazy load on first open) ─────────────────────────
// Called by useOpenBook when user taps a cloud-synced book that hasn't been
// ── Standard Ebooks download links ────────────────────────────────────────────
// SE no longer serves the EPUB at /downloads/<file>.epub directly: that URL
// returns a small "thank you" page whose <meta refresh> points at the same
// file with a single-use ?download-token=… . Browsers follow it silently;
// we have to do it ourselves. Non-SE URLs (e.g. Supabase signed URLs) pass
// through unchanged. Call this right before each download — tokens are
// one-shot, so never cache or reuse the result.
export async function resolveEpubDownloadUrl(url) {
  if (!/^https?:\/\/(www\.)?standardebooks\.org\//i.test(url)) return url
  const clean = url.replace(/[?&]source=download\b/, '').replace(/\?$/, '')
  try {
    const res = await fetch(clean, { headers: { Accept: 'text/html,application/xhtml+xml' } })
    const type = res.headers.get('content-type') || ''
    if (type.includes('epub') || type.includes('octet-stream')) return clean // served directly
    const html = await res.text()
    const m = html.match(/http-equiv=["']refresh["'][^>]*content=["'][^"']*url=([^"']+)["']/i)
      || html.match(/href=["']([^"']*download-token=[^"']+)["']/i)
    if (!m) return clean
    const next = m[1].replace(/&amp;/g, '&')
    return next.startsWith('http') ? next : `https://standardebooks.org${next.startsWith('/') ? '' : '/'}${next}`
  } catch {
    return clean
  }
}

// downloaded yet. Downloads from Supabase Storage signed URL or SE CDN.
// Returns the local URI of the saved file.
// Fetch a URL into memory with progress + cancel. XHR (not File.downloadFileAsync)
// because only XHR reports bytes as they arrive. EPUBs are a few MB, so holding
// one in memory is fine.
function xhrDownload(url, { headers, onProgress, onStart } = {}) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('GET', url)
    xhr.responseType = 'arraybuffer'
    for (const k in headers || {}) { try { xhr.setRequestHeader(k, headers[k]) } catch {} }
    xhr.onprogress = (e) => onProgress?.(e.loaded, e.lengthComputable ? e.total : 0)
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) resolve(new Uint8Array(xhr.response))
      else reject(new Error(`Download failed: HTTP ${xhr.status}`))
    }
    xhr.onerror = () => reject(new Error('Download failed — check your connection'))
    xhr.ontimeout = () => reject(new Error('Download timed out'))
    xhr.onabort = () => { const e = new Error('Download cancelled'); e.cancelled = true; reject(e) }
    xhr.timeout = 5 * 60 * 1000
    onStart?.(() => xhr.abort())   // hand the caller an abort function
    xhr.send()
  })
}

export async function downloadEpubFromUrl(bookId, url, { headers, onProgress, onStart, onPhase } = {}) {
  const dest = epubFile(bookId)
  if (dest.exists) return dest.uri  // already on device — return immediately

  ensureDir(booksDir())

  onPhase?.('resolving')
  const target = await resolveEpubDownloadUrl(url)   // fresh SE token if needed
  onPhase?.('downloading')
  const bytes = await xhrDownload(target, {
    headers: {
      Accept: 'application/epub+zip,application/octet-stream,*/*',
      ...headers,
    },
    onProgress,
    onStart,
  })

  // Validate ZIP magic bytes (PK\x03\x04) — catches HTML pages served as 200
  if (bytes.length < 1000 || bytes[0] !== 0x50 || bytes[1] !== 0x4B) {
    throw new Error('Downloaded file is not a valid EPUB.')
  }

  // Write to cache, then move into the library — a half-written file never
  // sits where the reader looks.
  onPhase?.('saving')
  const tmp = new File(Paths.cache, `${bookId}_dl.epub`)
  if (tmp.exists) tmp.delete()
  tmp.create()
  tmp.write(bytes)
  if (dest.exists) dest.delete()
  tmp.move(dest)
  return dest.uri
}

// ── Helpers ───────────────────────────────────────────────────────────────────
function base64ToUint8Array(base64) {
  const binary = atob(base64)
  const bytes  = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

const COVER_COLORS = [
  '#2D3561','#8B3A3A','#2D6B4F',
  '#4A3728','#3D2D6B','#6B4A2D',
  '#284A3D','#6B2D4A',
]
export const randomCoverColor = () =>
  COVER_COLORS[Math.floor(Math.random() * COVER_COLORS.length)]