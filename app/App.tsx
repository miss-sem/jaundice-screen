// JaundiceScreen – newborn skin check (React Native + TypeScript)
// Flow: Home → (Camera | Photo library) → Photo preview → AI check → Result
import React, { useCallback, useEffect, useState } from 'react';
import {
  View, Text, TouchableOpacity, ScrollView, Image, ActivityIndicator,
  StyleSheet, StatusBar, BackHandler, Linking, Alert,
  StyleProp, ViewStyle,
} from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Camera, useCameraPermission, usePhotoOutput } from 'react-native-vision-camera';
import { launchImageLibrary } from 'react-native-image-picker';
import { checkHealth, type ScanOk } from './src/api/analyzeImage';
import { useScan } from './src/api/useScan';
import { API_URL } from './src/config';

type Screen = 'home' | 'camera' | 'preview' | 'result';
type Source = 'camera' | 'upload';
type Outcome = 'clear' | 'jaundice';
type Photo = { uri: string; source: Source; mimeType?: string };

// Photos are limited to about this size before upload – faster on slow
// connections, and the model shrinks them anyway.
const MAX_PHOTO_SIDE = 1024;

const C = {
  navy: '#16213A', navyBtn: '#2D3A5E', paper: '#FAF6F0', white: '#FFFFFF',
  sun: '#F9B52A', sunSoft: '#FCEBC4', line: '#EDE6DA', ink: '#16213A', mute: '#5E6577',
  leaf: '#1E8A4E', leafSoft: '#D9F3E4', alert: '#D93636', alertSoft: '#FDE3E0',
};

// ---- Copy ------------------------------------------------------------------
const TIPS = ['Use natural daylight, near a window', 'Do not use flash or filters',
  'Keep the skin uncovered and in focus', 'Fill the frame with skin'];

const OUTCOMES: Record<Outcome, {
  title: string; msg: string; icon: string; color: string; soft: string;
  signsTitle: string; signsIntro: string; signs: string[];
  steps: { title: string; body: string }[]; dangerTitle: string; danger: string[];
}> = {
  clear: {
    title: 'No jaundice detected', icon: '✓', color: C.leaf, soft: C.leafSoft,
    msg: 'We did not see signs of jaundice in this photo. This does not rule it out.',
    // The model only returns a label, so these are general signs, not reasons read from this photo
    signsTitle: 'Signs of healthy skin colour',
    signsIntro: 'The AI did not find signs of jaundice in this photo. Healthy newborn skin usually shows:',
    signs: [
      'No yellow tint on the face, chest or belly',
      'The whites of the eyes are white, not yellow',
      'When you gently press the skin and let go, it shows its normal colour, not yellow',
      'Baby is alert and feeding well',
    ],
    steps: [
      { title: 'Feed often', body: 'Breastfeed or feed your baby at least 8–12 times in 24 hours.' },
      { title: 'Check the skin every day', body: 'Look in daylight. Scan again tomorrow, or sooner if the skin looks yellow.' },
      { title: 'Ask if you are unsure', body: 'See a health worker if you are worried, even when the scan is clear. Yellow skin lasting over 2 weeks also needs a check.' },
    ],
    dangerTitle: 'Go to hospital now if baby is',
    danger: ['Very sleepy or hard to wake', 'Not feeding well', 'Turning yellow, or stiff and arching the back'],
  },
  jaundice: {
    title: 'Jaundice detected', icon: '!', color: C.alert, soft: C.alertSoft,
    msg: "Your baby's skin shows signs of jaundice. Please see a pediatrician today.",
    signsTitle: 'Signs of jaundice',
    signsIntro: "The AI's result matches jaundice. These are the signs of jaundice – check your baby for them:",
    signs: [
      'Yellow tint on the face – this is usually where it shows first',
      'Yellow spreading to the chest, belly, arms or legs',
      'Yellow whites of the eyes',
      'Skin looks yellow when you gently press it and let go',
      'Pale stools or dark yellow urine',
    ],
    steps: [
      { title: 'See a pediatrician today', body: 'Do not wait for it to clear. A bilirubin test shows if treatment is needed.' },
      { title: 'Check the skin in natural light', body: 'Undress your baby and inspect them near a window with natural daylight. Gently press a finger on their forehead, nose, or chest; if the skin looks yellow when you lift your finger, it is a sign of jaundice.' },
      { title: 'Keep feeding often', body: 'Breastfeed at least 8–12 times a day. Do not give water, sugar water or herbal drinks.' },
    ],
    dangerTitle: 'Go to hospital immediately if',
    danger: ['Baby is under 24 hours old and yellow', 'Very sleepy, hard to wake or not feeding',
      'Stiff body, arched back or high-pitched cry', 'Yellow on the legs, palms or soles'],
  },
};

