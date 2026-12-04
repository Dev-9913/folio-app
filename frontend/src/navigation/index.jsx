import { useEffect } from 'react'
import { NavigationContainer, DarkTheme } from '@react-navigation/native'
import { createNativeStackNavigator } from '@react-navigation/native-stack'
import { createBottomTabNavigator }   from '@react-navigation/bottom-tabs'
import { useAuth } from '@clerk/clerk-expo'
import { View, Text, Pressable, ActivityIndicator, StyleSheet } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Feather } from '@expo/vector-icons'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { colors, fonts, shadow } from '../theme'
import { PressableScale, haptic } from '../components/ui'
import { useAddBookFromDevice } from '../hooks/useBooks'
import { useUIStore, ONBOARDED_KEY } from '../stores/uiStore'
import { PREVIEW } from '../dev/preview'
import OnboardingScreen      from '../screens/OnboardingScreen'
import LoginScreen           from '../screens/LoginScreen'
import HomeScreen            from '../screens/HomeScreen'
import StoreScreen           from '../screens/StoreScreen'
import ReaderScreen          from '../screens/ReaderScreen'
import ChatScreen            from '../screens/ChatScreen'
import ChatHubScreen         from '../screens/ChatHubScreen'
import ProfileScreen         from '../screens/ProfileScreen'
import StoreBookDetailScreen from '../screens/StoreBookDetailScreen'

const Stack = createNativeStackNavigator()
const Tab   = createBottomTabNavigator()

const navTheme = {
  ...DarkTheme,
  colors: {
    ...DarkTheme.colors,
    primary: colors.primary, background: colors.background,
    card: colors.surface, text: colors.text, border: colors.border,
  },
}

const TAB_ICONS = { Home: 'book-open', Store: 'shopping-bag', Chats: 'message-circle', Profile: 'user' }
const TAB_LABELS = { Home: 'Library', Store: 'Store', Chats: 'AI Chat', Profile: 'Profile' }

// Custom tab bar: four tabs plus a raised centre "+" that imports an EPUB.
function TabBar({ state, navigation }) {
  const insets = useSafeAreaInsets()
  const { pick, isPending } = useAddBookFromDevice()
  const bottom = Math.max(insets.bottom, 8)

  const renderTab = (route, index) => {
    const focused = state.index === index
    const color = focused ? colors.primary : colors.muted
    return (
      <Pressable
        key={route.key}
        style={tb.item}
        accessibilityRole="tab"
        accessibilityState={{ selected: focused }}
        accessibilityLabel={TAB_LABELS[route.name]}
        onPress={() => {
          const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true })
          if (!focused && !event.defaultPrevented) {
            haptic.tap()
            navigation.navigate(route.name)
          }
        }}
      >
        <Feather name={TAB_ICONS[route.name]} size={21} color={color} />
        <Text style={[tb.label, { color }, focused && { fontFamily: fonts.semibold }]}>{TAB_LABELS[route.name]}</Text>
        {focused && <View style={tb.dot} />}
      </Pressable>
    )
  }

  const routes = state.routes
  return (
    <View style={[tb.bar, { paddingBottom: bottom, height: 62 + bottom }]}>
      {routes.slice(0, 2).map((r, i) => renderTab(r, i))}
      <View style={tb.item}>
        <PressableScale onPress={pick} haptics scaleTo={0.9} style={tb.fab} accessibilityLabel="Add a book from your device">
          {isPending
            ? <ActivityIndicator color={colors.onPrimary} />
            : <Feather name="plus" size={26} color={colors.onPrimary} />}
        </PressableScale>
      </View>
      {routes.slice(2).map((r, i) => renderTab(r, i + 2))}
    </View>
  )
}

function MainTabs() {
  return (
    <Tab.Navigator screenOptions={{ headerShown: false }} tabBar={(p) => <TabBar {...p} />}>
      <Tab.Screen name="Home"    component={HomeScreen} />
      <Tab.Screen name="Store"   component={StoreScreen} />
      <Tab.Screen name="Chats"   component={ChatHubScreen} />
      <Tab.Screen name="Profile" component={ProfileScreen} />
    </Tab.Navigator>
  )
}

export default function Navigation() {
  const auth = useAuth()
  const isLoaded = auth.isLoaded
  const isSignedIn = auth.isSignedIn || PREVIEW // dev-only web preview
  const onboarded    = useUIStore((s) => s.onboarded)     // null = still reading
  const setOnboarded = useUIStore((s) => s.setOnboarded)

  useEffect(() => {
    AsyncStorage.getItem(ONBOARDED_KEY)
      .then((v) => setOnboarded(v === '1'))
      .catch(() => setOnboarded(true))
  }, [])

  // Wait for Clerk to rehydrate the session (and the onboarding flag) so a
  // signed-in user never sees a flash of the login screen.
  if (!isLoaded || onboarded === null) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.background, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator color={colors.primary} size="large" />
      </View>
    )
  }

  return (
    <NavigationContainer theme={navTheme}>
      <Stack.Navigator
        screenOptions={{
          headerShown:  false,
          contentStyle: { backgroundColor: colors.background },
          animation:    'slide_from_right',
        }}
      >
        {isSignedIn ? (
          <>
            <Stack.Screen name="MainTabs"        component={MainTabs} options={{ animation: 'fade' }} />
            <Stack.Screen name="Reader"          component={ReaderScreen}
              options={{ animation: 'fade', gestureEnabled: false }} />
            <Stack.Screen name="Chat"            component={ChatScreen} />
            <Stack.Screen name="StoreBookDetail" component={StoreBookDetailScreen}
              options={{ animation: 'fade_from_bottom' }} />
          </>
        ) : (
          <>
            {!onboarded && (
              <Stack.Screen name="Onboarding" component={OnboardingScreen} options={{ animation: 'fade' }} />
            )}
            <Stack.Screen name="Login" component={LoginScreen} options={{ animation: 'fade' }} />
          </>
        )}
      </Stack.Navigator>
    </NavigationContainer>
  )
}

const tb = StyleSheet.create({
  bar: {
    flexDirection: 'row', alignItems: 'flex-start',
    backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.border,
    paddingTop: 8,
  },
  item: { flex: 1, alignItems: 'center', gap: 3, paddingTop: 2 },
  label: { fontFamily: fonts.medium, fontSize: 11 },
  dot: { width: 4, height: 4, borderRadius: 2, backgroundColor: colors.primary, marginTop: 1 },
  fab: {
    width: 54, height: 54, borderRadius: 27, marginTop: -18,
    backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center',
    borderWidth: 4, borderColor: colors.background, ...shadow.glow,
  },
})
