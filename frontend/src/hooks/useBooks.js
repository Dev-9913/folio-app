import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { File, Paths } from "expo-file-system";
import * as DocumentPicker from "expo-document-picker";
import {
  getAllBooks,
  saveBook,
  saveEpub,
  epubExists,
  hashEpubFile,
  randomCoverColor,
  updateBookMeta,
  downloadEpubFromUrl,
  deleteBook as deleteLocalBook,
  removeEpubFile,
  seEpubUrl,
} from "../utils/bookStore";
import * as api from "../services/api";
import { useUIStore } from "../stores/uiStore";

export const bookKeys = {
  all: () => ["books"],
  library: () => ["books", "library"],
  progress: (id) => ["books", id, "progress"],
  highlights: (id) => ["books", id, "highlights"],
};

// ── Queries ───────────────────────────────────────────────────────────────────

// ── useLibrary ────────────────────────────────────────────────────────────────
// LAZY SYNC: only syncs metadata on login — never downloads EPUBs here.
// EPUBs are downloaded on-demand when user taps a book (see useOpenBook).
// This means the library loads instantly on a new device with all book cards
// visible, and EPUB download only happens when the user actually wants to read.
export function useLibrary() {
  return useQuery({
    queryKey: bookKeys.library(),
    queryFn: async () => {
      const local = await getAllBooks();
      const localIds = new Set(local.map((b) => b.id));

      // ── Sync metadata from cloud (fast — no file downloads) ───────────────
      // Fetch book list from backend. Any books the user has on other devices
      // that aren't in local AsyncStorage yet get added as metadata-only entries
      // (no EPUB file). The book card shows immediately. EPUB downloads on tap.
      let cloudBooks = [];
      try {
        cloudBooks = (await api.getBooks()) ?? [];
      } catch {
        // Offline or network error — use local library only
      }

      // Add cloud books not in local storage as metadata-only stubs.
      // seSlug lets a Store book re-download from Standard Ebooks even when
      // no cloud copy was uploaded.
      const localById = new Map(local.map((b) => [b.id, b]));
      const slugsToPush = [];
      for (const b of cloudBooks) {
        if (!localIds.has(b.id)) {
          await saveBook({
            id: b.id,
            title: b.title || "Unknown Title",
            author: b.author || "Unknown Author",
            coverColor: randomCoverColor(),
            coverUri: b.coverUrl ?? null,
            addedAt: b.createdAt ?? new Date().toISOString(),
            cloudSynced: b.cloudSynced ?? false,
            seSlug: b.seSlug ?? undefined,
            epubReady: false, // ← marks this as metadata-only, no local EPUB
          });
          localIds.add(b.id);
          continue;
        }
        const mine = localById.get(b.id);
        if (b.seSlug && !mine.seSlug) {
          // Stub saved before the server knew the slug — backfill it locally
          await updateBookMeta(b.id, { seSlug: b.seSlug, coverUri: mine.coverUri ?? b.coverUrl ?? null });
        } else if (mine.seSlug && !b.seSlug) {
          // Store book registered before the server stored slugs — push it up
          slugsToPush.push(mine);
        }
      }
      if (slugsToPush.length) {
        // One at a time, in the background; stops once the server has them all
        (async () => {
          for (const m of slugsToPush) {
            await api.registerBook(m.id, { title: m.title, author: m.author, seSlug: m.seSlug }).catch(() => {});
          }
        })();
      }

      // Re-read after metadata sync
      const all = await getAllBooks();

      // GET /books already carries each book's progress — use it instead of
      // one /progress request per book (that burst hit the API rate limit).
      const cloudById = new Map(cloudBooks.map((b) => [b.id, b]));
      const withProgress = all.map((b) => {
        const c = cloudById.get(b.id);
        return {
          ...b,
          progress: parseFloat(c?.percentage ?? 0),
          cfi: c?.cfi ?? null,
          lastRead: c?.last_read ?? null,
          lastReadAt: c?.lastReadAt ?? c?.last_read ?? b.lastReadAt ?? null,
          epubReady: b.epubReady !== false ? epubExists(b.id) : false,
        };
      });

      // Sort by lastReadAt from cloud (authoritative cross-device order),
      // fall back to local lastRead, then addedAt for unread books
      return withProgress.sort((a, b) => {
        const aTime = a.lastReadAt || a.lastRead || a.addedAt;
        const bTime = b.lastReadAt || b.lastRead || b.addedAt;
        if (!aTime && !bTime) return 0;
        if (!aTime) return 1;
        if (!bTime) return -1;
        return new Date(bTime) - new Date(aTime);
      });
    },
    staleTime: 30_000,
    gcTime: 300_000,
  });
}

