import React, { useEffect, useState } from 'react';
import { WifiOff, Wifi, RefreshCw, AlertTriangle } from 'lucide-react';

interface OfflineIndicatorProps {
  pendingSyncCount?: number;
  isFlushing?: boolean;
  quotaExceeded?: boolean;
}

export const OfflineIndicator: React.FC<OfflineIndicatorProps> = ({
  pendingSyncCount = 0,
  isFlushing = false,
  quotaExceeded = false
}) => {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [showReconnected, setShowReconnected] = useState(false);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const handleOnline = () => {
      setIsOnline(true);
      setShowReconnected(true);
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => setShowReconnected(false), 3500);
    };

    const handleOffline = () => {
      setIsOnline(false);
      setShowReconnected(false);
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      if (timer) clearTimeout(timer);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  if (!isOnline) {
    return (
      <div className="fixed top-16 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2 bg-amber-600/95 backdrop-blur-md text-white text-xs px-3.5 py-1.5 rounded-full shadow-lg border border-amber-400/40 pointer-events-none">
        <WifiOff className="w-3.5 h-3.5 shrink-0" />
        <span className="font-semibold">
          Mode Offline{pendingSyncCount > 0 ? ` — ${pendingSyncCount} perubahan menunggu koneksi` : ' — Data tersimpan di memori perangkat'}
        </span>
      </div>
    );
  }

  if (pendingSyncCount > 0) {
    return (
      <div className="fixed top-16 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2 bg-slate-900/95 backdrop-blur-md text-amber-200 text-xs px-3.5 py-1.5 rounded-full shadow-lg border border-amber-400/50 pointer-events-none">
        {quotaExceeded ? (
          <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
        ) : (
          <RefreshCw className={`w-3.5 h-3.5 text-cyan-400 shrink-0 ${isFlushing ? 'animate-spin' : ''}`} />
        )}
        <span className="font-semibold">
          {quotaExceeded
            ? `${pendingSyncCount} perubahan tersimpan lokal — sinkron otomatis saat kuota cloud reset`
            : isFlushing
              ? `Menyinkronkan ${pendingSyncCount} perubahan secara otomatis...`
              : `${pendingSyncCount} perubahan tersimpan — menyinkronkan otomatis ke semua perangkat`}
        </span>
      </div>
    );
  }

  if (showReconnected) {
    return (
      <div className="fixed top-16 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2 bg-emerald-600/95 backdrop-blur-md text-white text-xs px-3.5 py-1.5 rounded-full shadow-lg border border-emerald-400/40 animate-fade-in pointer-events-none">
        <Wifi className="w-3.5 h-3.5 animate-pulse" />
        <span className="font-semibold">Koneksi Terhubung Kembali (Online)</span>
      </div>
    );
  }

  return null;
};
