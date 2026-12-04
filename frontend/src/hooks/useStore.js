import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigation }  from '@react-navigation/native'
import * as api           from '../services/api'
import { useUIStore }     from '../stores/uiStore'
import { downloadStoreBook } from '../services/downloads'


export const storeKeys = {
  featured:  ()                            => ['store', 'featured'],
  books:     (search, page, subject, isPaid, sort) => ['store', 'books', search, page, subject, isPaid, sort],
  book:      (slug)                        => ['store', 'book', slug],
  subjects:  ()                            => ['store', 'subjects'],
  status:    ()                            => ['store', 'status'],
  purchases: ()                            => ['store', 'purchases'],
}

export function useStoreFeatured() {
  return useQuery({
    queryKey: storeKeys.featured(),
    queryFn:  api.getStoreFeatured,
    staleTime: 300_000,
    gcTime:    600_000,
  })
}

export function useStoreBooks({ search = '', page = 1, subject = '', isPaid = '', sort = 'title' } = {}) {
  return useQuery({
    queryKey: storeKeys.books(search, page, subject, isPaid, sort),
    queryFn:  () => api.getStoreBooks({ search, page, subject, isPaid, sort }),
    staleTime: 60_000,
    placeholderData: prev => prev,
  })
}

export function useStoreBook(slug) {
  return useQuery({
    queryKey: storeKeys.book(slug),
    queryFn:  () => api.getStoreBook(slug),
    enabled:  !!slug,
    staleTime: 86_400_000,
  })
}

export function useStoreSubjects() {
  return useQuery({
    queryKey: storeKeys.subjects(),
    queryFn:  api.getStoreSubjects,
    staleTime: 3_600_000,
    gcTime:    7_200_000,
  })
}

export function useCatalogStatus() {
  return useQuery({
    queryKey: storeKeys.status(),
    queryFn:  api.getCatalogStatus,
    staleTime: 30_000,
    refetchInterval: (query) => {
      return query.state.data?.seeded ? false : 10_000
    },
  })
}

export function usePurchases() {
  return useQuery({
    queryKey: storeKeys.purchases(),
    queryFn:  api.getMyPurchases,
    staleTime: 60_000,
  })
}

// Downloads run in the app-wide manager (services/downloads.js): they keep
// going if the user leaves the page, report progress, and never double up.
// Toasts for success / failure / cancel come from the manager.
export function useGetFreeBook() {
  return useMutation({
    mutationFn: ({ slug, epubUrl, title, author, coverUrl }) =>
      downloadStoreBook({ slug, epubUrl, title, author, coverUrl }),
  })
}

export function useCreateOrder() {
  return useMutation({
    mutationFn: ({ catalogBookId, bookTitle, bookAuthor }) =>
      api.createStoreOrder({ catalogBookId, bookTitle, bookAuthor }),
  })
}

export function useVerifyAndDownload() {
  const qc       = useQueryClient()
  const addToast = useUIStore(s => s.addToast)
  return useMutation({
    mutationFn: async ({ paymentData, book }) => {
      console.log(`\n--- [STORE: PAYMENT VERIFICATION START] ---`)
      console.log(`Order ID: ${paymentData.razorpay_order_id}`)
      
      await api.verifyStoreOrder({
        razorpay_order_id:   paymentData.razorpay_order_id,
        razorpay_payment_id: paymentData.razorpay_payment_id,
        razorpay_signature:  paymentData.razorpay_signature,
      }).catch(err => {
        console.log(`Payment Verification Failed on Backend: ${err.message}`)
        throw new Error('VERIFICATION_FAILED')
      })

      console.log(`Payment verified. Forwarding to download...`)
      qc.invalidateQueries({ queryKey: storeKeys.purchases() })
      return downloadStoreBook({
        slug:     book.id,
        epubUrl:  book.epubUrl,
        title:    book.title,
        author:   book.author,
        coverUrl: book.coverUrl,
      })
    },

    onError: (err) => {
      if (err.message === 'VERIFICATION_FAILED') {
        addToast('Payment verification failed on server', 'error')
      } else if (!err.cancelled) {
        // Paid but the download failed: the purchase is safe in Profile › Purchases
        addToast('Payment received — download again from Profile › Purchases.', 'info')
      }
    },
  })
}