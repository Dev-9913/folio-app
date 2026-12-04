import { useState, useCallback, useMemo } from "react";
import {
  View,
  Text,
  ScrollView,
  FlatList,
  TextInput,
  ActivityIndicator,
  Image,
  RefreshControl,
  Pressable,
  StyleSheet,
  useWindowDimensions,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import { Feather } from "@expo/vector-icons";
import { useNavigation, useFocusEffect } from "@react-navigation/native";
import { useQueryClient, useIsMutating } from "@tanstack/react-query";
import { useUser } from "@clerk/clerk-expo";
import {
  useLibrary, useOpenBook, useAddBookFromDevice, useDeleteBook, useRemoveDownload, canRedownload, bookKeys,
} from "../hooks/useBooks";
import { usePurchases } from "../hooks/useStore";
import { useDownloads, cancelDownload, isActive, formatBytes, formatSpeed } from "../services/downloads";
import {
  useShelves,
  useCreateShelf,
  useDeleteShelf,
  useAddBookToShelf,
  useRemoveBookFromShelf,
} from "../hooks/useShelves";
import { colors, fonts, type, radius, shadow, coverUrl } from "../theme";
import {
  PressableScale, IconButton, Chip, SearchField, Sheet, ConfirmDialog, BookCover,
  ProgressBar, SectionHeader, Avatar, EmptyState, FadeIn, Button, Skeleton, haptic,
} from "../components/ui";

const FILTERS = [
  { key: "all", label: "All" },
  { key: "reading", label: "Reading" },
  { key: "toread", label: "To Read" },
  { key: "finished", label: "Finished" },
];
const isFinished = (b) => (b.progress ?? 0) >= 98;
const isReading = (b) => (b.progress ?? 0) > 0 && !isFinished(b);

export default function HomeScreen() {
  const nav = useNavigation();
  const { user } = useUser();
  const { width } = useWindowDimensions();

  const [filter, setFilter] = useState("all");
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [shelfInput, setShelfInput] = useState({ open: false, name: "" });
  const [collapsedShelves, setCollapsed] = useState({});
  const [showAll, setShowAll] = useState(false); // grid instead of carousel
  const [bookMenu, setBookMenu] = useState(null); // { book } | null
  const [shelfConfirm, setShelfConfirm] = useState(null); // shelf to confirm delete
  const [bookConfirm, setBookConfirm] = useState(null); // book to confirm removal
  const [refreshing, setRefreshing] = useState(false);

  const qc = useQueryClient();
  const { data: books = [], isLoading: booksLoading } = useLibrary();
  const { data: shelves = [] } = useShelves();
  const isAdding = useIsMutating({ mutationKey: ["uploadBook"] }) > 0;

  // Silent background refetch whenever the tab regains focus
  useFocusEffect(
    useCallback(() => {
      qc.invalidateQueries({ queryKey: bookKeys.library() });
    }, [qc]),
  );

  const { pick } = useAddBookFromDevice();
  const openBook = useOpenBook();
  const createShelf = useCreateShelf();
  const deleteShelf = useDeleteShelf();
  const addBookToShelf = useAddBookToShelf();
  const removeFromShelf = useRemoveBookFromShelf();
  const deleteBook = useDeleteBook();
  const removeDownload = useRemoveDownload();
  const { data: purchases = [] } = usePurchases();
  const purchasedSlugs = useMemo(() => new Set(purchases.map((p) => p.catalogBookId)), [purchases]);
  const isPurchased = (b) => !!b?.seSlug && purchasedSlugs.has(b.seSlug);

  // Most recently read book (library is sorted by last read)
  const continueBook = books.find(isReading) ?? null;

  const visibleBooks = useMemo(() => {
    let list = books;
    if (filter === "reading") list = list.filter(isReading);
    else if (filter === "toread") list = list.filter((b) => !(b.progress > 0));
    else if (filter === "finished") list = list.filter(isFinished);
    const q = query.trim().toLowerCase();
    if (q) list = list.filter((b) => `${b.title} ${b.author}`.toLowerCase().includes(q));
    return list;
  }, [books, filter, query]);

  // 3-column grid sized to the screen
  const GUTTER = 14;
  const cardW = Math.floor((Math.min(width, 640) - 40 - GUTTER * 2) / 3);
  const railW = Math.round(Math.min(118, width * 0.3)); // carousel card width
  const heroW = width - 40;

  const onRefresh = async () => {
    setRefreshing(true);
    await qc.invalidateQueries({ queryKey: bookKeys.library() }).catch(() => {});
    setRefreshing(false);
  };

  // Open a book — downloads the EPUB first if it is only in the cloud
  const handleOpenBook = (book) => {
    if (book.epubReady === false && canRedownload(book)) {
      openBook.mutate(book, {
        onSuccess: ({ bookId }) => {
          const updated = books.find((b) => b.id === bookId) || book;
          nav.navigate("Reader", { book: { ...updated, epubReady: true } });
        },
      });
    } else {
      nav.navigate("Reader", { book });
    }
  };

  const handleCreateShelf = () => {
    if (!shelfInput.name.trim()) return;
    createShelf.mutate(shelfInput.name.trim(), {
      onSuccess: () => setShelfInput({ open: false, name: "" }),
    });
  };

  const toggleShelf = (shelfId, isOn) => {
    if (!bookMenu) return;
    haptic.tap();
    const vars = { shelfId, bookId: bookMenu.book.id };
    if (isOn) removeFromShelf.mutate(vars);
    else addBookToShelf.mutate(vars);
  };

  const confirmDeleteShelf = () => {
    if (!shelfConfirm) return;
    deleteShelf.mutate(shelfConfirm.id);
    setShelfConfirm(null);
  };

  const downloadingId = openBook.isPending ? openBook.variables?.id : null;
  const menuBook = bookMenu?.book ? books.find((b) => b.id === bookMenu.book.id) ?? bookMenu.book : null;

  return (
    <SafeAreaView style={st.root} edges={["top"]}>
      {/* ── Top bar ── */}
      <View style={st.topBar}>
        <Text style={st.logo}>Folio</Text>
        <View style={st.topActions}>
          <IconButton
            name={searchOpen ? "x" : "search"}
            accessibilityLabel={searchOpen ? "Close search" : "Search library"}
            onPress={() => { setSearchOpen((v) => !v); setQuery(""); }}
          />
          <PressableScale onPress={() => nav.navigate("Profile")} scaleTo={0.9} accessibilityLabel="Profile">
            <Avatar name={user?.firstName || user?.fullName} size={36} />
          </PressableScale>
        </View>
      </View>

      {searchOpen && (
        <FadeIn distance={-8} duration={200}>
          <SearchField
            value={query}
            onChangeText={setQuery}
            placeholder="Search your library…"
            autoFocus
            style={{ marginHorizontal: 20, marginBottom: 8 }}
          />
        </FadeIn>
      )}

      {booksLoading && books.length === 0 ? (
        <HomeSkeleton cardW={cardW} />
      ) : (
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{ paddingBottom: 120 }}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} colors={[colors.primary]} progressBackgroundColor={colors.surface} />
          }
        >
          <ActiveDownloads />

          {isAdding && (
            <FadeIn style={st.banner}>
              <ActivityIndicator color={colors.primary} size="small" />
              <Text style={st.bannerText}>Adding book to your library…</Text>
            </FadeIn>
          )}

          {books.length === 0 ? (
            <EmptyState
              icon="book-open"
              title="Your library is empty"
              subtitle="Import an EPUB from your phone, or pick a free classic from the Store."
              style={{ paddingTop: 80 }}
              action={
                <View style={{ gap: 10, width: "100%", maxWidth: 300 }}>
                  <Button title="Add an EPUB" icon="plus" onPress={pick} />
                  <Button title="Browse the Store" variant="secondary" icon="shopping-bag" onPress={() => nav.navigate("Store")} />
                </View>
              }
            />
          ) : (
            <>
              {/* ── Continue Reading ── */}
              {continueBook && !query && (
                <FadeIn style={{ paddingTop: 8 }}>
                  <SectionHeader title="Continue Reading" />
                  <View style={{ paddingHorizontal: 20 }}>
                    <ContinueCard
                      book={continueBook}
                      width={heroW}
                      onPress={() => handleOpenBook(continueBook)}
                      onLongPress={() => setBookMenu({ book: continueBook })}
                    />
                  </View>
                </FadeIn>
              )}

              {/* ── My Library ── */}
              <View style={{ paddingTop: 28 }}>
                <SectionHeader
                  title="My Library"
                  right={showAll ? "Show less" : `See all ${books.length}`}
                  onRightPress={() => { haptic.tap(); setShowAll((v) => !v); }}
                />
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={{ paddingHorizontal: 20, gap: 8, paddingBottom: 16 }}
                >
                  {FILTERS.map((f) => (
                    <Chip key={f.key} label={f.label} active={filter === f.key} onPress={() => setFilter(f.key)} />
                  ))}
                </ScrollView>

                {visibleBooks.length === 0 ? (
                  <Text style={st.noMatch}>
                    {query ? `Nothing matches “${query}”.` : "No books here yet."}
                  </Text>
                ) : !showAll && !query ? (
                  <FlatList
                    horizontal
                    data={visibleBooks}
                    keyExtractor={(b) => b.id}
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={{ paddingHorizontal: 20, gap: GUTTER }}
                    renderItem={({ item }) => (
                      <GridBook
                        book={item}
                        width={railW}
                        downloading={downloadingId === item.id}
                        onPress={() => handleOpenBook(item)}
                        onLongPress={() => setBookMenu({ book: item })}
                      />
                    )}
                  />
                ) : (
                  <View style={[st.grid, { gap: GUTTER }]}>
                    {visibleBooks.map((b, i) => (
                      <FadeIn key={b.id} delay={Math.min(i, 9) * 35}>
                        <GridBook
                          book={b}
                          width={cardW}
                          downloading={downloadingId === b.id}
                          onPress={() => handleOpenBook(b)}
                          onLongPress={() => setBookMenu({ book: b })}
                        />
                      </FadeIn>
                    ))}
                  </View>
                )}
              </View>

              {/* ── Shelves ── */}
              {!query && shelves.map((shelf) => {
                const shelfBooks = books.filter((b) => shelf.bookIds?.includes(b.id));
                const collapsed = collapsedShelves[shelf.id];
                return (
                  <View key={shelf.id} style={{ paddingTop: 28 }}>
                    <Pressable
                      onPress={() => setCollapsed((p) => ({ ...p, [shelf.id]: !p[shelf.id] }))}
                      onLongPress={() => { haptic.press(); setShelfConfirm(shelf); }}
                      delayLongPress={450}
                      style={st.shelfHeader}
                      accessibilityHint="Tap to collapse, long press to delete"
                    >
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flex: 1 }}>
                        <Text style={type.h2} numberOfLines={1}>{shelf.name}</Text>
                        <Feather name={collapsed ? "chevron-right" : "chevron-down"} size={18} color={colors.muted} />
                      </View>
                      <Text style={type.caption}>
                        {shelfBooks.length} {shelfBooks.length === 1 ? "book" : "books"}
                      </Text>
                    </Pressable>

                    {!collapsed &&
                      (shelfBooks.length === 0 ? (
                        <View style={st.emptyShelf}>
                          <Text style={type.caption}>Long-press any book to add it here</Text>
                        </View>
                      ) : (
                        <FlatList
                          horizontal
                          data={shelfBooks}
                          keyExtractor={(b) => b.id}
                          showsHorizontalScrollIndicator={false}
                          contentContainerStyle={{ paddingHorizontal: 20, gap: GUTTER }}
                          renderItem={({ item }) => (
                            <GridBook
                              book={item}
                              width={railW}
                              downloading={downloadingId === item.id}
                              onPress={() => handleOpenBook(item)}
                              onLongPress={() => setBookMenu({ book: item })}
                            />
                          )}
                        />
                      ))}
                  </View>
                );
              })}

              {/* ── New shelf ── */}
              {!query && (shelfInput.open ? (
                <FadeIn style={st.shelfInputRow}>
                  <TextInput
                    style={st.shelfInput}
                    placeholder="Shelf name"
                    placeholderTextColor={colors.faint}
                    value={shelfInput.name}
                    onChangeText={(v) => setShelfInput((p) => ({ ...p, name: v }))}
                    onSubmitEditing={handleCreateShelf}
                    selectionColor={colors.primary}
                    autoFocus
                  />
                  <Button title="Create" size="sm" onPress={handleCreateShelf} loading={createShelf.isPending} style={{ height: 48 }} />
                  <IconButton name="x" variant="filled" onPress={() => setShelfInput({ open: false, name: "" })} style={{ width: 48, height: 48, borderRadius: radius.md }} accessibilityLabel="Cancel" />
                </FadeIn>
              ) : (
                <PressableScale style={st.newShelfBtn} onPress={() => setShelfInput({ open: true, name: "" })} haptics>
                  <Feather name="plus" size={16} color={colors.muted} />
                  <Text style={st.newShelfText}>New Shelf</Text>
                </PressableScale>
              ))}
            </>
          )}
        </ScrollView>
      )}

      {/* ── Book long-press sheet ── */}
      <Sheet visible={!!bookMenu} onClose={() => setBookMenu(null)}>
        {menuBook && (
          <>
            <View style={st.menuHead}>
              <BookCover uri={coverUrl(menuBook.coverUri, 120)} title={menuBook.title} color={menuBook.coverColor} width={52} rounded={6} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={type.h3} numberOfLines={2}>{menuBook.title}</Text>
                <Text style={type.caption} numberOfLines={1}>{menuBook.author}</Text>
              </View>
            </View>
            <Button
              title="Read"
              icon="book-open"
              onPress={() => { const b = menuBook; setBookMenu(null); handleOpenBook(b); }}
              style={{ marginBottom: 18 }}
            />
            <Text style={[type.micro, { marginBottom: 6 }]}>Shelves</Text>
            {shelves.length === 0 ? (
              <Text style={[type.caption, { paddingVertical: 12 }]}>No shelves yet — create one from your library.</Text>
            ) : (
              <ScrollView style={{ maxHeight: 260 }}>
                {shelves.map((shelf) => {
                  const isOn = shelf.bookIds?.includes(menuBook.id);
                  return (
                    <Pressable key={shelf.id} style={st.menuRow} onPress={() => toggleShelf(shelf.id, isOn)}>
                      <Feather name="layers" size={17} color={isOn ? colors.primary : colors.muted} />
                      <Text style={[st.menuRowText, isOn && { color: colors.primary }]} numberOfLines={1}>{shelf.name}</Text>
                      <View style={[st.check, isOn && st.checkOn]}>
                        {isOn && <Feather name="check" size={13} color={colors.onPrimary} />}
                      </View>
                    </Pressable>
                  );
                })}
              </ScrollView>
            )}
            {/* Free up space — keeps the book, progress and highlights */}
            {menuBook.epubReady !== false && canRedownload(menuBook) && (
              <Pressable
                style={({ pressed }) => [st.menuRow, { borderBottomWidth: 0, marginTop: 6 }, pressed && { opacity: 0.6 }]}
                onPress={() => { const b = menuBook; setBookMenu(null); removeDownload.mutate(b); }}
                accessibilityRole="button"
              >
                <Feather name="download-cloud" size={17} color={colors.muted} />
                <Text style={st.menuRowText}>Remove download</Text>
                <Text style={type.caption}>Frees space</Text>
              </Pressable>
            )}
            <Pressable
              style={({ pressed }) => [st.removeRow, pressed && { opacity: 0.6 }]}
              onPress={() => { const b = menuBook; setBookMenu(null); setBookConfirm(b); }}
              accessibilityRole="button"
            >
              <Feather name="trash-2" size={17} color={colors.error} />
              <Text style={st.removeText}>Remove from library</Text>
            </Pressable>
            {isPurchased(menuBook) && (
              <Text style={[type.caption, { marginTop: -4 }]}>Purchased · stays in Profile › Purchases even if removed</Text>
            )}
          </>
        )}
      </Sheet>

      <ConfirmDialog
        visible={!!bookConfirm}
        title="Remove this book?"
        message={removeMessage(bookConfirm, isPurchased(bookConfirm))}
        confirmLabel="Remove"
        destructive
        onConfirm={() => { deleteBook.mutate(bookConfirm); setBookConfirm(null); }}
        onCancel={() => setBookConfirm(null)}
      />

      <ConfirmDialog
        visible={!!shelfConfirm}
        title="Delete shelf?"
        message={`“${shelfConfirm?.name}” will be deleted. The books stay in your library.`}
        confirmLabel="Delete"
        destructive
        onConfirm={confirmDeleteShelf}
        onCancel={() => setShelfConfirm(null)}
      />
    </SafeAreaView>
  );
}

