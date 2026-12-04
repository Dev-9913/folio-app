import { useEffect, useRef } from 'react'
import { View, Text, Pressable, Animated, StyleSheet, Easing } from 'react-native'
import { Feather } from '@expo/vector-icons'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useUIStore } from '../stores/uiStore'
import { colors, fonts, radius, shadow } from '../theme'

const KIND = {
  info:    { icon: 'info',          color: colors.textSoft },
  success: { icon: 'check-circle',  color: colors.success },
  error:   { icon: 'alert-circle',  color: colors.error },
}

// Toasts float above the tab bar, slide up on arrival.
export default function Toast() {
  const toasts      = useUIStore((s) => s.toasts)
  const removeToast = useUIStore((s) => s.removeToast)
  const insets      = useSafeAreaInsets()
  if (!toasts.length) return null

  return (
    <View
      pointerEvents="box-none"
      style={[st.wrap, { bottom: Math.max(insets.bottom, 8) + 84 }]}
    >
      {toasts.map((t) => (
        <ToastItem key={t.id} toast={t} onDismiss={() => removeToast(t.id)} />
      ))}
    </View>
  )
}

function ToastItem({ toast, onDismiss }) {
  const k = KIND[toast.type] ?? KIND.info
  const a = useRef(new Animated.Value(0)).current
  useEffect(() => {
    Animated.timing(a, { toValue: 1, duration: 240, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start()
  }, [])
  return (
    <Animated.View
      style={[st.toast, {
        opacity: a,
        transform: [{ translateY: a.interpolate({ inputRange: [0, 1], outputRange: [16, 0] }) }],
      }]}
    >
      <Feather name={k.icon} size={16} color={k.color} />
      <Text style={st.text} numberOfLines={2}>{toast.message}</Text>
      <Pressable onPress={onDismiss} hitSlop={10} accessibilityLabel="Dismiss">
        <Feather name="x" size={15} color={colors.muted} />
      </Pressable>
    </Animated.View>
  )
}

const st = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center', gap: 8, paddingHorizontal: 20, zIndex: 9999 },
  toast: {
    flexDirection: 'row', alignItems: 'center', gap: 10, maxWidth: 380, alignSelf: 'center',
    backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border,
    borderRadius: radius.pill, paddingHorizontal: 16, paddingVertical: 12, ...shadow.card,
  },
  text: { flexShrink: 1, color: colors.text, fontFamily: fonts.medium, fontSize: 13 },
})
