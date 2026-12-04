import { useState, useEffect, useRef, useMemo, useCallback } from "react";
import {
  View,
  Text,
  Modal,
  ScrollView,
  ActivityIndicator,
  Image,
  Alert,
  StyleSheet,
  BackHandler,
  Animated,
  Pressable,
  useWindowDimensions,
} from "react-native";
import Slider from "@react-native-community/slider";
import * as Clipboard from "expo-clipboard";
import { Feather } from "@expo/vector-icons";
import { WebView } from "react-native-webview";
import { useNavigation, useRoute } from "@react-navigation/native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useReaderStore } from "../stores/readerStore";
import { useUIStore } from "../stores/uiStore";
import { useQueryClient } from "@tanstack/react-query";
import {
  useSaveProgress,
  useAddHighlight,
  useDeleteHighlight,
  useHighlights,
  bookKeys,
} from "../hooks/useBooks";
import { useAIQuery, useImagine } from "../hooks/useAI";
import {
  readEpubBase64,
  saveCoverFromDataUrl,
  updateBookMeta,
  getBookLocations,
  saveBookLocations,
} from "../utils/bookStore";
import { buildReaderHtml } from "../utils/epubReaderHtml";
import { colors, fonts, type, radius, readerThemes } from "../theme";
import {
  Sheet, Chip, Button, IconButton, PressableScale, SearchField, EmptyState,
  FadeIn, Skeleton, haptic,
} from "../components/ui";

const READER_HTML = buildReaderHtml();
const AI_ACTIONS = [
  { key: "explain", label: "Explain", icon: "zap" },
  { key: "summarize", label: "Summarize", icon: "align-left" },
  { key: "define", label: "Define", icon: "book" },
];