// Store downloads in progress (from the app-wide manager) — visible here even
// after the user leaves the book page.
function ActiveDownloads() {
  const jobs = useDownloads((s) => s.jobs);
  const active = Object.values(jobs).filter(isActive);
  if (active.length === 0) return null;
  return (
    <View style={{ marginHorizontal: 20, marginBottom: 8, gap: 8 }}>
      {active.map((j) => {
        const pct = j.total ? Math.round((j.loaded / j.total) * 100) : 0;
        const sub =
          j.status === "queued" ? "Waiting…" :
          j.status === "resolving" ? "Connecting…" :
          j.status === "saving" ? "Saving…" :
          [j.total ? `${pct}%` : formatBytes(j.loaded), formatSpeed(j.speed)].join(" · ");
        return (
          <View key={j.slug} style={st.dlRow}>
            <ActivityIndicator color={colors.primary} size="small" />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={st.bannerText} numberOfLines={1}>{j.title}</Text>
              <ProgressBar value={j.status === "saving" ? 100 : pct} height={3} style={{ marginTop: 6 }} />
              <Text style={[type.caption, { marginTop: 4 }]}>{sub}</Text>
            </View>
            <Pressable onPress={() => cancelDownload(j.slug)} hitSlop={10} accessibilityLabel={`Cancel downloading ${j.title}`}>
              <Feather name="x" size={18} color={colors.muted} />
            </Pressable>
          </View>
        );
      })}
    </View>
  );
}

