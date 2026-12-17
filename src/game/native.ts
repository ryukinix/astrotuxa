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
