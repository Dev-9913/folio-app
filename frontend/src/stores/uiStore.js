import { create } from 'zustand'

export const ONBOARDED_KEY = 'folio_onboarded'

/**
 * UI store — global transient state that doesn't belong in any one page.
 * Toasts, modal visibility flags, sidebar state.
 */
export const useUIStore = create((set) => ({
  // ── Toast notifications ───────────────────────────────────────────────
  toasts: [],  // [{ id, message, type }]

  addToast: (message, type = 'info') => {
    const id = Date.now()
    set((s) => ({ toasts: [...s.toasts, { id, message, type }] }))
    setTimeout(() => {
      set((s) => ({ toasts: s.toasts.filter(t => t.id !== id) }))
    }, 3500)
  },

  removeToast: (id) => set((s) => ({ toasts: s.toasts.filter(t => t.id !== id) })),

  // ── Chat sidebar ──────────────────────────────────────────────────────
  chatSidebarOpen: false,
  setChatSidebarOpen: (open) => set({ chatSidebarOpen: open }),
  toggleChatSidebar: () => set((s) => ({ chatSidebarOpen: !s.chatSidebarOpen })),

  // ── Onboarding seen? (null until read from storage) ───────────────────
  onboarded: null,
  setOnboarded: (v) => set({ onboarded: v }),

  // ── Active chat session, per book ─────────────────────────────────────
  // Keyed by bookId so opening another book's chat never shows (or posts
  // into) the previous book's session.
  activeSessionByBook: {},
  setActiveSession: (bookId, sessionId) =>
    set((s) => ({ activeSessionByBook: { ...s.activeSessionByBook, [bookId]: sessionId } })),
}))
