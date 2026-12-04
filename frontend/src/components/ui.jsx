// Folio UI kit — small, dependency-light building blocks shared by every screen.
// Animations use React Native's Animated API with the native driver, so they
// stay smooth without pulling in reanimated.
import { useEffect, useRef, useState, memo } from 'react'
import {
  View, Text, Pressable, Animated, Modal, TextInput,
  ActivityIndicator, StyleSheet, Easing, BackHandler, PanResponder,
} from 'react-native'
import { Feather } from '@expo/vector-icons'
import * as Haptics from 'expo-haptics'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { colors, radius, fonts, type, shadow, bottomPad } from '../theme'

// ── Haptics ───────────────────────────────────────────────────────────────────
export const haptic = {
  tap:     () => Haptics.selectionAsync().catch(() => {}),
  press:   () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {}),
  success: () => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {}),
}

// ── PressableScale — gentle press-in shrink for anything tappable ─────────────
export function PressableScale({
  children, style, onPress, onLongPress, disabled, scaleTo = 0.97,
  haptics = false, hitSlop, delayLongPress = 350, accessibilityLabel,
}) {
  const scale = useRef(new Animated.Value(1)).current
  const to = (v) => Animated.spring(scale, { toValue: v, useNativeDriver: true, speed: 40, bounciness: 4 }).start()
  // Layout props (flex, margins, alignSelf, position) belong on the outer
  // Pressable. Left on the inner view, `flex: 1` collapses it to zero height on
  // Android (flexBasis 0 inside an auto-height parent) — buttons render as thin bars.
  const { outer, inner } = splitLayout(style)
  return (
    <Pressable
      onPress={(e) => { if (haptics) haptic.tap(); onPress?.(e) }}
      onLongPress={onLongPress ? (e) => { haptic.press(); onLongPress(e) } : undefined}
      delayLongPress={delayLongPress}
      onPressIn={() => to(scaleTo)}
      onPressOut={() => to(1)}
      disabled={disabled}
      hitSlop={hitSlop}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      style={outer}
    >
      <Animated.View style={[inner, { transform: [{ scale }] }, disabled && { opacity: 0.5 }]}>
        {children}
      </Animated.View>
    </Pressable>
  )
}

const OUTER_KEYS = [
  'flex', 'flexGrow', 'flexShrink', 'flexBasis', 'alignSelf',
  'margin', 'marginHorizontal', 'marginVertical', 'marginTop', 'marginBottom', 'marginLeft', 'marginRight',
  'position', 'top', 'left', 'right', 'bottom', 'zIndex',
]
function splitLayout(style) {
  const flat = StyleSheet.flatten(style) || {}
  const outer = {}
  const inner = {}
  for (const k in flat) (OUTER_KEYS.includes(k) ? outer : inner)[k] = flat[k]
  // Inner view fills the outer box (grows, never collapses to its basis)
  if (outer.flex != null || outer.flexGrow != null) inner.flexGrow = 1
  if (flat.position === 'absolute' && flat.width == null && (flat.left != null && flat.right != null)) inner.width = '100%'
  return { outer, inner }
}

// ── Button ────────────────────────────────────────────────────────────────────
export function Button({
  title, onPress, variant = 'primary', icon, iconRight, loading, disabled,
  style, size = 'md', textStyle,
}) {
  const v = BTN[variant] ?? BTN.primary
  const h = size === 'sm' ? 40 : size === 'lg' ? 56 : 50
  return (
    <PressableScale
      onPress={onPress}
      disabled={disabled || loading}
      haptics
      style={[s.btn, { height: h }, v.box, style]}
    >
      {loading ? (
        <ActivityIndicator color={v.fg} size="small" />
      ) : (
        <>
          {icon && <Feather name={icon} size={size === 'sm' ? 15 : 17} color={v.fg} />}
          <Text style={[s.btnText, { color: v.fg }, size === 'sm' && { fontSize: 13 }, textStyle]}>{title}</Text>
          {iconRight && <Feather name={iconRight} size={17} color={v.fg} />}
        </>
      )}
    </PressableScale>
  )
}

const BTN = {
  primary:   { box: { backgroundColor: colors.primary }, fg: colors.onPrimary },
  secondary: { box: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border }, fg: colors.text },
  outline:   { box: { borderWidth: 1, borderColor: colors.primaryLine, backgroundColor: colors.primaryDim }, fg: colors.primary },
  ghost:     { box: { backgroundColor: 'transparent' }, fg: colors.muted },
  danger:    { box: { borderWidth: 1, borderColor: 'rgba(239,68,68,0.45)', backgroundColor: colors.errorDim }, fg: colors.error },
  light:     { box: { backgroundColor: '#FFFFFF' }, fg: '#1A1A1C' },
}

