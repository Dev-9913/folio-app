import React, { useState, useEffect, useRef } from 'react'
import {
  View, Text, Image, Modal, Alert, Pressable, Share, Animated, StyleSheet,
} from 'react-native'
import { WebView }                     from 'react-native-webview'
import { useSafeAreaInsets }           from 'react-native-safe-area-context'
import { LinearGradient }              from 'expo-linear-gradient'
import { Feather }                     from '@expo/vector-icons'
import { useNavigation, useRoute }     from '@react-navigation/native'
import { useStoreBook, useCreateOrder, useVerifyAndDownload, usePurchases } from '../hooks/useStore'
import { epubExists, findStoreBook } from '../utils/bookStore'
import { colors, fonts, type, radius, shadow, coverUrl } from '../theme'
import { Button, IconButton, BookCover, FadeIn, Skeleton, ProgressBar, haptic } from '../components/ui'
import {
  useDownloads, downloadStoreBook, cancelDownload, isActive, formatBytes, formatSpeed, formatEta,
} from '../services/downloads'

function buildRazorpayHtml({ orderId, amount, currency, key, bookTitle }) {
  const safeTitle = (bookTitle || '').replace(/'/g, "\\'")
  return `<!DOCTYPE html>
<html>
<head>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<style>
  body{margin:0;background:#0D0D0E;display:flex;align-items:center;
       justify-content:center;height:100vh;font-family:sans-serif}
  p{color:#9CA3AF;font-size:14px;text-align:center;padding:20px}
</style>
</head>
<body>
<p>Opening payment…</p>
<script src="https://checkout.razorpay.com/v1/checkout.js"></script>
<script>
(function(){
  function send(d){ window.ReactNativeWebView.postMessage(JSON.stringify(d)) }
  var opts = {
    key:         '${key}',
    amount:      ${amount},
    currency:    '${currency}',
    order_id:    '${orderId}',
    name:        'Folio',
    description: '${safeTitle}',
    theme:       { color:'#F4B942', backdrop_color:'#0D0D0E' },
    handler: function(r){
      send({ type:'success', razorpay_order_id:r.razorpay_order_id,
             razorpay_payment_id:r.razorpay_payment_id, razorpay_signature:r.razorpay_signature })
    },
    modal:{ ondismiss:function(){ send({ type:'dismissed' }) } }
  }
  var rzp = new Razorpay(opts)
  rzp.on('payment.failed', function(r){
    send({ type:'failed', error: r.error ? r.error.description : 'Payment failed' })
  })
  setTimeout(function(){ rzp.open() }, 600)
})()
</script>
</body>
</html>`
}

export default function StoreBookDetailScreen() {
  const nav   = useNavigation()
  const insets = useSafeAreaInsets()
  const route = useRoute()

  const { book: passedBook } = route.params

  const { data: detailBook, isLoading: detailLoading } = useStoreBook(passedBook?.id)
  const book = detailBook || passedBook

  const [checkoutHtml,    setCheckoutHtml]    = useState(null)
  const [checkoutVisible, setCheckoutVisible] = useState(false)
  const [actionLoading,   setActionLoading]   = useState(false)
  const [checkoutReady,   setCheckoutReady]   = useState(false)
  // Local library ID of this store book when its EPUB is on the device, else null
  const [ownedBookId,     setOwnedBookId]     = useState(null)
  const isDownloaded = !!ownedBookId

  const createOrder       = useCreateOrder()
  const verifyAndDownload = useVerifyAndDownload()
  const { data: purchases = [] } = usePurchases()

  const isPurchased = purchases.some(p => p.catalogBookId === book?.id)

  useEffect(() => {
    if (!book?.id) return
    let cancelled = false
    setOwnedBookId(null)
    findStoreBook(book.id)
      .then(found => {
        if (!cancelled) setOwnedBookId(found && epubExists(found.id) ? found.id : null)
      })
      .catch(() => {})
    return () => { cancelled = true }
  }, [book?.id])

  const handleBuy = async () => {
    setActionLoading(true)
    try {
      const order = await createOrder.mutateAsync({
        catalogBookId: book.id,
        bookTitle:     book.title,
        bookAuthor:    book.author,
      })
      const html = buildRazorpayHtml({
        orderId:   order.orderId,
        amount:    order.amount,
        currency:  order.currency,
        key:       order.key,
        bookTitle: book.title,
      })
      setCheckoutHtml(html)
      setCheckoutReady(false)   // State machine lock: hide cancel mechanics until handover
      setCheckoutVisible(true)
    } catch (err) {
      Alert.alert('Error', err?.error || 'Could not create payment order. Please try again.')
    } finally {
      setActionLoading(false)
    }
  }

  const handleWebViewMessage = async (event) => {
    try {
      const msg = JSON.parse(event.nativeEvent.data)
      
      // Handshake established: frame successfully parsed initialization script
      if (!checkoutReady) setCheckoutReady(true)

      if (msg.type === 'success') {
        setCheckoutVisible(false)
        verifyAndDownload.mutate(
          {
            paymentData: {
              razorpay_order_id:   msg.razorpay_order_id,
              razorpay_payment_id: msg.razorpay_payment_id,
              razorpay_signature:  msg.razorpay_signature,
            },
            book,
          },
          {
            onSuccess: ({ bookId }) => {
              setOwnedBookId(bookId)
              haptic.success()
            },
          }
        )
      } else if (msg.type === 'dismissed') {
        setCheckoutVisible(false)
        setCheckoutReady(false)
      } else if (msg.type === 'failed') {
        setCheckoutVisible(false)
        Alert.alert('Payment Failed', msg.error || 'Please try again.')
      }
    } catch {}
  }


  // Download state lives in the app-wide manager, so it survives leaving this page
  const job = useDownloads((st) => (book?.id ? st.jobs[book.id] : undefined))
  const downloading = isActive(job)
  useEffect(() => {
    if (job?.status === 'done' && job.bookId) setOwnedBookId(job.bookId)
  }, [job?.status, job?.bookId])
  const isBusy = verifyAndDownload.isPending || actionLoading
  const [descOpen, setDescOpen] = useState(false)
  const scrollY = useRef(new Animated.Value(0)).current
  const cover = coverUrl(book?.coverUrl, 600)

  const download = () => downloadStoreBook(
    { slug: book.id, epubUrl: book.epubUrl, title: book.title, author: book.author, coverUrl: book.coverUrl },
  ).then(({ bookId }) => { setOwnedBookId(bookId); haptic.success() }).catch(() => {})
  const readNow = () => nav.navigate('Reader', {
    book: { id: ownedBookId, title: book.title, author: book.author, coverUri: book.coverUrl, coverColor: '#2D3561' },
  })
  const share = () => Share.share({
    message: `${book.title} by ${book.author} — free on Standard Ebooks: https://standardebooks.org/ebooks/${book.id}`,
  }).catch(() => {})

  // Header fades in once the title scrolls away
  const headerBg = scrollY.interpolate({ inputRange: [120, 190], outputRange: [0, 1], extrapolate: 'clamp' })

  let primary
  if (downloading) {
    primary = <DownloadCard job={job} onCancel={() => cancelDownload(book.id)} />
  } else if (isDownloaded) {
    primary = <Button title="Read Now" icon="book-open" onPress={readNow}  />
  } else if (book?.isPaid && !isPurchased) {
    primary = <Button title={`Buy · ₹${(book.price ?? 0) / 100}`} icon="lock" onPress={handleBuy} loading={isBusy}  />
  } else if (book?.isPaid && isPurchased) {
    primary = <Button title="Download to Library" icon="download" onPress={download} loading={isBusy}  />
  } else {
    primary = (
      <Button
        title={book?.epubUrl ? 'Add to Library' : 'EPUB unavailable'}
        icon="plus" iconRight={book?.epubUrl ? 'download' : undefined}
        onPress={download} loading={isBusy} disabled={!book?.epubUrl} 
      />
    )
  }

  return (
    <View style={s.root}>
      <Animated.ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 16) + 32 }}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], { useNativeDriver: true })}
        scrollEventThrottle={16}
      >
        {/* ── Hero: blurred cover backdrop, cover + key facts side by side ── */}
        <View style={[s.hero, { paddingTop: insets.top + 60 }]}>
          {cover && <Image source={{ uri: cover }} style={StyleSheet.absoluteFill} blurRadius={30} resizeMode="cover" />}
          <LinearGradient
            colors={['rgba(13,13,14,0.45)', 'rgba(13,13,14,0.8)', colors.background]}
            locations={[0, 0.65, 1]}
            style={StyleSheet.absoluteFill}
          />
          <FadeIn distance={16} style={s.heroRow}>
            <BookCover
              uri={cover}
              title={book?.title}
              author={book?.author}
              width={118}
              rounded={8}
              color={colors.card}
              style={[shadow.card, { borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)' }]}
            />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={s.title} numberOfLines={4}>{book?.title}</Text>
              <Text style={s.author} numberOfLines={2}>{book?.author}</Text>
              <View style={s.metaRow}>
                <View style={[s.priceTag, book?.isPaid ? s.pricePaid : s.priceFree]}>
                  <Text style={[s.priceTagText, book?.isPaid && { color: colors.onPrimary }]}>
                    {book?.isPaid ? `₹${(book.price ?? 0) / 100}` : 'FREE'}
                  </Text>
                </View>
                {isDownloaded && (
                  <View style={s.ownedRow}>
                    <Feather name="check-circle" size={13} color={colors.success} />
                    <Text style={s.ownedText}>In library</Text>
                  </View>
                )}
              </View>
            </View>
          </FadeIn>
        </View>

        <FadeIn delay={80} style={s.body}>
          {book?.subjects?.length > 0 && (
            <View style={s.tags}>
              {book.subjects.map((sub) => (
                <View key={sub} style={s.tag}><Text style={s.tagText}>{sub}</Text></View>
              ))}
            </View>
          )}

          <View style={{ marginTop: 16 }}>
            {primary}
          </View>
          <View style={s.tabs}>
            <View style={s.tabActive}><Text style={s.tabTextActive}>About</Text></View>
          </View>
          {detailLoading && !book?.description ? (
            <View style={{ gap: 8 }}>
              <Skeleton height={12} /><Skeleton height={12} /><Skeleton height={12} width="70%" />
            </View>
          ) : book?.description ? (
            <Pressable onPress={() => setDescOpen((v) => !v)}>
              <Text style={s.desc} numberOfLines={descOpen ? undefined : 6}>{book.description}</Text>
              {book.description.length > 320 && (
                <View style={s.moreRow}>
                  <Text style={s.more}>{descOpen ? 'Show less' : 'Read more'}</Text>
                  <Feather name={descOpen ? 'chevron-up' : 'chevron-down'} size={15} color={colors.primary} />
                </View>
              )}
            </Pressable>
          ) : (
            <Text style={[type.body, { color: colors.muted }]}>No description available.</Text>
          )}

          <Text style={s.disclaimer}>
            {book?.isPaid ? 'Secure payment via Razorpay · Test mode' : 'Public domain · Standard Ebooks'}
          </Text>
        </FadeIn>
      </Animated.ScrollView>

      {/* ── Floating top bar ── */}
      <View style={[s.topBar, { paddingTop: insets.top + 6 }]} pointerEvents="box-none">
        <Animated.View style={[StyleSheet.absoluteFill, s.topBarBg, { opacity: headerBg }]} />
        <IconButton name="arrow-left" onPress={() => nav.goBack()} style={s.roundBtn} accessibilityLabel="Back" />
        <Animated.Text style={[s.topTitle, { opacity: headerBg }]} numberOfLines={1}>{book?.title}</Animated.Text>
        <IconButton name="share-2" onPress={share} style={s.roundBtn} size={18} accessibilityLabel="Share" />
      </View>

      {/* ── Checkout (Razorpay in a WebView) ── */}
      <Modal
        visible={checkoutVisible}
        animationType="slide"
        onRequestClose={() => {
          // Hardware back only closes once checkout.js has loaded
          if (checkoutReady) {
            setCheckoutVisible(false)
            setCheckoutReady(false)
          }
        }}
      >
        <View style={{ flex: 1, backgroundColor: colors.background, paddingTop: insets.top, paddingBottom: insets.bottom }}>
          <View style={s.checkoutHeader}>
            {checkoutReady ? (
              <IconButton name="x" onPress={() => { setCheckoutVisible(false); setCheckoutReady(false) }} accessibilityLabel="Cancel payment" />
            ) : <View style={{ width: 40 }} />}
            <Text style={type.h3}>Checkout</Text>
            <View style={{ width: 40 }} />
          </View>
          <WebView
            source={{ html: checkoutHtml || '' }}
            onMessage={handleWebViewMessage}
            javaScriptEnabled
            originWhitelist={['*']}
            style={{ flex: 1, backgroundColor: colors.background }}
          />
        </View>
      </Modal>
    </View>
  )
}