export default function ReaderScreen() {
  const nav = useNavigation();
  const route = useRoute();
  const insets = useSafeAreaInsets();
  const { book } = route.params;
  const webSource = useMemo(() => ({ html: READER_HTML }), []);
  const hasRestoredOnce = useRef(false);

  const webRef = useRef(null);
  const saveTimer = useRef(null);
  const isDragging = useRef(false);
  const webviewReady = useRef(false);
  const readerInited = useRef(false);

  // ── Store ─────────────────────────────────────────────────────────────────
  const theme = useReaderStore((s) => s.theme);
  const fontSize = useReaderStore((s) => s.fontSize);
  const showControls = useReaderStore((s) => s.showControls);
  const progress = useReaderStore((s) => s.progress);
  const chapterTitle = useReaderStore((s) => s.chapterTitle);
  const selection = useReaderStore((s) => s.selection);
  const setBook = useReaderStore((s) => s.setBook);
  const setPosition = useReaderStore((s) => s.setPosition);
  const setChapter = useReaderStore((s) => s.setChapter);
  const setTheme = useReaderStore((s) => s.setTheme);
  const setFontSize = useReaderStore((s) => s.setFontSize);
  const setSelection = useReaderStore((s) => s.setSelection);
  const clearSelection = useReaderStore((s) => s.clearSelection);
  const leaveReader = useReaderStore((s) => s.leaveReader);

  // ── Local state ───────────────────────────────────────────────────────────
  const [epubBase64, setEpubBase64] = useState(null);
  const [cachedLocations, setCachedLocations] = useState(null);
  const [loadingEpub, setLoadingEpub] = useState(true);
  const [sliderValue, setSliderValue] = useState(0);
  const [locationsReady, setLocationsReady] = useState(false);
  const [aiPanelOpen, setAiPanelOpen] = useState(false);
  const [aiAction, setAiAction] = useState("explain");
  const [imagineOpen, setImagineOpen] = useState(false);
  const [selIsHL, setSelIsHL] = useState(false);
  const [selBarOpen, setSelBarOpen] = useState(false); // floating toolbar for a live selection
  const selBarRef = useRef(false);
  selBarRef.current = selBarOpen;
  const [imageFullscreen, setImageFullscreen] = useState(false);
  // TOC
  const [toc, setToc] = useState([]);
  const [tocOpen, setTocOpen] = useState(false);
  // ── Search ──────────────────────────────────────────────────────────────────
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState([]);
  const [searchIdx, setSearchIdx] = useState(0);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchedQuery, setSearchedQuery] = useState(""); // query the current results belong to
  const [resultsListOpen, setResultsListOpen] = useState(false);
  // Sheets
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const [highlightsOpen, setHighlightsOpen] = useState(false);
  const [tocQuery, setTocQuery] = useState("");
  const searchInputRef = useRef(null);
  const activeSearchRef = useRef(""); // Guard against zombie searches

  // ── Hooks ─────────────────────────────────────────────────────────────────
  const saveProgress = useSaveProgress(book.id);
  const qc = useQueryClient();
  const addHighlight = useAddHighlight(book.id);
  const deleteHL = useDeleteHighlight(book.id);
  const { data: highlights = [] } = useHighlights(book.id);
  const aiQuery = useAIQuery();
  const imagine = useImagine();

  // ── UI Animation (Precise Crop & Shift Effect) ────────────────────────────
  const { height: screenH, width: screenW } = useWindowDimensions();
  const imgH = Math.round(Math.min(screenW - 40, screenH * 0.42));
  const scaleAnim = useRef(new Animated.Value(1)).current;
  const transYAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    let targetScale = 1;
    let targetTransY = 0;

    // Chrome heights (must match the topBar / bottomBar / searchOverlay styles)
    const safeTop = Math.max(insets.top, 24);
    const safeBot = Math.max(insets.bottom, 12) + 6; // = bottomBar paddingBottom
    const topBarHeight = safeTop + 4 + 40 + 8;
    const botBarHeight = safeBot + 6 + 36 + 58;

    // Search gets taller once the result navigator row appears
    const hasResults = searchResults.length > 0;
    const searchHeight = safeTop + 8 + 44 + 10 + (hasResults ? 48 : 0);

    if (searchOpen) {
      // CASE 2: Search active (No bottom bar, taller top bar)
      targetScale = (screenH - searchHeight) / screenH;
      targetTransY = searchHeight / 2; // Shift exactly halfway down the new empty space
    } else if (showControls) {
      // CASE 1: Controls active (Top and Bottom bars)
      targetScale = (screenH - topBarHeight - botBarHeight) / screenH;
      targetTransY = (topBarHeight - botBarHeight) / 2; // Shift to balance unequal top/bottom heights
    }

    Animated.parallel([
      Animated.spring(scaleAnim, {
        toValue: targetScale,
        friction: 11, // Slightly higher friction to prevent bouncy "sliding" overshoots
        tension: 50,
        useNativeDriver: true,
      }),
      Animated.spring(transYAnim, {
        toValue: targetTransY,
        friction: 11,
        tension: 50,
        useNativeDriver: true,
      }),
    ]).start();
  }, [showControls, searchOpen, searchResults.length, screenH, insets]);

  // ── Load EPUB ─────────────────────────────────────────────────────────────
  useEffect(() => {
    setBook(book);
    setLocationsReady(false);
    webviewReady.current = false;
    readerInited.current = false;

    Promise.all([readEpubBase64(book.id), getBookLocations(book.id)])
      .then(([b64, locs]) => {
        setCachedLocations(locs || "");
        setEpubBase64(b64);
      })
      .catch(() => Alert.alert("Error", "Could not load this EPUB file."))
      .finally(() => setLoadingEpub(false));

    return () => {
      clearTimeout(saveTimer.current);
      const state = useReaderStore.getState();
      if (state.currentCfi) {
        saveProgress.mutate({
          cfi: state.currentCfi,
          percentage: state.progress,
        });
      }
      leaveReader();
    };
  }, [book.id]);

  // Intercept Android hardware back button — same as tapping the top bar back
  const handleBack = useCallback(() => {
    const state = useReaderStore.getState();
    const now = new Date().toISOString();

    if (state.currentCfi) {
      // ── ZERO-LAG OPTIMISTIC UPDATE ──
      // This synchronously forces the library into the correct "last read" order
      // the exact millisecond you press the back button.
      qc.setQueryData(bookKeys.library(), (old) => {
        if (!old) return old;
        const updated = old.map((b) =>
          b.id === book.id
            ? {
                ...b,
                lastReadAt: now,
                lastRead: now,
                progress: state.progress,
                cfi: state.currentCfi,
              }
            : b,
        );
        return updated.sort((a, b) => {
          const timeA = new Date(
            a.lastReadAt || a.lastRead || a.addedAt || 0,
          ).getTime();
          const timeB = new Date(
            b.lastReadAt || b.lastRead || b.addedAt || 0,
          ).getTime();
          return timeB - timeA;
        });
      });

      saveProgress.mutate({
        cfi: state.currentCfi,
        percentage: state.progress,
      });
    }

    nav.goBack();
  }, [book.id, qc, saveProgress, nav]);

  const handleBackRef = useRef(handleBack);
  useEffect(() => {
    handleBackRef.current = handleBack;
  }, [handleBack]);

  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      handleBackRef.current();
      return true;
    });
    return () => sub.remove();
  }, []); // stays empty — uses ref which is always current

  useEffect(() => {
    if (!isDragging.current) setSliderValue(progress);
  }, [progress]);

  useEffect(() => {
    if (locationsReady && highlights.length > 0) {
      const cfis = JSON.stringify(highlights.map((h) => h.cfi));
      injectJS(`window.epubRestoreHighlights('${cfis.replace(/'/g, "\\'")}')`);
    }
  }, [locationsReady, highlights.length]);

  // ── WebView helpers ───────────────────────────────────────────────────────
  const injectJS = (code) => {
    webRef.current?.injectJavaScript(`(function(){ ${code} })(); true;`);
  };

  const tryInit = (b64, locs) => {
    if (
      !b64 ||
      typeof locs !== "string" ||
      !webviewReady.current ||
      readerInited.current
    )
      return;
    readerInited.current = true;
    const state = useReaderStore.getState();
    const savedCfi = (book.cfi || "")
      .replace(/`/g, "\\`")
      .replace(/\\/g, "\\\\");
    const escaped = b64.replace(/\\/g, "\\\\").replace(/`/g, "\\`");
    const safeLocs = locs.replace(/\\/g, "\\\\").replace(/`/g, "\\`");
    const topInset = insets.top || 0;
    injectJS(
      `window.initReader(\`${escaped}\`, \`${savedCfi}\`, '${state.theme}', ${state.fontSize}, ${topInset}, '${book.id}', \`${safeLocs}\`)`,
    );
  };

  const handleLoadEnd = () => {
    webviewReady.current = true;
    tryInit(epubBase64, cachedLocations);
  };

  useEffect(() => {
    if (epubBase64 && typeof cachedLocations === "string") {
      tryInit(epubBase64, cachedLocations);
    }
  }, [epubBase64, cachedLocations]);

  // ── Messages from WebView ─────────────────────────────────────────────────
  const handleMessage = (event) => {
    try {
      const msg = JSON.parse(event.nativeEvent.data);
      switch (msg.type) {
        case "progress": {
          setPosition(msg.cfi, msg.percentage);
          if (!isDragging.current) setSliderValue(msg.percentage);
          if (!hasRestoredOnce.current) break;
          clearTimeout(saveTimer.current);
          saveTimer.current = setTimeout(() => {
            saveProgress.mutate({ cfi: msg.cfi, percentage: msg.percentage });
          }, 5000);
          break;
        }
        case "chapter":
          setChapter(msg.title);
          break;
        case "selection":
          // Don't interrupt the selection: show a small toolbar and let the
          // reader open the full action sheet when they're ready.
          setSelection(msg.text, msg.cfi);
          setSelIsHL(!!msg.isHighlighted);
          aiQuery.reset();
          useReaderStore.setState({ showControls: false });
          // One light tick when the toolbar first appears — not on every
          // handle adjustment, which already gets the system's own feedback.
          if (!selBarRef.current) haptic.tap();
          setSelBarOpen(true);
          break;
        case "selectionCleared":
          setSelBarOpen(false);
          break;
        case "tap":
          useReaderStore.getState().toggleControls();
          break;
        case "locations_ready":
          setLocationsReady(true);
          hasRestoredOnce.current = true;
          break;
        case "locations_generated":
          saveBookLocations(book.id, msg.data).catch(() => {});
          setLocationsReady(true);
          hasRestoredOnce.current = true;
          break;
        case "searchStart":
          setSearchLoading(true);
          setSearchResults([]);
          break;
        case "searchResults":
          setSearchLoading(false);
          // Guard against processing results if the user already closed this search
          if (activeSearchRef.current !== msg.query) break;

          setSearchResults(msg.results || []);
          setSearchedQuery((msg.query || "").trim());
          setResultsListOpen((msg.results || []).length > 1);
          setSearchIdx(0);
          if (msg.results && msg.results.length > 0) {
            injectJS(
              `window.goToSearchResult(${JSON.stringify(msg.results[0].cfi)})`,
            );
          }
          break;
        case "cover":
          saveCoverFromDataUrl(book.id, msg.dataUrl)
            .then((localUri) => {
              if (localUri) {
                // Update library cache immediately so cover shows on HomeScreen
                qc.setQueryData(bookKeys.library(), (old) =>
                  old?.map((b) =>
                    b.id === book.id ? { ...b, coverUri: localUri } : b,
                  ),
                );
              }
            })
            .catch(() => {});
          break;
        case "toc":
          if (msg.toc && msg.toc.length > 0) setToc(msg.toc);
          break;
        case "debug":
          //console.log("[EPUB_DEBUG]", msg.msg);
          break;
        case "metadata": {
          const updates = {};
          if (msg.title && msg.title !== "Unknown") updates.title = msg.title;
          if (msg.author && msg.author !== "Unknown Author")
            updates.author = msg.author;
          if (Object.keys(updates).length > 0) {
            updateBookMeta(book.id, updates).catch(() => {});

            // Immediately update the library cache so HomeScreen
            // shows correct title/author without requiring app restart
            qc.setQueryData(bookKeys.library(), (old) =>
              old?.map((b) => (b.id === book.id ? { ...b, ...updates } : b)),
            );

            import("../services/api").then((api) =>
              api
                .registerBook(book.id, {
                  title: updates.title || book.title,
                  author: updates.author || book.author,
                })
                .catch(() => {}),
            );
          }
          break;
        }
      }
    } catch {}
  };

  // ── Controls ──────────────────────────────────────────────────────────────
  const applyTheme = (t) => {
    setTheme(t);
    injectJS(`window.epubTheme('${t}')`);
  };

  const applyFontSize = (delta) => {
    const current = useReaderStore.getState().fontSize;
    const next = Math.min(28, Math.max(12, current + delta));
    setFontSize(next);
    injectJS(`window.epubFont(${next})`);
  };

  const handleHighlightToggle = () => {
    if (!selection.cfi) return;
    if (selIsHL) {
      injectJS(`window.epubRemoveHighlight('${selection.cfi}')`);
      const existing = highlights.find((h) => h.cfi === selection.cfi);
      if (existing) deleteHL.mutate(existing.id);
      setSelIsHL(false);
    } else {
      injectJS(`window.epubHighlight('${selection.cfi}')`);
      addHighlight.mutate({
        cfi: selection.cfi,
        text: selection.text,
        color: "#F4B94255",
      });
      setSelIsHL(true);
    }
    closeAiPanel(false);
  };

  const handleSliderStart = () => {
    isDragging.current = true;
  };
  const handleSliderChange = (val) => setSliderValue(Math.round(val));
  const handleSliderEnd = (val) => {
    isDragging.current = false;
    const pct = Math.round(val);
    setSliderValue(pct);
    injectJS(`window.epubSeek(${pct})`);
  };

  // Close the selection sheet and clear the selection inside the page too
  const closeAiPanel = (resetQuery = true) => {
    setAiPanelOpen(false);
    setSelBarOpen(false);
    if (resetQuery) aiQuery.reset();
    injectJS("window.clearTextSelection && window.clearTextSelection()");
    clearSelection();
  };

  // Tapping Explain / Summarize / Define runs it straight away
  const runAction = (a) => {
    setAiAction(a);
    aiQuery.mutate({
      text: selection.text,
      bookId: book.id,
      cfi: selection.cfi,
      action: a,
      progress: useReaderStore.getState().progress,
    });
  };

  const handleAskAI = () => {
    aiQuery.mutate({
      text: selection.text,
      bookId: book.id,
      cfi: selection.cfi,
      action: aiAction,
      progress: useReaderStore.getState().progress,
    });
  };

  const openSelectionSheet = (action) => {
    setSelBarOpen(false);
    aiQuery.reset();
    setAiPanelOpen(true);
    if (action) runAction(action);
  };

  const handleCopy = async () => {
    try {
      await Clipboard.setStringAsync(selection.text);
      haptic.success();
      useUIStore.getState().addToast("Copied to clipboard", "success");
    } catch {}
  };

  const handleImagine = () => {
    setAiPanelOpen(false);
    setSelBarOpen(false);
    setImagineOpen(true);
    imagine.mutate({
      text: selection.text,
      bookId: book.id,
      progress: useReaderStore.getState().progress,
    });
  };

  const navigateToChapter = (href) => {
    injectJS(`window.epubDisplay('${href.replace(/'/g, "\\'")}')`);
    setTocOpen(false);
  };

  const bgColor = readerThemes[theme]?.bg ?? colors.background;

  if (loadingEpub) {
    return (
      <View style={[s.fill, s.center, { backgroundColor: bgColor }]}>
        <ActivityIndicator color={colors.primary} size="large" />
        <Text style={s.loadingText}>Opening {book.title}…</Text>
      </View>
    );
  }

  const openSearch = () => {
    useReaderStore.setState({ showControls: false });
    setSearchOpen(true);
    setSearchResults([]);
    setSearchQuery("");
    setSearchedQuery("");
    setTimeout(() => searchInputRef.current?.focus(), 150);
  };

  const closeSearch = () => {
    setSearchOpen(false);
    setSearchResults([]);
    setSearchQuery("");
    setSearchedQuery("");
    setResultsListOpen(false);
    activeSearchRef.current = ""; // stop tracking the abandoned query
    injectJS("window.clearSearchHighlight()");
  };

  const runSearch = () => {
    const q = searchQuery.trim();
    if (q.length < 2) return;
    setSearchLoading(true);
    activeSearchRef.current = q;
    injectJS(`window.searchBook(${JSON.stringify(q)})`);
  };

  const goToResult = (idx) => {
    if (!searchResults[idx]) return;
    setSearchIdx(idx);
    setResultsListOpen(false);
    injectJS(`window.goToSearchResult(${JSON.stringify(searchResults[idx].cfi)})`);
  };

  const goToHighlight = (cfi) => {
    setHighlightsOpen(false);
    useReaderStore.setState({ showControls: false });
    injectJS(`window.epubDisplay(${JSON.stringify(cfi)})`);
  };

  const filteredToc = tocQuery.trim()
    ? toc.flatMap((it) => [it, ...(it.subitems || []).map((sub) => ({ ...sub, isSub: true }))])
        .filter((it) => it.label.toLowerCase().includes(tocQuery.trim().toLowerCase()))
    : null;

  const cleanAI = (t) =>
    (t || "").replace(/\*\*(.+?)\*\*/g, "$1").replace(/\*(.+?)\*/g, "$1").replace(/^#+\s+/gm, "").trim();

  const searchedNothing =
    !searchLoading && !!searchedQuery && searchedQuery === searchQuery.trim() && searchResults.length === 0;

  return (
    <View style={[s.fill, { backgroundColor: bgColor }]}>
      {/* ── Page (shrinks into a card while chrome is visible) ── */}
      <Animated.View
        style={[
          StyleSheet.absoluteFill,
          {
            backgroundColor: bgColor,
            transform: [{ translateY: transYAnim }, { scale: scaleAnim }],
            borderRadius: showControls || searchOpen ? 18 : 0,
            overflow: "hidden",
          },
        ]}
      >
        <WebView
          key={book.id}
          ref={webRef}
          source={webSource}
          onMessage={handleMessage}
          onLoadEnd={handleLoadEnd}
          javaScriptEnabled
          allowFileAccess
          allowUniversalAccessFromFileURLs
          originWhitelist={["*"]}
          scrollEnabled={false}
          // Empty custom menu hides Android's Copy / Select all / Web search
          // bar, which covered the text; our own toolbar replaces it.
          menuItems={[]}
          cacheEnabled={false}
          cacheMode="LOAD_NO_CACHE"
          style={[StyleSheet.absoluteFill, { backgroundColor: bgColor }]}
        />
      </Animated.View>

      {/* ── Top bar ── */}
      {showControls && !searchOpen && (
        <FadeIn distance={-10} duration={200} style={[s.topBar, { paddingTop: Math.max(insets.top, 24) + 4 }]}>
          <IconButton name="arrow-left" onPress={handleBack} accessibilityLabel="Back to library" />
          <View style={s.titleArea} pointerEvents="none">
            <Text style={s.bookTitle} numberOfLines={1}>{book.title}</Text>
            {!!chapterTitle && <Text style={s.chapterTitleTx} numberOfLines={1}>{chapterTitle}</Text>}
          </View>
          <IconButton name="search" onPress={openSearch} size={19} accessibilityLabel="Search in book" />
        </FadeIn>
      )}

      {/* ── Bottom bar ── */}
      {showControls && !searchOpen && (
        <FadeIn distance={10} duration={200} style={[s.bottomBar, { paddingBottom: Math.max(insets.bottom, 12) + 6 }]}>
          <View style={s.sliderRow}>
            <Text style={s.sliderPct}>{sliderValue}%</Text>
            <Slider
              style={s.slider}
              minimumValue={0}
              maximumValue={100}
              step={1}
              value={sliderValue}
              minimumTrackTintColor={locationsReady ? colors.primary : colors.border}
              maximumTrackTintColor={colors.border}
              thumbTintColor={locationsReady ? colors.primary : colors.faint}
              disabled={!locationsReady}
              onSlidingStart={handleSliderStart}
              onValueChange={handleSliderChange}
              onSlidingComplete={handleSliderEnd}
            />
            {!locationsReady && <ActivityIndicator size="small" color={colors.faint} />}
          </View>
          <View style={s.toolRow}>
            <ToolButton icon="type" label="Appearance" onPress={() => setAppearanceOpen(true)} />
            <ToolButton icon="list" label="Chapters" onPress={() => setTocOpen(true)} disabled={toc.length === 0} />
            <ToolButton icon="edit-3" label="Highlights" onPress={() => setHighlightsOpen(true)} badge={highlights.length} />
            <ToolButton icon="cpu" label="Ask AI" onPress={() => nav.navigate("Chat", { book })} />
          </View>
        </FadeIn>
      )}

      {/* ── Appearance ── */}
      <Sheet visible={appearanceOpen} onClose={() => setAppearanceOpen(false)} title="Appearance">
        <Text style={[type.micro, { marginBottom: 10 }]}>Theme</Text>
        <View style={s.themeRow}>
          {Object.entries(readerThemes).map(([key, t]) => (
            <PressableScale
              key={key}
              onPress={() => { haptic.tap(); applyTheme(key); }}
              style={[s.themeCard, { backgroundColor: t.bg }, theme === key && s.themeCardActive]}
              accessibilityLabel={`${t.label} theme`}
            >
              <Text style={{ fontFamily: fonts.heading, fontSize: 24, color: t.text }}>Aa</Text>
              <Text style={{ fontFamily: fonts.semibold, fontSize: 12, color: t.text, opacity: 0.8, marginTop: 2 }}>{t.label}</Text>
              {theme === key && (
                <View style={s.themeCheck}><Feather name="check" size={11} color={colors.onPrimary} /></View>
              )}
            </PressableScale>
          ))}
        </View>
        <Text style={[type.micro, { marginTop: 24, marginBottom: 10 }]}>Text size</Text>
        <View style={s.fontRow}>
          <IconButton name="minus" variant="filled" onPress={() => { haptic.tap(); applyFontSize(-1); }} disabled={fontSize <= 12} accessibilityLabel="Smaller text" />
          <View style={{ flex: 1, alignItems: "center" }}>
            <Text style={{ fontFamily: fonts.heading, color: colors.text, fontSize: Math.min(fontSize + 4, 30) }}>Aa</Text>
            <Text style={type.caption}>{fontSize}px</Text>
          </View>
          <IconButton name="plus" variant="filled" onPress={() => { haptic.tap(); applyFontSize(+1); }} disabled={fontSize >= 28} accessibilityLabel="Larger text" />
        </View>
      </Sheet>

      {/* ── Chapters ── */}
      <Sheet
        visible={tocOpen}
        onClose={() => { setTocOpen(false); setTocQuery(""); }}
        title="Chapters"
        padded={false}
        maxHeight="80%"
      >
        {toc.length > 8 && (
          <SearchField value={tocQuery} onChangeText={setTocQuery} placeholder="Find a chapter…" style={{ marginHorizontal: 20, marginBottom: 8 }} />
        )}
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 12 }}>
          {(filteredToc ?? toc).map((item, i) => (
            <View key={`${item.href}-${i}`}>
              <TocRow item={item} active={!!chapterTitle && item.label === chapterTitle} sub={item.isSub} onPress={() => navigateToChapter(item.href)} />
              {!filteredToc && item.subitems?.map((sub, j) => (
                <TocRow key={j} item={sub} sub active={!!chapterTitle && sub.label === chapterTitle} onPress={() => navigateToChapter(sub.href)} />
              ))}
            </View>
          ))}
          {filteredToc && filteredToc.length === 0 && (
            <Text style={[type.caption, { padding: 20 }]}>No chapter matches “{tocQuery}”.</Text>
          )}
        </ScrollView>
      </Sheet>

      {/* ── Highlights ── */}
      <Sheet visible={highlightsOpen} onClose={() => setHighlightsOpen(false)} title="Highlights" right={<Text style={type.caption}>{highlights.length}</Text>}>
        {highlights.length === 0 ? (
          <EmptyState icon="edit-3" title="No highlights yet" subtitle="Select text while reading and tap Highlight." style={{ paddingVertical: 24 }} />
        ) : (
          <ScrollView showsVerticalScrollIndicator={false} style={{ maxHeight: 460 }}>
            {highlights.map((h) => (
              <Pressable key={h.id} onPress={() => goToHighlight(h.cfi)} style={({ pressed }) => [s.hlRow, pressed && { opacity: 0.7 }]}>
                <View style={s.hlBar} />
                <Text style={s.hlText} numberOfLines={3}>{h.text}</Text>
                <Feather name="chevron-right" size={16} color={colors.faint} />
              </Pressable>
            ))}
          </ScrollView>
        )}
      </Sheet>

      {/* ── Floating toolbar for a live selection ── */}
      {selBarOpen && !aiPanelOpen && !!selection.text && (
        <FadeIn distance={14} duration={180} style={[s.selBar, { bottom: Math.max(insets.bottom, 12) + 18 }]}>
          <SelAction icon={selIsHL ? "x" : "edit-3"} label={selIsHL ? "Remove" : "Highlight"} onPress={handleHighlightToggle} />
          <View style={s.selDivider} />
          <SelAction icon="cpu" label="Ask AI" onPress={() => openSelectionSheet()} accent />
          <View style={s.selDivider} />
          <SelAction icon="image" label="Imagine" onPress={handleImagine} />
          <View style={s.selDivider} />
          <SelAction icon="copy" label="Copy" onPress={async () => { await handleCopy(); closeAiPanel(); }} />
        </FadeIn>
      )}

      {/* ── Selected text actions (Ask AI) ── */}
      <Sheet
        visible={aiPanelOpen}
        onClose={() => closeAiPanel()}
        maxHeight="88%"
        header={
          <View style={s.selHead}>
            <Text style={s.selHeadTitle}>Selected text</Text>
            <IconButton name="x" size={18} onPress={() => closeAiPanel()} style={{ width: 32, height: 32 }} accessibilityLabel="Close" />
          </View>
        }
      >
        <View style={s.quoteBox}>
          <Text style={s.quoteText} numberOfLines={2}>“{selection.text}”</Text>
        </View>
        <View style={s.tabRow}>
          {AI_ACTIONS.map((a) => (
            <Chip
              key={a.key}
              label={a.label}
              icon={a.icon}
              active={aiAction === a.key && (aiQuery.isPending || !!aiQuery.data)}
              onPress={() => !aiQuery.isPending && runAction(a.key)}
            />
          ))}
        </View>
        {!aiQuery.isPending && !aiQuery.data && !aiQuery.isError && (
          <Text style={s.aiHint}>Pick what you’d like to know about this passage.</Text>
        )}
        {aiQuery.isPending && (
          <View style={s.aiLoadRow}>
            <ActivityIndicator color={colors.primary} size="small" />
            <Text style={s.aiLoadText}>Thinking…</Text>
          </View>
        )}
        {aiQuery.isError && !aiQuery.isPending && (
          <Text style={s.errorText}>Couldn’t reach the AI — please try again.</Text>
        )}
        {aiQuery.data?.response && !aiQuery.isPending && (
          <ScrollView
            style={[s.aiResponse, { maxHeight: Math.round(screenH * 0.34) }]}
            contentContainerStyle={{ padding: 14 }}
            nestedScrollEnabled
            showsVerticalScrollIndicator
          >
            <Text style={s.aiResponseText}>{cleanAI(aiQuery.data.response)}</Text>
          </ScrollView>
        )}
        <View style={s.tileRow}>
          <Tile icon={selIsHL ? "x" : "edit-3"} label={selIsHL ? "Remove" : "Highlight"} onPress={handleHighlightToggle} />
          <Tile icon="copy" label="Copy" onPress={handleCopy} />
          <Tile icon="image" label="Imagine" onPress={handleImagine} />
          <Tile
            icon="message-circle"
            label="Chat"
            onPress={() => {
              closeAiPanel(false);
              nav.navigate("Chat", { book, prefill: selection.text.slice(0, 200) });
            }}
          />
        </View>
      </Sheet>

      {/* ── Imagine ── */}
      <Sheet
        visible={imagineOpen}
        onClose={() => { setImagineOpen(false); imagine.reset(); }}
        title="Imagine this scene"
        maxHeight="90%"
      >
        <View style={s.quoteBox}>
          <Text style={s.quoteText} numberOfLines={2}>“{selection.text}”</Text>
        </View>
        <ScrollView style={{ flexShrink: 1 }} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 8 }}>
          {imagine.isPending && (
            <View style={[s.imagineLoading, { height: imgH }]}>
              <Skeleton height={imgH} rounded={radius.md} style={StyleSheet.absoluteFill} />
              <ActivityIndicator color={colors.primary} size="large" />
              <Text style={[s.aiLoadText, { marginTop: 10 }]}>Painting the scene… this can take ~20s</Text>
            </View>
          )}
          {imagine.isError && <Text style={s.errorText}>Generation failed — please try again.</Text>}
          {imagine.data && !imagine.isPending && (
            <FadeIn>
              {imagine.data.imageUrl ? (
                <Pressable onPress={() => setImageFullscreen(true)} style={s.imagineImgWrapper} accessibilityLabel="View image full screen">
                  <Image source={{ uri: imagine.data.imageUrl }} style={[s.imagineImg, { height: imgH }]} resizeMode="cover" />
                  <View style={s.imagineExpandHint}>
                    <Feather name="maximize-2" size={12} color={colors.text} />
                    <Text style={s.imagineExpandHintText}>Tap to expand</Text>
                  </View>
                </Pressable>
              ) : (
                <View style={s.imagineUnavailable}>
                  <Feather name="image" size={28} color={colors.muted} />
                  <Text style={[type.caption, { marginTop: 8, textAlign: "center" }]}>
                    The image service is busy right now — here’s a description instead.
                  </Text>
                </View>
              )}
              {!!imagine.data.description && (
                <View style={[s.quoteBox, { borderLeftColor: colors.border }]}>
                  <Text style={[type.micro, { color: colors.primary, marginBottom: 6 }]}>Scene description</Text>
                  <ScrollView style={{ maxHeight: 130 }} nestedScrollEnabled>
                    <Text style={s.imagineDescText}>{imagine.data.description}</Text>
                  </ScrollView>
                </View>
              )}
            </FadeIn>
          )}
        </ScrollView>
        <Button title="Done" variant="secondary" onPress={() => { setImagineOpen(false); imagine.reset(); }} style={{ marginTop: 8 }} />
      </Sheet>

      {/* ── Image lightbox ── */}
      <Modal
        visible={imageFullscreen}
        transparent
        animationType="fade"
        onRequestClose={() => setImageFullscreen(false)}
        statusBarTranslucent
      >
        <View style={s.lightboxWrap}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setImageFullscreen(false)} />
          <Image source={{ uri: imagine.data?.imageUrl }} style={s.lightboxImg} resizeMode="contain" />
          <IconButton
            name="x"
            onPress={() => setImageFullscreen(false)}
            style={[s.lightboxClose, { top: insets.top + 12 }]}
            accessibilityLabel="Close image"
          />
        </View>
      </Modal>

      {/* ── In-book search (replaces the top bar) ── */}
      {searchOpen && (
        <FadeIn distance={-10} duration={200} style={[s.searchOverlay, { paddingTop: Math.max(insets.top, 24) + 8 }]}>
          <View style={s.searchBar}>
            <SearchField
              inputRef={searchInputRef}
              value={searchQuery}
              onChangeText={setSearchQuery}
              onSubmit={runSearch}
              placeholder="Search in book…"
              style={{ flex: 1, height: 44 }}
              right={searchLoading ? <ActivityIndicator size="small" color={colors.primary} /> : null}
            />
            <Pressable onPress={closeSearch} hitSlop={10} style={s.searchCancel}>
              <Text style={s.searchCancelText}>Cancel</Text>
            </Pressable>
          </View>

          {searchResults.length > 0 && (
            <View style={s.searchNav}>
              <IconButton name="chevron-left" size={20} disabled={searchIdx === 0} onPress={() => goToResult(searchIdx - 1)} accessibilityLabel="Previous result" />
              <Pressable onPress={() => setResultsListOpen((v) => !v)} style={s.searchCountBtn} hitSlop={6}>
                <Text style={s.searchCount}>{searchIdx + 1} / {searchResults.length} results</Text>
                <Feather name={resultsListOpen ? "chevron-up" : "chevron-down"} size={15} color={colors.muted} />
              </Pressable>
              <IconButton name="chevron-right" size={20} disabled={searchIdx === searchResults.length - 1} onPress={() => goToResult(searchIdx + 1)} accessibilityLabel="Next result" />
            </View>
          )}

          {resultsListOpen && searchResults.length > 0 && (
            <ScrollView style={s.resultsList} keyboardShouldPersistTaps="handled">
              {searchResults.map((r, i) => (
                <Pressable key={`${r.cfi}-${i}`} onPress={() => goToResult(i)} style={[s.resultRow, i === searchIdx && s.resultRowActive]}>
                  <Excerpt text={r.excerpt} query={searchedQuery} />
                </Pressable>
              ))}
            </ScrollView>
          )}

          {searchedNothing && (
            <Text style={s.searchEmptyText}>No results for “{searchedQuery}”</Text>
          )}
        </FadeIn>
      )}
    </View>
  );
}

