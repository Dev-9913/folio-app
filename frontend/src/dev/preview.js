// ── Dev-only UI preview (web) ─────────────────────────────────────────────────
// Open the web build with ?preview=1 to browse the signed-in screens with
// sample data — no Clerk session or backend needed. Never active in a native
// build or in production (guarded by __DEV__ and the browser URL).

const SE = (slug) => `https://standardebooks.org/ebooks/${slug}/downloads/cover.jpg`

export const PREVIEW =
  __DEV__ &&
  typeof window !== 'undefined' &&
  typeof window.location?.search === 'string' &&
  /[?&]preview=1/.test(window.location.search)

const now = Date.now()
const ago = (h) => new Date(now - h * 3600_000).toISOString()

const LIBRARY = [
  { id: 'pv_wheels',  slug: 'h-g-wells/the-wheels-of-chance',      title: 'The Wheels of Chance', author: 'H. G. Wells',          progress: 2,   last: ago(1) },
  { id: 'pv_frank',   slug: 'mary-shelley/frankenstein',            title: 'Frankenstein',         author: 'Mary Shelley',         progress: 46,  last: ago(20) },
  { id: 'pv_dracula', slug: 'bram-stoker/dracula',                  title: 'Dracula',              author: 'Bram Stoker',          progress: 12,  last: ago(50) },
  { id: 'pv_scarlet', slug: 'arthur-conan-doyle/a-study-in-scarlet', title: 'A Study in Scarlet',   author: 'Arthur Conan Doyle',   progress: 0,   last: null },
  { id: 'pv_pride',   slug: 'jane-austen/pride-and-prejudice',      title: 'Pride and Prejudice',  author: 'Jane Austen',          progress: 100, last: ago(200) },
  { id: 'pv_time',    slug: 'h-g-wells/the-time-machine',           title: 'The Time Machine',     author: 'H. G. Wells',          progress: 0,   last: null },
]

const CATALOG = [
  ['jane-austen/pride-and-prejudice', 'Pride and Prejudice', 'Jane Austen', false],
  ['mary-shelley/frankenstein', 'Frankenstein', 'Mary Shelley', false],
  ['h-g-wells/the-island-of-doctor-moreau', 'The Island of Doctor Moreau', 'H. G. Wells', true],
  ['robert-louis-stevenson/treasure-island', 'Treasure Island', 'Robert Louis Stevenson', false],
  ['edgar-allan-poe/short-fiction', 'Short Fiction', 'Edgar Allan Poe', false],
  ['bram-stoker/dracula', 'Dracula', 'Bram Stoker', true],
  ['h-g-wells/the-time-machine', 'The Time Machine', 'H. G. Wells', false],
  ['arthur-conan-doyle/a-study-in-scarlet', 'A Study in Scarlet', 'Arthur Conan Doyle', false],
  ['oscar-wilde/the-picture-of-dorian-gray', 'The Picture of Dorian Gray', 'Oscar Wilde', false],
].map(([id, title, author, isPaid]) => ({
  id, title, author, isPaid, price: isPaid ? 4900 : 0, coverUrl: SE(id),
  epubUrl: `https://standardebooks.org/ebooks/${id}/downloads/x.epub`,
}))

const SUBJECTS = ['Fiction', 'Adventure', 'Mystery', 'Science Fiction', 'Shorts', 'Nonfiction', 'Horror', 'Poetry']

// Seed the local library (AsyncStorage on web = localStorage) before first render
export function seedPreviewStorage() {
  if (!PREVIEW) return
  try {
    const books = LIBRARY.map((b) => ({
      id: b.id, title: b.title, author: b.author, coverUri: SE(b.slug),
      coverColor: '#2D3561', addedAt: ago(300), epubReady: true, seSlug: b.slug,
    }))
    window.localStorage.setItem('folio_books_anonymous', JSON.stringify(books))
  } catch {}
}

const routes = [
  [/^\/books$/, () => LIBRARY.map((b) => ({
    id: b.id, title: b.title, author: b.author, cloudSynced: true,
    lastReadAt: b.last, createdAt: ago(300), percentage: b.progress, cfi: null, last_read: b.last,
  }))],
  [/^\/books\/[^/]+\/highlights$/, () => [
    { id: 'h1', cfi: 'x', text: 'Beware; for I am fearless, and therefore powerful.' },
    { id: 'h2', cfi: 'y', text: 'Life, although it may only be an accumulation of anguish, is dear to me, and I will defend it.' },
  ]],
  [/^\/shelves$/, () => [{ id: 's1', name: 'Gothic Nights', bookIds: ['pv_frank', 'pv_dracula'] }]],
  [/^\/users\/me$/, () => ({ name: 'Alex Reader', email: 'alex@example.com' })],
  [/^\/highlights\/count$/, () => ({ count: 2 })],
  [/^\/store\/catalog\/status$/, () => ({ seeded: true, bookCount: 1541 })],
  [/^\/store\/subjects$/, () => SUBJECTS.map((name) => ({ name }))],
  [/^\/store\/featured$/, () => ({ topPicks: CATALOG.slice(0, 6), newReleases: CATALOG.slice(3, 9) })],
  [/^\/store\/books$/, () => ({ results: CATALOG, total: CATALOG.length, hasNext: false })],
  [/^\/store\/books\/(.+)$/, (m) => ({
    ...(CATALOG.find((b) => b.id === decodeURIComponent(m[1])) ?? CATALOG[1]),
    subjects: ['Horror', 'Science Fiction'],
    description: 'A groundbreaking gothic novel about a scientist who creates a sentient being, exploring themes of ambition, responsibility, and what it means to be human. Victor Frankenstein’s obsession with the secret of life leads him to build a creature from the dead — and then abandon it, with tragic consequences for everyone he loves.',
  })],
  [/^\/store\/purchases$/, () => [
    { id: 'p1', catalogBookId: 'h-g-wells/the-island-of-doctor-moreau', bookTitle: 'The Island of Doctor Moreau', bookAuthor: 'H. G. Wells', amountPaise: 4900, status: 'PAID', createdAt: ago(60 * 24 * 3) },
  ]],
  [/^\/chats$/, () => [
    { id: 'c1', title: 'What does “driver” mean?', last_message: 'What does “driver” mean here?', createdAt: ago(2) },
    { id: 'c2', title: 'Themes so far', last_message: 'What are the major themes?', createdAt: ago(30) },
  ]],
  [/^\/chats\/[^/]+\/messages$/, () => [
    { id: 'm1', role: 'user', content: 'Why does Victor run from the creature the moment it wakes?', createdAt: ago(2) },
    { id: 'm2', role: 'assistant', content: 'Up to this point Victor has seen only the idea of his creation, never the living result. When the creature opens its eyes, the beauty he imagined turns to horror and disgust, and he flees rather than face what he has made. That first rejection, not the act of creation itself, is the wound the rest of the novel keeps returning to.', createdAt: ago(2) },
  ]],
]

// axios adapter: answers from the table above, 404 for anything else
export function previewAdapter(config) {
  const path = (config.url || '').split('?')[0]
  for (const [re, fn] of routes) {
    const m = path.match(re)
    if (m) {
      return new Promise((resolve) => setTimeout(() => resolve({
        data: fn(m), status: 200, statusText: 'OK', headers: {}, config,
      }), 250))
    }
  }
  return Promise.reject({ response: { status: 404, data: { error: `preview: no mock for ${path}` } } })
}
