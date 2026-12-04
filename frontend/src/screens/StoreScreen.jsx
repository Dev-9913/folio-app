import React, { useState, useCallback, useMemo, useEffect } from 'react'
import {
  View, Text, FlatList, ScrollView, StyleSheet, useWindowDimensions, ActivityIndicator, Pressable, Keyboard,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useNavigation } from '@react-navigation/native'
import { Feather } from '@expo/vector-icons'
import AsyncStorage from '@react-native-async-storage/async-storage'
import {
  useStoreFeatured, useStoreBooks,
  useStoreSubjects, useCatalogStatus,
} from '../hooks/useStore'
import { colors, fonts, type, radius, shadow, coverUrl } from '../theme'
import {
  PressableScale, Chip, SearchField, Sheet, Button, BookCover, SectionHeader,
  EmptyState, Skeleton, IconButton,
} from '../components/ui'

const SORT_OPTIONS = [
  { label: 'A–Z',     value: 'title'   },
  { label: 'Popular', value: 'popular' },
  { label: 'Newest',  value: 'newest'  },
]
const RECENT_KEY = 'folio_recent_searches'
// Normalise a query: trim, collapse spaces, drop punctuation and accents so
// "Pride & Prejudice" and "pride prejudice" hit the same results.
const stripAccents = (q) => { try { return q.normalize('NFKD').replace(/[\u0300-\u036f]/g, '') } catch { return q } }
const normalizeQuery = (q) =>
  stripAccents(q).replace(/[.,!?;:"“”‘’()[\]{}&/\_*+#@]/g, ' ').replace(/\s+/g, ' ').trim()
const PRICE_OPTIONS = [
  { label: 'All',  value: ''      },
  { label: 'Free', value: 'false' },
  { label: 'Paid', value: 'true'  },
]

// ── Price badge on covers ─────────────────────────────────────────────────────
function PriceBadge({ book }) {
  return (
    <View style={[st.badge, book.isPaid ? st.badgePaid : st.badgeFree]}>
      <Text style={[st.badgeText, book.isPaid && { color: colors.onPrimary }]}>
        {book.isPaid ? `₹${(book.price ?? 0) / 100}` : 'FREE'}
      </Text>
    </View>
  )
}

const StoreCard = React.memo(({ book, onPress, width }) => (
  <PressableScale onPress={() => onPress(book)} style={{ width }} accessibilityLabel={`${book.title} by ${book.author}`}>
    <BookCover
      uri={coverUrl(book.coverUrl, Math.round(width * 2.2))}
      title={book.title}
      author={book.author}
      width={width}
      color={colors.card}
      style={shadow.card}
    >
      <PriceBadge book={book} />
    </BookCover>
    <Text style={st.cardTitle} numberOfLines={2}>{book.title}</Text>
    <Text style={st.cardAuthor} numberOfLines={1}>{book.author}</Text>
  </PressableScale>
))

// ── Horizontal shelf row ──────────────────────────────────────────────────────
const SectionRow = React.memo(({ title, icon, books, isLoading, onBookPress, onSeeAll, cardW }) => {
  const renderItem = useCallback(({ item }) => <StoreCard book={item} onPress={onBookPress} width={cardW} />, [onBookPress, cardW])
  if (!isLoading && (!books || books.length === 0)) return null
  return (
    <View style={{ marginTop: 26 }}>
      <SectionHeader
        title={title}
        icon={icon ? <Feather name={icon} size={17} color={colors.primary} /> : null}
        right={onSeeAll ? 'See all' : null}
        onRightPress={onSeeAll}
      />
      {isLoading ? (
        <View style={{ flexDirection: 'row', gap: 14, paddingHorizontal: 20 }}>
          {[0, 1, 2].map((i) => <Skeleton key={i} width={cardW} height={cardW * 1.5} />)}
        </View>
      ) : (
        <FlatList
          data={books}
          keyExtractor={(b) => b.id}
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ paddingHorizontal: 20, gap: 14 }}
          renderItem={renderItem}
          initialNumToRender={4}
          maxToRenderPerBatch={4}
          windowSize={3}
          removeClippedSubviews
        />
      )}
    </View>
  )
})

