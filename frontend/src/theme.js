// Folio design tokens — from the UI showcase (Design System panel)
import { StyleSheet } from 'react-native'

export const colors = {
  primary:     '#F4B942',
  primaryDim:  'rgba(244,185,66,0.14)',
  primaryLine: 'rgba(244,185,66,0.35)',
  background:  '#0D0D0E',
  surface:     '#1A1A1C',
  card:        '#262629',
  border:      '#34343A',
  hairline:    'rgba(255,255,255,0.06)',
  text:        '#F5F5F7',
  textSoft:    '#D4D4D8',
  muted:       '#9CA3AF',
  faint:       '#6B7280',
  success:     '#22C55E',
  successDim:  'rgba(34,197,94,0.16)',
  error:       '#EF4444',
  errorDim:    'rgba(239,68,68,0.12)',
  onPrimary:   '#0D0D0E',
  scrim:       'rgba(0,0,0,0.6)',
}

export const radius = { xs: 6, sm: 10, md: 14, lg: 20, xl: 28, pill: 999 }

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 24, xxxl: 32 }

// Font family names are the keys registered with useFonts() in App.jsx.
// On Android a custom family must not be combined with fontWeight — pick the
// weight through the family instead.
export const fonts = {
  heading:       'PlayfairDisplay_600SemiBold',
  headingBold:   'PlayfairDisplay_700Bold',
  headingItalic: 'PlayfairDisplay_400Regular_Italic',
  body:          'Inter_400Regular',
  medium:        'Inter_500Medium',
  semibold:      'Inter_600SemiBold',
  bold:          'Inter_700Bold',
}

export const type = StyleSheet.create({
  display:  { fontFamily: fonts.headingBold, fontSize: 34, color: colors.text, letterSpacing: 0.2 },
  h1:       { fontFamily: fonts.heading, fontSize: 26, color: colors.text },
  h2:       { fontFamily: fonts.heading, fontSize: 18, color: colors.text },
  h3:       { fontFamily: fonts.heading, fontSize: 17, color: colors.text },
  body:     { fontFamily: fonts.body, fontSize: 14, lineHeight: 21, color: colors.textSoft },
  bodyStrong:{ fontFamily: fonts.semibold, fontSize: 14, color: colors.text },
  label:    { fontFamily: fonts.medium, fontSize: 13, color: colors.text },
  caption:  { fontFamily: fonts.body, fontSize: 12, color: colors.muted },
  micro:    { fontFamily: fonts.semibold, fontSize: 10, letterSpacing: 1.2, color: colors.muted, textTransform: 'uppercase' },
})

export const shadow = {
  card: { shadowColor: '#000', shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.35, shadowRadius: 12, elevation: 6 },
  glow: { shadowColor: colors.primary, shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.45, shadowRadius: 14, elevation: 10 },
}

// Reader page themes (must match THEMES in utils/epubReaderHtml.js)
export const readerThemes = {
  dark:  { bg: '#0D0D0E', text: '#ECEAE6', label: 'Dark'  },
  sepia: { bg: '#F5EBCF', text: '#2C1810', label: 'Sepia' },
  light: { bg: '#F8F4ED', text: '#1A1410', label: 'Light' },
}

// Bottom padding for anything anchored to the screen bottom (sheets, bars).
// Keeps content clear of the Android 3-button / gesture navigation area.
export const bottomPad = (insets, extra = 0) => Math.max(insets?.bottom ?? 0, 12) + extra

// Standard Ebooks covers through an image CDN (resized webp, cached at the edge)
export function coverUrl(rawUrl, width = 300) {
  if (!rawUrl) return null
  if (rawUrl.startsWith('file:') || rawUrl.startsWith('data:')) return rawUrl
  const clean = rawUrl.replace(/^https?:\/\//, '')
  return `https://wsrv.nl/?url=${encodeURIComponent(clean)}&w=${width}&output=webp&q=80&il`
}
