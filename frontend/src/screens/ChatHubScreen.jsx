import { useMemo, useState } from 'react'
import { View, Text, FlatList, StyleSheet } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useNavigation } from '@react-navigation/native'
import { Feather } from '@expo/vector-icons'
import { useLibrary } from '../hooks/useBooks'
import { colors, fonts, type, radius, coverUrl } from '../theme'
import { PressableScale, BookCover, ProgressBar, EmptyState, SearchField, FadeIn, Skeleton } from '../components/ui'

// AI Chat tab — every conversation belongs to a book, so this is a book picker
// (most recently read first) that opens that book's chat.
export default function ChatHubScreen() {
  const nav = useNavigation()
  const { data: books = [], isLoading } = useLibrary()
  const [q, setQ] = useState('')

  const list = useMemo(() => {
    const t = q.trim().toLowerCase()
    return t ? books.filter((b) => `${b.title} ${b.author}`.toLowerCase().includes(t)) : books
  }, [books, q])

  return (
    <SafeAreaView style={st.root} edges={['top']}>
      <View style={st.header}>
        <Text style={type.h1}>AI Chat</Text>
        <Text style={[type.caption, { marginTop: 4 }]}>Pick a book to talk about — answers never spoil what's ahead.</Text>
      </View>

      {books.length > 4 && (
        <SearchField value={q} onChangeText={setQ} placeholder="Find a book…" style={{ marginHorizontal: 20, marginBottom: 8 }} />
      )}

      {isLoading && books.length === 0 ? (
        <View style={{ padding: 20, gap: 12 }}>
          {[0, 1, 2].map((i) => <Skeleton key={i} height={84} rounded={radius.md} />)}
        </View>
      ) : (
        <FlatList
          data={list}
          keyExtractor={(b) => b.id}
          contentContainerStyle={{ padding: 20, paddingTop: 8, paddingBottom: 120, gap: 10 }}
          showsVerticalScrollIndicator={false}
          ListEmptyComponent={
            <EmptyState
              icon="message-circle"
              title={q ? 'No matching books' : 'No books yet'}
              subtitle={q ? 'Try another title or author.' : 'Add a book with the + button, then come back to chat about it.'}
            />
          }
          renderItem={({ item, index }) => (
            <FadeIn delay={Math.min(index, 8) * 40}>
              <PressableScale style={st.row} onPress={() => nav.navigate('Chat', { book: item })} haptics>
                <BookCover uri={coverUrl(item.coverUri, 120)} title={item.title} color={item.coverColor} width={44} rounded={6} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={st.title} numberOfLines={1}>{item.title}</Text>
                  <Text style={type.caption} numberOfLines={1}>{item.author}</Text>
                  {(item.progress ?? 0) > 0 && (
                    <View style={st.progRow}>
                      <ProgressBar value={item.progress} height={3} style={{ flex: 1 }} />
                      <Text style={st.pct}>{Math.round(item.progress)}%</Text>
                    </View>
                  )}
                </View>
                <View style={st.chatIcon}>
                  <Feather name="message-circle" size={17} color={colors.primary} />
                </View>
              </PressableScale>
            </FadeIn>
          )}
        />
      )}
    </SafeAreaView>
  )
}

const st = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  header: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 14 },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: 14, padding: 12,
    backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md,
  },
  title: { fontFamily: fonts.heading, fontSize: 16, color: colors.text, marginBottom: 2 },
  progRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8 },
  pct: { fontFamily: fonts.medium, fontSize: 11, color: colors.primary, minWidth: 30, textAlign: 'right' },
  chatIcon: {
    width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center',
    backgroundColor: colors.primaryDim, borderWidth: 1, borderColor: colors.primaryLine,
  },
})
