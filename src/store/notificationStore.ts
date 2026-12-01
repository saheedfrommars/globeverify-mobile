import { useSyncExternalStore } from 'react';
import apiClient, { getCachedData, setCachedData } from '../api/client';
import { socketService } from '../services/socketService';

export interface NotificationItem {
  _id?: string;
  id?: string;
  title: string;
  message: string;
  type: string;
  read: boolean;
  createdAt: string;
}

interface NotificationState {
  notifications: NotificationItem[];
  unreadCount: number;
  loading: boolean;
  markingAll: boolean;
}

let state: NotificationState = {
  notifications: [],
  unreadCount: 0,
  loading: false,
  markingAll: false,
};

const listeners = new Set<() => void>();
let lastFetchTs = 0;
let activeUserId: string | null = null;
let pollTimer: ReturnType<typeof setInterval> | null = null;
let unsubSocket: (() => void) | null = null;
let onToastCallback: ((msg: string, type: 'info' | 'success' | 'error') => void) | null = null;
let isSoundMutedFn: (() => boolean) | null = null;

function emit() {
  listeners.forEach((l) => l());
}

function setState(partial: Partial<NotificationState>) {
  state = { ...state, ...partial };
  emit();
}

export const notificationStore = {
  getSnapshot(): NotificationState {
    return state;
  },

  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },

  configureCallbacks(
    showToast: (msg: string, type: 'info' | 'success' | 'error') => void,
    getSoundMuted: () => boolean
  ) {
    onToastCallback = showToast;
    isSoundMutedFn = getSoundMuted;
  },

  start(userId: string | null) {
    if (!userId) {
      this.stop();
      return;
    }
    if (activeUserId === userId && unsubSocket) {
      return;
    }
    this.stop();
    activeUserId = userId;

    // Load offline cache immediately if memory is empty
    if (state.notifications.length === 0) {
      getCachedData<{ list: NotificationItem[]; count: number }>('header_notifs')
        .then((stored) => {
          if (stored && state.notifications.length === 0) {
            setState({
              notifications: stored.list || [],
              unreadCount: stored.count || 0,
            });
          }
        })
        .catch(() => {});
    }

    this.fetch(false);

    pollTimer = setInterval(() => {
      this.fetch(true);
    }, 60000);

    unsubSocket = socketService.subscribe('new_notification', (data: any) => {
      this.fetch(true);
      if (data?.title && !(isSoundMutedFn && isSoundMutedFn())) {
        onToastCallback?.(
          `${data.title}${data.message ? ': ' + data.message : ''}`,
          'info'
        );
      }
    });
  },

  stop() {
    activeUserId = null;
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
    if (unsubSocket) {
      unsubSocket();
      unsubSocket = null;
    }
  },

  async fetch(force = false) {
    if (!activeUserId) return;
    const now = Date.now();
    if (!force && lastFetchTs > 0 && now - lastFetchTs < 25000) {
      return;
    }

    if (force && state.notifications.length === 0) {
      setState({ loading: true });
    }

    try {
      const res = await apiClient.get('/notifications?limit=20', { timeout: 6000 });
      if (res.data?.success) {
        const list = Array.isArray(res.data.data) ? res.data.data : [];
        const count = typeof res.data.unreadCount === 'number' ? res.data.unreadCount : 0;
        lastFetchTs = Date.now();
        setState({ notifications: list, unreadCount: count, loading: false });
        setCachedData('header_notifs', { list, count }).catch(() => {});
      } else {
        setState({ loading: false });
      }
    } catch {
      setState({ loading: false });
    }
  },

  async markAsRead(id: string) {
    const nextList = state.notifications.map((n) =>
      (n._id || n.id) === id ? { ...n, read: true } : n
    );
    const nextCount = Math.max(0, state.unreadCount - 1);
    setState({ notifications: nextList, unreadCount: nextCount });
    setCachedData('header_notifs', { list: nextList, count: nextCount }).catch(() => {});
    try {
      await apiClient.patch(`/notifications/${id}/read`);
    } catch {}
  },

  async markAllRead() {
    setState({ markingAll: true });
    try {
      await apiClient.patch('/notifications/read-all');
      const nextList = state.notifications.map((n) => ({ ...n, read: true }));
      setState({ notifications: nextList, unreadCount: 0, markingAll: false });
      setCachedData('header_notifs', { list: nextList, count: 0 }).catch(() => {});
      onToastCallback?.('All notifications marked as read', 'success');
    } catch {
      setState({ markingAll: false });
    }
  },
};

export function useNotifications(): NotificationState {
  return useSyncExternalStore(
    notificationStore.subscribe,
    notificationStore.getSnapshot,
    notificationStore.getSnapshot
  );
}
