import { useState, useEffect, useRef } from 'react'
import {
  View, Text, FlatList, TextInput, Pressable, Animated, Easing,
  ActivityIndicator, KeyboardAvoidingView, Platform,
  StyleSheet, ScrollView, Alert, useWindowDimensions,
} from 'react-native'
import * as Clipboard from 'expo-clipboard'
import { Feather } from '@expo/vector-icons'
import { SafeAreaView } from 'react-native-safe-area-context'
import { colors, fonts, type, radius, coverUrl } from '../theme'
import {
  IconButton, Button, PressableScale, BookCover, FadeIn, haptic, useBackClose,
} from '../components/ui'
import { useNavigation, useRoute } from '@react-navigation/native'
import { useUIStore }     from '../stores/uiStore'
import { useReaderStore } from '../stores/readerStore'
import {
  useChatSessions, useChatMessages,
  useCreateSession, useDeleteSession, useSendMessage,
} from '../hooks/useChat'

// Long responses collapse after this many chars
const COLLAPSE_THRESHOLD = 300

export default function ChatScreen() {
  const nav   = useNavigation()
  const route = useRoute()
  const { book, prefill } = route.params ?? {}

  const inputRef = useRef()
  const listRef  = useRef()
  const [input, setInput] = useState(prefill ?? '')

  const { chatSidebarOpen, setChatSidebarOpen, activeSessionByBook, setActiveSession } = useUIStore()
  const storedSessionId = book?.id ? activeSessionByBook[book.id] ?? null : null
  const readerProgress = useReaderStore((s) => s.progress)

  const { data: sessions = [], isLoading: sessionsLoading } = useChatSessions(book?.id)
  // Only trust the stored id once it is confirmed to be one of this book's sessions
  const activeSessionId = sessions.some(s => s.id === storedSessionId) ? storedSessionId : null
  const setActiveSessionId = (id) => book?.id && setActiveSession(book.id, id)
  const { data: messages = [], isLoading: msgsLoading }     = useChatMessages(activeSessionId)

  const createSession = useCreateSession(book?.id)
  const deleteSession = useDeleteSession(book?.id)
  const sendMessage   = useSendMessage(book?.id)

  // Track expanded state per message id
  const [expandedMsgs, setExpandedMsgs]     = useState({})
  const [retryingId,   setRetryingId]       = useState(null) // id of AI msg being retried
  const addToast = useUIStore((s) => s.addToast)

  // Start each visit with the drawer closed
  useEffect(() => { setChatSidebarOpen(false) }, [])

  useEffect(() => {
    if (sessions.length > 0 && !activeSessionId) {
      setActiveSessionId(sessions[0].id)
    }
  }, [sessions, activeSessionId])

  useEffect(() => {
    if (messages.length > 0) {
      setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 120)
    }
  }, [messages.length, sendMessage.isPending])

  const handleNewSession = () => {
    const title = `Chat ${new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`
    createSession.mutate(title, {
      onSuccess: () => { setInput(''); inputRef.current?.focus() },
    })
  }

  const handleSend = () => {
    const text = input.trim()
    if (!text || sendMessage.isPending) return
    if (!activeSessionId) {
      createSession.mutate(text.slice(0, 40), {
        onSuccess: (newSession) => sendMessage.mutate({ sessionId: newSession.id, content: text }),
      })
    } else {
      sendMessage.mutate({ sessionId: activeSessionId, content: text })
    }
    setInput('')
  }

  const handleRetry = (userContent, aiMsgId) => {
    if (sendMessage.isPending) return
    // Mark this AI bubble as being retried, then resend the original user message
    setRetryingId(aiMsgId)
    sendMessage.mutate({ sessionId: activeSessionId, content: userContent }, {
      onSettled: () => setRetryingId(null),
    })
  }

  const handleCopy = (content) => {
    Clipboard.setStringAsync(content).catch(() => {})
    haptic.success()
    addToast('Copied to clipboard', 'success')
  }

  const toggleExpand = (id) =>
    setExpandedMsgs(p => ({ ...p, [id]: !p[id] }))

  // Safe date formatter — handles ISO strings, timestamps, and undefined
  const formatTime = (iso) => {
    if (!iso) return ''
    const d = new Date(iso)
    if (isNaN(d.getTime())) return ''
    return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
  }

  const formatDate = (iso) => {
    if (!iso) return ''
    const d = new Date(iso)
    if (isNaN(d.getTime())) return ''
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
  }

  const renderMessage = ({ item: msg }) => {
    const isUser      = msg.role === 'user'
    const isLong      = msg.content.length > COLLAPSE_THRESHOLD
    const isExpanded  = !!expandedMsgs[msg.id]
    // Strip markdown bold/italic/heading markers Gemini sometimes returns
    const cleanContent = msg.content
      .replace(/\*\*(.+?)\*\*/g, '$1')
      .replace(/\*(.+?)\*/g, '$1')
      .replace(/^#+\s+/gm, '')
    const displayText = isLong && !isExpanded
      ? cleanContent.slice(0, COLLAPSE_THRESHOLD) + '…'
      : cleanContent
    // Prisma returns createdAt; optimistic messages use created_at
    const time = formatTime(msg.createdAt ?? msg.created_at)

    const openMenu = () => {
      if (isUser) {
        Alert.alert('Message', undefined, [
          { text: 'Copy',   onPress: () => handleCopy(msg.content) },
          { text: 'Send again', onPress: () => handleRetry(msg.content, null) },
          { text: 'Cancel', style: 'cancel' },
        ], { cancelable: true })
      } else {
        const idx     = messages.findIndex(m => m.id === msg.id)
        const userMsg = idx > 0 ? messages.slice(0, idx).reverse().find(m => m.role === 'user') : null
        const options = [{ text: 'Copy', onPress: () => handleCopy(msg.content) }]
        if (userMsg) options.push({ text: 'Regenerate', onPress: () => handleRetry(userMsg.content, msg.id) })
        options.push({ text: 'Cancel', style: 'cancel' })
        Alert.alert('Message', undefined, options, { cancelable: true })
      }
    }

    return (
      <FadeIn distance={8} duration={220} style={[st.msgRow, isUser ? st.msgRowUser : st.msgRowAI]}>
        {!isUser && <AiAvatar />}
        <Pressable
          onLongPress={() => { haptic.press(); openMenu() }}
          delayLongPress={350}
          style={[st.bubble, isUser ? st.bubbleUser : st.bubbleAI]}
        >
          {retryingId === msg.id ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 2 }}>
              <ActivityIndicator size="small" color={colors.primary} />
              <Text style={st.bubbleTextAI}>Regenerating…</Text>
            </View>
          ) : (
            <Text selectable style={[st.bubbleText, isUser ? st.bubbleTextUser : st.bubbleTextAI]}>{displayText}</Text>
          )}

          {isLong && (
            <Pressable onPress={() => toggleExpand(msg.id)} style={st.expandBtn} hitSlop={6}>
              <Text style={[st.expandBtnText, isUser && { color: colors.onPrimary }]}>
                {isExpanded ? 'Show less' : 'Show more'}
              </Text>
            </Pressable>
          )}

          {time !== '' && (
            <Text style={[st.timestamp, isUser ? st.timestampUser : st.timestampAI]}>{time}</Text>
          )}
        </Pressable>
      </FadeIn>
    )
  }

  const progressPct = Math.round(readerProgress || book?.progress || 0)

  return (
    <SafeAreaView style={st.root} edges={['top', 'bottom']}>
      {/* Header */}
      <View style={st.header}>
        <IconButton name="arrow-left" onPress={() => nav.goBack()} accessibilityLabel="Back" />
        <IconButton name="menu" onPress={() => setChatSidebarOpen(true)} size={19} accessibilityLabel="Conversations" />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={st.headerTitle}>AI Chat</Text>
          {book && <Text style={st.headerSub} numberOfLines={1}>{book.title}</Text>}
        </View>
        <IconButton
          name="edit"
          size={18}
          onPress={handleNewSession}
          disabled={createSession.isPending}
          accessibilityLabel="New conversation"
        />
      </View>

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {/* Empty state */}
        {!activeSessionId && !sessionsLoading ? (
          <ScrollView contentContainerStyle={st.emptyState} keyboardShouldPersistTaps="handled">
            <FadeIn style={{ alignItems: 'center' }}>
              <BookCover uri={coverUrl(book?.coverUri, 200)} title={book?.title} color={book?.coverColor} width={84} rounded={8} />
              <Text style={st.emptyTitle}>Chat about{'\n'}<Text style={{ color: colors.primary }}>{book?.title ?? 'this book'}</Text></Text>
              <Text style={st.emptySubtitle}>
                Ask about characters, themes or anything confusing.
                {progressPct > 0 ? `\nYou're ${progressPct}% through — answers won't spoil what's ahead.` : ''}
              </Text>
            </FadeIn>
            <Text style={[type.micro, { alignSelf: 'flex-start', marginTop: 28, marginBottom: 10 }]}>Try asking</Text>
            {SUGGESTIONS.map((q, i) => (
              <FadeIn key={q} delay={120 + i * 60} style={{ alignSelf: 'stretch' }}>
                <PressableScale style={st.suggestion} onPress={() => { setInput(q); inputRef.current?.focus() }} haptics>
                  <Feather name="corner-down-right" size={14} color={colors.primary} />
                  <Text style={st.suggestionText}>{q}</Text>
                </PressableScale>
              </FadeIn>
            ))}
          </ScrollView>
        ) : msgsLoading && activeSessionId ? (
          <View style={st.center}><ActivityIndicator color={colors.primary} size="large" /></View>
        ) : (
          <FlatList
            ref={listRef}
            data={messages}
            keyExtractor={m => m.id}
            style={{ flex: 1 }}
            contentContainerStyle={{ paddingHorizontal: 16, paddingVertical: 16, gap: 14 }}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            ListFooterComponent={
              sendMessage.isPending ? <TypingIndicator /> :
              messages[messages.length - 1]?.role === 'assistant' ? (
                <FadeIn delay={150} style={st.related}>
                  <Text style={st.relatedLabel}>Related</Text>
                  {RELATED.map((q) => (
                    <Pressable
                      key={q}
                      onPress={() => { haptic.tap(); setInput(q); inputRef.current?.focus() }}
                      style={({ pressed }) => [st.relatedRow, pressed && { backgroundColor: colors.card }]}
                    >
                      <Text style={st.relatedText}>{q}</Text>
                      <Feather name="arrow-up-right" size={14} color={colors.muted} />
                    </Pressable>
                  ))}
                </FadeIn>
              ) : null
            }
            renderItem={renderMessage}
          />
        )}

        {/* Input */}
        <View style={st.inputWrap}>
          <View style={st.inputRow}>
            <TextInput
              ref={inputRef}
              style={st.input}
              placeholder="Ask anything about this book…"
              placeholderTextColor={colors.faint}
              value={input}
              onChangeText={setInput}
              multiline
              selectionColor={colors.primary}
            />
            <PressableScale
              style={[st.sendBtn, (!input.trim() || sendMessage.isPending) && st.sendBtnDisabled]}
              onPress={handleSend}
              disabled={!input.trim() || sendMessage.isPending}
              scaleTo={0.88}
              haptics
              accessibilityLabel="Send"
            >
              {sendMessage.isPending
                ? <ActivityIndicator color={colors.onPrimary} size="small" />
                : <Feather name="arrow-up" size={19} color={colors.onPrimary} />}
            </PressableScale>
          </View>
        </View>
      </KeyboardAvoidingView>

      {/* Conversations drawer */}
      <Drawer open={chatSidebarOpen} onClose={() => setChatSidebarOpen(false)}>
        <View style={st.drawerHeader}>
          <Text style={type.h2}>Conversations</Text>
          <IconButton name="x" onPress={() => setChatSidebarOpen(false)} accessibilityLabel="Close" />
        </View>
        <Button
          title="New chat"
          icon="plus"
          variant="outline"
          size="sm"
          onPress={() => { setChatSidebarOpen(false); handleNewSession() }}
          style={{ marginHorizontal: 16, marginBottom: 12 }}
        />
        {sessionsLoading ? (
          <ActivityIndicator color={colors.primary} style={{ marginTop: 24 }} />
        ) : sessions.length === 0 ? (
          <Text style={[type.caption, { paddingHorizontal: 20, paddingTop: 8 }]}>No conversations yet.</Text>
        ) : (
          <FlatList
            data={sessions}
            keyExtractor={s => s.id}
            contentContainerStyle={{ paddingBottom: 24 }}
            renderItem={({ item: s }) => {
              const active = activeSessionId === s.id
              return (
                <Pressable
                  style={({ pressed }) => [st.sessionRow, active && st.sessionRowActive, pressed && { opacity: 0.75 }]}
                  onPress={() => { haptic.tap(); setActiveSessionId(s.id); setChatSidebarOpen(false) }}
                >
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={[st.sessionTitle, active && { color: colors.primary }]} numberOfLines={1}>{s.title || 'Untitled'}</Text>
                    {!!s.last_message && <Text style={st.sessionPreview} numberOfLines={1}>{s.last_message}</Text>}
                    <Text style={st.sessionDate}>{formatDate(s.createdAt ?? s.created_at)}</Text>
                  </View>
                  <IconButton name="trash-2" size={15} color={colors.muted} onPress={() => deleteSession.mutate(s.id)} accessibilityLabel="Delete conversation" />
                </Pressable>
              )
            }}
          />
        )}
      </Drawer>
    </SafeAreaView>
  )
}