// Live download progress: bar, bytes, speed, time left, cancel
function DownloadCard({ job, onCancel }) {
  const pct = job.total ? Math.round((job.loaded / job.total) * 100) : 0
  const label =
    job.status === 'queued'    ? 'Waiting for another download to finish…' :
    job.status === 'resolving' ? 'Connecting to Standard Ebooks…' :
    job.status === 'saving'    ? 'Saving to your library…' :
    job.total ? `Downloading · ${pct}%` : 'Downloading…'
  const detail = job.status === 'downloading'
    ? [
        job.total ? `${formatBytes(job.loaded)} of ${formatBytes(job.total)}` : formatBytes(job.loaded),
        formatSpeed(job.speed),
        formatEta(job),
      ].filter(Boolean).join('  ·  ')
    : ''
  return (
    <View style={s.dlCard}>
      <View style={s.dlHead}>
        <Feather name="download" size={15} color={colors.primary} />
        <Text style={s.dlLabel} numberOfLines={1}>{label}</Text>
        <Pressable onPress={onCancel} hitSlop={10} accessibilityLabel="Cancel download">
          <Text style={s.dlCancel}>Cancel</Text>
        </Pressable>
      </View>
      <ProgressBar value={job.status === 'saving' ? 100 : pct} height={5} style={{ marginTop: 10 }} />
      {!!detail && <Text style={s.dlDetail}>{detail}</Text>}
      <Text style={s.dlHint}>You can leave this page — the download keeps going.</Text>
    </View>
  )
}