// ── useOpenBook ───────────────────────────────────────────────────────────────
// Call this before navigating to ReaderScreen.
// If EPUB exists locally → resolves immediately.
// If EPUB is cloud-synced but not downloaded → downloads first, then resolves.
// Returns { bookId, ready: true } on success.
export function useOpenBook() {
  const qc = useQueryClient();
  const addToast = useUIStore((s) => s.addToast);

  return useMutation({
    mutationFn: async (book) => {
      // Already have it locally — open immediately
      if (epubExists(book.id)) return { bookId: book.id, ready: true };

      // Store books come straight back from Standard Ebooks
      if (book.seSlug) {
        await downloadEpubFromUrl(book.id, seEpubUrl(book.seSlug));
      } else {
        // Imported books — from the user's cloud copy, if there is one
        if (!book.cloudSynced) {
          throw new Error("EPUB not available — please upload this book again.");
        }
        const { url } = await api.getDownloadUrl(book.id);
        if (!url) throw new Error("Could not get download URL.");
        await downloadEpubFromUrl(book.id, url);
      }

      // Mark as ready in AsyncStorage
      await updateBookMeta(book.id, { epubReady: true });

      // Refresh library so the card updates
      qc.invalidateQueries({ queryKey: bookKeys.library() });

      return { bookId: book.id, ready: true };
    },
    onError: (err) => {
      addToast(err.message || "Could not open book", "error");
    },
  });
}

// ── useProgress ───────────────────────────────────────────────────────────────
export function useProgress(bookId) {
  return useQuery({
    queryKey: bookKeys.progress(bookId),
    queryFn: () => api.getProgress(bookId),
    enabled: !!bookId,
    staleTime: 10_000,
    retry: false,
  });
}

// ── useHighlights ─────────────────────────────────────────────────────────────
export function useHighlights(bookId) {
  return useQuery({
    queryKey: bookKeys.highlights(bookId),
    queryFn: () => api.getHighlights(bookId),
    enabled: !!bookId,
    staleTime: 60_000,
  });
}

// ── useUploadBook ─────────────────────────────────────────────────────────────
export function useUploadBook() {
  const qc = useQueryClient();
  const addToast = useUIStore((s) => s.addToast);

  return useMutation({
    mutationKey: ["uploadBook"], // lets other screens show "Adding book…"
    mutationFn: async (asset) => {
      const { id, legacyId } = await hashEpubFile(asset.uri);

      const existing = await getAllBooks();
      // Same file uploaded before the per-user ID change → keep the old entry
      if (existing.find((b) => b.id === legacyId)) return legacyId;

      if (!existing.find((b) => b.id === id)) {
        // saveEpub now handles "destination already exists" gracefully
        await saveEpub(id, asset.uri);

        const meta = {
          id,
          title: (asset.name ?? "Unknown").replace(/\.epub$/i, "").replace(/_/g, " "),
          author: "Unknown Author",
          coverColor: randomCoverColor(),
          addedAt: new Date().toISOString(),
          epubReady: true,
        };
        await saveBook(meta);

        // Register in backend DB
        await api
          .registerBook(id, { title: meta.title, author: meta.author })
          .catch(() => {});

        // ── Phase D: Upload to Supabase Storage for cross-device sync ────────
        // Fire-and-forget — local save already succeeded, upload failure is
        // non-fatal. User gets the book locally, it'll appear on other devices
        // once they next open the app (cloud sync in useLibrary picks it up).
        try {
          const epubFile = new File(Paths.document, "books", `${id}.epub`);
          const formData = new FormData();
          formData.append("epub", {
            uri: epubFile.uri,
            type: asset.mimeType || "application/epub+zip",
            name: `${id}.epub`,
          });
          await api.uploadEpub(id, formData);
          console.log(`[Upload] Cloud upload complete for ${id}`);
        } catch (e) {
          console.warn(
            `[Upload] Cloud upload failed for ${id} (local save OK):`,
            e?.message,
          );
        }
      }
      return id;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: bookKeys.library() });
      addToast("Book added to your library", "success");
    },
    onError: (err) => {
      console.log("Upload error:", err?.message, err);
      addToast("Failed to add book — please try again", "error");
    },
  });
}

// ── useAddBookFromDevice ──────────────────────────────────────────────────────
// Opens the system file picker for an EPUB and imports it. Shared by the
// centre "+" tab button and the empty-library call to action.
export function useAddBookFromDevice() {
  const upload = useUploadBook();
  const addToast = useUIStore((s) => s.addToast);
  const pick = async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: "application/epub+zip",
        copyToCacheDirectory: true,
      });
      if (result.canceled) return;
      upload.mutate(result.assets[0]);
    } catch {
      addToast("Could not open the file picker", "error");
    }
  };
  return { pick, isPending: upload.isPending };
}

