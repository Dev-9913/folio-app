import { useState } from 'react'
import { View, Text, ScrollView, Pressable, StyleSheet } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { Feather } from '@expo/vector-icons'
import { LinearGradient } from 'expo-linear-gradient'
import Constants from 'expo-constants'
import { useUser, useAuth } from '@clerk/clerk-expo'
import { useLibrary }        from '../hooks/useBooks'
import { usePurchases }      from '../hooks/useStore'
import { useNavigation }     from '@react-navigation/native'
import { useHighlightCount, useProfile } from '../hooks/useProfile'
import { useReaderStore }    from '../stores/readerStore'
import { queryClient }       from '../lib/queryClient'
import { initBookStore }     from '../utils/bookStore'
import { colors, fonts, type, radius, readerThemes } from '../theme'
import {
  Avatar, Button, IconButton, PressableScale, Sheet, ConfirmDialog, FadeIn, haptic,
} from '../components/ui'

// ── Streak calculation ────────────────────────────────────────────────────────
function calcStreak(books) {
  if (!books?.length) return 0

  const readDates = new Set()
  for (const b of books) {
    const ts = b.lastReadAt || b.lastRead
    if (!ts) continue
    try {
      const d = new Date(ts)
      const dateStr = d.toLocaleDateString('en-CA')
      readDates.add(dateStr)
    } catch {}
  }

  if (readDates.size === 0) return 0

  let streak = 0
  const today = new Date()
  today.setHours(0, 0, 0, 0)

  for (let i = 0; i < 365; i++) {
    const d = new Date(today)
    d.setDate(today.getDate() - i)
    const dateStr = d.toLocaleDateString('en-CA')

    if (readDates.has(dateStr)) {
      streak++
    } else {
      if (i === 0) continue
      break
    }
  }

  return streak
}

