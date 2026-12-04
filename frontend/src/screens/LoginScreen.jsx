import { useState } from 'react'
import {
  View, Text, TextInput, Pressable,
  KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Image, useWindowDimensions,
} from 'react-native'
import { useSignIn, useSignUp, useSSO } from '@clerk/clerk-expo'
import * as WebBrowser from 'expo-web-browser'
import { LinearGradient } from 'expo-linear-gradient'
import { SafeAreaView } from 'react-native-safe-area-context'
import * as api from '../services/api'
import { AntDesign, Feather } from '@expo/vector-icons'
import { colors, fonts, radius } from '../theme'
import { Button, FadeIn, haptic } from '../components/ui'

WebBrowser.maybeCompleteAuthSession()

export default function LoginScreen() {
  const { signIn, setActive: setSignInActive, isLoaded: signInLoaded } = useSignIn()
  const { signUp, setActive: setSignUpActive, isLoaded: signUpLoaded } = useSignUp()
  // useSSO replaces the deprecated useOAuth (same browser flow, newer API)
  const { startSSOFlow } = useSSO()
  const googleFlow = () => startSSOFlow({ strategy: 'oauth_google' })
  const appleFlow  = () => startSSOFlow({ strategy: 'oauth_apple' })

  const [mode, setMode]           = useState('login')
  const [form, setForm]           = useState({ name: '', email: '', password: '' })
  const [verifying, setVerifying] = useState(false)
  const [code, setCode]           = useState('')
  const [loading, setLoading]     = useState(false)
  const [error, setError]         = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [needs2FA, setNeeds2FA]   = useState(false)
  const [totpCode, setTotpCode]   = useState('')

  const set = (k) => (v) => setForm((p) => ({ ...p, [k]: v }))

  async function syncAfterAuth(name, email) {
    try { await api.syncUser({ name, email }) } catch {}
  }

  // ── Email / Password Login ─────────────────────────────────────────────────
  // Handles three possible statuses from Clerk:
  //   complete          → normal login, no extra verification needed
  //   needs_second_factor → user has MFA enabled on their account
  //   needs_client_trust  → Clerk's credential stuffing protection on new device
  //                         (sends email OTP automatically, same flow as MFA)
  async function handleEmailLogin() {
    if (!signInLoaded) return
    if (!form.email || !form.password) { setError('Please fill in all fields.'); return }
    setLoading(true); setError('')
    try {
      const result = await signIn.create({
        identifier: form.email,
        password:   form.password,
      })

      if (result.status === 'complete') {
        await setSignInActive({ session: result.createdSessionId })
        await syncAfterAuth(null, form.email)

      } else if (
        result.status === 'needs_second_factor' ||
        result.status === 'needs_client_trust'
      ) {
        // Find the email_code second factor — this is what Clerk uses for
        // both MFA and Client Trust (new device verification)
        const emailFactor = result.supportedSecondFactors?.find(
          (f) => f.strategy === 'email_code'
        )

        if (emailFactor) {
          // Prepare triggers Clerk to send the OTP email
          await signIn.prepareSecondFactor({
            strategy:       'email_code',
            emailAddressId: emailFactor.emailAddressId,
          })
          setNeeds2FA(true)
        } else {
          // Fallback: try preparing without emailAddressId (some Clerk configs)
          try {
            await signIn.prepareSecondFactor({ strategy: 'email_code' })
            setNeeds2FA(true)
          } catch {
            setError('A second verification step is required. Please try again or use Google sign-in.')
          }
        }
      }
    } catch (err) {
      setError(err.errors?.[0]?.longMessage || err.errors?.[0]?.message || 'Login failed.')
    } finally {
      setLoading(false)
    }
  }

  // ── 2FA / Client Trust verification ───────────────────────────────────────
  async function handle2FA() {
    if (!totpCode) { setError('Please enter your verification code.'); return }
    setLoading(true); setError('')
    try {
      const result = await signIn.attemptSecondFactor({
        strategy: 'email_code',
        code:     totpCode,
      })
      if (result.status === 'complete') {
        await setSignInActive({ session: result.createdSessionId })
        await syncAfterAuth(null, form.email)
        setNeeds2FA(false)
        setTotpCode('')
      } else {
        setError('Verification incomplete. Please try again.')
      }
    } catch (err) {
      setError(err.errors?.[0]?.longMessage || err.errors?.[0]?.message || 'Invalid code. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  // ── Email / Password Register ──────────────────────────────────────────────
  async function handleEmailRegister() {
    if (!signUpLoaded) return
    if (!form.name || !form.email || !form.password) { setError('Please fill in all fields.'); return }
    setLoading(true); setError('')
    try {
      await signUp.create({
        firstName:    form.name.split(' ')[0],
        lastName:     form.name.split(' ').slice(1).join(' ') || '',
        emailAddress: form.email,
        password:     form.password,
      })
      await signUp.prepareEmailAddressVerification({ strategy: 'email_code' })
      setVerifying(true)
    } catch (err) {
      setError(err.errors?.[0]?.longMessage || err.errors?.[0]?.message || 'Registration failed.')
    } finally {
      setLoading(false)
    }
  }

  // ── Email signup verification ──────────────────────────────────────────────
  async function handleVerifyCode() {
    if (!signUpLoaded) return
    setLoading(true); setError('')
    try {
      const result = await signUp.attemptEmailAddressVerification({ code })
      if (result.status === 'complete') {
        await setSignUpActive({ session: result.createdSessionId })
        await syncAfterAuth(form.name, form.email)
      }
    } catch (err) {
      setError(err.errors?.[0]?.longMessage || err.errors?.[0]?.message || 'Invalid code.')
    } finally {
      setLoading(false)
    }
  }

  // ── Google OAuth ───────────────────────────────────────────────────────────
  async function handleGoogle() {
    setError('')
    try {
      const { createdSessionId, setActive, signUp: oauthSignUp } = await googleFlow()
      if (createdSessionId) {
        await setActive({ session: createdSessionId })
        const email = oauthSignUp?.emailAddress || ''
        const name  = [oauthSignUp?.firstName, oauthSignUp?.lastName].filter(Boolean).join(' ')
        await syncAfterAuth(name, email)
      }
    } catch (err) {
      if (!err.message?.includes('cancelled')) {
        setError('Google sign in failed. Please try again.')
      }
    }
  }

  // ── Apple OAuth ────────────────────────────────────────────────────────────
  async function handleApple() {
    setError('')
    try {
      const { createdSessionId, setActive, signUp: oauthSignUp } = await appleFlow()
      if (createdSessionId) {
        await setActive({ session: createdSessionId })
        const email = oauthSignUp?.emailAddress || ''
        const name  = [oauthSignUp?.firstName, oauthSignUp?.lastName].filter(Boolean).join(' ')
        await syncAfterAuth(name, email)
      }
    } catch (err) {
      if (!err.message?.includes('cancelled')) {
        setError('Apple sign in failed. Please try again.')
      }
    }
  }

  // ── Forgot password (Clerk reset_password_email_code) ──────────────────────
  // step 'email' → send code; step 'code' → code + new password → signed in
  const [reset, setReset] = useState(null) // null | 'email' | 'code'
  const [resetCode, setResetCode] = useState('')
  const [newPassword, setNewPassword] = useState('')

  async function sendResetCode() {
    if (!signInLoaded) return
    if (!form.email) { setError('Enter your email first.'); return }
    setLoading(true); setError('')
    try {
      await signIn.create({ strategy: 'reset_password_email_code', identifier: form.email })
      setReset('code')
    } catch (err) {
      setError(err.errors?.[0]?.longMessage || err.errors?.[0]?.message || 'Could not send a reset code.')
    } finally { setLoading(false) }
  }

  async function confirmReset() {
    if (!resetCode || !newPassword) { setError('Enter the code and a new password.'); return }
    setLoading(true); setError('')
    try {
      const result = await signIn.attemptFirstFactor({
        strategy: 'reset_password_email_code', code: resetCode, password: newPassword,
      })
      if (result.status === 'complete') {
        await setSignInActive({ session: result.createdSessionId })
        await syncAfterAuth(null, form.email)
      } else if (result.status === 'needs_second_factor') {
        setReset(null); setNeeds2FA(true)
      } else {
        setError('Could not reset the password. Please try again.')
      }
    } catch (err) {
      setError(err.errors?.[0]?.longMessage || err.errors?.[0]?.message || 'Invalid code.')
    } finally { setLoading(false) }
  }

  const handleSubmit = mode === 'login' ? handleEmailLogin : handleEmailRegister
  const switchMode = (m) => { if (m === mode) return; haptic.tap(); setMode(m); setError(''); setVerifying(false) }
  const back = (fn) => () => { fn(); setError('') }

  // ── Reset password screens ─────────────────────────────────────────────────
  if (reset) {
    return (
      <Shell title="Reset password" subtitle={reset === 'email' ? 'We’ll email you a code' : `Code sent to ${form.email}`}>
        {reset === 'email' ? (
          <>
            <Field icon="mail" placeholder="Email" value={form.email} onChangeText={set('email')}
              keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="email" autoFocus />
            <ErrorBox error={error} />
            <Button title="Send code" iconRight="arrow-right" onPress={sendResetCode} loading={loading} />
          </>
        ) : (
          <>
            <Field icon="hash" placeholder="6-digit code" value={resetCode} onChangeText={setResetCode} keyboardType="number-pad" maxLength={6} autoFocus />
            <Field icon="lock" placeholder="New password" value={newPassword} onChangeText={setNewPassword}
              secureTextEntry={!showPassword} autoComplete="new-password"
              right={<EyeToggle show={showPassword} onPress={() => setShowPassword(!showPassword)} />} />
            <ErrorBox error={error} />
            <Button title="Set password & sign in" iconRight="arrow-right" onPress={confirmReset} loading={loading} />
          </>
        )}
        <TextLink label="Back to sign in" onPress={back(() => { setReset(null); setResetCode(''); setNewPassword('') })} />
      </Shell>
    )
  }

  // ── Code entry (sign-up email verification, or 2FA / new-device check) ─────
  if (needs2FA || verifying) {
    const isTwoFA = needs2FA
    return (
      <Shell title="Check your email" subtitle={`We sent a 6-digit code to ${form.email}`}>
        <TextInput
          style={st.codeInput}
          placeholder="••••••"
          placeholderTextColor={colors.faint}
          value={isTwoFA ? totpCode : code}
          onChangeText={isTwoFA ? setTotpCode : setCode}
          keyboardType="number-pad"
          maxLength={6}
          autoFocus
          selectionColor={colors.primary}
        />
        <ErrorBox error={error} />
        <Button
          title={isTwoFA ? 'Verify' : 'Verify email'}
          onPress={isTwoFA ? handle2FA : handleVerifyCode}
          loading={loading}
          iconRight="arrow-right"
        />
        <TextLink
          label="Back to sign in"
          onPress={back(() => { if (isTwoFA) { setNeeds2FA(false); setTotpCode('') } else { setVerifying(false) } })}
        />
      </Shell>
    )
  }

  // ── Main sign in / register ────────────────────────────────────────────────
  return (
    <Shell title="Folio" subtitle="Your AI reading companion" brand>
      <View style={st.segment}>
        {['login', 'register'].map((m) => (
          <Pressable key={m} onPress={() => switchMode(m)} style={[st.segItem, mode === m && st.segItemActive]}>
            <Text style={[st.segText, mode === m && st.segTextActive]}>{m === 'login' ? 'Sign In' : 'Register'}</Text>
          </Pressable>
        ))}
      </View>

      {mode === 'register' && (
        <Field icon="user" placeholder="Full name" value={form.name} onChangeText={set('name')} autoCapitalize="words" autoComplete="name" />
      )}
      <Field
        icon="mail" placeholder="Email" value={form.email} onChangeText={set('email')}
        keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="email"
      />
      <Field
        icon="lock" placeholder="Password" value={form.password} onChangeText={set('password')}
        secureTextEntry={!showPassword} autoComplete={mode === 'login' ? 'password' : 'new-password'}
        onSubmitEditing={handleSubmit} returnKeyType="go"
        right={<EyeToggle show={showPassword} onPress={() => setShowPassword(!showPassword)} />}
      />

      {mode === 'login' && (
        <Pressable onPress={() => { setError(''); setReset('email') }} hitSlop={8} style={st.forgot}>
          <Text style={st.forgotText}>Forgot password?</Text>
        </Pressable>
      )}

      <ErrorBox error={error} />

      <Button
        title={mode === 'login' ? 'Sign In' : 'Create Account'}
        iconRight="arrow-right"
        onPress={handleSubmit}
        loading={loading}
        style={{ marginTop: mode === 'login' ? 4 : 8 }}
      />

      <View style={st.dividerRow}>
        <View style={st.dividerLine} />
        <Text style={st.dividerText}>or continue with</Text>
        <View style={st.dividerLine} />
      </View>

      <Pressable onPress={handleGoogle} style={({ pressed }) => [st.google, pressed && { opacity: 0.85 }]} accessibilityRole="button">
        <AntDesign name="google" size={19} color="#4285F4" />
        <Text style={st.googleText}>Google</Text>
      </Pressable>
      {Platform.OS === 'ios' && (
        <Button title="Apple" variant="secondary" onPress={handleApple} style={{ marginTop: 10 }} />
      )}

      <Text style={st.footnote}>Your books stay on your device.{'\n'}We only sync your progress.</Text>
    </Shell>
  )
}

const ART = require('../../assets/art/login.jpg')

// Shared frame: artwork header that fades into the page, keyboard-aware scroll.
function Shell({ title, subtitle, brand, children }) {
  const { width, height } = useWindowDimensions()
  const artH = Math.min(height * 0.42, width * 1.05)
  const artS = Math.max(artH * 1.45, width * 1.1)
  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} bounces={false}>
          <View style={{ height: artH, overflow: 'hidden' }}>
            {/* Square art scaled up and anchored on the books + candle (lower part of the image) */}
            <Image
              source={ART}
              style={{ position: 'absolute', width: artS, height: artS, top: artH - artS * 0.9, left: width - artS * 0.92 }}
              resizeMode="cover"
            />
            <LinearGradient
              colors={['rgba(13,13,14,0.35)', 'rgba(13,13,14,0)', 'rgba(13,13,14,0.7)', colors.background]}
              locations={[0, 0.3, 0.78, 1]}
              style={StyleSheet.absoluteFill}
            />
            <SafeAreaView edges={['top']} style={st.heroText}>
              <FadeIn distance={16}>
                <Text style={brand ? st.brand : st.heroTitle}>{title}</Text>
                <Text style={st.brandSub}>{subtitle}</Text>
              </FadeIn>
            </SafeAreaView>
          </View>
          <FadeIn delay={60} style={st.form}>{children}</FadeIn>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  )
}

function Field({ icon, right, ...props }) {
  const [focused, setFocused] = useState(false)
  return (
    <View style={[st.field, focused && st.fieldFocused]}>
      <Feather name={icon} size={18} color={focused ? colors.primary : colors.muted} />
      <TextInput
        {...props}
        style={st.fieldInput}
        placeholderTextColor={colors.faint}
        selectionColor={colors.primary}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
      />
      {right}
    </View>
  )
}

function EyeToggle({ show, onPress }) {
  return (
    <Pressable onPress={onPress} hitSlop={10} accessibilityLabel={show ? 'Hide password' : 'Show password'}>
      <Feather name={show ? 'eye' : 'eye-off'} size={18} color={colors.muted} />
    </Pressable>
  )
}

function TextLink({ label, onPress }) {
  return (
    <Pressable style={{ alignItems: 'center', marginTop: 20 }} hitSlop={8} onPress={onPress}>
      <Text style={st.link}>{label}</Text>
    </Pressable>
  )
}

function ErrorBox({ error }) {
  if (!error) return null
  return (
    <View style={st.error}>
      <Feather name="alert-circle" size={15} color={colors.error} />
      <Text style={st.errorText}>{error}</Text>
    </View>
  )
}

const st = StyleSheet.create({
  heroText: { flex: 1, justifyContent: 'flex-end', paddingHorizontal: 24, paddingBottom: 14 },
  brand: { fontFamily: fonts.headingBold, fontSize: 48, lineHeight: 58, color: colors.text, textShadowColor: 'rgba(0,0,0,0.6)', textShadowRadius: 14 },
  heroTitle: { fontFamily: fonts.headingBold, fontSize: 34, lineHeight: 42, color: colors.text },
  brandSub: { fontFamily: fonts.body, fontSize: 15, color: colors.textSoft, marginTop: 2 },

  form: { paddingHorizontal: 24, paddingTop: 10, paddingBottom: 32 },
  segment: {
    flexDirection: 'row', backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border,
    borderRadius: radius.md, padding: 4, marginBottom: 18,
  },
  segItem: { flex: 1, height: 42, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center' },
  segItemActive: { backgroundColor: colors.primary },
  segText: { fontFamily: fonts.medium, fontSize: 14, color: colors.muted },
  segTextActive: { fontFamily: fonts.semibold, color: colors.onPrimary },

  field: {
    flexDirection: 'row', alignItems: 'center', gap: 12, height: 54, marginBottom: 12,
    backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border,
    borderRadius: radius.md, paddingHorizontal: 16,
  },
  fieldFocused: { borderColor: colors.primaryLine },
  fieldInput: { flex: 1, color: colors.text, fontFamily: fonts.body, fontSize: 15, paddingVertical: 0, outlineStyle: 'none' },

  forgot: { alignSelf: 'flex-end', marginBottom: 14, marginTop: -2 },
  forgotText: { fontFamily: fonts.medium, fontSize: 12.5, color: colors.muted },

  error: {
    flexDirection: 'row', alignItems: 'flex-start', gap: 8, marginBottom: 12,
    backgroundColor: colors.errorDim, borderWidth: 1, borderColor: 'rgba(239,68,68,0.35)',
    borderRadius: radius.sm, paddingHorizontal: 12, paddingVertical: 10,
  },
  errorText: { flex: 1, color: colors.error, fontFamily: fonts.body, fontSize: 13, lineHeight: 18 },

  dividerRow: { flexDirection: 'row', alignItems: 'center', marginVertical: 20, gap: 12 },
  dividerLine: { flex: 1, height: 1, backgroundColor: colors.border },
  dividerText: { fontFamily: fonts.body, fontSize: 12.5, color: colors.muted },

  google: {
    height: 52, borderRadius: radius.md, backgroundColor: '#FFFFFF',
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10,
  },
  googleText: { fontFamily: fonts.semibold, fontSize: 15.5, color: '#1A1A1C' },

  codeInput: {
    height: 62, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border,
    backgroundColor: colors.surface, color: colors.text, textAlign: 'center',
    fontFamily: fonts.semibold, fontSize: 26, letterSpacing: 10, marginBottom: 14,
  },
  link: { fontFamily: fonts.medium, color: colors.muted, fontSize: 14 },
  footnote: { fontFamily: fonts.body, color: colors.muted, fontSize: 12.5, lineHeight: 19, textAlign: 'center', marginTop: 26 },
})
