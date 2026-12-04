import { useRef, useState } from 'react'
import { View, Text, Animated, StyleSheet, useWindowDimensions, Pressable, Image } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import { SafeAreaView } from 'react-native-safe-area-context'
import { Feather } from '@expo/vector-icons'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { colors, fonts } from '../theme'
import { PressableScale, haptic } from '../components/ui'
import { useUIStore, ONBOARDED_KEY } from '../stores/uiStore'

const ART = require('../../assets/art/onboarding.jpg')

const SLIDES = [
  {
    key: 'welcome',
    title: 'Folio',
    subtitle: 'Your AI reading companion',
    features: [
      { icon: 'book-open',      text: 'Read beautifully' },
      { icon: 'message-circle', text: 'Ask anything' },
      { icon: 'refresh-cw',     text: 'Sync your progress' },
    ],
  },
  {
    key: 'ask',
    title: 'Ask the book',
    subtitle: 'Select any passage to explain, summarise or define it — or chat about the story. Folio knows how far you are, so nothing gets spoiled.',
  },
  {
    key: 'imagine',
    title: 'See the story',
    subtitle: 'Turn a scene into an image, keep highlights, and pick up on any device right where you left off.',
  },
]

export default function OnboardingScreen() {
  const { width, height } = useWindowDimensions()
  const listRef = useRef(null)
  const scrollX = useRef(new Animated.Value(0)).current
  const [index, setIndex] = useState(0)
  const [pageH, setPageH] = useState(0)
  const setOnboarded = useUIStore((s) => s.setOnboarded)
  const last = index === SLIDES.length - 1
  const artH = Math.max(height * 0.68, width)

  const finish = async () => {
    haptic.success()
    try { await AsyncStorage.setItem(ONBOARDED_KEY, '1') } catch {}
    setOnboarded(true) // Navigation swaps this screen for Login
  }

  const next = () => {
    if (last) return finish()
    haptic.tap()
    listRef.current?.scrollToIndex({ index: index + 1, animated: true })
  }

  // Art drifts slightly slower than the swipe — a gentle parallax
  const artShift = scrollX.interpolate({
    inputRange: [0, width * (SLIDES.length - 1)],
    outputRange: [0, -40],
    extrapolate: 'clamp',
  })

  return (
    <View style={st.root}>
      {/* Square art, sized to the top ~68% and framed on the moon (≈62% across) */}
      <Animated.View style={[st.artWrap, { height: artH, transform: [{ translateX: artShift }] }]}>
        <Image source={ART} style={{ position: 'absolute', top: 0, width: artH, height: artH, left: width / 2 - artH * 0.6 }} resizeMode="cover" />
      </Animated.View>
      <LinearGradient
        colors={['rgba(13,13,14,0.15)', 'rgba(13,13,14,0)', 'rgba(13,13,14,0.75)', colors.background]}
        locations={[0, 0.25, 0.5, 0.68]}
        style={StyleSheet.absoluteFill}
      />

      <SafeAreaView style={{ flex: 1 }}>
        <View style={st.topRow}>
          {!last && (
            <Pressable onPress={finish} hitSlop={12} accessibilityLabel="Skip introduction">
              <Text style={st.skip}>Skip</Text>
            </Pressable>
          )}
        </View>

        <View style={{ flex: 1 }} onLayout={(e) => setPageH(e.nativeEvent.layout.height)}>
          {pageH > 0 && (
            <Animated.FlatList
              ref={listRef}
              data={SLIDES}
              keyExtractor={(s) => s.key}
              horizontal
              pagingEnabled
              bounces={false}
              showsHorizontalScrollIndicator={false}
              onScroll={Animated.event([{ nativeEvent: { contentOffset: { x: scrollX } } }], { useNativeDriver: true })}
              scrollEventThrottle={16}
              onMomentumScrollEnd={(e) => setIndex(Math.round(e.nativeEvent.contentOffset.x / width))}
              renderItem={({ item, index: i }) => (
                <Slide item={item} index={i} width={width} height={pageH} scrollX={scrollX} />
              )}
            />
          )}
        </View>

        <View style={st.footer}>
          <View style={st.dots}>
            {SLIDES.map((_, i) => {
              const r = [(i - 1) * width, i * width, (i + 1) * width]
              const scaleX = scrollX.interpolate({ inputRange: r, outputRange: [1, 3, 1], extrapolate: 'clamp' })
              const opacity = scrollX.interpolate({ inputRange: r, outputRange: [0.35, 1, 0.35], extrapolate: 'clamp' })
              return (
                <View key={i} style={st.dotSlot}>
                  <Animated.View style={[st.dot, { opacity, transform: [{ scaleX }] }]} />
                </View>
              )
            })}
          </View>
          <PressableScale onPress={next} scaleTo={0.9} style={[st.next, last && st.nextWide]} accessibilityLabel={last ? 'Get started' : 'Next'}>
            {last
              ? <Text style={st.nextText}>Get started</Text>
              : <Feather name="arrow-right" size={22} color={colors.onPrimary} />}
          </PressableScale>
        </View>
      </SafeAreaView>
    </View>
  )
}