export default function ProfileScreen() {
  const { user: clerkUser } = useUser()
  const { signOut } = useAuth()

  const { data: books = [] }  = useLibrary()
  const { data: hlData }      = useHighlightCount()
  const { data: profileData } = useProfile()

  const theme       = useReaderStore((s) => s.theme)
  const fontSize    = useReaderStore((s) => s.fontSize)
  const setTheme    = useReaderStore((s) => s.setTheme)
  const setFontSize = useReaderStore((s) => s.setFontSize)

  const [prefsOpen,   setPrefsOpen]   = useState(false)
  const [privacyOpen, setPrivacyOpen] = useState(false)
  const [purchasesOpen, setPurchasesOpen] = useState(false)
  const nav = useNavigation()
  const { data: purchases = [] } = usePurchases()
  const [confirmOut,  setConfirmOut]  = useState(false)

  const name  = (profileData?.name && profileData.name !== 'Reader')
    ? profileData.name
    : (clerkUser?.fullName || clerkUser?.firstName || 'Reader')
  const email   = profileData?.email ?? clerkUser?.emailAddresses?.[0]?.emailAddress ?? ''
  const hlCount = hlData?.count ?? 0
  const streak  = calcStreak(books)
  const readBooks = books.filter(b => (b.progress ?? 0) > 0)
  const version = Constants.expoConfig?.version ?? '1.0.0'

  const handleSignOut = async () => {
    setConfirmOut(false)
    queryClient.clear()
    initBookStore(null)
    await signOut()
  }

  return (
    <SafeAreaView style={st.root} edges={['top']}>
      <ScrollView contentContainerStyle={{ paddingBottom: 120 }} showsVerticalScrollIndicator={false}>
        <View style={st.inner}>
          <View style={st.topRow}>
            <IconButton name="settings" onPress={() => setPrefsOpen(true)} accessibilityLabel="Reading preferences" />
          </View>

          {/* Identity */}
          <FadeIn style={st.identity}>
            <LinearGradient colors={['rgba(244,185,66,0.10)', 'rgba(244,185,66,0)']} style={st.glow} />
            <Avatar name={name} size={84} />
            <Text style={st.name}>{name}</Text>
            {!!email && <Text style={type.caption}>{email}</Text>}
          </FadeIn>

          {/* Stats */}
          <FadeIn delay={60} style={st.stats}>
            <Stat value={books.length} label="Books" />
            <View style={st.statDivider} />
            <Stat value={readBooks.length} label="Read" />
            <View style={st.statDivider} />
            <Stat value={hlCount} label="Highlights" />
            <View style={st.statDivider} />
            <Stat value={streak} label="Streak" icon={streak > 0 ? 'zap' : null} accent={streak > 0} />
          </FadeIn>
          <Text style={st.streakNote}>
            {streak > 0
              ? (streak === 1 ? 'You read today — keep the momentum going.' : `${streak} days in a row — don't break the chain.`)
              : 'Open any book today to start a reading streak.'}
          </Text>

          {/* Settings */}
          <Text style={[type.micro, { marginTop: 28, marginBottom: 10 }]}>Settings</Text>
          <View style={st.group}>
            <Row
              icon="type"
              label="Reading preferences"
              value={`${readerThemes[theme]?.label ?? 'Dark'} · ${fontSize}px`}
              onPress={() => setPrefsOpen(true)}
            />
            <Row icon="cloud" label="Cloud sync" value="On" info />
            <Row icon="shopping-bag" label="Purchases" value={purchases.length ? String(purchases.length) : 'None'} onPress={() => setPurchasesOpen(true)} />
            <Row icon="shield" label="Privacy" onPress={() => setPrivacyOpen(true)} last />
          </View>

          <Text style={[type.micro, { marginTop: 24, marginBottom: 10 }]}>About</Text>
          <View style={st.group}>
            <Row icon="book" label="Free books from" value="Standard Ebooks" info />
            <Row icon="info" label="Version" value={version} info last />
          </View>

          <Button
            title="Sign Out"
            variant="danger"
            icon="log-out"
            onPress={() => setConfirmOut(true)}
            style={{ marginTop: 28 }}
          />
        </View>
      </ScrollView>

      {/* Reading preferences — same settings as the reader's Appearance panel */}
      <Sheet visible={prefsOpen} onClose={() => setPrefsOpen(false)} title="Reading preferences">
        <Text style={[type.micro, { marginBottom: 10 }]}>Theme</Text>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          {Object.entries(readerThemes).map(([key, t]) => (
            <PressableScale
              key={key}
              onPress={() => { haptic.tap(); setTheme(key) }}
              style={[st.themeCard, { backgroundColor: t.bg }, theme === key && { borderColor: colors.primary }]}
              accessibilityLabel={`${t.label} theme`}
            >
              <Text style={{ fontFamily: fonts.heading, fontSize: 22, color: t.text }}>Aa</Text>
              <Text style={{ fontFamily: fonts.medium, fontSize: 12, color: t.text, opacity: 0.75, marginTop: 4 }}>{t.label}</Text>
            </PressableScale>
          ))}
        </View>
        <Text style={[type.micro, { marginTop: 24, marginBottom: 10 }]}>Text size</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <IconButton name="minus" variant="filled" disabled={fontSize <= 12} onPress={() => { haptic.tap(); setFontSize(Math.max(12, fontSize - 1)) }} accessibilityLabel="Smaller text" />
          <View style={{ flex: 1, alignItems: 'center' }}>
            <Text style={{ fontFamily: fonts.heading, color: colors.text, fontSize: Math.min(fontSize + 4, 30) }}>Aa</Text>
            <Text style={type.caption}>{fontSize}px</Text>
          </View>
          <IconButton name="plus" variant="filled" disabled={fontSize >= 28} onPress={() => { haptic.tap(); setFontSize(Math.min(28, fontSize + 1)) }} accessibilityLabel="Larger text" />
        </View>
        <Text style={[type.caption, { marginTop: 18, textAlign: 'center' }]}>Applies the next time you open a book.</Text>
      </Sheet>

      {/* Purchases — every paid book stays here for good, even if removed from the library */}
      <Sheet visible={purchasesOpen} onClose={() => setPurchasesOpen(false)} title="Purchases" right={<Text style={type.caption}>{purchases.length}</Text>}>
        {purchases.length === 0 ? (
          <Text style={[type.body, { color: colors.muted, paddingVertical: 16 }]}>Books you buy in the Store will appear here.</Text>
        ) : (
          <>
            <Text style={[type.caption, { marginBottom: 6 }]}>You own these books. Removing one from your library never cancels the purchase — download it again here at no cost.</Text>
            <ScrollView style={{ maxHeight: 420 }} showsVerticalScrollIndicator={false}>
              {purchases.map((p) => {
                const inLibrary = books.some((b) => b.seSlug === p.catalogBookId)
                return (
                  <Pressable
                    key={p.id}
                    onPress={() => {
                      setPurchasesOpen(false)
                      if (p.catalogBookId) nav.navigate('StoreBookDetail', { book: { id: p.catalogBookId, title: p.bookTitle, author: p.bookAuthor, isPaid: true } })
                    }}
                    style={({ pressed }) => [st.purchaseRow, pressed && { opacity: 0.6 }]}
                  >
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={type.bodyStrong} numberOfLines={1}>{p.bookTitle}</Text>
                      <Text style={type.caption} numberOfLines={1}>
                        {[p.bookAuthor, `₹${(p.amountPaise ?? 0) / 100}`, new Date(p.createdAt).toLocaleDateString()].filter(Boolean).join(' · ')}
                      </Text>
                    </View>
                    <Text style={[st.purchaseState, !inLibrary && { color: colors.primary }]}>{inLibrary ? 'In library' : 'Get again'}</Text>
                    <Feather name="chevron-right" size={16} color={colors.faint} />
                  </Pressable>
                )
              })}
            </ScrollView>
          </>
        )}
      </Sheet>

      <Sheet visible={privacyOpen} onClose={() => setPrivacyOpen(false)} title="Privacy">
        {[
          ['smartphone', 'Your books stay on your device', 'EPUB files are stored locally. If cloud sync is on, a private copy is kept so your other devices can download it.'],
          ['refresh-cw', 'We sync your reading, not your data', 'Progress, highlights, shelves and chats are saved to your account so they follow you across devices.'],
          ['cpu', 'AI requests', 'Only the passage you select (and your question) is sent to the AI to answer it.'],
        ].map(([icon, title, body]) => (
          <View key={title} style={st.privacyRow}>
            <View style={st.privacyIcon}><Feather name={icon} size={16} color={colors.primary} /></View>
            <View style={{ flex: 1 }}>
              <Text style={type.bodyStrong}>{title}</Text>
              <Text style={[type.body, { color: colors.muted, marginTop: 3 }]}>{body}</Text>
            </View>
          </View>
        ))}
      </Sheet>

      <ConfirmDialog
        visible={confirmOut}
        title="Sign out?"
        message="Your books stay on this device and your progress is saved to your account."
        confirmLabel="Sign Out"
        destructive
        onConfirm={handleSignOut}
        onCancel={() => setConfirmOut(false)}
      />
    </SafeAreaView>
  )
}