const GenreRow = React.memo(({ subject, onBookPress, onSeeAll, cardW }) => {
  const { data, isLoading } = useStoreBooks({ subject, sort: 'popular', page: 1 })
  return (
    <SectionRow title={subject} books={data?.results} isLoading={isLoading} onBookPress={onBookPress} onSeeAll={onSeeAll} cardW={cardW} />
  )
})

// ── Store ─────────────────────────────────────────────────────────────────────
export default function StoreScreen() {
  const nav = useNavigation()
  const { width } = useWindowDimensions()

  const [searchInput, setSearchInput] = useState('')
  const [search,      setSearch]      = useState('')
  const [activeGenre, setActiveGenre] = useState('')
  const [paidFilter,  setPaidFilter]  = useState('')
  const [sort,        setSort]        = useState('title')
  const [browseAll,   setBrowseAll]   = useState(false) // "See all" without other filters
  const [page,        setPage]        = useState(1)
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [searchFocused, setSearchFocused] = useState(false)
  const [recent, setRecent] = useState([])
  // Draft values while the filter sheet is open
  const [draft, setDraft] = useState({ paid: '', sort: 'title', genre: '' })

  const { data: featured,    isLoading: featuredLoading } = useStoreFeatured()
  const { data: subjects }                                = useStoreSubjects()
  const { data: catalogStatus }                           = useCatalogStatus()

  const isFiltering = search.length > 0 || !!activeGenre || !!paidFilter || browseAll
  const { data: filteredData, isLoading: filterLoading, isFetching } = useStoreBooks({
    search, page, subject: activeGenre, isPaid: paidFilter, sort,
  })

  const top4Genres = useMemo(() => (subjects || []).slice(0, 4).map((s) => s.name), [subjects])
  const activeFilterCount = (activeGenre ? 1 : 0) + (paidFilter ? 1 : 0) + (sort !== 'title' ? 1 : 0)

  // Recent searches (persisted)
  useEffect(() => {
    AsyncStorage.getItem(RECENT_KEY).then((v) => v && setRecent(JSON.parse(v))).catch(() => {})
  }, [])
  const remember = useCallback((q) => {
    if (q.length < 2) return
    setRecent((prev) => {
      const next = [q, ...prev.filter((x) => x.toLowerCase() !== q.toLowerCase())].slice(0, 6)
      AsyncStorage.setItem(RECENT_KEY, JSON.stringify(next)).catch(() => {})
      return next
    })
  }, [])
  const clearRecent = () => { setRecent([]); AsyncStorage.removeItem(RECENT_KEY).catch(() => {}) }

  // Search as you type (debounced; 2+ characters)
  useEffect(() => {
    const q = normalizeQuery(searchInput)
    if (q.length === 1) return
    const t = setTimeout(() => { setPage(1); setSearch(q) }, 350)
    return () => clearTimeout(t)
  }, [searchInput])

  const GUTTER = 14
  const gridW = Math.floor((Math.min(width, 640) - 40 - GUTTER * 2) / 3)

  const handleSearch = useCallback(() => {
    const q = normalizeQuery(searchInput)
    setPage(1); setSearch(q); remember(q); Keyboard.dismiss()
  }, [searchInput, remember])
  const handleClearSearch = useCallback(() => { setSearchInput(''); setSearch(''); setPage(1) }, [])
  const pickRecent = (q) => { setSearchInput(q); setSearch(q); setPage(1); remember(q); Keyboard.dismiss() }
  const handleBookPress = useCallback((book) => {
    if (search) remember(search) // a query that led to a tap is worth keeping
    nav.navigate('StoreBookDetail', { book })
  }, [nav, search, remember])

  const seeAll = useCallback((opts) => {
    setSort(opts.sort ?? 'popular')
    if (opts.genre) setActiveGenre(opts.genre)
    setBrowseAll(true)
    setPage(1)
  }, [])

  const handleClearAll = useCallback(() => {
    setSearchInput(''); setSearch('')
    setActiveGenre(''); setPaidFilter('')
    setSort('title');   setPage(1); setBrowseAll(false)
  }, [])

  const openFilters = () => { setDraft({ paid: paidFilter, sort, genre: activeGenre }); setFiltersOpen(true) }
  const applyFilters = () => {
    setPaidFilter(draft.paid); setSort(draft.sort); setActiveGenre(draft.genre); setPage(1)
    setBrowseAll(draft.sort !== 'title' && !draft.paid && !draft.genre)
    setFiltersOpen(false)
  }
  const removeFilter = (key) => {
    setPage(1)
    if (key === 'search') handleClearSearch()
    if (key === 'genre') setActiveGenre('')
    if (key === 'paid') setPaidFilter('')
    if (key === 'sort') { setSort('title'); setBrowseAll(false) }
  }
  const activePills = [
    search && { key: 'search', label: `“${search}”` },
    activeGenre && { key: 'genre', label: activeGenre },
    paidFilter && { key: 'paid', label: paidFilter === 'true' ? 'Paid' : 'Free' },
    sort !== 'title' && { key: 'sort', label: SORT_OPTIONS.find((o) => o.value === sort)?.label },
  ].filter(Boolean)
  const draftChanged = draft.paid !== paidFilter || draft.sort !== sort || draft.genre !== activeGenre

  const totalPages = Math.max(1, Math.ceil((filteredData?.total ?? 0) / 20))

  // ── Catalog still being built on the server ──
  if (catalogStatus && !catalogStatus.seeded) {
    return (
      <SafeAreaView style={st.root} edges={['top']}>
        <View style={st.header}><Text style={type.h1}>Book Store</Text></View>
        <EmptyState
          icon="loader"
          title="Building the catalog…"
          subtitle={'Fetching 1,400+ books from Standard Ebooks.\nThis happens once — check back in about 30 seconds.'}
          style={{ flex: 1, justifyContent: 'center' }}
        />
      </SafeAreaView>
    )
  }

  return (
    <SafeAreaView style={st.root} edges={['top']}>
      <View style={st.header}>
        <Text style={type.h1}>Book Store</Text>
        <Text style={[type.caption, { marginTop: 3 }]}>
          {catalogStatus?.bookCount
            ? `${catalogStatus.bookCount.toLocaleString()} books · Standard Ebooks`
            : 'Standard Ebooks'}
        </Text>
      </View>

      {/* Search + filters */}
      <View style={st.searchRow}>
        <SearchField
          value={searchInput}
          onChangeText={setSearchInput}
          onSubmit={handleSearch}
          onClear={handleClearSearch}
          onFocus={() => setSearchFocused(true)}
          onBlur={() => setSearchFocused(false)}
          placeholder="Title or author"
          style={{ flex: 1 }}
          right={isFetching && search ? <ActivityIndicator size="small" color={colors.primary} /> : null}
        />
        <PressableScale onPress={openFilters} style={st.filterBtn} scaleTo={0.9} haptics accessibilityLabel="Filters and sort">
          <Feather name="sliders" size={18} color={colors.onPrimary} />
          {activeFilterCount > 0 && (
            <View style={st.filterCount}><Text style={st.filterCountText}>{activeFilterCount}</Text></View>
          )}
        </PressableScale>
      </View>

      {/* Recent searches while the field is focused and empty */}
      {searchFocused && !searchInput && recent.length > 0 && (
        <View style={st.recentBox}>
          <View style={st.recentHead}>
            <Text style={type.micro}>Recent searches</Text>
            <Pressable onPress={clearRecent} hitSlop={8}><Text style={st.clear}>Clear</Text></Pressable>
          </View>
          {recent.map((q) => (
            <Pressable key={q} onPress={() => pickRecent(q)} style={({ pressed }) => [st.recentRow, pressed && { opacity: 0.6 }]}>
              <Feather name="clock" size={14} color={colors.faint} />
              <Text style={st.recentText} numberOfLines={1}>{q}</Text>
              <Feather name="arrow-up-left" size={14} color={colors.faint} />
            </Pressable>
          ))}
        </View>
      )}

      {/* Applied filters — tap × to remove one */}
      {isFiltering && (
        <View style={st.activeFilters}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, paddingRight: 8 }} style={{ flex: 1 }}>
            {activePills.map((p) => (
              <PressableScale key={p.key} onPress={() => removeFilter(p.key)} style={st.pill} scaleTo={0.94} accessibilityLabel={`Remove ${p.label}`}>
                <Text style={st.pillText} numberOfLines={1}>{p.label}</Text>
                <Feather name="x" size={12} color={colors.primary} />
              </PressableScale>
            ))}
          </ScrollView>
          <PressableScale onPress={handleClearAll} hitSlop={8}>
            <Text style={st.clear}>Clear</Text>
          </PressableScale>
        </View>
      )}
      {isFiltering && filteredData && (
        <Text style={st.resultCount}>{filteredData.total.toLocaleString()} {filteredData.total === 1 ? 'book' : 'books'}</Text>
      )}

      {!isFiltering ? (
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 120 }}>
          <SectionRow
            title="Top Picks" icon="star"
            books={featured?.topPicks} isLoading={featuredLoading}
            onBookPress={handleBookPress} onSeeAll={() => seeAll({ sort: 'popular' })} cardW={gridW}
          />
          <SectionRow
            title="New Releases" icon="zap"
            books={featured?.newReleases} isLoading={featuredLoading}
            onBookPress={handleBookPress} onSeeAll={() => seeAll({ sort: 'newest' })} cardW={gridW}
          />
          {top4Genres.map((genre) => (
            <GenreRow key={genre} subject={genre} onBookPress={handleBookPress} onSeeAll={() => seeAll({ sort: 'popular', genre })} cardW={gridW} />
          ))}
        </ScrollView>
      ) : filterLoading || (isFetching && !filteredData) ? (
        <View style={{ padding: 20, flexDirection: 'row', flexWrap: 'wrap', gap: GUTTER }}>
          {[0, 1, 2, 3, 4, 5].map((i) => <Skeleton key={i} width={gridW} height={gridW * 1.5} />)}
        </View>
      ) : (
        <FlatList
          data={filteredData?.results ?? []}
          keyExtractor={(b) => b.id}
          numColumns={3}
          columnWrapperStyle={{ gap: GUTTER, paddingHorizontal: 20 }}
          contentContainerStyle={{ paddingTop: 8, paddingBottom: 120, gap: 20 }}
          showsVerticalScrollIndicator={false}
          renderItem={({ item }) => <StoreCard book={item} onPress={handleBookPress} width={gridW} />}
          initialNumToRender={9}
          maxToRenderPerBatch={9}
          windowSize={5}
          removeClippedSubviews
          ListEmptyComponent={
            <EmptyState icon="search" title="No books found" subtitle="Try a different search or clear the filters." />
          }
          ListFooterComponent={
            filteredData?.results?.length > 0 ? (
              <View style={st.pagination}>
                <IconButton name="chevron-left" variant="filled" disabled={page === 1} onPress={() => setPage((p) => Math.max(1, p - 1))} accessibilityLabel="Previous page" />
                <View style={{ alignItems: 'center' }}>
                  <Text style={type.label}>Page {page} of {totalPages}</Text>
                  {isFetching && <ActivityIndicator size="small" color={colors.primary} style={{ marginTop: 4 }} />}
                </View>
                <IconButton name="chevron-right" variant="filled" disabled={!filteredData?.hasNext} onPress={() => setPage((p) => p + 1)} accessibilityLabel="Next page" />
              </View>
            ) : null
          }
        />
      )}

      {/* Filters sheet — nothing changes until Apply */}
      <Sheet
        visible={filtersOpen}
        onClose={() => setFiltersOpen(false)}
        title="Filter & sort"
        right={
          <Pressable onPress={() => setDraft({ paid: '', sort: 'title', genre: '' })} hitSlop={8}>
            <Text style={st.clear}>Reset</Text>
          </Pressable>
        }
      >
        <ScrollView style={{ flexShrink: 1 }} showsVerticalScrollIndicator={false}>
          <Text style={[type.micro, { marginBottom: 10 }]}>Sort by</Text>
          <View style={st.optionRow}>
            {SORT_OPTIONS.map((o) => (
              <Chip key={o.value} label={o.label} active={draft.sort === o.value} onPress={() => setDraft((d) => ({ ...d, sort: o.value }))} />
            ))}
          </View>
          <Text style={[type.micro, { marginTop: 20, marginBottom: 10 }]}>Price</Text>
          <View style={st.optionRow}>
            {PRICE_OPTIONS.map((o) => (
              <Chip key={o.label} label={o.label} active={draft.paid === o.value} onPress={() => setDraft((d) => ({ ...d, paid: o.value }))} />
            ))}
          </View>
          <Text style={[type.micro, { marginTop: 20, marginBottom: 10 }]}>Genre</Text>
          <View style={[st.optionRow, { paddingBottom: 8 }]}>
            <Chip label="Any" active={!draft.genre} onPress={() => setDraft((d) => ({ ...d, genre: '' }))} />
            {(subjects || []).map(({ name }) => (
              <Chip
                key={name}
                label={name}
                active={draft.genre === name}
                onPress={() => setDraft((d) => ({ ...d, genre: d.genre === name ? '' : name }))}
              />
            ))}
          </View>
        </ScrollView>
        <View style={st.sheetFooter}>
          <Button title="Cancel" variant="secondary" style={{ flex: 1 }} onPress={() => setFiltersOpen(false)} />
          <Button title={draftChanged ? 'Apply filters' : 'Done'} icon="check" style={{ flex: 2 }} onPress={applyFilters} />
        </View>
      </Sheet>
    </SafeAreaView>
  )
}