// ── Small pieces ──────────────────────────────────────────────────────────────
function SelAction({ icon, label, onPress, accent }) {
  return (
    <PressableScale onPress={onPress} scaleTo={0.9} haptics style={s.selAction} accessibilityLabel={label}>
      <Feather name={icon} size={17} color={accent ? colors.primary : colors.text} />
      <Text style={[s.selActionText, accent && { color: colors.primary }]}>{label}</Text>
    </PressableScale>
  );
}

function ToolButton({ icon, label, onPress, disabled, badge }) {
  return (
    <PressableScale onPress={onPress} disabled={disabled} scaleTo={0.9} style={s.toolBtn} accessibilityLabel={label}>
      <View>
        <Feather name={icon} size={20} color={colors.text} />
        {!!badge && (
          <View style={s.toolBadge}><Text style={s.toolBadgeText}>{badge > 99 ? "99+" : badge}</Text></View>
        )}
      </View>
      <Text style={s.toolLabel}>{label}</Text>
    </PressableScale>
  );
}

function Tile({ icon, label, onPress, accent, disabled }) {
  return (
    <PressableScale style={s.tile} onPress={onPress} disabled={disabled} scaleTo={0.92} haptics accessibilityLabel={label}>
      <View style={[s.tileIcon, accent && s.tileIconActive]}>
        <Feather name={icon} size={19} color={accent ? colors.onPrimary : colors.primary} />
      </View>
      <Text style={s.tileLabel}>{label}</Text>
    </PressableScale>
  );
}