const RELATED = [
  'Explain this chapter',
  'Who are the key characters so far?',
  'What are the major themes?',
]

const SUGGESTIONS = [
  'What are the major themes so far?',
  'Summarise the last chapter for me',
  'Who are the key characters?',
]

function AiAvatar() {
  return (
    <View style={st.avatar}>
      <Text style={st.avatarText}>F</Text>
    </View>
  )
}

// Three dots bouncing in sequence
function TypingIndicator() {
  const dots = [useRef(new Animated.Value(0)).current, useRef(new Animated.Value(0)).current, useRef(new Animated.Value(0)).current]
  useEffect(() => {
    const anims = dots.map((d, i) => Animated.loop(Animated.sequence([
      Animated.delay(i * 140),
      Animated.timing(d, { toValue: 1, duration: 280, useNativeDriver: true }),
      Animated.timing(d, { toValue: 0, duration: 280, useNativeDriver: true }),
      Animated.delay((2 - i) * 140),
    ])))
    anims.forEach(a => a.start())
    return () => anims.forEach(a => a.stop())
  }, [])
  return (
    <View style={[st.msgRow, { marginTop: 14 }]}>
      <AiAvatar />
      <View style={st.typingBubble}>
        {dots.map((d, i) => (
          <Animated.View key={i} style={[st.typingDot, { transform: [{ translateY: d.interpolate({ inputRange: [0, 1], outputRange: [0, -4] }) }], opacity: d.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }) }]} />
        ))}
      </View>
    </View>
  )
}

