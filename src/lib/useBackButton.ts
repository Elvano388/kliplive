import { useEffect, useRef } from 'react';

interface BackLayerEntry {
  id: string;
  key: string;
  url?: string;
  onBack: () => void;
  poppedByBrowser: boolean;
}

const layerStack: BackLayerEntry[] = [];
let layerSeq = 0;
let listenerAttached = false;
let pendingPopCount = 0;
let flushScheduled = false;
let suppressNextPop = false;
let pendingReplacement: BackLayerEntry | null = null;

function buildLayerState(id: string): Record<string, unknown> {
  const prev =
    window.history.state && typeof window.history.state === 'object'
      ? (window.history.state as Record<string, unknown>)
      : {};
  return { ...prev, __klLayerId: id };
}

function handleGlobalPopState(): void {
  if (suppressNextPop) {
    suppressNextPop = false;
    if (pendingReplacement) {
      const replacement = pendingReplacement;
      pendingReplacement = null;
      try {
        window.history.replaceState(
          buildLayerState(replacement.id),
          '',
          replacement.url ?? window.location.href
        );
      } catch {
        // Ignore history errors in restricted environments
      }
    }
    return;
  }

  const top = layerStack[layerStack.length - 1];
  if (!top) return;

  const currentId =
    window.history.state && typeof window.history.state === 'object'
      ? (window.history.state as { __klLayerId?: string }).__klLayerId
      : undefined;

  if (currentId === top.id) return;

  // Pop any top layers whose ID no longer matches history.state (handles single & multi-step back)
  const targetIdx = currentId
    ? layerStack.findIndex((entry) => entry.id === currentId)
    : -1;
  const popCount =
    targetIdx >= 0 ? layerStack.length - 1 - targetIdx : 1;

  const popped: BackLayerEntry[] = [];
  for (let i = 0; i < popCount && layerStack.length > 0; i += 1) {
    const entry = layerStack.pop()!;
    entry.poppedByBrowser = true;
    popped.push(entry);
  }

  // Trigger only the topmost callback (parent stays open unless user presses back again)
  const first = popped[0];
  if (first) {
    first.onBack();
  }
}

function ensurePopListener(): void {
  if (listenerAttached || typeof window === 'undefined') return;
  window.addEventListener('popstate', handleGlobalPopState);
  listenerAttached = true;
}

function scheduleFlush(): void {
  if (flushScheduled) return;
  flushScheduled = true;
  queueMicrotask(() => {
    flushScheduled = false;
    if (pendingPopCount <= 0) {
      pendingPopCount = 0;
      return;
    }

    if (pendingReplacement) {
      const replacement = pendingReplacement;
      const stepsBack = pendingPopCount - 1;
      pendingPopCount = 0;
      if (stepsBack <= 0) {
        pendingReplacement = null;
        try {
          window.history.replaceState(
            buildLayerState(replacement.id),
            '',
            replacement.url ?? window.location.href
          );
        } catch {
          // Ignore history errors
        }
        return;
      }
      suppressNextPop = true;
      window.history.go(-stepsBack);
      return;
    }

    const n = pendingPopCount;
    pendingPopCount = 0;
    suppressNextPop = true;
    window.history.go(-n);
  });
}

function pushLayer(entry: BackLayerEntry): void {
  ensurePopListener();
  layerStack.push(entry);
  if (pendingPopCount > 0) {
    pendingReplacement = entry;
    scheduleFlush();
    return;
  }
  try {
    window.history.pushState(
      buildLayerState(entry.id),
      '',
      entry.url ?? window.location.href
    );
  } catch {
    // Ignore history errors
  }
}

function removeLayer(entry: BackLayerEntry): void {
  const idx = layerStack.findIndex((item) => item.id === entry.id);
  if (idx !== -1) {
    layerStack.splice(idx, 1);
  }
  if (pendingReplacement?.id === entry.id) {
    pendingReplacement = null;
  }
  if (entry.poppedByBrowser) return;
  pendingPopCount += 1;
  scheduleFlush();
}

/**
 * Registers a back-button history layer while `active` is true.
 * Pressing the device/browser back button (`<`) invokes `onBack` in LIFO order
 * instead of exiting the app or leaving ghost history entries.
 */
export function useBackButton(
  active: boolean,
  onBack: () => void,
  key: string,
  url?: string
): void {
  const onBackRef = useRef(onBack);
  onBackRef.current = onBack;

  const urlRef = useRef(url);
  urlRef.current = url;

  useEffect(() => {
    if (!active || typeof window === 'undefined') return;
    const entry: BackLayerEntry = {
      id: `kl_${++layerSeq}_${key}`,
      key,
      url: urlRef.current,
      onBack: () => onBackRef.current(),
      poppedByBrowser: false,
    };
    pushLayer(entry);
    return () => {
      removeLayer(entry);
    };
  }, [active, key]);
}

export function BackButtonLayer({
  onBack,
  layerKey,
  url,
}: {
  onBack: () => void;
  layerKey: string;
  url?: string;
}): null {
  useBackButton(true, onBack, layerKey, url);
  return null;
}