function Slide({ item, index, width, height, scrollX }) {
  const r = [(index - 1) * width, index * width, (index + 1) * width]
  const translateX = scrollX.interpolate({ inputRange: r, outputRange: [80, 0, -80] })
  const opacity = scrollX.interpolate({ inputRange: r, outputRange: [0, 1, 0] })
  const welcome = item.key === 'welcome'

  return (
    <View style={{ width, height, justifyContent: 'flex-end', paddingHorizontal: 26, paddingBottom: 14 }}>
      <Animated.View style={{ opacity, transform: [{ translateX }] }}>
        <Text style={welcome ? st.brand : st.title}>{item.title}</Text>
        <Text style={welcome ? st.tagline : st.subtitle}>{item.subtitle}</Text>
        {item.features && (
          <View style={{ marginTop: 22, gap: 14 }}>
            {item.features.map((f) => (
              <View key={f.text} style={st.feature}>
                <Feather name={f.icon} size={18} color={colors.primary} />
                <Text style={st.featureText}>{f.text}</Text>
              </View>
            ))}
          </View>
        )}
      </Animated.View>
    </View>
  )
}

const st = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  artWrap: { position: 'absolute', top: 0, left: 0, right: -40, overflow: 'hidden' },
  topRow: { height: 44, flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', paddingHorizontal: 24 },
  skip: { fontFamily: fonts.medium, color: colors.text, fontSize: 14, opacity: 0.8 },

  brand: {
    fontFamily: fonts.headingBold, fontSize: 54, lineHeight: 64, color: colors.text, textAlign: 'center',
    textShadowColor: 'rgba(0,0,0,0.6)', textShadowRadius: 18,
  },
  tagline: { fontFamily: fonts.medium, fontSize: 16, color: colors.text, textAlign: 'center', marginTop: 2 },
  title: { fontFamily: fonts.headingBold, fontSize: 30, lineHeight: 37, color: colors.text },
  subtitle: { fontFamily: fonts.body, fontSize: 14.5, lineHeight: 22, color: colors.textSoft, marginTop: 10 },
  feature: { flexDirection: 'row', alignItems: 'center', gap: 16, paddingLeft: 4 },
  featureText: { fontFamily: fonts.medium, fontSize: 14.5, color: colors.text },

  footer: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 26, paddingBottom: 22, paddingTop: 8 },
  dots: { flexDirection: 'row', alignItems: 'center' },
  dotSlot: { width: 20, alignItems: 'center' },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.primary },
  next: {
    width: 54, height: 54, borderRadius: 27,
    backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center',
  },
  nextWide: { width: undefined, paddingHorizontal: 26 },
  nextText: { fontFamily: fonts.semibold, fontSize: 15, color: colors.onPrimary },
})