// Left drawer over a fading scrim
function Drawer({ open, onClose, children }) {
  const { width } = useWindowDimensions()
  const w = Math.min(width * 0.82, 340)
  const [mounted, setMounted] = useState(open)
  const a = useRef(new Animated.Value(0)).current
  useEffect(() => {
    if (open) {
      setMounted(true)
      Animated.timing(a, { toValue: 1, duration: 240, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start()
    } else if (mounted) {
      Animated.timing(a, { toValue: 0, duration: 200, easing: Easing.in(Easing.cubic), useNativeDriver: true }).start(() => setMounted(false))
    }
  }, [open])
  useBackClose(open, onClose)
  if (!mounted) return null
  return (
    <View style={StyleSheet.absoluteFill}>
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: colors.scrim, opacity: a }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close conversations" />
      </Animated.View>
      <Animated.View style={[st.drawer, { width: w, transform: [{ translateX: a.interpolate({ inputRange: [0, 1], outputRange: [-w, 0] }) }] }]}>
        <SafeAreaView edges={['top', 'bottom']} style={{ flex: 1 }}>{children}</SafeAreaView>
      </Animated.View>
    </View>
  )
}

const st = StyleSheet.create({
  root:   { flex: 1, backgroundColor: colors.background },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },

  header: {
    flexDirection: 'row', alignItems: 'center', gap: 2, paddingHorizontal: 8, paddingVertical: 6,
    borderBottomWidth: 1, borderBottomColor: colors.border,
  },
  headerTitle: { fontFamily: fonts.heading, fontSize: 17, color: colors.text },
  headerSub:   { fontFamily: fonts.body, fontSize: 12, color: colors.muted, marginTop: 1 },

  emptyState:    { flexGrow: 1, alignItems: 'center', justifyContent: 'center', padding: 28 },
  emptyTitle:    { fontFamily: fonts.heading, fontSize: 22, lineHeight: 30, color: colors.text, textAlign: 'center', marginTop: 18 },
  emptySubtitle: { fontFamily: fonts.body, fontSize: 13.5, lineHeight: 21, color: colors.muted, textAlign: 'center', marginTop: 8 },
  suggestion: {
    flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 8,
    backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border,
    borderRadius: radius.md, paddingHorizontal: 14, paddingVertical: 13,
  },
  suggestionText: { flex: 1, fontFamily: fonts.medium, fontSize: 14, color: colors.textSoft },

  msgRow:     { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  msgRowUser: { flexDirection: 'row-reverse' },
  msgRowAI:   { alignItems: 'flex-start' },
  related:      { marginLeft: 36, marginTop: 16 },
  relatedLabel: { fontFamily: fonts.medium, fontSize: 12, color: colors.muted, marginBottom: 8 },
  relatedRow: {
    flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'flex-start', marginBottom: 8,
    borderWidth: 1, borderColor: colors.border, borderRadius: radius.pill, paddingHorizontal: 14, paddingVertical: 8,
  },
  relatedText: { fontFamily: fonts.medium, fontSize: 13, color: colors.textSoft },
  avatar: {
    width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', marginTop: 2,
    backgroundColor: colors.primaryDim, borderWidth: 1, borderColor: colors.primaryLine,
  },
  avatarText: { fontFamily: fonts.headingBold, color: colors.primary, fontSize: 13 },

  bubble:         { maxWidth: '84%', borderRadius: 20, paddingHorizontal: 15, paddingVertical: 11 },
  bubbleUser:     { backgroundColor: colors.primary, borderBottomRightRadius: 6 },
  bubbleAI:       { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderBottomLeftRadius: 6 },
  bubbleText:     { fontFamily: fonts.body, fontSize: 14.5, lineHeight: 22 },
  bubbleTextUser: { color: colors.onPrimary, fontFamily: fonts.medium },
  bubbleTextAI:   { color: colors.textSoft, fontFamily: fonts.body },
  expandBtn:      { marginTop: 6 },
  expandBtnText:  { fontFamily: fonts.semibold, color: colors.primary, fontSize: 12 },
  timestamp:      { fontFamily: fonts.body, fontSize: 10, marginTop: 5 },
  timestampUser:  { color: 'rgba(13,13,14,0.55)', textAlign: 'right' },
  timestampAI:    { color: colors.faint },

  typingBubble: {
    flexDirection: 'row', gap: 5, alignItems: 'center', paddingHorizontal: 16, paddingVertical: 14,
    backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border,
    borderRadius: 20, borderBottomLeftRadius: 6,
  },
  typingDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.muted },

  inputWrap: { paddingHorizontal: 14, paddingTop: 8, paddingBottom: 10, borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.background },
  inputRow: {
    flexDirection: 'row', alignItems: 'flex-end', gap: 8,
    backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border,
    borderRadius: 24, paddingLeft: 16, paddingRight: 6, paddingVertical: 6,
  },
  input: { flex: 1, color: colors.text, fontFamily: fonts.body, fontSize: 14.5, lineHeight: 20, maxHeight: 120, paddingVertical: 8 },
  sendBtn: { width: 38, height: 38, borderRadius: 19, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  sendBtnDisabled: { opacity: 0.35 },

  drawer: {
    position: 'absolute', top: 0, bottom: 0, left: 0,
    backgroundColor: colors.surface, borderRightWidth: 1, borderRightColor: colors.border,
  },
  drawerHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingLeft: 20, paddingRight: 8, paddingVertical: 12 },
  sessionRow: {
    flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 10, marginBottom: 4,
    paddingLeft: 12, paddingVertical: 10, borderRadius: radius.sm,
  },
  sessionRowActive: { backgroundColor: colors.card },
  sessionTitle:   { fontFamily: fonts.medium, color: colors.text, fontSize: 14 },
  sessionPreview: { fontFamily: fonts.body, color: colors.muted, fontSize: 12, marginTop: 2 },
  sessionDate:    { fontFamily: fonts.body, color: colors.faint, fontSize: 11, marginTop: 3 },
})