const s = StyleSheet.create({
  dlCard: { borderWidth: 1, borderColor: colors.primaryLine, backgroundColor: colors.primaryDim, borderRadius: radius.md, padding: 14 },
  dlHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dlLabel: { flex: 1, fontFamily: fonts.semibold, fontSize: 13.5, color: colors.text },
  dlCancel: { fontFamily: fonts.semibold, fontSize: 13, color: colors.primary },
  dlDetail: { fontFamily: fonts.medium, fontSize: 12, color: colors.textSoft, marginTop: 8 },
  dlHint: { fontFamily: fonts.body, fontSize: 11, color: colors.muted, marginTop: 6 },
  root: { flex: 1, backgroundColor: colors.background },

  hero: { paddingHorizontal: 20, paddingBottom: 18, overflow: 'hidden' },
  heroRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 16 },
  body: { paddingHorizontal: 20 },
  title: { fontFamily: fonts.headingBold, fontSize: 21, lineHeight: 27, color: colors.text },
  author: { fontFamily: fonts.medium, fontSize: 14, color: colors.primary, marginTop: 4 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 10 },
  priceTag: { borderRadius: 6, paddingHorizontal: 8, paddingVertical: 3 },
  priceFree: { backgroundColor: colors.success },
  pricePaid: { backgroundColor: colors.primary },
  priceTagText: { fontFamily: fonts.bold, fontSize: 10.5, letterSpacing: 0.4, color: '#FFFFFF' },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 },
  tag: { borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 4 },
  tagText: { fontFamily: fonts.medium, fontSize: 11.5, color: colors.textSoft },
  tabs: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: colors.border, marginTop: 22, marginBottom: 12 },
  tabActive: { borderBottomWidth: 2, borderBottomColor: colors.primary, paddingBottom: 10, paddingHorizontal: 4, marginBottom: -1 },
  tabTextActive: { fontFamily: fonts.semibold, fontSize: 14, color: colors.text },

  ownedRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  ownedText: { fontFamily: fonts.medium, fontSize: 12, color: colors.success },

  desc: { fontFamily: fonts.body, fontSize: 14, lineHeight: 22, color: colors.textSoft },
  moreRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 8 },
  more: { fontFamily: fonts.semibold, fontSize: 13, color: colors.primary },
  disclaimer: { fontFamily: fonts.body, fontSize: 11, color: colors.faint, textAlign: 'center', marginTop: 28 },

  topBar: {
    position: 'absolute', top: 0, left: 0, right: 0,
    flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingBottom: 8,
  },
  topBarBg: { backgroundColor: colors.background, borderBottomWidth: 1, borderBottomColor: colors.border },
  roundBtn: { backgroundColor: 'rgba(13,13,14,0.55)' },
  topTitle: { flex: 1, fontFamily: fonts.heading, fontSize: 16, color: colors.text, textAlign: 'center' },

  checkoutHeader: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 12, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: colors.border,
  },
})