const DISCLAIMER = 'This app is a screening aid, not a diagnosis. A health worker confirms jaundice.';

// ---- Small pieces -----------------------------------------------------------
type BtnProps = { title: string; onPress: () => void; tone?: 'sun' | 'navy' | 'ghost'; disabled?: boolean; style?: StyleProp<ViewStyle> };
const Btn = ({ title, onPress, tone = 'sun', disabled, style }: BtnProps) => (
  <TouchableOpacity activeOpacity={0.85} onPress={onPress} disabled={disabled}
    style={[s.btn, tone === 'sun' ? s.btnSun : tone === 'navy' ? s.btnNavy : s.btnGhost, disabled && { opacity: 0.5 }, style]}>
    <Text style={[s.btnTxt, tone === 'navy' && { color: C.white }]}>{title}</Text>
  </TouchableOpacity>
);

const RoundBtn = ({ label, onPress }: { label: string; onPress: () => void }) => (
  <TouchableOpacity onPress={onPress} style={s.roundBtn} hitSlop={8}>
    <Text style={s.roundBtnTxt}>{label}</Text>
  </TouchableOpacity>
);

// ‹ title ×  – used on the preview and result screens
const Header = ({ title, onBack, onClose }: { title: string; onBack: () => void; onClose: () => void }) => (
  <View style={s.header}>
    <RoundBtn label="‹" onPress={onBack} />
    <Text style={s.headerTitle}>{title}</Text>
    <RoundBtn label="×" onPress={onClose} />
  </View>
);

const Foot = () => <Text style={s.foot}>{DISCLAIMER}</Text>;

// Development builds only: logs which API the app is using and whether /health
// answers (shown in the Metro terminal), so a stale Kaggle tunnel URL is obvious.
function logApiHealth() {
  checkHealth()
    .then(h => console.log('[api] health ok', API_URL, h))
    .catch(e => console.warn('[api] health failed – the tunnel URL may be out of date', API_URL, e.message));
}

// ---- Screens ----------------------------------------------------------------
const Home = ({ onTake, onUpload }: { onTake: () => void; onUpload: () => void }) => (
  <ScrollView contentContainerStyle={s.pad}>
    <View style={s.brandRow}>
      <View style={s.brandDot} />
      <Text style={s.brand}>JaundiceScreen</Text>
      <View style={s.pill}><Text style={s.pillTxt}>Skin scan</Text></View>
    </View>

    <View style={s.hero}>
      <View style={s.heroRing} />
      <View style={s.heroSun} />
      <Text style={s.eyebrow}>NEWBORN SKIN CHECK</Text>
      <Text style={s.heroTitle}>Is your baby's skin turning yellow?</Text>
      <Text style={s.heroBody}>Take or upload a photo of your baby's skin and get a result in seconds.</Text>
      <Btn title="Take a photo" onPress={onTake} style={{ marginTop: 22 }} />
      <Btn title="Upload a photo" tone="navy" onPress={onUpload} style={{ marginTop: 12 }} />
    </View>

    <View style={s.stepsRow}>
      {['Add a photo', 'AI checks it', 'Get advice'].map((t, i) => (
        <View key={t} style={s.stepCard}>
          <View style={s.stepCircle}><Text style={s.stepCircleTxt}>{i + 1}</Text></View>
          <Text style={s.stepCardTxt}>{t}</Text>
        </View>
      ))}
    </View>

    <View style={s.card}>
      <Text style={s.cardTitle}>For a clear photo</Text>
      {TIPS.map(t => (
        <View key={t} style={s.tipRow}>
          <View style={s.check}><Text style={s.checkTxt}>✓</Text></View>
          <Text style={s.tipTxt}>{t}</Text>
        </View>
      ))}
    </View>

    <Foot />
  </ScrollView>
);

