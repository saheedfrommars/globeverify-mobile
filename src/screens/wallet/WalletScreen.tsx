import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
  TextInput,
  ActivityIndicator,
  Alert,
  Linking,
  AppState,
  Animated,
  Easing,
  Platform,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  Wallet,
  ArrowUpRight,
  ArrowDownLeft,
  CreditCard,
  Coins,
  Search,
  RotateCcw,
  Zap,
  Receipt,
  ShieldCheck,
  Globe,
  Bot,
  XCircle,
  Clock,
  Building2,
  Copy,
  Check,
  ChevronDown,
  ChevronUp,
  Sparkles,
} from 'lucide-react-native';
import * as Clipboard from 'expo-clipboard';
import { useAuth } from '../../context/AuthContext';
import { useAppSettings } from '../../context/WalletSettingsContext';
import apiClient, {
  getMemoryCache,
  getCachedData,
  setCachedData,
} from '../../api/client';
import { formatCurrency } from '../../utils/currency';
import { Skeleton, SkeletonListItem } from '../../components/ui/Skeleton';
import { AnimatedEmptyState } from '../../components/ui/AnimatedEmptyState';
import { ModernHeader } from '../../components/navigation/ModernHeader';
import { ModernBottomNav, NavTabId } from '../../components/navigation/ModernBottomNav';
import { socketService } from '../../services/socketService';

const PAD = 16;
const LOADING_TIMEOUT_MS = 2200;

interface TransactionItem {
  id: string;
  _id?: string;
  type: string;
  amount: number;
  currency?: string;
  status: string;
  description: string;
  createdAt: string;
  metadata?: {
    paymentMethod?: string;
    reference?: string;
  };
}

interface VirtualBankAccount {
  _id?: string;
  accountNumber: string;
  accountName: string;
  bankName: string;
  currency?: string;
  status?: string;
}

interface WalletScreenProps {
  onBack?: () => void;
  onNavigateToHome?: () => void;
  onNavigateToBuy?: () => void;
  onNavigateToNumbers?: () => void;
  onNavigateToRentals?: () => void;
  onNavigateToMore?: () => void;
}

const PRESETS_NGN = [2000, 5000, 10000, 25000, 50000];
const PRESETS_USD = [5, 10, 25, 50, 100];

