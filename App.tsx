import React, { useState, useEffect, useRef } from 'react';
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

  // If already authenticated, show the rich app screens wrapped with global AppSettings navigation
  if (isAuthenticated && user) {
    let screenContent: React.ReactNode = null;

    if (activeAppScreen === 'buy-number') {
      screenContent = (
        <BuyNumberScreen
          onBack={() => setActiveAppScreen('dashboard')}
          onNavigateToHome={() => setActiveAppScreen('dashboard')}
          onNavigateToNumbers={() => setActiveAppScreen('numbers')}
          onNavigateToRentals={() => setActiveAppScreen('rentals')}
          onNavigateToWallet={() => setActiveAppScreen('wallet')}
        />
      );
    } else if (activeAppScreen === 'numbers') {
      screenContent = (
        <MyNumbersScreen
          onBack={() => setActiveAppScreen('dashboard')}
          onNavigateToHome={() => setActiveAppScreen('dashboard')}
          onNavigateToBuy={() => setActiveAppScreen('buy-number')}
          onNavigateToRentals={() => setActiveAppScreen('rentals')}
          onNavigateToWallet={() => setActiveAppScreen('wallet')}
        />
      );
    } else if (activeAppScreen === 'rentals') {
      screenContent = (
        <RentalsScreen
          onBack={() => setActiveAppScreen('dashboard')}
          onNavigateToHome={() => setActiveAppScreen('dashboard')}
          onNavigateToBuy={() => setActiveAppScreen('buy-number')}
          onNavigateToNumbers={() => setActiveAppScreen('numbers')}
          onNavigateToWallet={() => setActiveAppScreen('wallet')}
        />
      );
    } else if (activeAppScreen === 'wallet') {
      screenContent = (
        <WalletScreen
          onBack={() => setActiveAppScreen('dashboard')}
          onNavigateToHome={() => setActiveAppScreen('dashboard')}
          onNavigateToBuy={() => setActiveAppScreen('buy-number')}
          onNavigateToNumbers={() => setActiveAppScreen('numbers')}
          onNavigateToRentals={() => setActiveAppScreen('rentals')}
          onNavigateToMore={() => setActiveAppScreen('more')}
        />
      );
    } else if (activeAppScreen === 'more') {
      screenContent = (
        <MoreScreen
          onBack={() => setActiveAppScreen('dashboard')}
          onNavigateToHome={() => setActiveAppScreen('dashboard')}
          onNavigateToBuy={() => setActiveAppScreen('buy-number')}
          onNavigateToNumbers={() => setActiveAppScreen('numbers')}
          onNavigateToRentals={() => setActiveAppScreen('rentals')}
          onNavigateToWallet={() => setActiveAppScreen('wallet')}
          onNavigateToCustomization={() => setActiveAppScreen('customization')}
        />
      );
    } else if (activeAppScreen === 'customization') {
      screenContent = (
        <CustomizationScreen
          onBack={() => setActiveAppScreen('more')}
          onNavigateToHome={() => setActiveAppScreen('dashboard')}
          onNavigateToBuy={() => setActiveAppScreen('buy-number')}
          onNavigateToNumbers={() => setActiveAppScreen('numbers')}
          onNavigateToRentals={() => setActiveAppScreen('rentals')}
          onNavigateToWallet={() => setActiveAppScreen('wallet')}
          onNavigateToSettings={() => setActiveAppScreen('more')}
        />
      );
    } else if (activeAppScreen === 'affiliate') {
      screenContent = (
        <AffiliateScreen
          onBack={() => setActiveAppScreen('dashboard')}
          onNavigateToHome={() => setActiveAppScreen('dashboard')}
          onNavigateToBuy={() => setActiveAppScreen('buy-number')}
          onNavigateToNumbers={() => setActiveAppScreen('numbers')}
          onNavigateToRentals={() => setActiveAppScreen('rentals')}
          onNavigateToWallet={() => setActiveAppScreen('wallet')}
        />
      );
    } else if (activeAppScreen === 'developer') {
      screenContent = (
        <DeveloperScreen
          onBack={() => setActiveAppScreen('dashboard')}
          onNavigateToHome={() => setActiveAppScreen('dashboard')}
          onNavigateToBuy={() => setActiveAppScreen('buy-number')}
          onNavigateToNumbers={() => setActiveAppScreen('numbers')}
          onNavigateToRentals={() => setActiveAppScreen('rentals')}
          onNavigateToWallet={() => setActiveAppScreen('wallet')}
        />
      );
    } else if (activeAppScreen === 'support') {
      screenContent = (
        <SupportScreen
          onBack={() => setActiveAppScreen('dashboard')}
          onNavigateToHome={() => setActiveAppScreen('dashboard')}
          onNavigateToBuy={() => setActiveAppScreen('buy-number')}
          onNavigateToNumbers={() => setActiveAppScreen('numbers')}
          onNavigateToRentals={() => setActiveAppScreen('rentals')}
          onNavigateToWallet={() => setActiveAppScreen('wallet')}
        />
      );
    } else if (
      activeAppScreen === 'legal' ||
      activeAppScreen === 'terms' ||
      activeAppScreen === 'privacy'
    ) {
      screenContent = (
        <LegalScreen
          initialTab={activeAppScreen === 'privacy' ? 'privacy' : 'terms'}
          onBack={() => setActiveAppScreen('more')}
          onNavigateToHome={() => setActiveAppScreen('dashboard')}
          onNavigateToBuy={() => setActiveAppScreen('buy-number')}
          onNavigateToNumbers={() => setActiveAppScreen('numbers')}
          onNavigateToRentals={() => setActiveAppScreen('rentals')}
          onNavigateToWallet={() => setActiveAppScreen('wallet')}
        />
      );
    } else {
      screenContent = (
        <DashboardScreen
          onNavigateToBuy={() => setActiveAppScreen('buy-number')}
          onNavigateToNumbers={() => setActiveAppScreen('numbers')}
          onNavigateToWallet={() => setActiveAppScreen('wallet')}
          onNavigateToRentals={() => setActiveAppScreen('rentals')}
          onNavigateToMore={() => setActiveAppScreen('more')}
        />
      );
    }

    content = (
      <>
        {screenContent}
        <VeraSupportChat />
      </>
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
