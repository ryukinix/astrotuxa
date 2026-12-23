import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';
import { Share } from '@capacitor/share';

export type HapticKind = 'tap' | 'merge' | 'constellation' | 'supernova' | 'blackhole' | 'danger';

/**
 * Trigger native Android haptic feedback when running inside Capacitor.
 * Safely no-ops on desktop/mobile web browsers.
 */
export function triggerHaptic(kind: HapticKind): void {
  if (!Capacitor.isNativePlatform()) return;
  try {
    switch (kind) {
      case 'tap':
        void Haptics.impact({ style: ImpactStyle.Light });
        break;
      case 'merge':
        void Haptics.impact({ style: ImpactStyle.Medium });
        break;
      case 'constellation':
        void Haptics.notification({ type: NotificationType.Success });
        break;
      case 'supernova':
        void Haptics.impact({ style: ImpactStyle.Heavy });
        window.setTimeout(() => {
          void Haptics.notification({ type: NotificationType.Success });
        }, 90);
        break;
      case 'blackhole':
        void Haptics.impact({ style: ImpactStyle.Heavy });
        break;
      case 'danger':
        void Haptics.notification({ type: NotificationType.Warning });
        break;
    }
  } catch {
    // Ignore haptic plugin failures on unsupported devices
  }
}

/**
 * Share text/URL using the native Android Share sheet when inside Capacitor,
 * falling back to clipboard copy on web browsers.
 * Returns `'shared'`, `'copied'`, or `'failed'`.
 */
export async function shareOrCopy(params: {
  title: string;
  text: string;
  url?: string;
}): Promise<'shared' | 'copied' | 'failed'> {
  if (Capacitor.isNativePlatform()) {
    try {
      await Share.share({
        title: params.title,
        text: params.text,
        url: params.url,
        dialogTitle: params.title,
      });
      return 'shared';
    } catch {
      // User dismissed or share unavailable; fall through to clipboard
    }
  }

  const fallbackText =
    params.url && !params.text.includes(params.url)
      ? `${params.text}\n${params.url}`
      : params.text;

  try {
    await navigator.clipboard.writeText(fallbackText);
    return 'copied';
  } catch {
    return 'failed';
  }
}

/**
 * Register a handler for the Android hardware/gesture Back button.
 * If `onBack()` returns true, the back press was consumed (e.g. closed a modal);
 * otherwise Capacitor minimizes the app cleanly.
 */
export function registerAndroidBackHandler(onBack: () => boolean): () => void {
  if (!Capacitor.isNativePlatform()) return () => {};
  let removed = false;
  let handle: { remove: () => Promise<void> } | null = null;

  void CapApp.addListener('backButton', () => {
    const consumed = onBack();
    if (!consumed) {
      void CapApp.minimizeApp();
    }
  }).then((listener) => {
    if (removed) {
      void listener.remove();
    } else {
      handle = listener;
    }
  });

  return () => {
    removed = true;
    if (handle) {
      void handle.remove();
      handle = null;
    }
  };
}

export interface ParsedInviteLink {
  room: string;
  mode: 'coop' | 'comp' | null;
}

/**
 * Extract room code and optional mode from web invite URLs
 * (`https://astrotuxa.manoel.dev/?room=XXXX&mode=comp`) or custom deep links
 * (`astrotuxa://join?room=XXXX&mode=coop`, `astrotuxa://room/XXXX`).
 */
export function parseInviteUrl(rawUrl: string): ParsedInviteLink | null {
  try {
    const parsed = new URL(rawUrl);
    let room = parsed.searchParams.get('room')?.trim().toUpperCase() || '';
    if (!room) {
      const pathMatch = parsed.pathname.match(/\/room\/([A-Za-z0-9]{4,8})/i);
      if (pathMatch) room = pathMatch[1].toUpperCase();
    }
    if (!room) return null;
    const rawMode = parsed.searchParams.get('mode')?.trim().toLowerCase();
    const mode = rawMode === 'comp' ? 'comp' : rawMode === 'coop' ? 'coop' : null;
    return { room, mode };
  } catch {
    return null;
  }
}

/**
 * Listen for incoming Android App Links / custom URI deep links via Capacitor App plugin.
 * Checks cold-start `getLaunchUrl()` and subscribes to warm `appUrlOpen` events.
 */
export function registerDeepLinkHandler(onUrl: (url: string) => void): () => void {
  if (!Capacitor.isNativePlatform()) return () => {};
  let removed = false;
  let handle: { remove: () => Promise<void> } | null = null;

  void CapApp.getLaunchUrl()
    .then((launch) => {
      if (!removed && launch?.url) {
        onUrl(launch.url);
      }
    })
    .catch(() => {
      // Ignore launch URL errors on unsupported platforms
    });

  void CapApp.addListener('appUrlOpen', ({ url }) => {
    if (!removed && url) {
      onUrl(url);
    }
  }).then((listener) => {
    if (removed) {
      void listener.remove();
    } else {
      handle = listener;
    }
  });

  return () => {
    removed = true;
    if (handle) {
      void handle.remove();
      handle = null;
    }
  };
}

/**
 * Listen for Android app returning to foreground via Capacitor App plugin.
 * Safely no-ops on web browsers (which use `visibilitychange` / `pageshow`).
 */
export function registerAppResumeHandler(onResume: () => void): () => void {
  if (!Capacitor.isNativePlatform()) return () => {};
  let removed = false;
  let handle: { remove: () => Promise<void> } | null = null;

  void CapApp.addListener('appStateChange', ({ isActive }) => {
    if (!removed && isActive) {
      onResume();
    }
  }).then((listener) => {
    if (removed) {
      void listener.remove();
    } else {
      handle = listener;
    }
  });

  return () => {
    removed = true;
    if (handle) {
      void handle.remove();
      handle = null;
    }
  };
}

/**
 * Listen for Android app moving to background / pausing via Capacitor App plugin.
 * Fires on both `pause` (Activity.onPause) and `appStateChange({ isActive: false })`
 * so active game sessions are flushed before Android's LMK can reclaim the WebView.
 */
export function registerAppPauseHandler(onPause: () => void): () => void {
  if (!Capacitor.isNativePlatform()) return () => {};
  let removed = false;
  let stateHandle: { remove: () => Promise<void> } | null = null;
  let pauseHandle: { remove: () => Promise<void> } | null = null;

  void CapApp.addListener('appStateChange', ({ isActive }) => {
    if (!removed && !isActive) {
      onPause();
    }
  }).then((listener) => {
    if (removed) {
      void listener.remove();
    } else {
      stateHandle = listener;
    }
  });

  void CapApp.addListener('pause', () => {
    if (!removed) {
      onPause();
    }
  }).then((listener) => {
    if (removed) {
      void listener.remove();
    } else {
      pauseHandle = listener;
    }
  });

  return () => {
    removed = true;
    if (stateHandle) {
      void stateHandle.remove();
      stateHandle = null;
    }
    if (pauseHandle) {
      void pauseHandle.remove();
      pauseHandle = null;
    }
  };
}