function Stat({ value, label, accent, icon }) {
  return (
    <View style={st.stat}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
        <Text style={[st.statValue, accent && { color: colors.primary }]}>{value}</Text>
        {icon && <Feather name={icon} size={14} color={colors.primary} />}
      </View>
      <Text style={st.statLabel} numberOfLines={1}>{label}</Text>
    </View>
  )
}

function Row({ icon, label, value, onPress, info, last }) {
  const content = (
    <>
      <View style={st.rowIcon}><Feather name={icon} size={18} color={colors.primary} /></View>
      <Text style={st.rowLabel}>{label}</Text>
      {!!value && <Text style={st.rowValue} numberOfLines={1}>{value}</Text>}
      {!info && <Feather name="chevron-right" size={18} color={colors.faint} />}
    </>
  )
  const style = [st.row, !last && st.rowBorder]
  if (info) return <View style={style}>{content}</View>
  return (
    <Pressable onPress={() => { haptic.tap(); onPress?.() }} style={({ pressed }) => [style, pressed && { backgroundColor: colors.card }]}>
      {content}
    </Pressable>
  )
}

const st = StyleSheet.create({
  root:  { flex: 1, backgroundColor: colors.background },
  inner: { width: '100%', maxWidth: 560, alignSelf: 'center', paddingHorizontal: 20 },

  topRow: { flexDirection: 'row', justifyContent: 'flex-end', marginTop: 4, marginRight: -8 },
  identity: { alignItems: 'center', paddingBottom: 8 },
  glow: { position: 'absolute', top: -90, left: -20, right: -20, height: 260 },
  name: { fontFamily: fonts.heading, fontSize: 24, color: colors.text, marginTop: 14, marginBottom: 3 },

  stats: {
    flexDirection: 'row', alignItems: 'center', marginTop: 20, paddingVertical: 16,
    backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: radius.lg,
  },
  stat: { flex: 1, alignItems: 'center' },
  statValue: { fontFamily: fonts.headingBold, fontSize: 22, color: colors.text },
  statLabel: { fontFamily: fonts.medium, fontSize: 11, color: colors.muted, marginTop: 2 },
  statDivider: { width: 1, height: 30, backgroundColor: colors.border },
  streakNote: { fontFamily: fonts.body, fontSize: 12, color: colors.muted, textAlign: 'center', marginTop: 10 },

  group: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: radius.lg, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16, paddingVertical: 14 },
  rowBorder: { borderBottomWidth: 1, borderBottomColor: colors.hairline },
  rowIcon: { width: 24, alignItems: 'center', justifyContent: 'center' },
  rowLabel: { flex: 1, fontFamily: fonts.medium, fontSize: 14.5, color: colors.text },
  rowValue: { fontFamily: fonts.body, fontSize: 13, color: colors.muted, maxWidth: 150 },

  themeCard: {
    flex: 1, height: 84, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center',
    borderWidth: 2, borderColor: colors.border,
  },
  purchaseRow: {
    flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 13,
    borderBottomWidth: 1, borderBottomColor: colors.hairline,
  },
  purchaseState: { fontFamily: fonts.semibold, fontSize: 12, color: colors.muted },
  privacyRow: { flexDirection: 'row', gap: 14, paddingVertical: 12 },
  privacyIcon: {
    width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center',
    backgroundColor: colors.primaryDim,
  },
})