const CameraScreen = ({ onClose, onCapture }: { onClose: () => void; onCapture: (uri: string) => void }) => {
  const insets = useSafeAreaInsets();
  const { hasPermission, canRequestPermission, requestPermission } = useCameraPermission();
  const photoOutput = usePhotoOutput({
    targetResolution: { width: MAX_PHOTO_SIDE, height: (MAX_PHOTO_SIDE * 3) / 4 },
    qualityPrioritization: 'balanced',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { if (!hasPermission && canRequestPermission) requestPermission(); },
    [hasPermission, canRequestPermission, requestPermission]);

  const shoot = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const file = await photoOutput.capturePhotoToFile({ flashMode: 'off' }, {});
      onCapture(`file://${file.filePath}`);
    } catch {
      setBusy(false);
      Alert.alert('Could not take the photo', 'Please hold the phone steady and try again.');
    }
  };

  let body: React.ReactNode;
  if (!hasPermission) {
    body = (
      <View style={s.camMsg}>
        <Text style={s.camMsgTxt}>JaundiceScreen needs your camera to photograph your baby's skin.</Text>
        <Btn title={canRequestPermission ? 'Allow camera' : 'Open settings'} style={{ marginTop: 18, alignSelf: 'stretch' }}
          onPress={() => (canRequestPermission ? requestPermission() : Linking.openSettings())} />
      </View>
    );
  } else if (error) {
    body = <View style={s.camMsg}><Text style={s.camMsgTxt}>{error}</Text></View>;
  } else {
    body = (
      <View style={s.viewfinder}>
        <Camera style={StyleSheet.absoluteFill} device="back" isActive outputs={[photoOutput]}
          resizeMode="cover" enableNativeTapToFocusGesture
          onError={() => setError('The camera could not start. Close this screen and try again.')} />
      </View>
    );
  }

  return (
    <View style={[s.cam, { paddingTop: insets.top + 12, paddingBottom: insets.bottom + 20 }]}>
      <StatusBar barStyle="light-content" />
      <View style={s.camHeader}>
        <Text style={s.camTitle}>Take a photo</Text>
        <TouchableOpacity onPress={onClose} hitSlop={12}><Text style={s.camClose}>×</Text></TouchableOpacity>
      </View>
      {body}
      <TouchableOpacity onPress={shoot} disabled={!hasPermission || !!error || busy} activeOpacity={0.8}
        style={[s.shutter, (!hasPermission || !!error) && { opacity: 0.4 }]}>
        {busy && <ActivityIndicator color={C.navy} />}
      </TouchableOpacity>
    </View>
  );
};

type PreviewProps = {
  photo: Photo; checking: boolean; error: string | null;
  rejection: string | null; // the server's message when it refused the photo (too dark, blurry, not skin…)
  onCheck: () => void; onReplace: () => void; onBack: () => void; onClose: () => void;
};
const Preview = ({ photo, checking, error, rejection, onCheck, onReplace, onBack, onClose }: PreviewProps) => {
  const replaceTitle = photo.source === 'camera' ? 'Retake photo' : 'Choose a different photo';
  return (
    <View style={{ flex: 1 }}>
      <Header title="Your photo" onBack={onBack} onClose={onClose} />
      <ScrollView contentContainerStyle={s.pad}>
        <View style={s.photoFrame}>
          <Image source={{ uri: photo.uri }} style={StyleSheet.absoluteFill} resizeMode="cover" />
          {checking && (
            <View style={s.checking}>
              <ActivityIndicator size="large" color={C.sun} />
              <Text style={s.checkingTxt}>Checking the skin…</Text>
              <Text style={s.checkingSub}>This can take up to a minute</Text>
            </View>
          )}
        </View>
        {error && !checking && (
          <View style={s.errorCard}>
            <Text style={s.errorTitle}>The check didn't work</Text>
            <Text style={s.errorMsg}>{error}</Text>
          </View>
        )}
        {rejection && !checking ? (
          <>
            <View style={s.rejectCard}>
              <Text style={s.rejectTitle}>Please take another photo</Text>
              <Text style={s.errorMsg}>{rejection}</Text>
            </View>
            <Btn title={replaceTitle} onPress={onReplace} style={{ marginTop: 20 }} />
          </>
        ) : (
          <>
            <Btn title={checking ? 'Checking…' : error ? 'Try again' : 'Check for jaundice'}
              onPress={onCheck} disabled={checking} style={{ marginTop: 20 }} />
            <Btn title={replaceTitle} tone="ghost" onPress={onReplace} disabled={checking} style={{ marginTop: 12 }} />
          </>
        )}
        <Foot />
      </ScrollView>
    </View>
  );
};