// ── useSaveProgress ───────────────────────────────────────────────────────────
export function useSaveProgress(bookId) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data) => api.saveProgress(bookId, data),
    onSuccess: (saved) => {
      qc.setQueryData(bookKeys.progress(bookId), saved);
      const now = new Date().toISOString();
      
      qc.setQueryData(bookKeys.library(), (old) => {
        if (!old) return old;
        const updated = old.map((b) =>
          b.id === bookId
            ? {
                ...b,
                progress: parseFloat(saved.percentage ?? 0),
                cfi: saved.cfi ?? null,
                lastRead: saved.updated_at ?? saved.updatedAt ?? now,
                lastReadAt: now,
              }
            : b,
        );
        // INSTANT SORT: Prevents the UI from jumping when the backend syncs
        return updated.sort((a, b) => {
          const timeA = new Date(a.lastReadAt || a.lastRead || a.addedAt || 0).getTime();
          const timeB = new Date(b.lastReadAt || b.lastRead || b.addedAt || 0).getTime();
          return timeB - timeA;
        });
      });
    },
  });
}

// ── useAddHighlight ───────────────────────────────────────────────────────────
export function useAddHighlight(bookId) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data) => api.saveHighlight(bookId, data),
    onMutate: async (newHL) => {
      await qc.cancelQueries({ queryKey: bookKeys.highlights(bookId) });
      const prev = qc.getQueryData(bookKeys.highlights(bookId));
      qc.setQueryData(bookKeys.highlights(bookId), (old) => [
        {
          id: `opt-${Date.now()}`,
          ...newHL,
          created_at: new Date().toISOString(),
        },
        ...(old ?? []),
      ]);
      return { prev };
    },
    onError: (_e, _v, ctx) => qc.setQueryData(bookKeys.highlights(bookId), ctx.prev),
    onSettled: () => qc.invalidateQueries({ queryKey: bookKeys.highlights(bookId) }),
  });
}

// ── useDeleteHighlight ────────────────────────────────────────────────────────
export function useDeleteHighlight(bookId) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id) => api.deleteHighlight(bookId, id),
    onMutate: async (id) => {
      await qc.cancelQueries({ queryKey: bookKeys.highlights(bookId) });
      const prev = qc.getQueryData(bookKeys.highlights(bookId));
      qc.setQueryData(bookKeys.highlights(bookId), (old) => old?.filter((h) => h.id !== id));
      return { prev };
    },
    onError: (_e, _v, ctx) => qc.setQueryData(bookKeys.highlights(bookId), ctx.prev),
  });
}
// ── useDeleteBook ─────────────────────────────────────────────────────────────
// Removes the book from the account (server row + cloud EPUB) and from this
// device. The server delete must succeed first — otherwise the next library
// sync would bring the book straight back.
export function useDeleteBook() {
  const qc = useQueryClient();
  const addToast = useUIStore((s) => s.addToast);
  return useMutation({
    mutationFn: async (book) => {
      try {
        await api.deleteBook(book.id);
      } catch (err) {
        // Never registered on the server (e.g. imported offline) — fine
        if (err?.error !== "Book not found") throw err;
      }
      await deleteLocalBook(book.id);
      return book;
    },
    onSuccess: (book) => {
      qc.setQueryData(bookKeys.library(), (old) => old?.filter((b) => b.id !== book.id));
      qc.removeQueries({ queryKey: ["books", book.id] });
      qc.invalidateQueries({ queryKey: ["shelves"] });
      qc.invalidateQueries({ queryKey: ["profile"] });
      addToast(`Removed “${book.title}”`, "success");
    },
    onError: (err) => {
      addToast(err?.error || err?.message || "Couldn’t remove the book — check your connection.", "error");
    },
  });
}

// ── useRemoveDownload ─────────────────────────────────────────────────────────
// "Remove download" (Play Books / Kindle style): frees space on this phone but
// keeps the book, its progress and highlights; tapping it downloads it again.
export function useRemoveDownload() {
  const qc = useQueryClient();
  const addToast = useUIStore((s) => s.addToast);
  return useMutation({
    mutationFn: async (book) => { await removeEpubFile(book.id); return book; },
    onSuccess: (book) => {
      qc.setQueryData(bookKeys.library(), (old) =>
        old?.map((b) => (b.id === book.id ? { ...b, epubReady: false } : b)));
      addToast("Download removed — tap the book to get it back", "success");
    },
  });
}

// A book can be fetched again later (so its file is safe to remove)
export const canRedownload = (book) => !!(book?.seSlug || book?.cloudSynced);
