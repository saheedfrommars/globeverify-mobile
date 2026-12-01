import React, { useState, useEffect, useRef, useCallback } from 'react';
import * as Linking from 'expo-linking';
import {
  parseDeepLink,
  savePendingReferral,
  clearPendingReferral,
  markDeepLinkScreenLaunch,
} from './src/services/deepLinkService';
import {
  setupNotificationResponseListener,
  setupAndroidNotificationChannel,
} from './src/services/pushNotificationService';
import { requestMicrophonePermission } from './src/utils/permissionUtils';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, initialWindowMetrics } from 'react-native-safe-area-context';
import { AuthProvider, useAuth } from './src/context/AuthContext';
import { WalletSettingsProvider } from './src/context/WalletSettingsContext';
import { CallProvider } from './src/context/CallContext';
import { CallModal } from './src/components/calling/CallModal';
import { checkForAppUpdate, AppUpdateInfo } from './src/services/appUpdateService';
import { AppUpdateModal } from './src/components/ui/AppUpdateModal';
import { OnboardingScreen } from './src/screens/onboarding/OnboardingScreen';
import { LoginScreen } from './src/screens/auth/LoginScreen';
import { RegisterScreen } from './src/screens/auth/RegisterScreen';
import { OtpScreen } from './src/screens/auth/OtpScreen';
import { ForgotPasswordScreen } from './src/screens/auth/ForgotPasswordScreen';
import { ResetPasswordScreen } from './src/screens/auth/ResetPasswordScreen';
import { DashboardScreen } from './src/screens/dashboard/DashboardScreen';
import { BuyNumberScreen } from './src/screens/numbers/BuyNumberScreen';
import { MyNumbersScreen } from './src/screens/numbers/MyNumbersScreen';
import { RentalsScreen } from './src/screens/rentals/RentalsScreen';
import { WalletScreen } from './src/screens/wallet/WalletScreen';
import { MoreScreen } from './src/screens/more/MoreScreen';
import { CustomizationScreen } from './src/screens/customization/CustomizationScreen';
import { AffiliateScreen } from './src/screens/affiliate/AffiliateScreen';
import { DeveloperScreen } from './src/screens/developer/DeveloperScreen';
import { SupportScreen } from './src/screens/support/SupportScreen';
import { LegalScreen } from './src/screens/legal/LegalScreen';
import { VeraSupportChat } from './src/components/ui/VeraSupportChat';
import { View, Text, StyleSheet } from 'react-native';
import { Button } from './src/components/ui/Button';
import { Logo } from './src/components/ui/Logo';
import { useTheme } from './src/theme';

type AuthStep =
  | 'onboarding'
  | 'login'
  | 'register'
  | 'otp'
  | 'forgot'
  | 'reset'
  | 'dashboard'
  | 'terms'
  | 'privacy'
  | 'legal';

type AuthenticatedScreen =
  | 'dashboard'
  | 'buy-number'
  | 'numbers'
  | 'wallet'
  | 'rentals'
  | 'more'
  | 'customization'
  | 'affiliate'
  | 'developer'
  | 'support'
  | 'legal'
  | 'terms'
  | 'privacy';

interface OtpState {
  email: string;
  type: 'login' | 'register' | 'forgot';
  twoFactorMethod?: string;
}