// What happens on removal, in plain words — a purchase is never lost
function removeMessage(book, purchased) {
  if (!book) return "";
  const lost = "Its highlights and reading progress will be deleted on all your devices.";
  if (purchased) {
    return `You’ll still own “${book.title}” — removing it doesn’t cancel your purchase. Get it again any time from Profile › Purchases at no cost. ${lost}`;
  }
  if (book.seSlug) {
    return `“${book.title}” is free in the Store, so you can add it again any time. ${lost}`;
  }
  if (!book.cloudSynced) {
    return `“${book.title}” isn’t backed up to the cloud — to read it again you’d need to re-import the file. ${lost}`;
  }
  return `“${book.title}” and its cloud copy will be removed. ${lost}`;
}

// ── Grid book card ────────────────────────────────────────────────────────────
function GridBook({ book, width, onPress, onLongPress, downloading }) {
  const cloudOnly = book.epubReady === false && canRedownload(book);
  const pct = Math.round(book.progress ?? 0);
  return (
    <PressableScale onPress={onPress} onLongPress={onLongPress} style={{ width }} accessibilityLabel={`${book.title}, ${pct}% read`}>
      <BookCover
        uri={coverUrl(book.coverUri, 240)}
        title={book.title}
        author={book.author}
        color={book.coverColor}
        width={width}
        style={shadow.card}
      >
        {downloading && (
          <View style={st.coverOverlay}>
            <ActivityIndicator color={colors.primary} size="small" />
          </View>
        )}
        {!downloading && cloudOnly && (
          <View style={st.cloudBadge}>
            <Feather name="cloud" size={11} color={colors.text} />
          </View>
        )}
        {pct > 0 && (
          <View style={st.coverProgress}>
            <View style={{ width: `${pct}%`, height: 3, backgroundColor: colors.primary }} />
          </View>
        )}
      </BookCover>
      <Text style={st.gridTitle} numberOfLines={2}>{book.title}</Text>
      <Text style={st.gridAuthor} numberOfLines={1}>{book.author}</Text>
      {pct > 0 && <Text style={st.gridPct}>{pct >= 98 ? "Finished" : `${pct}%`}</Text>}
    </PressableScale>
  );
}