type ResultProps = { result: ScanOk; onRescan: () => void; onUpload: () => void; onBack: () => void; onClose: () => void };
const Result = ({ result, onRescan, onUpload, onBack, onClose }: ResultProps) => {
  // Use the server's label (it applies the tuned threshold), never a cutoff of our own
  const outcome: Outcome = result.label === 'Jaundice' ? 'jaundice' : 'clear';
  const O = OUTCOMES[outcome];
  return (
    <View style={{ flex: 1 }}>
      <Header title="Result" onBack={onBack} onClose={onClose} />
      <ScrollView contentContainerStyle={s.pad}>
        <View style={[s.resultCard, { backgroundColor: O.soft }]}>
          <View style={[s.resultIcon, { backgroundColor: O.color }]}><Text style={s.resultIconTxt}>{O.icon}</Text></View>
          <Text style={[s.resultTitle, { color: O.color }]}>{O.title}</Text>
          <Text style={s.resultMsg}>{O.msg}</Text>
          {/* Only sent when the server runs with DEBUG_SCORES=1 (testing) */}
          {result.p_jaundice !== undefined && (
            <Text style={s.score}>Debug score: {Math.round(result.p_jaundice * 100)}%</Text>
          )}
        </View>

        <Text style={s.h2}>{O.signsTitle}</Text>
        <View style={s.card}>
          <Text style={s.signsIntro}>{O.signsIntro}</Text>
          {O.signs.map(sign => (
            <View key={sign} style={s.signRow}>
              <View style={[s.signDot, { backgroundColor: O.color }]} />
              <Text style={s.signTxt}>{sign}</Text>
            </View>
          ))}
        </View>

        <Text style={s.h2}>What to do</Text>
        <View style={s.card}>
          {O.steps.map((st, i) => (
            <View key={st.title} style={[s.adviceRow, i > 0 && { marginTop: 16 }]}>
              <View style={[s.adviceNum, { backgroundColor: O.color }]}><Text style={s.adviceNumTxt}>{i + 1}</Text></View>
              <View style={{ flex: 1 }}>
                <Text style={s.adviceTitle}>{st.title}</Text>
                <Text style={s.adviceBody}>{st.body}</Text>
              </View>
            </View>
          ))}
        </View>

        <View style={s.dangerCard}>
          <Text style={s.dangerTitle}>{O.dangerTitle}</Text>
          {O.danger.map(d => <Text key={d} style={s.dangerItem}>• {d}</Text>)}
        </View>

        <Btn title="Scan again to be sure" tone={outcome === 'clear' ? 'sun' : 'ghost'} onPress={onRescan} style={{ marginTop: 20 }} />
        <Btn title="Upload another photo" tone="ghost" onPress={onUpload} style={{ marginTop: 12 }} />
        <Foot />
      </ScrollView>
    </View>
  );
};

