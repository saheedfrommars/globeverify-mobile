import React, { useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  ScrollView,
  Platform,
  BackHandler,
  ActivityIndicator,
} from 'react-native';
import {
  DownloadCloud,
  Sparkles,
  ArrowRight,
  CheckCircle2,
  AlertTriangle,
  X,
  ExternalLink,
} from 'lucide-react-native';
import { AppUpdateInfo, openStoreUpdate } from '../../services/appUpdateService';
import { useTheme } from '../../theme';

interface AppUpdateModalProps {
  visible: boolean;
  updateInfo: AppUpdateInfo | null;
  onDismiss?: () => void;
}

export const AppUpdateModal: React.FC<AppUpdateModalProps> = ({
  visible,
  updateInfo,
  onDismiss,
}) => {
  const { colors, isDark } = useTheme();

  // If force update is true, prevent hardware back button on Android
  useEffect(() => {
    if (!visible || !updateInfo?.forceUpdate) return;

    const backHandler = BackHandler.addEventListener('hardwareBackPress', () => {
      // Returning true prevents default back button behavior
      return true;
    });

    return () => backHandler.remove();
  }, [visible, updateInfo?.forceUpdate]);

  if (!visible || !updateInfo) return null;

  const isForce = updateInfo.forceUpdate;
  const storeName = Platform.OS === 'ios' ? 'Apple App Store' : 'Google Play Store';

  const handleUpdatePress = async () => {
    await openStoreUpdate(updateInfo.storeUrl);
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={() => {
        if (!isForce && onDismiss) {
          onDismiss();
        }
      }}
    >
      <View style={styles.backdrop}>
        <View
          style={[
            styles.card,
            {
              backgroundColor: isDark ? '#0D1424' : '#FFFFFF',
              borderColor: isForce ? 'rgba(239, 68, 68, 0.4)' : 'rgba(56, 189, 248, 0.35)',
            },
          ]}
        >
          {/* Close button only if NOT force update */}
          {!isForce && onDismiss && (
            <TouchableOpacity
              style={[styles.closeBtn, { backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : '#F1F5F9' }]}
              onPress={onDismiss}
              hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
            >
              <X size={18} color={isDark ? '#94A3B8' : '#64748B'} />
            </TouchableOpacity>
          )}

          {/* Header Icon & Category Badge */}
          <View style={styles.iconContainer}>
            <View
              style={[
                styles.iconGlow,
                {
                  backgroundColor: isForce ? 'rgba(239, 68, 68, 0.16)' : 'rgba(56, 189, 248, 0.16)',
                },
              ]}
            >
              {isForce ? (
                <AlertTriangle size={32} color="#EF4444" />
              ) : (
                <DownloadCloud size={32} color="#38BDF8" />
              )}
            </View>

            {/* Pill Badge */}
            <View
              style={[
                styles.pillBadge,
                {
                  backgroundColor: isForce ? 'rgba(239, 68, 68, 0.15)' : 'rgba(56, 189, 248, 0.12)',
                  borderColor: isForce ? 'rgba(239, 68, 68, 0.35)' : 'rgba(56, 189, 248, 0.3)',
                },
              ]}
            >
              <View
                style={[
                  styles.pillDot,
                  { backgroundColor: isForce ? '#EF4444' : '#38BDF8' },
                ]}
              />
              <Text
                style={[
                  styles.pillText,
                  { color: isForce ? '#FCA5A5' : '#7DD3FC' },
                ]}
              >
                {isForce ? 'CRITICAL UPDATE REQUIRED' : 'NEW VERSION AVAILABLE'}
              </Text>
            </View>
          </View>

          {/* Title & Message */}
          <Text
            style={[
              styles.title,
              { color: isDark ? '#FFFFFF' : '#0F172A' },
            ]}
          >
            {updateInfo.title}
          </Text>

          <Text
            style={[
              styles.message,
              { color: isDark ? '#94A3B8' : '#64748B' },
            ]}
          >
            {updateInfo.message}
          </Text>

          {/* Version Step Indicator */}
          <View
            style={[
              styles.versionRow,
              {
                backgroundColor: isDark ? '#141D30' : '#F8FAFC',
                borderColor: isDark ? 'rgba(255,255,255,0.06)' : '#E2E8F0',
              },
            ]}
          >
            <View style={styles.versionCol}>
              <Text style={styles.versionLabel}>INSTALLED</Text>
              <Text style={[styles.versionVal, { color: isDark ? '#E2E8F0' : '#334155' }]}>
                v{updateInfo.currentVersion}
              </Text>
            </View>

            <ArrowRight size={18} color="#38BDF8" style={{ marginHorizontal: 8 }} />

            <View style={styles.versionCol}>
              <Text style={[styles.versionLabel, { color: '#38BDF8' }]}>LATEST</Text>
              <Text style={[styles.versionVal, { color: '#38BDF8', fontWeight: '800' }]}>
                v{updateInfo.latestVersion}
              </Text>
            </View>
          </View>

          {/* What's New / Release Notes */}
          {updateInfo.releaseNotes && updateInfo.releaseNotes.length > 0 && (
            <View style={styles.notesContainer}>
              <View style={styles.notesHeader}>
                <Sparkles size={14} color="#38BDF8" />
                <Text style={[styles.notesTitle, { color: isDark ? '#CBD5E1' : '#475569' }]}>
                  What's New in this Release:
                </Text>
              </View>

              <ScrollView
                style={styles.notesScroll}
                contentContainerStyle={{ gap: 8, paddingBottom: 4 }}
                showsVerticalScrollIndicator={false}
              >
                {updateInfo.releaseNotes.map((note, idx) => (
                  <View key={idx} style={styles.noteItem}>
                    <CheckCircle2 size={15} color="#10B981" style={{ marginTop: 2 }} />
                    <Text
                      style={[
                        styles.noteText,
                        { color: isDark ? '#94A3B8' : '#64748B' },
                      ]}
                    >
                      {note}
                    </Text>
                  </View>
                ))}
              </ScrollView>
            </View>
          )}

          {/* Primary Action Button */}
          <TouchableOpacity
            style={[
              styles.primaryBtn,
              {
                backgroundColor: isForce ? '#EF4444' : '#2563EB',
                shadowColor: isForce ? '#EF4444' : '#2563EB',
              },
            ]}
            onPress={handleUpdatePress}
            activeOpacity={0.88}
          >
            <ExternalLink size={18} color="#FFFFFF" />
            <Text style={styles.primaryBtnText}>
              Update on {storeName}
            </Text>
          </TouchableOpacity>

          {/* Optional Later Button (Dismissable) */}
          {!isForce && onDismiss && (
            <TouchableOpacity
              style={styles.laterBtn}
              onPress={onDismiss}
              activeOpacity={0.7}
            >
              <Text style={[styles.laterBtnText, { color: isDark ? '#94A3B8' : '#64748B' }]}>
                Maybe Later
              </Text>
            </TouchableOpacity>
          )}
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(3, 7, 18, 0.82)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  card: {
    width: '100%',
    maxWidth: 380,
    borderRadius: 24,
    borderWidth: 1.5,
    padding: 24,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 16 },
    shadowOpacity: 0.45,
    shadowRadius: 32,
    elevation: 20,
  },
  closeBtn: {
    position: 'absolute',
    top: 16,
    right: 16,
    width: 32,
    height: 32,
    borderRadius: 16,
    justifyContent: 'center',
    alignItems: 'center',
  },
  iconContainer: {
    alignItems: 'center',
    gap: 12,
    marginBottom: 14,
  },
  iconGlow: {
    width: 68,
    height: 68,
    borderRadius: 34,
    justifyContent: 'center',
    alignItems: 'center',
  },
  pillBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  pillDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  pillText: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  title: {
    fontSize: 20,
    fontWeight: '800',
    textAlign: 'center',
    marginBottom: 6,
  },
  message: {
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
    marginBottom: 18,
    paddingHorizontal: 6,
  },
  versionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 14,
    borderWidth: 1,
    marginBottom: 16,
  },
  versionCol: {
    alignItems: 'center',
  },
  versionLabel: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.5,
    color: '#94A3B8',
    marginBottom: 2,
  },
  versionVal: {
    fontSize: 14,
    fontWeight: '700',
  },
  notesContainer: {
    width: '100%',
    marginBottom: 20,
    maxHeight: 140,
  },
  notesHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 8,
  },
  notesTitle: {
    fontSize: 12,
    fontWeight: '700',
  },
  notesScroll: {
    width: '100%',
  },
  noteItem: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  noteText: {
    fontSize: 12.5,
    lineHeight: 18,
    flex: 1,
  },
  primaryBtn: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 14,
    borderRadius: 14,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 10,
    elevation: 4,
  },
  primaryBtnText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '800',
  },
  laterBtn: {
    marginTop: 12,
    paddingVertical: 6,
  },
  laterBtnText: {
    fontSize: 13,
    fontWeight: '600',
  },
});