// ── Continue reading hero — backdrop is the book's own cover, blurred ───────
function ContinueCard({ book, width, onPress, onLongPress }) {
  const pct = Math.round(book.progress ?? 0);
  const uri = coverUrl(book.coverUri, 240);
  const tint = book.coverColor || "#2D3561";
  return (
    <PressableScale style={[st.continueCard, { width, backgroundColor: tint }]} onPress={onPress} onLongPress={onLongPress} scaleTo={0.98}>
      {!!uri && (
        <Image source={{ uri }} blurRadius={22} resizeMode="cover" style={[st.continueArt, { width, height: 260 }]} />
      )}
      <LinearGradient
        colors={["rgba(13,13,14,0.92)", "rgba(13,13,14,0.62)", "rgba(13,13,14,0.35)"]}
        locations={[0, 0.5, 1]}
        start={{ x: 0, y: 0.5 }}
        end={{ x: 1, y: 0.5 }}
        style={StyleSheet.absoluteFill}
      />
      <BookCover uri={uri} title={book.title} color={book.coverColor} width={74} rounded={6} style={shadow.card} />
      <View style={{ flex: 1, minWidth: 0, justifyContent: "center" }}>
        <Text style={st.continueTitle} numberOfLines={2}>{book.title}</Text>
        <Text style={st.continueAuthor} numberOfLines={1}>{book.author ?? "Unknown"}</Text>
        <View style={st.continueProgressRow}>
          <ProgressBar value={pct} height={3} style={{ flex: 1, maxWidth: 110 }} track="rgba(255,255,255,0.2)" />
          <Text style={st.continuePct}>{pct}%</Text>
        </View>
        <View style={st.continueBtn}>
          <Text style={st.continueBtnText}>Continue</Text>
          <Feather name="arrow-right" size={14} color={colors.primary} />
        </View>
      </View>
    </PressableScale>
  );
}