// ---- App shell ----------------------------------------------------------------
function Main() {
  const insets = useSafeAreaInsets();
  const [screen, setScreen] = useState<Screen>('home');
  const [photo, setPhoto] = useState<Photo | null>(null);
  const { status, result, error, scan, reset } = useScan();

  useEffect(() => { if (__DEV__) logApiHealth(); }, []);

  // Leaving a screen cancels any check still running, so its answer can't pull the user back
  const leave = useCallback((next: Screen) => { reset(); setScreen(next); }, [reset]);
  const goHome = useCallback(() => { setPhoto(null); leave('home'); }, [leave]);
  const showPhoto = useCallback((p: Photo) => { reset(); setPhoto(p); setScreen('preview'); }, [reset]);

  const upload = useCallback(async () => {
    const res = await launchImageLibrary({
      mediaType: 'photo', selectionLimit: 1, quality: 0.9,
      maxWidth: MAX_PHOTO_SIDE, maxHeight: MAX_PHOTO_SIDE,
    });
    if (res.didCancel) return;
    const asset = res.assets?.[0];
    if (res.errorCode || !asset?.uri) {
      Alert.alert('Could not open the photo', res.errorMessage ?? 'Please choose a different photo.');
      return;
    }
    showPhoto({ uri: asset.uri, source: 'upload', mimeType: asset.type });
  }, [showPhoto]);

  // Sends the photo to the model. A result goes to the result screen; a refused
  // photo or a failed request stays on the preview, which explains what to do
  const check = async () => {
    if (!photo) return;
    const r = await scan(photo.uri, photo.mimeType);
    if (r?.status === 'ok') setScreen('result');
  };
  const okResult = result?.status === 'ok' ? result : null;
  const rejection = result?.status === 'rejected' ? result.message : null;

  // ‹ on the preview returns to wherever the photo came from
  const previewBack = useCallback(() => {
    if (photo?.source === 'camera') leave('camera'); else goHome();
  }, [photo, leave, goHome]);

  // Android hardware back mirrors the on-screen ‹ / × buttons
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (screen === 'home') return false;
      if (screen === 'camera') goHome();
      else if (screen === 'preview') previewBack();
      else leave('preview');
      return true;
    });
    return () => sub.remove();
  }, [screen, goHome, previewBack, leave]);

  if (screen === 'camera') {
    return <CameraScreen onClose={goHome} onCapture={uri => showPhoto({ uri, source: 'camera', mimeType: 'image/jpeg' })} />;
  }

  return (
    <View style={[s.root, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
      <StatusBar barStyle="dark-content" />
      {screen === 'home' && <Home onTake={() => setScreen('camera')} onUpload={upload} />}
      {screen === 'preview' && photo && (
        <Preview photo={photo} checking={status === 'loading'} error={error} rejection={rejection} onCheck={check}
          onBack={previewBack} onClose={goHome}
          onReplace={() => (photo.source === 'camera' ? leave('camera') : upload())} />
      )}
      {screen === 'result' && okResult && (
        <Result result={okResult} onRescan={() => leave('camera')} onUpload={upload}
          onBack={() => leave('preview')} onClose={goHome} />
      )}
    </View>
  );
}

export default function App() {
  return <SafeAreaProvider><Main /></SafeAreaProvider>;
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.paper },
  pad: { padding: 20, paddingBottom: 32 },
  h2: { fontSize: 21, fontWeight: '800', color: C.ink, marginTop: 26, marginBottom: 12 },
  foot: { fontSize: 13, color: C.mute, textAlign: 'center', marginTop: 22, lineHeight: 19, paddingHorizontal: 8 },

  btn: { paddingVertical: 17, borderRadius: 18, alignItems: 'center' },
  btnSun: { backgroundColor: C.sun }, btnNavy: { backgroundColor: C.navyBtn },
  btnGhost: { backgroundColor: C.white, borderWidth: 1, borderColor: C.line },
  btnTxt: { fontSize: 17, fontWeight: '800', color: C.ink },

  brandRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 16 },
  brandDot: { width: 32, height: 32, borderRadius: 16, backgroundColor: C.sun, marginRight: 12 },
  brand: { flex: 1, fontSize: 19, fontWeight: '800', color: C.ink },
  pill: { backgroundColor: C.sunSoft, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 14 },
  pillTxt: { fontSize: 13, fontWeight: '700', color: C.ink },

  hero: { backgroundColor: C.navy, borderRadius: 26, padding: 24, overflow: 'hidden' },
  heroSun: { position: 'absolute', right: -28, top: -28, width: 110, height: 110, borderRadius: 55, backgroundColor: C.sun },
  heroRing: { position: 'absolute', right: -70, top: -70, width: 200, height: 200, borderRadius: 100, borderWidth: 1, borderColor: 'rgba(249,181,42,0.45)' },
  eyebrow: { fontSize: 12, fontWeight: '800', letterSpacing: 1.2, color: C.sun, marginBottom: 12 },
  heroTitle: { fontSize: 28, lineHeight: 35, fontWeight: '900', color: C.white, marginBottom: 12, paddingRight: 24 },
  heroBody: { fontSize: 16, lineHeight: 23, color: 'rgba(255,255,255,0.78)' },

  stepsRow: { flexDirection: 'row', marginTop: 14, marginHorizontal: -4 },
  stepCard: { flex: 1, backgroundColor: C.white, borderRadius: 20, borderWidth: 1, borderColor: C.line, alignItems: 'center', paddingVertical: 16, marginHorizontal: 4 },
  stepCircle: { width: 32, height: 32, borderRadius: 16, backgroundColor: C.sunSoft, alignItems: 'center', justifyContent: 'center', marginBottom: 8 },
  stepCircleTxt: { fontSize: 16, fontWeight: '800', color: C.ink },
  stepCardTxt: { fontSize: 13, fontWeight: '700', color: C.ink, textAlign: 'center' },

  card: { backgroundColor: C.white, borderRadius: 20, borderWidth: 1, borderColor: C.line, padding: 18, marginTop: 14 },
  cardTitle: { fontSize: 16, fontWeight: '800', color: C.ink, marginBottom: 6 },
  tipRow: { flexDirection: 'row', alignItems: 'center', marginTop: 10 },
  check: { width: 24, height: 24, borderRadius: 12, backgroundColor: C.leafSoft, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  checkTxt: { fontSize: 13, fontWeight: '800', color: C.leaf },
  tipTxt: { flex: 1, fontSize: 15, lineHeight: 21, color: C.ink },

  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingVertical: 10 },
  headerTitle: { flex: 1, fontSize: 19, fontWeight: '800', color: C.ink, marginLeft: 14 },
  roundBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: C.white, borderWidth: 1, borderColor: C.line, alignItems: 'center', justifyContent: 'center' },
  roundBtnTxt: { fontSize: 20, fontWeight: '700', color: C.ink, marginTop: -2 },

  cam: { flex: 1, backgroundColor: C.navy, paddingHorizontal: 20 },
  camHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 },
  camTitle: { fontSize: 17, fontWeight: '800', color: C.white },
  camClose: { fontSize: 30, lineHeight: 32, color: C.white },
  viewfinder: { flex: 1, borderRadius: 22, overflow: 'hidden', backgroundColor: '#0E1628' },
  camMsg: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 12 },
  camMsgTxt: { fontSize: 16, lineHeight: 23, color: C.white, textAlign: 'center' },
  shutter: { alignSelf: 'center', width: 78, height: 78, borderRadius: 39, backgroundColor: C.sun, borderWidth: 4, borderColor: C.white, marginTop: 24, alignItems: 'center', justifyContent: 'center' },

  photoFrame: { aspectRatio: 3 / 4, borderRadius: 24, overflow: 'hidden', backgroundColor: C.line },
  checking: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(22,33,58,0.6)', alignItems: 'center', justifyContent: 'center' },
  checkingTxt: { color: C.white, fontSize: 16, fontWeight: '700', marginTop: 12 },
  checkingSub: { color: 'rgba(255,255,255,0.8)', fontSize: 13, marginTop: 4 },
  errorCard: { backgroundColor: C.alertSoft, borderRadius: 18, padding: 16, marginTop: 16 },
  errorTitle: { fontSize: 15, fontWeight: '800', color: C.alert, marginBottom: 4 },
  errorMsg: { fontSize: 15, lineHeight: 21, color: C.ink },
  rejectCard: { backgroundColor: C.sunSoft, borderRadius: 18, padding: 16, marginTop: 16 },
  rejectTitle: { fontSize: 15, fontWeight: '800', color: C.ink, marginBottom: 4 },

  resultCard: { borderRadius: 26, paddingVertical: 26, paddingHorizontal: 20, alignItems: 'center' },
  resultIcon: { width: 78, height: 78, borderRadius: 39, alignItems: 'center', justifyContent: 'center', marginBottom: 16 },
  resultIconTxt: { fontSize: 38, fontWeight: '900', color: C.white },
  resultTitle: { fontSize: 23, fontWeight: '900', textAlign: 'center', marginBottom: 8 },
  resultMsg: { fontSize: 15, lineHeight: 22, color: C.ink, textAlign: 'center' },
  score: { fontSize: 14, fontWeight: '700', color: C.mute, marginTop: 10 },
  signsIntro: { fontSize: 15, lineHeight: 21, color: C.mute, marginBottom: 4 },
  signRow: { flexDirection: 'row', alignItems: 'flex-start', marginTop: 12 },
  signDot: { width: 9, height: 9, borderRadius: 5, marginTop: 7, marginRight: 12 },
  signTxt: { flex: 1, fontSize: 15, lineHeight: 21, color: C.ink },
  adviceRow: { flexDirection: 'row', alignItems: 'flex-start' },
  adviceNum: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center', marginRight: 12, marginTop: 1 },
  adviceNumTxt: { color: C.white, fontSize: 13, fontWeight: '800' },
  adviceTitle: { fontSize: 15, fontWeight: '800', color: C.ink, marginBottom: 2 },
  adviceBody: { fontSize: 15, lineHeight: 22, color: C.mute },
  dangerCard: { backgroundColor: C.alertSoft, borderRadius: 20, padding: 18, marginTop: 18 },
  dangerTitle: { fontSize: 15, fontWeight: '800', color: C.alert, marginBottom: 6 },
  dangerItem: { fontSize: 15, lineHeight: 22, color: C.ink, marginTop: 4 },
});