// ── IconButton ────────────────────────────────────────────────────────────────
export function IconButton({ name, onPress, size = 20, color = colors.text, style, variant = 'plain', accessibilityLabel, disabled }) {
  return (
    <PressableScale
      onPress={onPress}
      disabled={disabled}
      scaleTo={0.9}
      hitSlop={8}
      accessibilityLabel={accessibilityLabel ?? name}
      style={[s.iconBtn, variant === 'filled' && s.iconBtnFilled, variant === 'accent' && s.iconBtnAccent, style]}
    >
      <Feather name={name} size={size} color={variant === 'accent' ? colors.onPrimary : color} />
    </PressableScale>
  )
}

// ── Chip ──────────────────────────────────────────────────────────────────────
export function Chip({ label, active, onPress, icon, style }) {
  return (
    <PressableScale onPress={onPress} haptics scaleTo={0.94} style={[s.chip, active && s.chipActive, style]}>
      {icon && <Feather name={icon} size={13} color={active ? colors.onPrimary : colors.textSoft} />}
      <Text style={[s.chipText, active && s.chipTextActive]}>{label}</Text>
    </PressableScale>
  )
}

// ── SearchField ───────────────────────────────────────────────────────────────
export function SearchField({ value, onChangeText, onSubmit, placeholder, onClear, inputRef, autoFocus, style, right, onFocus, onBlur }) {
  return (
    <View style={[s.search, style]}>
      <Feather name="search" size={17} color={colors.muted} />
      <TextInput
        ref={inputRef}
        style={s.searchInput}
        value={value}
        onChangeText={onChangeText}
        onSubmitEditing={onSubmit}
        placeholder={placeholder}
        placeholderTextColor={colors.faint}
        returnKeyType="search"
        autoCorrect={false}
        autoFocus={autoFocus}
        onFocus={onFocus}
        onBlur={onBlur}
        selectionColor={colors.primary}
      />
      {!!value && (
        <Pressable onPress={onClear ?? (() => onChangeText(''))} hitSlop={10}>
          <Feather name="x-circle" size={17} color={colors.muted} />
        </Pressable>
      )}
      {right}
    </View>
  )
}

// ── Sheet — animated bottom sheet (scrim fades, panel slides) ─────────────────
// Drag the handle / header down to dismiss.
export function Sheet({ visible, onClose, title, right, children, maxHeight = '85%', padded = true, header }) {
  const insets = useSafeAreaInsets()
  const [mounted, setMounted] = useState(visible)
  const anim = useRef(new Animated.Value(0)).current
  const drag = useRef(new Animated.Value(0)).current
  const closeRef = useRef(onClose)
  closeRef.current = onClose

  useEffect(() => {
    if (visible) {
      drag.setValue(0)
      setMounted(true)
      Animated.timing(anim, { toValue: 1, duration: 260, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start()
    } else if (mounted) {
      Animated.timing(anim, { toValue: 0, duration: 200, easing: Easing.in(Easing.cubic), useNativeDriver: true })
        .start(() => { setMounted(false); drag.setValue(0) })
    }
  }, [visible])

  const pan = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => true, // child buttons still win (bubble order)
    onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dy) > 4,
    onPanResponderMove: (_, g) => drag.setValue(Math.max(0, g.dy)),
    onPanResponderRelease: (_, g) => {
      if (g.dy > 90 || g.vy > 0.9) closeRef.current?.()
      else Animated.spring(drag, { toValue: 0, useNativeDriver: true, bounciness: 4 }).start()
    },
    onPanResponderTerminate: () => Animated.spring(drag, { toValue: 0, useNativeDriver: true }).start(),
  })).current

  if (!mounted) return null
  const translateY = Animated.add(anim.interpolate({ inputRange: [0, 1], outputRange: [600, 0] }), drag)

  return (
    <Modal transparent visible statusBarTranslucent animationType="none" onRequestClose={onClose}>
      <Animated.View style={[StyleSheet.absoluteFill, s.scrim, { opacity: anim }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close" />
      </Animated.View>
      <View style={s.sheetWrap} pointerEvents="box-none">
        <Animated.View
          style={[
            s.sheet,
            { maxHeight, paddingBottom: bottomPad(insets, 16), transform: [{ translateY }] },
            padded && { paddingHorizontal: 20 },
          ]}
        >
          <View {...pan.panHandlers} style={!padded && { paddingHorizontal: 20 }}>
            <View style={s.handleZone} accessibilityLabel="Drag down to close">
              <View style={s.handle} />
            </View>
            {(title || right) && (
              <View style={s.sheetHeader}>
                <Text style={type.h2} numberOfLines={1}>{title}</Text>
                {right}
              </View>
            )}
            {header}
          </View>
          {children}
        </Animated.View>
      </View>
    </Modal>
  )
}

// ── ConfirmDialog ─────────────────────────────────────────────────────────────
export function ConfirmDialog({ visible, title, message, confirmLabel = 'Confirm', destructive, onConfirm, onCancel }) {
  const anim = useRef(new Animated.Value(0)).current
  useEffect(() => {
    if (visible) Animated.spring(anim, { toValue: 1, useNativeDriver: true, speed: 18, bounciness: 6 }).start()
    else anim.setValue(0)
  }, [visible])
  return (
    <Modal transparent visible={visible} animationType="fade" statusBarTranslucent onRequestClose={onCancel}>
      <View style={[StyleSheet.absoluteFill, s.scrim, s.dialogWrap]}>
        <Animated.View style={[s.dialog, { opacity: anim, transform: [{ scale: anim.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1] }) }] }]}>
          <Text style={[type.h2, { marginBottom: 8 }]}>{title}</Text>
          {!!message && <Text style={[type.body, { marginBottom: 22 }]}>{message}</Text>}
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Button title="Cancel" variant="secondary" onPress={onCancel} style={{ flex: 1 }} size="sm" />
            <Button title={confirmLabel} variant={destructive ? 'danger' : 'primary'} onPress={onConfirm} style={{ flex: 1 }} size="sm" />
          </View>
        </Animated.View>
      </View>
    </Modal>
  )
}