function HomeSkeleton({ cardW }) {
  return (
    <View style={{ padding: 20, gap: 16 }}>
      <Skeleton height={150} rounded={radius.lg} />
      <Skeleton width={140} height={22} />
      <View style={{ flexDirection: "row", gap: 14 }}>
        {[0, 1, 2].map((i) => <Skeleton key={i} width={cardW} height={cardW * 1.5} />)}
      </View>
    </View>
  );
}

const st = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },

  topBar: {
    flexDirection: "row", alignItems: "center", justifyContent: "space-between",
    paddingHorizontal: 20, paddingTop: 6, paddingBottom: 12,
  },
  logo: { fontFamily: fonts.headingBold, fontSize: 28, color: colors.primary },
  topActions: { flexDirection: "row", alignItems: "center", gap: 6 },

  banner: {
    flexDirection: "row", alignItems: "center", gap: 10, marginHorizontal: 20, marginBottom: 8,
    backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border,
    borderRadius: radius.md, paddingHorizontal: 16, paddingVertical: 12,
  },
  dlRow: {
    flexDirection: "row", alignItems: "center", gap: 12,
    backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border,
    borderRadius: radius.md, paddingHorizontal: 14, paddingVertical: 12,
  },
  bannerText: { fontFamily: fonts.medium, color: colors.textSoft, fontSize: 13 },

  continueArt: { position: "absolute", top: -60, left: 0, transform: [{ scale: 1.3 }] },
  continueCard: {
    flexDirection: "row", gap: 14, padding: 14,
    borderRadius: radius.lg, borderWidth: 1, borderColor: "rgba(255,255,255,0.08)",
    overflow: "hidden",
  },
  continueTitle: { fontFamily: fonts.heading, fontSize: 16, lineHeight: 21, color: colors.text },
  continueAuthor: { fontFamily: fonts.body, fontSize: 13, color: colors.textSoft, marginTop: 3 },
  continueProgressRow: { flexDirection: "row", alignItems: "center", gap: 10, marginTop: 12 },
  continuePct: { fontFamily: fonts.semibold, fontSize: 12, color: colors.primary, minWidth: 34, textAlign: "right" },
  continueBtn: {
    flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "flex-start", marginTop: 12,
    borderWidth: 1, borderColor: colors.primaryLine, borderRadius: radius.pill,
    paddingHorizontal: 14, paddingVertical: 6, backgroundColor: "rgba(13,13,14,0.55)",
  },
  continueBtnText: { fontFamily: fonts.semibold, fontSize: 13, color: colors.primary },

  grid: { flexDirection: "row", flexWrap: "wrap", paddingHorizontal: 20, rowGap: 20 },
  gridTitle: { fontFamily: fonts.medium, fontSize: 12.5, lineHeight: 16, color: colors.text, marginTop: 8 },
  gridAuthor: { fontFamily: fonts.body, fontSize: 11, color: colors.muted, marginTop: 2 },
  gridPct: { fontFamily: fonts.semibold, fontSize: 11, color: colors.primary, marginTop: 3 },
  noMatch: { fontFamily: fonts.body, color: colors.muted, fontSize: 13, paddingHorizontal: 20, paddingVertical: 12 },

  coverOverlay: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(13,13,14,0.7)", alignItems: "center", justifyContent: "center" },
  cloudBadge: {
    position: "absolute", top: 6, right: 6, width: 22, height: 22, borderRadius: 11,
    backgroundColor: "rgba(13,13,14,0.75)", alignItems: "center", justifyContent: "center",
  },
  coverProgress: { position: "absolute", left: 0, right: 0, bottom: 0, height: 3, backgroundColor: "rgba(0,0,0,0.45)" },

  shelfHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 20, marginBottom: 12 },
  emptyShelf: {
    marginHorizontal: 20, borderWidth: 1, borderColor: colors.border, borderStyle: "dashed",
    borderRadius: radius.md, paddingVertical: 20, alignItems: "center",
  },

  newShelfBtn: {
    flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8,
    marginHorizontal: 20, marginTop: 28, height: 48,
    borderWidth: 1, borderColor: colors.border, borderStyle: "dashed", borderRadius: radius.md,
  },
  newShelfText: { fontFamily: fonts.medium, color: colors.muted, fontSize: 14 },
  shelfInputRow: { flexDirection: "row", gap: 8, marginHorizontal: 20, marginTop: 28 },
  shelfInput: {
    flex: 1, height: 48, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border,
    borderRadius: radius.md, paddingHorizontal: 14, color: colors.text, fontFamily: fonts.body, fontSize: 14,
  },

  menuHead: { flexDirection: "row", alignItems: "center", gap: 14, marginBottom: 18 },
  menuRow: {
    flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 14,
    borderBottomWidth: 1, borderBottomColor: colors.hairline,
  },
  removeRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 14, marginTop: 6 },
  removeText: { fontFamily: fonts.medium, color: colors.error, fontSize: 15 },
  menuRowText: { flex: 1, fontFamily: fonts.medium, color: colors.text, fontSize: 15 },
  check: { width: 22, height: 22, borderRadius: 6, borderWidth: 1.5, borderColor: colors.border, alignItems: "center", justifyContent: "center" },
  checkOn: { backgroundColor: colors.primary, borderColor: colors.primary },
});