function TocRow({ item, sub, active, onPress }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [s.tocItem, sub && s.tocSubItem, active && s.tocItemActive, pressed && { opacity: 0.7 }]}>
      <Text style={[sub ? s.tocSubItemText : s.tocItemText, active && { color: colors.onPrimary }]} numberOfLines={2}>
        {item.label}
      </Text>
      <Feather name="chevron-right" size={16} color={active ? colors.onPrimary : colors.faint} />
    </Pressable>
  );
}

// Search result excerpt with the matched words highlighted
function Excerpt({ text, query }) {
  const t = (text || "").replace(/\s+/g, " ").trim();
  if (!query) return <Text style={s.resultText} numberOfLines={3}>{t}</Text>;
  const parts = t.split(new RegExp(`(${query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})`, "ig"));
  return (
    <Text style={s.resultText} numberOfLines={3}>
      {parts.map((p, i) =>
        p.toLowerCase() === query.toLowerCase()
          ? <Text key={i} style={s.resultMatch}>{p}</Text>
          : p,
      )}
    </Text>
  );
}

const s = StyleSheet.create({
  fill: { flex: 1 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 20 },
  loadingText: { fontFamily: fonts.medium, color: colors.muted, fontSize: 14, marginTop: 14 },

  topBar: {
    position: "absolute", top: 0, left: 0, right: 0, zIndex: 100,
    flexDirection: "row", alignItems: "center", gap: 4,
    backgroundColor: "rgba(13,13,14,0.96)", borderBottomWidth: 1, borderBottomColor: colors.border,
    paddingHorizontal: 8, paddingBottom: 8,
  },
  titleArea: { flex: 1, minWidth: 0, alignItems: "center", paddingHorizontal: 4 },
  bookTitle: { fontFamily: fonts.heading, color: colors.text, fontSize: 15 },
  chapterTitleTx: { fontFamily: fonts.medium, color: colors.primary, fontSize: 11, marginTop: 2 },

  bottomBar: {
    position: "absolute", bottom: 0, left: 0, right: 0, zIndex: 100,
    backgroundColor: "rgba(13,13,14,0.96)", borderTopWidth: 1, borderTopColor: colors.border,
    paddingHorizontal: 12, paddingTop: 6,
  },
  sliderRow: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 6 },
  sliderPct: { fontFamily: fonts.medium, color: colors.muted, fontSize: 11, minWidth: 34, textAlign: "center" },
  slider: { flex: 1, height: 36 },
  toolRow: { flexDirection: "row", justifyContent: "space-around", paddingTop: 4 },
  toolBtn: { alignItems: "center", gap: 4, paddingVertical: 6, minWidth: 72 },
  toolLabel: { fontFamily: fonts.medium, fontSize: 11, color: colors.muted },
  toolBadge: {
    position: "absolute", top: -6, right: -12, minWidth: 16, height: 16, borderRadius: 8, paddingHorizontal: 3,
    backgroundColor: colors.primary, alignItems: "center", justifyContent: "center",
  },
  toolBadgeText: { fontFamily: fonts.bold, fontSize: 9, color: colors.onPrimary },

  selBar: {
    position: "absolute", alignSelf: "center", zIndex: 120,
    flexDirection: "row", alignItems: "center",
    backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border,
    borderRadius: radius.pill, paddingHorizontal: 6, paddingVertical: 4,
    shadowColor: "#000", shadowOpacity: 0.45, shadowRadius: 16, shadowOffset: { width: 0, height: 8 }, elevation: 12,
  },
  selAction: { alignItems: "center", gap: 3, paddingHorizontal: 11, paddingVertical: 7, minWidth: 64 },
  selActionText: { fontFamily: fonts.medium, fontSize: 11, color: colors.textSoft },
  selDivider: { width: 1, height: 26, backgroundColor: colors.border },

  themeRow: { flexDirection: "row", gap: 10 },
  themeCard: {
    flex: 1, height: 88, borderRadius: radius.md, alignItems: "center", justifyContent: "center",
    borderWidth: 2, borderColor: colors.border,
  },
  themeCheck: {
    position: "absolute", top: 7, right: 7, width: 18, height: 18, borderRadius: 9,
    backgroundColor: colors.primary, alignItems: "center", justifyContent: "center",
  },
  selHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: -4, marginBottom: 10 },
  selHeadTitle: { fontFamily: fonts.semibold, fontSize: 15, color: colors.text },
  aiHint: { fontFamily: fonts.body, color: colors.muted, fontSize: 12.5, marginBottom: 12 },
  themeCardActive: { borderColor: colors.primary },
  fontRow: { flexDirection: "row", alignItems: "center", gap: 12 },

  tocItem: {
    flexDirection: "row", alignItems: "center", gap: 10, marginHorizontal: 12, marginVertical: 2,
    paddingHorizontal: 14, paddingVertical: 13, borderRadius: radius.sm,
  },
  tocItemActive: { backgroundColor: colors.primary },
  tocItemText: { flex: 1, fontFamily: fonts.medium, color: colors.text, fontSize: 14 },
  tocSubItem: { marginLeft: 28, paddingVertical: 10 },
  tocSubItemText: { flex: 1, fontFamily: fonts.body, color: colors.muted, fontSize: 13 },

  hlRow: {
    flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 14,
    borderBottomWidth: 1, borderBottomColor: colors.hairline,
  },
  hlBar: { width: 3, alignSelf: "stretch", borderRadius: 2, backgroundColor: colors.primary },
  hlText: { flex: 1, fontFamily: fonts.body, fontSize: 14, lineHeight: 21, color: colors.textSoft },

  quoteBox: {
    backgroundColor: colors.background, borderLeftWidth: 3, borderLeftColor: colors.primary,
    borderRadius: radius.xs, paddingHorizontal: 12, paddingVertical: 9, marginBottom: 12,
  },
  quoteText: { fontFamily: fonts.body, fontStyle: "italic", color: colors.textSoft, fontSize: 13, lineHeight: 19 },

  tabRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 12 },
  aiLoadRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 10 },
  aiLoadText: { fontFamily: fonts.body, color: colors.muted, fontSize: 13 },
  aiResponse: {
    backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border,
    borderRadius: radius.md, marginBottom: 12, flexGrow: 0,
  },
  aiResponseText: { fontFamily: fonts.body, color: colors.text, fontSize: 13.5, lineHeight: 21 },
  errorText: { fontFamily: fonts.body, color: colors.error, fontSize: 13, paddingVertical: 10 },

  tileRow: { flexDirection: "row", justifyContent: "space-between", marginTop: 4 },
  tile: { flex: 1, alignItems: "center", gap: 6 },
  tileIcon: {
    width: 46, height: 46, borderRadius: 14, alignItems: "center", justifyContent: "center",
    backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border,
  },
  tileIconActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  tileLabel: { fontFamily: fonts.medium, color: colors.muted, fontSize: 11 },

  imagineLoading: { height: 260, alignItems: "center", justifyContent: "center", marginBottom: 14 },
  imagineImgWrapper: {
    width: "100%", borderRadius: radius.md, overflow: "hidden", marginBottom: 14,
    borderWidth: 1, borderColor: colors.border, backgroundColor: colors.background,
  },
  imagineImg: { width: "100%" },
  imagineExpandHint: {
    position: "absolute", bottom: 10, right: 10, flexDirection: "row", alignItems: "center", gap: 6,
    backgroundColor: "rgba(0,0,0,0.6)", borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 5,
  },
  imagineExpandHintText: { fontFamily: fonts.medium, color: colors.text, fontSize: 11 },
  imagineUnavailable: {
    backgroundColor: colors.background, borderRadius: radius.md, padding: 24, marginBottom: 14, alignItems: "center",
  },
  imagineDescText: { fontFamily: fonts.body, color: colors.textSoft, fontSize: 14, lineHeight: 22 },

  lightboxWrap: { flex: 1, backgroundColor: "rgba(0,0,0,0.96)", alignItems: "center", justifyContent: "center" },
  lightboxImg: { width: "100%", height: "80%" },
  lightboxClose: { position: "absolute", right: 16, backgroundColor: "rgba(255,255,255,0.12)" },

  searchOverlay: {
    position: "absolute", top: 0, left: 0, right: 0, zIndex: 110,
    backgroundColor: "rgba(13,13,14,0.98)", borderBottomWidth: 1, borderBottomColor: colors.border,
    paddingHorizontal: 16, paddingBottom: 10,
  },
  searchBar: { flexDirection: "row", alignItems: "center", gap: 12 },
  searchCancel: { paddingVertical: 8 },
  searchCancelText: { fontFamily: fonts.medium, color: colors.primary, fontSize: 14 },
  searchNav: {
    flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 8,
  },
  searchCountBtn: { flexDirection: "row", alignItems: "center", gap: 6, paddingVertical: 6 },
  searchCount: { fontFamily: fonts.semibold, color: colors.textSoft, fontSize: 13 },
  resultsList: { maxHeight: 320, marginTop: 4 },
  resultRow: {
    backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border,
    borderRadius: radius.sm, padding: 12, marginBottom: 8,
  },
  resultRowActive: { borderColor: colors.primaryLine },
  resultText: { fontFamily: fonts.body, color: colors.textSoft, fontSize: 13, lineHeight: 19 },
  resultMatch: { fontFamily: fonts.semibold, color: colors.onPrimary, backgroundColor: colors.primary },
  searchEmptyText: { fontFamily: fonts.body, color: colors.muted, fontSize: 13, textAlign: "center", paddingTop: 12, paddingBottom: 2 },
});
