import { useEffect, useRef, useState } from 'react';
import { APP_CONFIG } from '../config/appConfig';
import { useClipLab } from '../context/ClipLabContext';
import {
  type AdPlacement,
  canLoadAds,
  injectAdsterraBannerOnce,
  scheduleAfterLoadAndIdle,
} from '../utils/adLoader';

export type { AdPlacement };

interface AdSlotProps {
  placement: AdPlacement;
  className?: string;
}

const PLACEMENT_STYLES: Record<
  AdPlacement,
  { minHeight: string; label: string; slotKey: keyof typeof APP_CONFIG.adConfig.slots }
> = {
  sidebar: {
    minHeight: 'min-h-[250px]',
    label: 'Sidebar Advertisement (300×250)',
    slotKey: 'sidebar',
  },
  'below-editor': {
    minHeight: 'min-h-[90px]',
    label: 'Banner Advertisement',
    slotKey: 'belowEditor',
  },
  footer: {
    minHeight: 'min-h-[90px]',
    label: 'Banner Advertisement',
    slotKey: 'footer',
  },
};

/**
 * Single Adsterra banner/native ad container with reserved dimensions to prevent layout shift (CLS).
 * Loads only when VITE_ADS_ENABLED="true", network is "adsterra", required VITE_AD_* values exist,
 * the user clicked "Accept" in the consent banner, the page finished loading and reached idle,
 * and no video processing (export/analysis/captioning) is running.
 */
export function AdSlot({ placement, className = '' }: AdSlotProps) {
  const meta = PLACEMENT_STYLES[placement];
  const { cookieConsent, isProcessing } = useClipLab();
  const containerRef = useRef<HTMLDivElement>(null);
  const [loadFailed, setLoadFailed] = useState(false);

  const unitId = APP_CONFIG.adConfig.slots[meta.slotKey];
  const allowedToLoad = canLoadAds({
    adsEnabled: APP_CONFIG.adsEnabled,
    network: APP_CONFIG.adConfig.network,
    publisherId: APP_CONFIG.adConfig.publisherId,
    scriptHost: APP_CONFIG.adConfig.scriptHost,
    slotKey: unitId,
    consent: cookieConsent,
    isProcessing,
    placement,
  });

  useEffect(() => {
    if (!allowedToLoad || loadFailed) return;
    const target = containerRef.current;
    if (!target) return;

    const cancelSchedule = scheduleAfterLoadAndIdle(() => {
      injectAdsterraBannerOnce({
        container: target,
        placement,
        scriptHost: APP_CONFIG.adConfig.scriptHost,
        slotKey: unitId,
        onError: () => setLoadFailed(true),
      });
    });

    return cancelSchedule;
  }, [allowedToLoad, loadFailed, placement, unitId]);

  if (!allowedToLoad || loadFailed) {
    return (
      <div
        aria-hidden="true"
        data-ad-reserved={placement}
        className={`w-full max-w-full overflow-hidden ${meta.minHeight} ${className}`}
      />
    );
  }

  return (
    <aside
      aria-label="Sponsored placement"
      data-ad-network={APP_CONFIG.adConfig.network}
      data-ad-format="banner"
      data-ad-placement={placement}
      data-ad-publisher={APP_CONFIG.adConfig.publisherId}
      data-ad-slot={unitId}
      className={`w-full max-w-full overflow-hidden rounded-md border border-[#2a3544] bg-[#151b22] flex flex-col items-center justify-center px-3 py-2 text-center ${meta.minHeight} ${className}`}
    >
      <span className="text-[10px] uppercase tracking-wider text-[#6c7a8c] mb-1">
        Advertisement
      </span>
      <div
        ref={containerRef}
        className="w-full max-w-full flex items-center justify-center overflow-hidden"
        aria-label={meta.label}
      />
    </aside>
  );
}
