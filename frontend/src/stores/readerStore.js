import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import AsyncStorage from '@react-native-async-storage/async-storage'

// Only the reading preferences (theme, font size) are persisted; everything
// else is per-session reader state.
export const useReaderStore = create(persist((set, get) => ({
  bookId:       null,
  bookTitle:    '',
  bookAuthor:   '',
  coverColor:   '#2D3561',

  currentCfi:   null,
  progress:     0,
  chapterTitle: '',

  theme:        'dark',
  fontSize:     17,

  // Start hidden — text fills screen immediately, tap to show controls
  showControls: false,

  selection: { text: '', cfi: null },

  setBook: (meta) => set({
    bookId:     meta.id,
    bookTitle:  meta.title,
    bookAuthor: meta.author,
    coverColor: meta.coverColor,
  }),

  setPosition: (cfi, pct) => set({ currentCfi: cfi, progress: pct }),

  setChapter: (title) => set({ chapterTitle: title }),

  setTheme: (theme) => set({ theme }),

  setFontSize: (fontSize) => set({ fontSize }),

  toggleControls: () => set((s) => ({ showControls: !s.showControls })),

  setSelection: (text, cfi) => set({ selection: { text, cfi } }),

  clearSelection: () => set({ selection: { text: '', cfi: null } }),

  leaveReader: () => set({
    bookId:       null,
    currentCfi:   null,
    progress:     0,
    chapterTitle: '',
    selection:    { text: '', cfi: null },
    showControls: false,
  }),
}), {
  name: 'folio_reader_prefs',
  storage: createJSONStorage(() => AsyncStorage),
  partialize: (s) => ({ theme: s.theme, fontSize: s.fontSize }),
}))