const st = StyleSheet.create({
  root:   { flex: 1, backgroundColor: colors.background },
  header: { paddingHorizontal: 20, paddingTop: 10, paddingBottom: 14 },

  searchRow: { flexDirection: 'row', gap: 10, paddingHorizontal: 20, alignItems: 'center' },
  filterBtn: {
    width: 48, height: 48, borderRadius: radius.md, backgroundColor: colors.primary,
    alignItems: 'center', justifyContent: 'center',
  },
  filterCount: {
    position: 'absolute', top: -5, right: -5, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4,
    backgroundColor: colors.text, alignItems: 'center', justifyContent: 'center',
  },
  filterCountText: { fontFamily: fonts.bold, fontSize: 10, color: colors.background },

  activeFilters: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 20, paddingTop: 12 },
  pill: {
    flexDirection: 'row', alignItems: 'center', gap: 6, height: 30, paddingHorizontal: 12,
    borderRadius: radius.pill, backgroundColor: colors.primaryDim, borderWidth: 1, borderColor: colors.primaryLine,
  },
  pillText: { fontFamily: fonts.medium, color: colors.primary, fontSize: 12, maxWidth: 160 },
  resultCount: { fontFamily: fonts.body, color: colors.muted, fontSize: 12, paddingHorizontal: 20, paddingTop: 10, paddingBottom: 2 },
  clear: { fontFamily: fonts.semibold, color: colors.primary, fontSize: 13 },

  recentBox: {
    marginHorizontal: 20, marginTop: 10, padding: 14, paddingBottom: 6,
    backgroundColor: colors.surface, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border,
  },
  recentHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 },
  recentRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10 },
  recentText: { flex: 1, fontFamily: fonts.body, fontSize: 14, color: colors.textSoft },
  sheetFooter: {
    flexDirection: 'row', gap: 10, paddingTop: 14, marginTop: 6,
    borderTopWidth: 1, borderTopColor: colors.hairline,
  },

  cardTitle:  { fontFamily: fonts.medium, color: colors.text, fontSize: 12.5, lineHeight: 16, marginTop: 8 },
  cardAuthor: { fontFamily: fonts.body, color: colors.muted, fontSize: 11, marginTop: 2 },

  badge: { position: 'absolute', bottom: 6, right: 6, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 3 },
  badgeFree: { backgroundColor: colors.success },
  badgePaid: { backgroundColor: colors.primary },
  badgeText: { fontFamily: fonts.bold, color: '#FFFFFF', fontSize: 9.5, letterSpacing: 0.4 },

  pagination: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingTop: 12 },
  optionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
})