function MainNavigator() {
  const { isAuthenticated, user, loginWithToken } = useAuth();

  const [currentStep, setCurrentStep] = useState<AuthStep>('onboarding');
  const [activeAppScreen, setActiveAppScreen] = useState<AuthenticatedScreen>('dashboard');
  const [otpParams, setOtpParams] = useState<OtpState>({ email: '', type: 'register' });
  const [resetEmail, setResetEmail] = useState('');
  const [mountedCoreTabs, setMountedCoreTabs] = useState<AuthenticatedScreen[]>(['dashboard']);

  // Keep visited core tabs mounted in memory for instant 0ms Android tab switching
  useEffect(() => {
    const coreTabs: AuthenticatedScreen[] = ['dashboard', 'buy-number', 'numbers', 'rentals', 'wallet'];
    if (coreTabs.includes(activeAppScreen)) {
      setMountedCoreTabs((prev) => (prev.includes(activeAppScreen) ? prev : [...prev, activeAppScreen]));
    }
  }, [activeAppScreen]);

  // Clear kept-alive tabs cleanly on logout
  useEffect(() => {
    if (!isAuthenticated) {
      setMountedCoreTabs(['dashboard']);
      setActiveAppScreen('dashboard');
    }
  }, [isAuthenticated]);

  const goDashboard = useCallback(() => setActiveAppScreen('dashboard'), []);
  const goBuy = useCallback(() => setActiveAppScreen('buy-number'), []);
  const goNumbers = useCallback(() => setActiveAppScreen('numbers'), []);
  const goRentals = useCallback(() => setActiveAppScreen('rentals'), []);
  const goWallet = useCallback(() => setActiveAppScreen('wallet'), []);
  const goMore = useCallback(() => setActiveAppScreen('more'), []);
  const goCustomization = useCallback(() => setActiveAppScreen('customization'), []);

  // ── In-App Update State ────────────────────────────────────────────────────
  const [updateInfo, setUpdateInfo] = useState<AppUpdateInfo | null>(null);
  const [showUpdateModal, setShowUpdateModal] = useState(false);

  useEffect(() => {
    let isMounted = true;
    const runUpdateCheck = async () => {
      try {
        const info = await checkForAppUpdate();
        if (isMounted && info.updateAvailable) {
          setUpdateInfo(info);
          setShowUpdateModal(true);
        }
      } catch (err) {
        if (__DEV__) console.log('[App] Auto-update check error:', err);
      }
    };
    const timer = setTimeout(runUpdateCheck, 1800);
    return () => {
      isMounted = false;
      clearTimeout(timer);
    };
  }, []);

  // ── Deep links (App Links / Universal Links / globeverify://) ──────────────
  const isAuthedRef = useRef(false);
  const pendingScreenRef = useRef<AuthenticatedScreen | null>(null);
  isAuthedRef.current = Boolean(isAuthenticated && user);

  useEffect(() => {
    const handleUrl = async (url: string | null) => {
      const link = parseDeepLink(url);
      if (!link) return;

      // If the link contains an auth token (e.g. from Google OAuth external return)
      if (link.token) {
        const authedUser = await loginWithToken(link.token);
        if (authedUser) {
          if (link.isNew) await clearPendingReferral();
          if (pendingScreenRef.current) {
            markDeepLinkScreenLaunch();
            setActiveAppScreen(pendingScreenRef.current);
            pendingScreenRef.current = null;
          } else {
            setActiveAppScreen('dashboard');
          }
          return;
        }
      }

      if (link.isOAuthCallback) return; // OAuth return in in-app browser is handled by expo-web-browser

      if (link.referralCode) {
        await savePendingReferral(link.referralCode);
      }

      if (isAuthedRef.current) {
        if (link.screen) {
          markDeepLinkScreenLaunch();
          setActiveAppScreen(link.screen as AuthenticatedScreen);
        }
        return;
      }

      if (!isAuthedRef.current && (link.screen === 'terms' || link.screen === 'privacy' || link.screen === 'legal')) {
        setCurrentStep(link.screen as AuthStep);
        return;
      }

      // Not signed in: remember where they wanted to go, then show the right auth screen
      if (link.screen) pendingScreenRef.current = link.screen as AuthenticatedScreen;
      if (link.authTarget) setCurrentStep(link.authTarget);
      else if (link.screen) setCurrentStep('login');
    };

    Linking.getInitialURL().then(handleUrl).catch(() => {});
    const sub = Linking.addEventListener('url', ({ url }) => handleUrl(url));
    return () => sub.remove();
  }, [loginWithToken]);

  // ── Push Notification Tap Response, Mic Permissions & Channel Setup ───────
  useEffect(() => {
    setupAndroidNotificationChannel().catch(() => {});
    requestMicrophonePermission().catch(() => {});
    const unsub = setupNotificationResponseListener((screen) => {
      if (isAuthedRef.current) {
        setActiveAppScreen(screen);
      } else {
        pendingScreenRef.current = screen;
      }
    });
    return () => unsub();
  }, []);

  // After sign-in, continue to the page the link pointed to
  useEffect(() => {
    if (isAuthenticated && user && pendingScreenRef.current) {
      markDeepLinkScreenLaunch();
      setActiveAppScreen(pendingScreenRef.current);
      pendingScreenRef.current = null;
    }
  }, [isAuthenticated, user]);

  let content: React.ReactNode = null;

  // If already authenticated, keep visited core tabs mounted for instant 0ms Android switching
  if (isAuthenticated && user) {
    const isCoreTab =
      activeAppScreen === 'dashboard' ||
      activeAppScreen === 'buy-number' ||
      activeAppScreen === 'numbers' ||
      activeAppScreen === 'rentals' ||
      activeAppScreen === 'wallet';

    let subScreenContent: React.ReactNode = null;
    if (!isCoreTab) {
      if (activeAppScreen === 'more') {
        subScreenContent = (
          <MoreScreen
            onBack={goDashboard}
            onNavigateToHome={goDashboard}
            onNavigateToBuy={goBuy}
            onNavigateToNumbers={goNumbers}
            onNavigateToRentals={goRentals}
            onNavigateToWallet={goWallet}
            onNavigateToCustomization={goCustomization}
          />
        );
      } else if (activeAppScreen === 'customization') {
        subScreenContent = (
          <CustomizationScreen
            onBack={goMore}
            onNavigateToHome={goDashboard}
            onNavigateToBuy={goBuy}
            onNavigateToNumbers={goNumbers}
            onNavigateToRentals={goRentals}
            onNavigateToWallet={goWallet}
            onNavigateToSettings={goMore}
          />
        );
      } else if (activeAppScreen === 'affiliate') {
        subScreenContent = (
          <AffiliateScreen
            onBack={goDashboard}
            onNavigateToHome={goDashboard}
            onNavigateToBuy={goBuy}
            onNavigateToNumbers={goNumbers}
            onNavigateToRentals={goRentals}
            onNavigateToWallet={goWallet}
          />
        );
      } else if (activeAppScreen === 'developer') {
        subScreenContent = (
          <DeveloperScreen
            onBack={goDashboard}
            onNavigateToHome={goDashboard}
            onNavigateToBuy={goBuy}
            onNavigateToNumbers={goNumbers}
            onNavigateToRentals={goRentals}
            onNavigateToWallet={goWallet}
          />
        );
      } else if (activeAppScreen === 'support') {
        subScreenContent = (
          <SupportScreen
            onBack={goDashboard}
            onNavigateToHome={goDashboard}
            onNavigateToBuy={goBuy}
            onNavigateToNumbers={goNumbers}
            onNavigateToRentals={goRentals}
            onNavigateToWallet={goWallet}
          />
        );
      } else if (
        activeAppScreen === 'legal' ||
        activeAppScreen === 'terms' ||
        activeAppScreen === 'privacy'
      ) {
        subScreenContent = (
          <LegalScreen
            initialTab={activeAppScreen === 'privacy' ? 'privacy' : 'terms'}
            onBack={goMore}
            onNavigateToHome={goDashboard}
            onNavigateToBuy={goBuy}
            onNavigateToNumbers={goNumbers}
            onNavigateToRentals={goRentals}
            onNavigateToWallet={goWallet}
          />
        );
      }
    }

    content = (
      <View style={styles.screenStack}>
        {mountedCoreTabs.includes('dashboard') && (
          <View
            style={[styles.tabLayer, activeAppScreen !== 'dashboard' && styles.tabHidden]}
            pointerEvents={activeAppScreen === 'dashboard' ? 'auto' : 'none'}
          >
            <DashboardScreen
              onNavigateToBuy={goBuy}
              onNavigateToNumbers={goNumbers}
              onNavigateToWallet={goWallet}
              onNavigateToRentals={goRentals}
              onNavigateToMore={goMore}
            />
          </View>
        )}

        {mountedCoreTabs.includes('buy-number') && (
          <View
            style={[styles.tabLayer, activeAppScreen !== 'buy-number' && styles.tabHidden]}
            pointerEvents={activeAppScreen === 'buy-number' ? 'auto' : 'none'}
          >
            <BuyNumberScreen
              onBack={goDashboard}
              onNavigateToHome={goDashboard}
              onNavigateToNumbers={goNumbers}
              onNavigateToRentals={goRentals}
              onNavigateToWallet={goWallet}
            />
          </View>
        )}

        {mountedCoreTabs.includes('numbers') && (
          <View
            style={[styles.tabLayer, activeAppScreen !== 'numbers' && styles.tabHidden]}
            pointerEvents={activeAppScreen === 'numbers' ? 'auto' : 'none'}
          >
            <MyNumbersScreen
              onBack={goDashboard}
              onNavigateToHome={goDashboard}
              onNavigateToBuy={goBuy}
              onNavigateToRentals={goRentals}
              onNavigateToWallet={goWallet}
            />
          </View>
        )}

        {mountedCoreTabs.includes('rentals') && (
          <View
            style={[styles.tabLayer, activeAppScreen !== 'rentals' && styles.tabHidden]}
            pointerEvents={activeAppScreen === 'rentals' ? 'auto' : 'none'}
          >
            <RentalsScreen
              onBack={goDashboard}
              onNavigateToHome={goDashboard}
              onNavigateToBuy={goBuy}
              onNavigateToNumbers={goNumbers}
              onNavigateToWallet={goWallet}
            />
          </View>
        )}

        {mountedCoreTabs.includes('wallet') && (
          <View
            style={[styles.tabLayer, activeAppScreen !== 'wallet' && styles.tabHidden]}
            pointerEvents={activeAppScreen === 'wallet' ? 'auto' : 'none'}
          >
            <WalletScreen
              onBack={goDashboard}
              onNavigateToHome={goDashboard}
              onNavigateToBuy={goBuy}
              onNavigateToNumbers={goNumbers}
              onNavigateToRentals={goRentals}
              onNavigateToMore={goMore}
            />
          </View>
        )}

        {subScreenContent && (
          <View style={styles.tabLayer}>
            {subScreenContent}
          </View>
        )}

        <VeraSupportChat />
      </View>
    );
  } else {
    // Auth routing
    switch (currentStep) {
      case 'onboarding':
        content = (
          <OnboardingScreen
            onComplete={(action) => {
              if (action === 'register') {
                setCurrentStep('register');
              } else {
                setCurrentStep('login');
              }
            }}
          />
        );
        break;

      case 'login':
        content = (
          <LoginScreen
            onNavigateToRegister={() => setCurrentStep('register')}
            onNavigateToForgot={() => setCurrentStep('forgot')}
            onNavigateToOtp={({ email, type, twoFactorMethod }) => {
              setOtpParams({ email, type, twoFactorMethod });
              setCurrentStep('otp');
            }}
            onLoginSuccess={() => setCurrentStep('dashboard')}
            onBack={() => setCurrentStep('onboarding')}
          />
        );
        break;

      case 'register':
        content = (
          <RegisterScreen
            onNavigateToLogin={() => setCurrentStep('login')}
            onNavigateToOtp={({ email, type }) => {
              setOtpParams({ email, type });
              setCurrentStep('otp');
            }}
            onBack={() => setCurrentStep('onboarding')}
          />
        );
        break;

      case 'otp':
        content = (
          <OtpScreen
            email={otpParams.email}
            type={otpParams.type}
            twoFactorMethod={otpParams.twoFactorMethod}
            onSuccess={() => setCurrentStep('dashboard')}
            onBackToLogin={() => setCurrentStep('login')}
          />
        );
        break;

      case 'forgot':
        content = (
          <ForgotPasswordScreen
            onNavigateToReset={(email) => {
              setResetEmail(email);
              setCurrentStep('reset');
            }}
            onBackToLogin={() => setCurrentStep('login')}
          />
        );
        break;

      case 'reset':
        content = (
          <ResetPasswordScreen
            email={resetEmail}
            onResetSuccess={() => setCurrentStep('login')}
            onBackToLogin={() => setCurrentStep('login')}
          />
        );
        break;

      case 'terms':
      case 'privacy':
      case 'legal':
        content = (
          <LegalScreen
            isModal
            initialTab={currentStep === 'privacy' ? 'privacy' : 'terms'}
            onBack={() => setCurrentStep('login')}
          />
        );
        break;

      default:
        content = null;
        break;
    }
  }

  return (
    <WalletSettingsProvider
      activeScreen={activeAppScreen}
      onNavigateScreen={(scr) => setActiveAppScreen(scr)}
    >
      <CallProvider>
        <StatusBar style="auto" />
        <View style={{ flex: 1 }}>
          {content}
          <CallModal />
          <AppUpdateModal
            visible={showUpdateModal}
            updateInfo={updateInfo}
            onDismiss={() => setShowUpdateModal(false)}
          />
        </View>
      </CallProvider>
    </WalletSettingsProvider>
  );
}

export default function App() {
  return (
    <SafeAreaProvider initialMetrics={initialWindowMetrics}>
      <AuthProvider>
        <MainNavigator />
      </AuthProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  screenStack: {
    flex: 1,
  },
  tabLayer: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  tabHidden: {
    display: 'none',
  },
  centerContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  balanceCard: {
    width: '100%',
    padding: 24,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
  },
});