// ── BookCover — image with a typographic fallback ─────────────────────────────
export const BookCover = memo(function BookCover({
  uri, title, author, color = '#2D3561', width, height, style, rounded = radius.sm, children, headers,
}) {
  const [failed, setFailed] = useState(false)
  const fade = useRef(new Animated.Value(0)).current
  const showImage = !!uri && !failed
  const h = height ?? (width ? width * 1.5 : undefined)

  return (
    <View style={[{ width, height: h, borderRadius: rounded, backgroundColor: color, overflow: 'hidden' }, style]}>
      {/* Typographic cover always sits underneath; a real image fades in over it */}
      <View style={[StyleSheet.absoluteFill, s.coverFallback]}>
        <View style={s.coverSpine} />
        <Text style={[s.coverTitle, width && width < 90 && { fontSize: 10 }]} numberOfLines={4}>{title || 'Untitled'}</Text>
        {!!author && (!width || width >= 130) && <Text style={s.coverAuthor} numberOfLines={1}>{author}</Text>}
      </View>
      {showImage && (
        <Animated.Image
          source={headers ? { uri, headers } : { uri }}
          style={[StyleSheet.absoluteFill, { opacity: fade }]}
          resizeMode="cover"
          onLoad={() => Animated.timing(fade, { toValue: 1, duration: 220, useNativeDriver: true }).start()}
          onError={() => setFailed(true)}
        />
      )}
      {children}
    </View>
  )
})

// ── ProgressBar ───────────────────────────────────────────────────────────────
export function ProgressBar({ value = 0, height = 4, style, track = colors.border }) {
  const pct = Math.max(0, Math.min(100, value))
  return (
    <View style={[{ height, borderRadius: height, backgroundColor: track, overflow: 'hidden' }, style]}>
      <View style={{ width: `${pct}%`, height, borderRadius: height, backgroundColor: colors.primary }} />
    </View>
  )
}