const formatDateShort = (dateStr?: string): string => {
  if (!dateStr) return '—';
  const d = new Date(dateStr);
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

export const WalletScreen: React.FC<WalletScreenProps> = ({
  onBack,
  onNavigateToHome,
  onNavigateToBuy,
  onNavigateToNumbers,
  onNavigateToRentals,
  onNavigateToMore,
}) => {
  const { user, refreshUser } = useAuth();
  const { settings, colors, triggerHaptic, showDialog, showToast } = useAppSettings();

  const [displayCurrency, setDisplayCurrency] = useState<'NGN' | 'USD'>(
    user?.currency?.toUpperCase() === 'NGN' ? 'NGN' : 'USD'
  );
  const [paymentMode, setPaymentMode] = useState<'fiat' | 'crypto'>('fiat');
  const [paymentMethods, setPaymentMethods] = useState<{
    fiat: { enabled: boolean; reason?: string };
    crypto: { enabled: boolean; reason?: string };
  }>({
    fiat: { enabled: true },
    crypto: { enabled: true },
  });
  const [depositAmount, setDepositAmount] = useState<string>(
    user?.currency?.toUpperCase() === 'NGN' ? '5000' : '10'
  );
  const [processingDeposit, setProcessingDeposit] = useState(false);

  // Dedicated Virtual Bank Account (NGN users only)
  const [virtualAccount, setVirtualAccount] = useState<VirtualBankAccount | null>(null);
  const [loadingVba, setLoadingVba] = useState(false);
  const [creatingVba, setCreatingVba] = useState(false);
  const [copiedAcct, setCopiedAcct] = useState(false);
  const [showCryptoPanel, setShowCryptoPanel] = useState(false);

  const initialCachedTx = getMemoryCache<TransactionItem[]>('wallet_transactions');

  const [loading, setLoading] = useState(!initialCachedTx);
  const [refreshing, setRefreshing] = useState(false);

  const [transactions, setTransactions] = useState<TransactionItem[]>(initialCachedTx || []);
  const [txFilter, setTxFilter] = useState<'all' | 'credit' | 'debit'>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Instant render without layout shifts
  const fadeAnim = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (!initialCachedTx) {
      getCachedData<TransactionItem[]>('wallet_transactions').then((saved) => {
        if (saved && saved.length > 0) {
          setTransactions(saved);
          setLoading(false);
        }
      });
    }
  }, [initialCachedTx]);

  const isAccountNgn = (user?.currency || 'USD').toUpperCase() === 'NGN';
  const isUserNgn = displayCurrency === 'NGN';
  const hasDedicatedAccount = Boolean(isAccountNgn && isUserNgn && virtualAccount?.accountNumber);
  const effectivePaymentMode: 'fiat' | 'crypto' = hasDedicatedAccount ? 'crypto' : paymentMode;
  const userSymbol = isUserNgn ? '₦' : '$';
  const quickPresets = isUserNgn ? PRESETS_NGN : PRESETS_USD;
  const balanceHidden = settings.privacyHideBalance;

  const ngnBalance =
    user?.balances?.ngn ??
    (user?.currency === 'NGN' ? user?.balance || 0 : (user?.balance || 0) * 1600);
  const usdBalance =
    user?.balances?.usd ??
    (user?.currency === 'USD' ? user?.balance || 0 : (user?.balance || 0) / 1600);

  const primaryBalance = isUserNgn ? ngnBalance : usdBalance;
  const balanceFormattedNum = Number(primaryBalance || 0).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

  const fetchWalletData = useCallback(async () => {
    const timeoutId = setTimeout(() => {
      setLoading(false);
    }, LOADING_TIMEOUT_MS);

    try {
      const [txRes, methodsRes, vbaRes] = await Promise.allSettled([
        apiClient.get('/wallet/transactions?limit=40', {
          timeout: LOADING_TIMEOUT_MS,
        }),
        apiClient.get('/payments/methods', {
          timeout: LOADING_TIMEOUT_MS,
        }),
        isAccountNgn
          ? apiClient.get('/payments/virtual-account', {
              timeout: LOADING_TIMEOUT_MS,
            })
          : Promise.resolve({ data: { success: true, data: null } }),
      ]);

      if (txRes.status === 'fulfilled') {
        let nextTx: TransactionItem[] = [];
        if (txRes.value.data?.data?.transactions) {
          nextTx = txRes.value.data.data.transactions;
        } else if (Array.isArray(txRes.value.data?.data)) {
          nextTx = txRes.value.data.data;
        }
        setTransactions(nextTx);
        setCachedData('wallet_transactions', nextTx);
      }

      if (methodsRes.status === 'fulfilled' && methodsRes.value.data?.data) {
        const m = methodsRes.value.data.data;
        setPaymentMethods({
          fiat: m.fiat || { enabled: true },
          crypto: m.crypto || { enabled: true },
        });
        if (m.fiat?.enabled === false && m.crypto?.enabled) {
          setPaymentMode('crypto');
        }
      }

      if (vbaRes.status === 'fulfilled' && vbaRes.value?.data?.data?.accountNumber) {
        setVirtualAccount(vbaRes.value.data.data);
      } else if (!isAccountNgn) {
        setVirtualAccount(null);
      }
    } catch (err) {
      console.warn('[WalletScreen] fetch error:', err);
    } finally {
      clearTimeout(timeoutId);
      setLoading(false);
    }
  }, [isAccountNgn]);

  const handleCopyAccountNumber = async () => {
    if (!virtualAccount?.accountNumber) return;
    await Clipboard.setStringAsync(virtualAccount.accountNumber);
    triggerHaptic('light');
    setCopiedAcct(true);
    showToast('Account number copied!', 'success');
    setTimeout(() => setCopiedAcct(false), 2000);
  };

  const handleCreateVirtualAccount = async () => {
    setCreatingVba(true);
    triggerHaptic('medium');
    try {
      const res = await apiClient.post('/payments/virtual-account', {
        paymentType: 'flexible',
      });
      if (res.data?.kycRequired && res.data?.kycUrl) {
        showToast('Complete quick BVN/NIN verification to get your bank account.', 'info');
        await Linking.openURL(res.data.kycUrl);
        return;
      }
      if (res.data?.success && res.data?.data?.accountNumber) {
        setVirtualAccount(res.data.data);
        setShowCryptoPanel(false);
        showToast('Your dedicated Naira bank account is ready!', 'success');
      } else {
        showToast(res.data?.message || 'Could not generate bank account right now.', 'error');
      }
    } catch (err: any) {
      const data = err?.response?.data || {};
      if (data?.kycRequired && data?.kycUrl) {
        showToast('Complete quick BVN/NIN verification to get your bank account.', 'info');
        await Linking.openURL(data.kycUrl);
      } else {
        showToast(data?.message || 'Could not generate bank account right now.', 'error');
      }
    } finally {
      setCreatingVba(false);
    }
  };

  useEffect(() => {
    fetchWalletData();
  }, [fetchWalletData]);

  // Automatically refresh balance & transactions when user returns from external checkout browser
  const prevBalanceRef = useRef<number>(user?.balance || 0);
  useEffect(() => {
    prevBalanceRef.current = user?.balance || 0;
  }, [user?.balance]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', async (nextState) => {
      if (nextState === 'active') {
        const beforeBal = prevBalanceRef.current;
        await Promise.all([refreshUser(), fetchWalletData()]);
        // Second check 2.5s later in case webhook is still settling
        setTimeout(async () => {
          await Promise.all([refreshUser(), fetchWalletData()]);
        }, 2500);
        if ((user?.balance || 0) > beforeBal) {
          showToast('Wallet balance updated!', 'success');
        }
      }
    });
    return () => sub.remove();
  }, [refreshUser, fetchWalletData, showToast, user?.balance]);

  const onRefresh = async () => {
    setRefreshing(true);
    triggerHaptic('light');
    await Promise.all([fetchWalletData(), refreshUser()]);
    setRefreshing(false);
  };

  useEffect(() => {
    const unsubFailed = socketService.subscribe('deposit_failed', () => {
      fetchWalletData();
      showToast('Deposit failed or expired', 'error');
    });
    const unsubCompleted = socketService.subscribe('deposit_completed', () => {
      fetchWalletData();
      refreshUser();
      showToast('Deposit completed successfully!', 'success');
    });
    const unsubTx = socketService.subscribe('transaction_updated', () => {
      fetchWalletData();
    });
    const unsubVba = socketService.subscribe('virtual_account_created', (data: any) => {
      if (data?.accountNumber) {
        setVirtualAccount(data);
        setShowCryptoPanel(false);
        showToast('Your dedicated bank account is ready!', 'success');
      } else {
        fetchWalletData();
      }
    });
    return () => {
      unsubFailed();
      unsubCompleted();
      unsubTx();
      unsubVba();
    };
  }, [fetchWalletData, refreshUser, showToast]);

  const handleCancelDeposit = (tx: TransactionItem) => {
    showDialog({
      title: 'Cancel Pending Deposit?',
      message: `Do you want to cancel this pending deposit of ${userSymbol}${parseFloat(String(tx.amount || 0)).toLocaleString()}? It will be marked as failed.`,
      variant: 'danger',
      confirmText: 'Yes, Cancel Deposit',
      cancelText: 'Keep Waiting',
      onConfirm: async () => {
        try {
          triggerHaptic('medium');
          await apiClient.post('/payments/cancel-deposit', {
            transactionId: tx.id || tx._id,
            reference: tx.metadata?.reference,
          });
          showToast('Deposit marked as failed', 'info');
          await fetchWalletData();
        } catch (err: any) {
          showToast(err?.response?.data?.message || 'Failed to cancel deposit', 'error');
        }
      },
    });
  };

  const handleDeposit = async () => {
    const numAmount = parseFloat(depositAmount);
    if (!numAmount || numAmount <= 0) {
      showDialog({
        title: 'Invalid Amount',
        message: 'Please enter a valid deposit amount greater than zero.',
        variant: 'warning',
        confirmText: 'Got It',
      });
      return;
    }

    if (effectivePaymentMode === 'fiat' && paymentMethods.fiat?.enabled === false) {
      showDialog({
        title: 'Card / Bank Unavailable',
        message:
          paymentMethods.fiat.reason ||
          'Card and bank deposits are temporarily unavailable. Please try Crypto.',
        variant: 'warning',
        confirmText: 'Switch to Crypto',
        onConfirm: () => setPaymentMode('crypto'),
      });
      return;
    }

    if (effectivePaymentMode === 'crypto' && paymentMethods.crypto?.enabled === false) {
      showDialog({
        title: 'Crypto Unavailable',
        message:
          paymentMethods.crypto.reason ||
          'Crypto deposits are not currently enabled for your account.',
        variant: 'warning',
        confirmText: 'Switch to Card / Bank',
        onConfirm: () => setPaymentMode('fiat'),
      });
      return;
    }

    setProcessingDeposit(true);
    triggerHaptic('medium');

    try {
      let res;
      if (effectivePaymentMode === 'fiat') {
        // Matches frontend-globeverify WalletPage.tsx -> POST /payments/top-up
        res = await apiClient.post('/payments/top-up', {
          amount: numAmount,
          currency: displayCurrency,
        });
      } else {
        // Matches frontend-globeverify WalletPage.tsx -> POST /payments/crypto/top-up
        res = await apiClient.post('/payments/crypto/top-up', {
          amount: numAmount,
          sourceCurrency: isUserNgn ? 'NGN' : 'USD',
          isNgnAmount: isUserNgn,
        });
      }

      const checkoutUrl =
        res.data?.authorizationUrl ||
        res.data?.checkoutUrl ||
        res.data?.data?.checkoutUrl ||
        res.data?.data?.authorizationUrl ||
        res.data?.data?.paymentUrl;

      if (checkoutUrl) {
        showToast(
          effectivePaymentMode === 'crypto'
            ? 'Opening secure crypto checkout...'
            : 'Opening secure payment checkout...',
          'success'
        );
        await Linking.openURL(checkoutUrl);
      } else {
        showDialog({
          title: 'Payment Initialized',
          message:
            res.data?.message ||
            'Your deposit request was created. Complete your payment in the browser window.',
          variant: 'success',
          confirmText: 'Done',
        });
      }
    } catch (err: any) {
      const errMsg =
        err?.response?.data?.message ||
        err?.response?.data?.error ||
        'Payment initiation failed. Please check your connection and try again.';
      showDialog({
        title: 'Deposit Notice',
        message: errMsg,
        variant: 'danger',
        confirmText: 'Try Again',
      });
    } finally {
      setProcessingDeposit(false);
    }
  };

  const filteredTransactions = useMemo(() => {
    return transactions.filter((tx) => {
      const t = (tx.type || '').toLowerCase();
      const isCredit = ['deposit', 'refund', 'referral_bonus', 'admin_credit'].includes(t);

      if (txFilter === 'credit' && !isCredit) return false;
      if (txFilter === 'debit' && isCredit) return false;

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const desc = (tx.description || '').toLowerCase();
        return desc.includes(q) || t.includes(q);
      }
      return true;
    });
  }, [transactions, txFilter, searchQuery]);

  const handleSelectNavTab = (tab: NavTabId) => {
    if (tab === 'home') onNavigateToHome?.();
    else if (tab === 'buy') onNavigateToBuy?.();
    else if (tab === 'sms') onNavigateToNumbers?.();
    else if (tab === 'rentals') onNavigateToRentals?.();
    else if (tab === 'more') onNavigateToMore?.();
  };

  return (
    <SafeAreaView style={[s.safeArea, { backgroundColor: colors.bg }]} edges={['top']}>
      <StatusBar style={colors.statusBar} />

      <ModernHeader
        title="Wallet"
        onRefresh={onRefresh}
        isRefreshing={refreshing}
        onPressProfile={onNavigateToMore}
      />

      <ScrollView
        style={s.scroll}
        contentContainerStyle={s.scrollContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={colors.primary}
          />
        }
      >
        <View
          style={{
            gap: 24,
          }}
        >
          {/* ── 1. WALLET & BALANCES (Single-Layer — Zero Nested Containers!) ── */}
          <View style={s.sectionBlock}>
            <Text style={[s.pageTitle, { color: colors.text }]}>
              Wallet & Balances
            </Text>
            <Text style={[s.pageSubtitle, { color: colors.textMuted }]}>
              Manage your funds, deposits, and transaction history
            </Text>

            <View
              style={[
                s.balanceStatBox,
                {
                  backgroundColor: colors.surface,
                  borderColor: colors.border,
                },
              ]}
            >
              <View
                style={[
                  s.balanceIconSquare,
                  {
                    backgroundColor: colors.isDark
                      ? 'rgba(59, 130, 246, 0.14)'
                      : '#E0EAFF',
                  },
                ]}
              >
                <Wallet size={21} color="#2563EB" strokeWidth={2.1} />
              </View>

              <View style={s.balanceCenterCol}>
                <Text style={[s.availLabel, { color: colors.textMuted }]}>
                  AVAILABLE BALANCE
                </Text>
                {loading ? (
                  <Skeleton width={120} height={24} borderRadius={6} style={{ marginTop: 4 }} />
                ) : (
                  <View style={s.balanceValRow}>
                    <Text
                      style={[s.balanceValText, { color: colors.text }]}
                      numberOfLines={1}
                      adjustsFontSizeToFit
                    >
                      {balanceHidden ? '••••••••' : `${userSymbol}${balanceFormattedNum}`}
                    </Text>
                    <View
                      style={[
                        s.currBadge,
                        {
                          backgroundColor: colors.isDark
                            ? 'rgba(59, 130, 246, 0.18)'
                            : '#DBEAFE',
                        },
                      ]}
                    >
                      <Text style={s.currBadgeText}>{displayCurrency}</Text>
                    </View>
                  </View>
                )}
              </View>

              {settings.showDualCurrency && (
                <View
                  style={[
                    s.dualRightCol,
                    { borderLeftColor: colors.border },
                  ]}
                >
                  <TouchableOpacity
                    onPress={() => {
                      triggerHaptic('selection');
                      setDisplayCurrency('USD');
                      setDepositAmount('10');
                    }}
                  >
                    <Text
                      style={[
                        s.dualLineText,
                        {
                          color:
                            displayCurrency === 'USD'
                              ? colors.primary
                              : colors.textMuted,
                        },
                      ]}
                    >
                      USD: {balanceHidden ? '•••' : `$${Number(usdBalance || 0).toFixed(2)}`}
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    onPress={() => {
                      triggerHaptic('selection');
                      setDisplayCurrency('NGN');
                      setDepositAmount('5000');
                    }}
                  >
                    <Text
                      style={[
                        s.dualLineText,
                        {
                          color:
                            displayCurrency === 'NGN'
                              ? colors.primary
                              : colors.textMuted,
                        },
                      ]}
                    >
                      NGN:{' '}
                      {balanceHidden
                        ? '•••'
                        : `₦${Number(ngnBalance || 0).toLocaleString(undefined, {
                            maximumFractionDigits: 1,
                          })}`}
                    </Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>
          </View>

          {/* ── 2. ADD FUNDS / TOP UP (Guarded for Apple App Store Guidelines) ── */}
          {Platform.OS === 'ios' ? (
            <View style={s.sectionBlock}>
              <View
                style={[
                  s.iosNoticeCard,
                  {
                    backgroundColor: colors.surface,
                    borderColor: colors.border,
                  },
                ]}
              >
                <View style={s.iosNoticeHeader}>
                  <View
                    style={[
                      s.iosNoticeIconBox,
                      {
                        backgroundColor: colors.isDark
                          ? 'rgba(59, 130, 246, 0.16)'
                          : '#EFF6FF',
                      },
                    ]}
                  >
                    <ShieldCheck size={22} color="#2563EB" strokeWidth={2.2} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[s.iosNoticeTitle, { color: colors.text }]}>
                      Wallet Top-Up
                    </Text>
                    <Text
                      style={[s.iosNoticeSubtitle, { color: colors.textMuted }]}
                    >
                      Multiplatform account balance
                    </Text>
                  </View>
                </View>

                <Text style={[s.iosNoticeBody, { color: colors.textMuted }]}>
                  To fund your account wallet, please complete your deposit via
                  the GlobeVerify web platform or official Telegram bot. Any
                  balance added reflects on your account on iPhone.
                </Text>

                <View
                  style={[
                    s.iosNoticeFeatures,
                    { borderTopColor: colors.border },
                  ]}
                >
                  <View style={s.iosNoticeFeatureItem}>
                    <Globe size={15} color="#2563EB" />
                    <Text
                      style={[s.iosNoticeFeatureText, { color: colors.text }]}
                    >
                      Web Dashboard
                    </Text>
                  </View>
                  <View
                    style={[
                      s.iosNoticeFeatureDivider,
                      { backgroundColor: colors.border },
                    ]}
                  />
                  <View style={s.iosNoticeFeatureItem}>
                    <Bot size={15} color="#2563EB" />
                    <Text
                      style={[s.iosNoticeFeatureText, { color: colors.text }]}
                    >
                      Telegram Bot
                    </Text>
                  </View>
                </View>
              </View>
            </View>
          ) : (
            <View style={s.sectionBlock}>
              <Text style={[s.sectionTitle, { color: colors.text }]}>
                Add Funds / Top Up
              </Text>
              <Text style={[s.pageSubtitle, { color: colors.textMuted }]}>
                Choose your preferred payment method below to fund your account
              </Text>

              {/* CASE 1: NGN user HAS a dedicated bank account -> Fold Fiat & display account number */}
              {hasDedicatedAccount && virtualAccount ? (
                <View style={{ gap: 10 }}>
                  <View
                    style={[
                      s.vbaCard,
                      {
                        backgroundColor: colors.isDark
                          ? 'rgba(16, 185, 129, 0.09)'
                          : '#ECFDF5',
                        borderColor: colors.isDark
                          ? 'rgba(16, 185, 129, 0.35)'
                          : '#A7F3D0',
                      },
                    ]}
                  >
                    <View style={s.vbaTopRow}>
                      <View style={s.vbaBankLeft}>
                        <View style={s.vbaIconBox}>
                          <Building2 size={16} color="#10B981" strokeWidth={2.2} />
                        </View>
                        <View>
                          <Text style={[s.vbaMiniLabel, { color: colors.textMuted }]}>
                            DEDICATED BANK ACCOUNT
                          </Text>
                          <Text style={[s.vbaBankName, { color: colors.text }]}>
                            {virtualAccount.bankName}
                          </Text>
                        </View>
                      </View>
                      <View
                        style={[
                          s.vbaBadge,
                          {
                            backgroundColor:
                              paymentMethods.fiat?.enabled === false
                                ? 'rgba(245, 158, 11, 0.16)'
                                : 'rgba(16, 185, 129, 0.16)',
                          },
                        ]}
                      >
                        <Text
                          style={[
                            s.vbaBadgeText,
                            {
                              color:
                                paymentMethods.fiat?.enabled === false
                                  ? '#D97706'
                                  : '#059669',
                            },
                          ]}
                        >
                          {paymentMethods.fiat?.enabled === false
                            ? 'Maintenance'
                            : 'Auto-Credit'}
                        </Text>
                      </View>
                    </View>

                    <View
                      style={[
                        s.vbaNumberBox,
                        {
                          backgroundColor: colors.surface,
                          borderColor: colors.border,
                        },
                      ]}
                    >
                      <View style={{ flex: 1 }}>
                        <Text
                          style={[s.vbaAcctNumber, { color: colors.text }]}
                          selectable
                        >
                          {virtualAccount.accountNumber}
                        </Text>
                        <Text
                          style={[s.vbaAcctName, { color: colors.textMuted }]}
                          numberOfLines={1}
                        >
                          {virtualAccount.accountName}
                        </Text>
                      </View>
                      <TouchableOpacity
                        onPress={handleCopyAccountNumber}
                        style={[
                          s.vbaCopyBtn,
                          copiedAcct && { backgroundColor: '#10B981', borderColor: '#10B981' },
                        ]}
                        activeOpacity={0.8}
                      >
                        {copiedAcct ? (
                          <Check size={13} color="#FFFFFF" />
                        ) : (
                          <Copy size={13} color="#10B981" />
                        )}
                        <Text
                          style={[
                            s.vbaCopyText,
                            copiedAcct && { color: '#FFFFFF' },
                          ]}
                        >
                          {copiedAcct ? 'Copied' : 'Copy'}
                        </Text>
                      </TouchableOpacity>
                    </View>

                    <Text style={[s.vbaFootnote, { color: colors.textMuted }]}>
                      {paymentMethods.fiat?.enabled === false
                        ? paymentMethods.fiat?.reason ||
                          'Deposits are under maintenance. Transfers will be reviewed and credited shortly.'
                        : 'Transfer any amount from any Nigerian bank app — your NGN wallet credits automatically.'}
                    </Text>
                  </View>

                  {/* Compact Crypto Toggle (Fiat button hidden / folded) */}
                  {paymentMethods.crypto?.enabled !== false && (
                    <TouchableOpacity
                      onPress={() => {
                        triggerHaptic('selection');
                        setShowCryptoPanel((prev) => !prev);
                      }}
                      style={[
                        s.compactSingleCryptoBtn,
                        {
                          backgroundColor: colors.surface,
                          borderColor: showCryptoPanel ? '#8B5CF6' : colors.border,
                        },
                      ]}
                      activeOpacity={0.82}
                    >
                      <View style={s.compactBtnLeft}>
                        <View
                          style={[
                            s.compactIconBox,
                            {
                              backgroundColor: colors.isDark
                                ? 'rgba(139, 92, 246, 0.16)'
                                : '#F3E8FF',
                            },
                          ]}
                        >
                          <Coins size={15} color="#8B5CF6" strokeWidth={2.2} />
                        </View>
                        <Text style={[s.compactBtnLabel, { color: colors.text }]}>
                          Pay with Crypto
                        </Text>
                      </View>
                      <View style={s.compactBtnLeft}>
                        <Text style={[s.compactTagText, { color: colors.textMuted }]}>
                          USDT · BTC
                        </Text>
                        {showCryptoPanel ? (
                          <ChevronUp size={15} color={colors.textMuted} />
                        ) : (
                          <ChevronDown size={15} color={colors.textMuted} />
                        )}
                      </View>
                    </TouchableOpacity>
                  )}
                </View>
              ) : (
                <View style={{ gap: 10 }}>
                  {/* CASE 2: Compact Equal-Length Side-by-Side Fiat & Crypto Buttons */}
                  <View style={s.compactModeRow}>
                    <TouchableOpacity
                      onPress={() => {
                        triggerHaptic('selection');
                        setPaymentMode('fiat');
                      }}
                      style={[
                        s.compactModeBtn,
                        {
                          backgroundColor:
                            paymentMode === 'fiat'
                              ? colors.isDark
                                ? 'rgba(59, 130, 246, 0.14)'
                                : '#EFF6FF'
                              : colors.surface,
                          borderColor:
                            paymentMode === 'fiat' ? '#3B82F6' : colors.border,
                        },
                      ]}
                      activeOpacity={0.82}
                    >
                      <View style={s.compactBtnLeft}>
                        <View
                          style={[
                            s.compactIconBox,
                            {
                              backgroundColor: colors.isDark
                                ? 'rgba(59, 130, 246, 0.16)'
                                : '#DBEAFE',
                            },
                          ]}
                        >
                          <CreditCard size={14} color="#2563EB" strokeWidth={2.2} />
                        </View>
                        <View style={s.compactTextCol}>
                          <Text
                            style={[s.compactBtnLabel, { color: colors.text }]}
                            numberOfLines={1}
                          >
                            {isUserNgn ? 'Naira (₦)' : 'Card & Bank'}
                          </Text>
                          <Text
                            style={[s.compactBtnSub, { color: colors.textMuted }]}
                            numberOfLines={1}
                          >
                            {isUserNgn
                              ? 'Card, USSD, Bank Transfer'
                              : 'Debit / Credit Card & Bank'}
                          </Text>
                        </View>
                      </View>
                      <View
                        style={[
                          s.compactDot,
                          {
                            backgroundColor:
                              paymentMode === 'fiat' ? '#10B981' : colors.border,
                          },
                        ]}
                      />
                    </TouchableOpacity>

                    <TouchableOpacity
                      onPress={() => {
                        triggerHaptic('selection');
                        setPaymentMode('crypto');
                      }}
                      style={[
                        s.compactModeBtn,
                        {
                          backgroundColor:
                            paymentMode === 'crypto'
                              ? colors.isDark
                                ? 'rgba(139, 92, 246, 0.14)'
                                : '#F5F3FF'
                              : colors.surface,
                          borderColor:
                            paymentMode === 'crypto' ? '#8B5CF6' : colors.border,
                        },
                      ]}
                      activeOpacity={0.82}
                    >
                      <View style={s.compactBtnLeft}>
                        <View
                          style={[
                            s.compactIconBox,
                            {
                              backgroundColor: colors.isDark
                                ? 'rgba(139, 92, 246, 0.16)'
                                : '#EDE9FE',
                            },
                          ]}
                        >
                          <Coins size={14} color="#8B5CF6" strokeWidth={2.2} />
                        </View>
                        <View style={s.compactTextCol}>
                          <Text
                            style={[s.compactBtnLabel, { color: colors.text }]}
                            numberOfLines={1}
                          >
                            Crypto
                          </Text>
                          <Text
                            style={[s.compactBtnSub, { color: colors.textMuted }]}
                            numberOfLines={1}
                          >
                            USDT, BTC, TRX, ETH, SOL
                          </Text>
                        </View>
                      </View>
                      <View
                        style={[
                          s.compactDot,
                          {
                            backgroundColor:
                              paymentMode === 'crypto' ? '#10B981' : colors.border,
                          },
                        ]}
                      />
                    </TouchableOpacity>
                  </View>

                  {/* Compact CTA for NGN users without a dedicated account yet */}
                  {isAccountNgn &&
                    isUserNgn &&
                    !loadingVba &&
                    paymentMethods.fiat?.enabled !== false && (
                      <TouchableOpacity
                        onPress={handleCreateVirtualAccount}
                        disabled={creatingVba}
                        style={[
                          s.vbaCtaStrip,
                          {
                            backgroundColor: colors.isDark
                              ? 'rgba(37, 99, 235, 0.1)'
                              : '#EFF6FF',
                            borderColor: colors.isDark
                              ? 'rgba(59, 130, 246, 0.38)'
                              : '#BFDBFE',
                          },
                        ]}
                        activeOpacity={0.85}
                      >
                        <View style={s.compactBtnLeft}>
                          <Building2 size={15} color="#2563EB" />
                          <Text
                            style={[s.vbaCtaText, { color: colors.text }]}
                            numberOfLines={1}
                          >
                            Get dedicated Naira account number
                          </Text>
                        </View>
                        <View style={s.vbaCtaPill}>
                          {creatingVba ? (
                            <ActivityIndicator size="small" color="#FFFFFF" />
                          ) : (
                            <>
                              <Sparkles size={11} color="#FFFFFF" />
                              <Text style={s.vbaCtaPillText}>Generate</Text>
                            </>
                          )}
                        </View>
                      </TouchableOpacity>
                    )}
                </View>
              )}

              {/* Quick Select Presets & Deposit Form (Folded when NGN user has dedicated account unless Crypto is expanded) */}
              {(!hasDedicatedAccount || showCryptoPanel) && (
                <>
                  <View style={{ gap: 8, marginTop: 4 }}>
                    <Text style={[s.presetsLabel, { color: colors.textMuted }]}>
                      Quick select amount ({displayCurrency}):
                    </Text>
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      contentContainerStyle={{ gap: 8 }}
                    >
                      {quickPresets.map((preset) => {
                        const isSelected = parseFloat(depositAmount) === preset;
                        return (
                          <TouchableOpacity
                            key={preset}
                            onPress={() => {
                              triggerHaptic('selection');
                              setDepositAmount(String(preset));
                            }}
                            style={[
                              s.presetChip,
                              {
                                backgroundColor: isSelected
                                  ? colors.primarySoft
                                  : colors.surface,
                                borderColor: isSelected
                                  ? colors.primary
                                  : colors.border,
                              },
                            ]}
                          >
                            <Text
                              style={[
                                s.presetChipText,
                                {
                                  color: isSelected ? colors.primary : colors.text,
                                },
                              ]}
                            >
                              {userSymbol}
                              {preset.toLocaleString()}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </ScrollView>
                  </View>

              {/* Amount Input & Pay Button */}
              <View style={{ gap: 10 }}>
                <View
                  style={[
                    s.amountInputRow,
                    {
                      backgroundColor: colors.surface,
                      borderColor: colors.border,
                    },
                  ]}
                >
                  <Text style={[s.inputPrefix, { color: colors.textMuted }]}>
                    {userSymbol}
                  </Text>
                  <TextInput
                    style={[s.amountInput, { color: colors.text }]}
                    value={depositAmount}
                    onChangeText={setDepositAmount}
                    keyboardType="numeric"
                    placeholder={`Enter amount in ${displayCurrency}`}
                    placeholderTextColor={colors.textMuted}
                  />
                  <Text style={[s.inputSuffix, { color: colors.textMuted }]}>
                    {displayCurrency}
                  </Text>
                </View>

                <TouchableOpacity
                  style={[
                    s.paySubmitBtn,
                    {
                      backgroundColor:
                        effectivePaymentMode === 'crypto' ? '#7C3AED' : '#2563EB',
                    },
                    (!depositAmount ||
                      parseFloat(depositAmount) <= 0 ||
                      processingDeposit) && { opacity: 0.6 },
                  ]}
                  onPress={handleDeposit}
                  disabled={
                    !depositAmount ||
                    parseFloat(depositAmount) <= 0 ||
                    processingDeposit
                  }
                  activeOpacity={0.85}
                >
                  {processingDeposit ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <>
                      {effectivePaymentMode === 'crypto' ? (
                        <Coins size={16} color="#FFFFFF" />
                      ) : (
                        <Zap size={16} color="#FFFFFF" />
                      )}
                      <Text style={s.paySubmitBtnText}>
                        Pay{' '}
                        {depositAmount && parseFloat(depositAmount) > 0
                          ? `${userSymbol}${parseFloat(depositAmount).toLocaleString()}`
                          : ''}{' '}
                        with{' '}
                        {effectivePaymentMode === 'crypto' ? 'Crypto' : 'Card / Bank'}
                      </Text>
                      <ArrowUpRight size={16} color="#FFFFFF" />
                    </>
                  )}
                </TouchableOpacity>
              </View>
                </>
              )}
            </View>
          )}

          {/* ── 3. TRANSACTION HISTORY (Clean Flat Divided List!) ─────────── */}
          <View style={s.sectionBlock}>
            <View style={s.txHeaderRow}>
              <Text style={[s.sectionTitle, { color: colors.text }]}>
                Transaction History
              </Text>

              <View style={s.txFilterPills}>
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'credit', label: 'In' },
                    { id: 'debit', label: 'Out' },
                  ] as const
                ).map((f) => {
                  const active = txFilter === f.id;
                  return (
                    <TouchableOpacity
                      key={f.id}
                      onPress={() => {
                        triggerHaptic('selection');
                        setTxFilter(f.id);
                      }}
                      style={[
                        s.txFilterPill,
                        active && { backgroundColor: colors.primarySoft },
                      ]}
                    >
                      <Text
                        style={[
                          s.txFilterPillText,
                          { color: active ? colors.primary : colors.textMuted },
                          active && { fontWeight: '700' },
                        ]}
                      >
                        {f.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>

            <View
              style={[
                s.searchRow,
                {
                  backgroundColor: colors.surface,
                  borderColor: colors.border,
                },
              ]}
            >
              <Search size={15} color={colors.textMuted} />
              <TextInput
                style={[s.searchInput, { color: colors.text }]}
                value={searchQuery}
                onChangeText={setSearchQuery}
                placeholder="Search activity..."
                placeholderTextColor={colors.textMuted}
              />
            </View>

            {loading ? (
              <View style={{ gap: 8 }}>
                <SkeletonListItem />
                <SkeletonListItem />
              </View>
            ) : filteredTransactions.length === 0 ? (
              <AnimatedEmptyState
                type="transactions"
                title="No Transactions Yet"
                subtitle={
                  searchQuery.trim()
                    ? 'No wallet transactions matched your search filter.'
                    : "You haven't made any deposits or purchases yet. Fund your wallet above to get started."
                }
              />
            ) : (
              <View
                style={[
                  s.txFlatList,
                  {
                    backgroundColor: colors.surface,
                    borderColor: colors.border,
                  },
                ]}
              >
                {filteredTransactions.map((tx, idx) => {
                  const t = (tx.type || '').toLowerCase();
                  const txStatus = (tx.status || 'completed').toLowerCase();
                  const isFailed = txStatus === 'failed';
                  const isPending = txStatus === 'pending';
                  const isCredit = [
                    'deposit',
                    'refund',
                    'referral_bonus',
                    'admin_credit',
                  ].includes(t);
                  const isRefund = t === 'refund';
                  const txCurr = (
                    tx.currency?.toUpperCase() === 'NGN' ? 'NGN' : displayCurrency
                  ) as 'NGN' | 'USD';

                  return (
                    <View
                      key={tx.id || tx._id || idx}
                      style={[
                        s.txFlatRow,
                        idx > 0 && {
                          borderTopWidth: 1,
                          borderTopColor: colors.border,
                        },
                      ]}
                    >
                      {isFailed ? (
                        <XCircle size={17} color={colors.danger} />
                      ) : isPending ? (
                        <Clock size={17} color={colors.warning} />
                      ) : isRefund ? (
                        <RotateCcw size={17} color={colors.warning} />
                      ) : isCredit ? (
                        <ArrowDownLeft size={17} color={colors.success} />
                      ) : (
                        <ArrowUpRight size={17} color={colors.textMuted} />
                      )}

                      <View style={s.txMidCol}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <Text
                            style={[
                              s.txTitle,
                              { color: isFailed ? colors.textMuted : colors.text },
                            ]}
                            numberOfLines={1}
                          >
                            {tx.description || tx.type.replace(/_/g, ' ')}
                          </Text>
                          {isPending && (
                            <View style={[s.microStatusPill, { backgroundColor: 'rgba(245, 158, 11, 0.14)' }]}>
                              <Text style={[s.microStatusPillText, { color: '#F59E0B' }]}>PENDING</Text>
                            </View>
                          )}
                          {isFailed && (
                            <View style={[s.microStatusPill, { backgroundColor: 'rgba(239, 68, 68, 0.14)' }]}>
                              <Text style={[s.microStatusPillText, { color: '#EF4444' }]}>FAILED</Text>
                            </View>
                          )}
                        </View>
                        <Text style={[s.txSub, { color: colors.textMuted }]}>
                          {formatDateShort(tx.createdAt)}
                        </Text>
                      </View>

                      <View style={{ alignItems: 'flex-end', gap: 4 }}>
                        <Text
                          style={[
                            s.txAmount,
                            {
                              color: isFailed
                                ? colors.textMuted
                                : isPending
                                ? colors.warning
                                : isCredit
                                ? colors.success
                                : colors.text,
                              textDecorationLine: isFailed ? 'line-through' : 'none',
                            },
                          ]}
                        >
                          {balanceHidden
                            ? '••••'
                            : `${isFailed ? '' : isCredit ? '+' : '-'}${formatCurrency(
                                tx.amount,
                                txCurr
                              )}`}
                        </Text>
                        {isPending && t === 'deposit' && (
                          <TouchableOpacity
                            onPress={() => handleCancelDeposit(tx)}
                            style={s.cancelPendingBtn}
                            activeOpacity={0.7}
                          >
                            <Text style={s.cancelPendingBtnText}>Cancel</Text>
                          </TouchableOpacity>
                        )}
                      </View>
                    </View>
                  );
                })}
              </View>
            )}
          </View>
        </View>

        <View style={{ height: 100 }} />
      </ScrollView>

      <ModernBottomNav activeTab="wallet" onSelectTab={handleSelectNavTab} />
    </SafeAreaView>
  );
};

const s = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: PAD,
    paddingTop: 8,
  },
  sectionBlock: {
    gap: 10,
  },
  pageTitle: {
    fontSize: 23,
    fontWeight: '800',
    letterSpacing: -0.5,
  },
  sectionTitle: {
    fontSize: 19,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  pageSubtitle: {
    fontSize: 13.5,
    lineHeight: 19,
    marginTop: -4,
    marginBottom: 4,
  },

  // 1. Balance Stat Box (Matches Screenshot 2)
  balanceStatBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 16,
    borderWidth: 1,
    paddingVertical: 16,
    paddingHorizontal: 16,
    gap: 12,
  },
  balanceIconSquare: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  balanceCenterCol: {
    flex: 1,
    gap: 2,
  },
  availLabel: {
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  balanceValRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  balanceValText: {
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: -0.5,
  },
  currBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 5,
  },
  currBadgeText: {
    color: '#2563EB',
    fontSize: 10.5,
    fontWeight: '800',
  },
  dualRightCol: {
    borderLeftWidth: 1,
    paddingLeft: 12,
    gap: 4,
  },
  dualLineText: {
    fontSize: 11,
    fontWeight: '600',
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },

  // 2. Gateway Cards (Matches Screenshot 2)
  gatewayCard: {
    borderRadius: 18,
    padding: 18,
    gap: 6,
  },
  gatewayTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  gatewayIconBox: {
    width: 40,
    height: 40,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  activeGreenPill: {
    backgroundColor: '#10B981',
    paddingHorizontal: 11,
    paddingVertical: 4,
    borderRadius: 999,
  },
  activeGreenPillText: {
    color: '#FFFFFF',
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  selectLabelText: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.6,
  },
  gatewayTitle: {
    fontSize: 16,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  gatewayDesc: {
    fontSize: 13,
    lineHeight: 19,
    marginBottom: 10,
  },
  gatewayFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 12,
    borderTopWidth: 1,
  },
  gatewayFooterLeft: {
    fontSize: 12,
    fontWeight: '700',
  },
  instantCheckoutText: {
    color: '#10B981',
    fontSize: 12,
    fontWeight: '700',
  },

  // Presets & Input
  presetsLabel: {
    fontSize: 12.5,
    fontWeight: '600',
  },
  presetChip: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 11,
    borderWidth: 1,
  },
  presetChipText: {
    fontSize: 13,
    fontWeight: '700',
  },
  amountInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 15,
    height: 50,
  },
  inputPrefix: {
    fontSize: 16,
    fontWeight: '700',
    marginRight: 6,
  },
  amountInput: {
    flex: 1,
    fontSize: 16,
    fontWeight: '700',
  },
  inputSuffix: {
    fontSize: 12,
    fontWeight: '700',
    marginLeft: 6,
  },
  paySubmitBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    height: 50,
    borderRadius: 14,
  },
  paySubmitBtnText: {
    color: '#FFFFFF',
    fontSize: 14.5,
    fontWeight: '800',
  },

  // iOS Apple Review Compliant Top-Up Card
  iosNoticeCard: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 18,
    gap: 14,
  },
  iosNoticeHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  iosNoticeIconBox: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iosNoticeTitle: {
    fontSize: 16,
    fontWeight: '700',
    letterSpacing: -0.2,
  },
  iosNoticeSubtitle: {
    fontSize: 12.5,
    marginTop: 2,
  },
  iosNoticeBody: {
    fontSize: 13.5,
    lineHeight: 20,
  },
  iosNoticeFeatures: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 14,
  },
  iosNoticeFeatureItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  iosNoticeFeatureDivider: {
    width: 1,
    height: 14,
  },
  iosNoticeFeatureText: {
    fontSize: 12,
    fontWeight: '600',
  },

  // 3. Transaction History (Flat Divided List)
  txHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  txFilterPills: {
    flexDirection: 'row',
    gap: 4,
  },
  txFilterPill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
  },
  txFilterPillText: {
    fontSize: 12,
    fontWeight: '600',
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 13,
    borderWidth: 1,
    paddingHorizontal: 13,
    height: 44,
    gap: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 13.5,
  },
  emptyBox: {
    borderRadius: 16,
    borderWidth: 1,
    paddingVertical: 32,
    alignItems: 'center',
    gap: 8,
  },
  emptyText: {
    fontSize: 13.5,
  },
  txFlatList: {
    borderRadius: 16,
    borderWidth: 1,
    overflow: 'hidden',
  },
  txFlatRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    paddingHorizontal: 16,
    gap: 12,
  },
  txMidCol: {
    flex: 1,
    gap: 2,
  },
  txTitle: {
    fontSize: 14,
    fontWeight: '600',
    textTransform: 'capitalize',
  },
  txSub: {
    fontSize: 12,
  },
  txAmount: {
    fontSize: 14,
    fontWeight: '700',
  },
  microStatusPill: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  microStatusPillText: {
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  cancelPendingBtn: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 5,
    backgroundColor: 'rgba(239, 68, 68, 0.12)',
  },
  cancelPendingBtnText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#EF4444',
  },
  compactModeRow: {
    flexDirection: 'column',
    gap: 10,
  },
  compactModeBtn: {
    width: '100%',
    minHeight: 54,
    borderRadius: 12,
    borderWidth: 1.5,
    paddingHorizontal: 13,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  compactTextCol: {
    flexDirection: 'column',
    flexShrink: 1,
    gap: 1,
  },
  compactBtnSub: {
    fontSize: 11,
    fontWeight: '500',
  },
  compactSingleCryptoBtn: {
    height: 46,
    borderRadius: 12,
    borderWidth: 1.5,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  compactBtnLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 1,
  },
  compactIconBox: {
    width: 26,
    height: 26,
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
  },
  compactBtnLabel: {
    fontSize: 13.5,
    fontWeight: '700',
  },
  compactTagText: {
    fontSize: 11,
    fontWeight: '600',
  },
  compactDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  vbaCard: {
    borderRadius: 16,
    borderWidth: 1.5,
    padding: 14,
    gap: 12,
  },
  vbaTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  vbaBankLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  vbaIconBox: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: 'rgba(16, 185, 129, 0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  vbaMiniLabel: {
    fontSize: 9.5,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  vbaBankName: {
    fontSize: 14.5,
    fontWeight: '700',
  },
  vbaBadge: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
  },
  vbaBadgeText: {
    fontSize: 10.5,
    fontWeight: '700',
  },
  vbaNumberBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  vbaAcctNumber: {
    fontSize: 19,
    fontWeight: '800',
    letterSpacing: 1.2,
    fontVariant: ['tabular-nums'],
  },
  vbaAcctName: {
    fontSize: 12,
    fontWeight: '500',
    marginTop: 2,
  },
  vbaCopyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: 'rgba(16, 185, 129, 0.38)',
    backgroundColor: 'rgba(16, 185, 129, 0.12)',
  },
  vbaCopyText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#10B981',
  },
  vbaFootnote: {
    fontSize: 11.5,
    lineHeight: 16,
  },
  vbaCtaStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderStyle: 'dashed',
  },
  vbaCtaText: {
    fontSize: 12.5,
    fontWeight: '600',
    flexShrink: 1,
  },
  vbaCtaPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#2563EB',
  },
  vbaCtaPillText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#FFFFFF',
  },
});