// ── SectionHeader ─────────────────────────────────────────────────────────────
export function SectionHeader({ title, icon, right, onRightPress, style }) {
  return (
    <View style={[s.sectionHeader, style]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
        {icon}
        <Text style={type.h2} numberOfLines={1}>{title}</Text>
      </View>
      {!!right && (
        onRightPress ? (
          <Pressable onPress={onRightPress} hitSlop={8} style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
            <Text style={[type.caption, { color: colors.muted }]}>{right}</Text>
            <Feather name="chevron-right" size={14} color={colors.muted} />
          </Pressable>
        ) : (
          <Text style={type.caption}>{right}</Text>
        )
      )}
    </View>
  )
}

// ── Avatar ────────────────────────────────────────────────────────────────────
export function Avatar({ name, size = 36, style }) {
  const initial = (name || 'R').trim().charAt(0).toUpperCase()
  return (
    <View style={[{ width: size, height: size, borderRadius: size / 2 }, s.avatar, style]}>
      <Text style={{ fontFamily: fonts.heading, color: colors.primary, fontSize: size * 0.44 }}>{initial}</Text>
    </View>
  )
}

// ── EmptyState ────────────────────────────────────────────────────────────────
export function EmptyState({ icon = 'book-open', title, subtitle, action, style }) {
  return (
    <FadeIn style={[s.empty, style]}>
      <View style={s.emptyIcon}>
        <Feather name={icon} size={28} color={colors.primary} />
      </View>
      <Text style={[type.h2, { textAlign: 'center', marginTop: 18 }]}>{title}</Text>
      {!!subtitle && <Text style={[type.body, { textAlign: 'center', marginTop: 8, color: colors.muted }]}>{subtitle}</Text>}
      {action && <View style={{ marginTop: 24, alignSelf: 'stretch', alignItems: 'center' }}>{action}</View>}
    </FadeIn>
  )
}

// ── FadeIn — mount animation (fade + rise) ────────────────────────────────────
export function FadeIn({ children, delay = 0, style, distance = 12, duration = 320 }) {
  const a = useRef(new Animated.Value(0)).current
  useEffect(() => {
    Animated.timing(a, { toValue: 1, duration, delay, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start()
  }, [])
  return (
    <Animated.View style={[style, { opacity: a, transform: [{ translateY: a.interpolate({ inputRange: [0, 1], outputRange: [distance, 0] }) }] }]}>
      {children}
    </Animated.View>
  )
}

// ── Skeleton — pulsing placeholder block ──────────────────────────────────────
export function Skeleton({ width, height, style, rounded = radius.sm }) {
  const a = useRef(new Animated.Value(0.4)).current
  useEffect(() => {
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(a, { toValue: 0.9, duration: 700, useNativeDriver: true }),
      Animated.timing(a, { toValue: 0.4, duration: 700, useNativeDriver: true }),
    ]))
    loop.start()
    return () => loop.stop()
  }, [])
  return <Animated.View style={[{ width, height, borderRadius: rounded, backgroundColor: colors.card, opacity: a }, style]} />
}

// ── useBackClose — Android back closes an overlay instead of the screen ───────
export function useBackClose(active, onClose) {
  useEffect(() => {
    if (!active) return
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { onClose(); return true })
    return () => sub.remove()
  }, [active, onClose])
}

const s = StyleSheet.create({
  btn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    borderRadius: radius.md, paddingHorizontal: 18,
  },
  btnText: { fontFamily: fonts.semibold, fontSize: 15 },

  iconBtn: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  iconBtnFilled: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  iconBtnAccent: { backgroundColor: colors.primary },

  chip: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    paddingHorizontal: 13, height: 31, borderRadius: radius.pill,
    backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border,
  },
  chipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { fontFamily: fonts.medium, fontSize: 12.5, color: colors.textSoft },
  chipTextActive: { fontFamily: fonts.semibold, color: colors.onPrimary },

  search: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border,
    borderRadius: radius.md, paddingHorizontal: 14, height: 48,
  },
  searchInput: { flex: 1, color: colors.text, fontFamily: fonts.body, fontSize: 14, paddingVertical: 0 },

  scrim: { backgroundColor: colors.scrim },
  sheetWrap: { flex: 1, justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl,
    borderTopWidth: 1, borderColor: colors.border,
  },
  handleZone: { alignSelf: 'stretch', alignItems: 'center', paddingTop: 10, paddingBottom: 14 },
  handle: { width: 40, height: 4, borderRadius: 2, backgroundColor: colors.faint },
  sheetHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14, gap: 12 },

  dialogWrap: { alignItems: 'center', justifyContent: 'center', padding: 28 },
  dialog: {
    width: '100%', maxWidth: 400, backgroundColor: colors.surface,
    borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: 22, ...shadow.card,
  },

  coverFallback: { padding: 10, justifyContent: 'flex-end' },
  coverSpine: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 6, backgroundColor: 'rgba(0,0,0,0.25)' },
  coverTitle: { fontFamily: fonts.heading, color: 'rgba(255,255,255,0.92)', fontSize: 13, lineHeight: 17 },
  coverAuthor: { fontFamily: fonts.body, color: 'rgba(255,255,255,0.6)', fontSize: 10, marginTop: 4 },

  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, marginBottom: 12 },

  avatar: { backgroundColor: colors.primaryDim, borderWidth: 1.5, borderColor: colors.primary, alignItems: 'center', justifyContent: 'center' },

  empty: { alignItems: 'center', paddingHorizontal: 36, paddingVertical: 48 },
  emptyIcon: {
    width: 68, height: 68, borderRadius: 34, alignItems: 'center', justifyContent: 'center',
    backgroundColor: colors.primaryDim, borderWidth: 1, borderColor: colors.primaryLine,
  },
})
