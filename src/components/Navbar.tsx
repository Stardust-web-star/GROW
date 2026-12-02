import React, { useState, useRef, useEffect, useLayoutEffect, useCallback } from 'react';
import { 
  Map, BarChart3, AlertTriangle, FileText, Upload, Zap, Users, LogOut, 
  ChevronLeft, Grid, X, ShieldCheck, Plus, Smartphone, Sun, Moon, TreePine, ClipboardCheck
} from 'lucide-react';
import { GisPlnLogo } from './GisPlnLogo';
import { GeometricBlueHeaderBg } from './GeometricBlueHeaderBg';
import { UserAccount } from '../types';
import { SystemMetaState } from '../lib/firebase';
import { PwaInstallModal } from './PwaInstallModal';
import { useTheme } from '../context/ThemeContext';
import { WhatsAppIcon } from './WhatsAppReportModal';

interface NavbarProps {
  activeTab: 'map' | 'rowTrees' | 'rowRecap' | 'clearance' | 'ai' | 'spk' | 'kmz' | 'users';
  setActiveTab: (tab: 'map' | 'rowTrees' | 'rowRecap' | 'clearance' | 'ai' | 'spk' | 'kmz' | 'users') => void;
  totalPoles: number;
  totalSpans?: number;
  rowViolations: number;
  criticalPoles: number;
  canAccessRowTreeMenu?: boolean;
  pendingRowTreesCount?: number;
  totalRowTreesCount?: number;
  onOpenWhatsAppReport?: () => void;
  masterName?: string;
  currentUser?: UserAccount | null;
  onLogout?: () => void;
  isCloudConnected?: boolean;
  systemMeta?: SystemMetaState | null;
  onOpenFeederDrawer?: () => void;
  onAddCustomPole?: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  activeTab,
  setActiveTab,
  totalPoles,
  totalSpans = 0,
  rowViolations,
  criticalPoles,
  canAccessRowTreeMenu = false,
  pendingRowTreesCount = 0,
  totalRowTreesCount = 0,
  onOpenWhatsAppReport,
  masterName = 'TITIK TIANG BGL.kml',
  currentUser,
  onLogout,
  isCloudConnected = true,
  systemMeta = null,
  onOpenFeederDrawer,
  onAddCustomPole
}) => {
  const { theme, toggleTheme, setTheme, isDark } = useTheme();
  const [showMobileMenu, setShowMobileMenu] = useState(false);
  const [showPwaModal, setShowPwaModal] = useState(false);
  const isPetugasRow = currentUser?.role === 'Petugas ROW';

  const navRef = useRef<HTMLElement | null>(null);
  const tabBtnRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [indicator, setIndicator] = useState<{ left: number; width: number; ready: boolean }>({
    left: 0,
    width: 0,
    ready: false
  });

  const updateNavIndicator = useCallback(() => {
    const activeBtn = tabBtnRefs.current[activeTab];
    const navEl = navRef.current;
    if (activeBtn && navEl) {
      const left = activeBtn.offsetLeft;
      const width = activeBtn.offsetWidth;
      setIndicator((prev) =>
        prev.left === left && prev.width === width && prev.ready
          ? prev
          : { left, width, ready: width > 0 }
      );
    }
  }, [activeTab]);

  useLayoutEffect(() => {
    updateNavIndicator();
    const navEl = navRef.current;
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => updateNavIndicator()) : null;
    if (ro && navEl) {
      ro.observe(navEl);
      Object.values(tabBtnRefs.current).forEach((btn) => {
        if (btn) ro.observe(btn);
      });
    }
    window.addEventListener('resize', updateNavIndicator);
    return () => {
      if (ro) ro.disconnect();
      window.removeEventListener('resize', updateNavIndicator);
    };
  }, [updateNavIndicator, canAccessRowTreeMenu, isPetugasRow, pendingRowTreesCount, rowViolations]);

  useEffect(() => {
    const activeBtn = tabBtnRefs.current[activeTab];
    if (activeBtn) {
      activeBtn.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
    }
  }, [activeTab]);

  return (
    <>
      {/* ========================================================
          DESKTOP NAVBAR (hidden on mobile, unchanged for md+)
          ======================================================== */}
      <header id="app-navbar" className="hidden md:block relative shrink-0 w-full text-white z-40 shadow-xl select-none print:hidden border-b border-teal-500/30 overflow-hidden">
        {/* Dynamic Geometric Emerald-Teal to Dark Motif Background */}
        <GeometricBlueHeaderBg variant="navbar" />

        <div className="relative z-10 w-full px-3 lg:px-5">
          <div className="flex items-center justify-between h-16 gap-2 lg:gap-4">
            
            {/* Official GROW Brand */}
            <div className="flex items-center gap-2.5 shrink-0 select-none group cursor-pointer" onClick={() => setActiveTab('map')} title="GROW - Great Right of Way PLN ULP Baguala">
              <GisPlnLogo 
                size={38} 
                withBadge={true} 
                withGlow={true}
                className="shrink-0 group-hover:scale-105 transition-transform duration-300" 
              />
              <div className="flex flex-col justify-center">
                <span className="font-black text-base lg:text-lg text-white tracking-[0.14em] leading-none whitespace-nowrap block drop-shadow-sm">
                  GROW
                </span>
                <span className="text-[10px] font-semibold text-teal-200 tracking-wide leading-none mt-1 whitespace-nowrap block drop-shadow-xs">
                  Great Right of Way
                </span>
              </div>
            </div>

            {/* Sharp High-Contrast Navigation Tabs with Smooth Sliding Active Pill */}
            <div className="flex-1 min-w-0 flex justify-center">
              <nav
                ref={navRef}
                className="relative flex items-center bg-slate-950/70 backdrop-blur-md p-1 rounded-xl border border-teal-500/30 shadow-md max-w-full overflow-x-auto no-scrollbar gap-1"
              >
                {indicator.ready && (
                  <span
                    aria-hidden="true"
                    className={`absolute top-1 bottom-1 left-0 rounded-lg pointer-events-none z-0 ${
                      activeTab === 'rowTrees'
                        ? 'bg-emerald-400 border border-emerald-300 shadow-md shadow-emerald-400/25'
                        : 'bg-amber-400 border border-amber-300 shadow-md shadow-amber-400/20'
                    }`}
                    style={{
                      width: `${indicator.width}px`,
                      transform: `translate3d(${indicator.left}px, 0, 0)`,
                      transition:
                        'transform 280ms cubic-bezier(0.22, 1, 0.36, 1), width 280ms cubic-bezier(0.22, 1, 0.36, 1), background-color 220ms ease, border-color 220ms ease, box-shadow 220ms ease'
                    }}
                  />
                )}

                <button
                  ref={(el) => { tabBtnRefs.current['map'] = el; }}
                  onClick={() => setActiveTab('map')}
                  className={`relative z-10 flex items-center gap-1.5 px-2.5 xl:px-3 h-8 text-xs rounded-lg whitespace-nowrap shrink-0 cursor-pointer font-bold transition-colors duration-200 active:scale-[0.97] ${
                    activeTab === 'map'
                      ? `${indicator.ready ? 'bg-transparent' : 'bg-amber-400 border border-amber-300 shadow-md shadow-amber-400/20'} text-slate-950`
                      : 'text-slate-100 hover:text-white hover:bg-slate-800/60 border border-transparent hover:border-slate-700/50'
                  }`}
                >
                  <Map className={`w-3.5 h-3.5 shrink-0 transition-transform duration-200 ${activeTab === 'map' ? 'text-slate-950 scale-110' : 'text-amber-400'}`} />
                  <span>Peta GIS</span>
                </button>

                {canAccessRowTreeMenu && (
                  <button
                    ref={(el) => { tabBtnRefs.current['rowTrees'] = el; }}
                    onClick={() => setActiveTab('rowTrees')}
                    className={`relative z-10 flex items-center gap-1.5 px-2.5 xl:px-3 h-8 text-xs rounded-lg whitespace-nowrap shrink-0 cursor-pointer font-bold transition-colors duration-200 active:scale-[0.97] ${
                      activeTab === 'rowTrees'
                        ? `${indicator.ready ? 'bg-transparent' : 'bg-emerald-400 border border-emerald-300 shadow-md shadow-emerald-400/25'} text-slate-950`
                        : 'text-slate-100 hover:text-white hover:bg-slate-800/60 border border-transparent hover:border-slate-700/50'
                    }`}
                    title="Form Peta Pohon (Inspeksi ROW Sebelum & Sesudah Rabas Pohon)"
                  >
                    <TreePine className={`w-3.5 h-3.5 shrink-0 transition-transform duration-200 ${activeTab === 'rowTrees' ? 'text-slate-950 scale-110' : 'text-emerald-400'}`} />
                    <span>Form Peta Pohon</span>
                    {pendingRowTreesCount > 0 && (
                      <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-black transition-colors duration-200 ${
                        activeTab === 'rowTrees' ? 'bg-slate-950 text-emerald-300' : 'bg-amber-500 text-slate-950 shadow-xs'
                      }`}>
                        {pendingRowTreesCount}
                      </span>
                    )}
                  </button>
                )}

                <button
                  ref={(el) => { tabBtnRefs.current['rowRecap'] = el; }}
                  onClick={() => setActiveTab('rowRecap')}
                  className={`relative z-10 flex items-center gap-1.5 px-2.5 xl:px-3 h-8 text-xs rounded-lg whitespace-nowrap shrink-0 cursor-pointer font-bold transition-colors duration-200 active:scale-[0.97] ${
                    activeTab === 'rowRecap'
                      ? `${indicator.ready ? 'bg-transparent' : 'bg-amber-400 border border-amber-300 shadow-md shadow-amber-400/20'} text-slate-950`
                      : 'text-slate-100 hover:text-white hover:bg-slate-800/60 border border-transparent hover:border-slate-700/50'
                  }`}
                  title="Rekapan Pelaksanaan Pekerjaan Harian Inspeksi ROW"
                >
                  <ClipboardCheck className={`w-3.5 h-3.5 shrink-0 transition-transform duration-200 ${activeTab === 'rowRecap' ? 'text-slate-950 scale-110' : 'text-emerald-400'}`} />
                  <span>Rekap ROW</span>
                  {totalRowTreesCount > 0 && (
                    <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-black transition-colors duration-200 ${
                      activeTab === 'rowRecap' ? 'bg-slate-950 text-amber-300' : 'bg-emerald-500 text-slate-950 shadow-xs'
                    }`}>
                      {totalRowTreesCount}
                    </span>
                  )}
                </button>

                {!isPetugasRow && (
                  <>
                    <button
                      ref={(el) => { tabBtnRefs.current['clearance'] = el; }}
                      onClick={() => setActiveTab('clearance')}
                      className={`relative z-10 flex items-center gap-1.5 px-2.5 xl:px-3 h-8 text-xs rounded-lg whitespace-nowrap shrink-0 cursor-pointer font-bold transition-colors duration-200 active:scale-[0.97] ${
                        activeTab === 'clearance'
                          ? `${indicator.ready ? 'bg-transparent' : 'bg-amber-400 border border-amber-300 shadow-md shadow-amber-400/20'} text-slate-950`
                          : 'text-slate-100 hover:text-white hover:bg-slate-800/60 border border-transparent hover:border-slate-700/50'
                      }`}
                    >
                      <AlertTriangle className={`w-3.5 h-3.5 shrink-0 transition-transform duration-200 ${activeTab === 'clearance' ? 'text-slate-950 scale-110' : 'text-amber-400'}`} />
                      <span>Jarak ROW</span>
                      <span className="hidden 2xl:inline">& Kabel</span>
                      {rowViolations > 0 && (
                        <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-black transition-colors duration-200 ${
                          activeTab === 'clearance' ? 'bg-slate-950 text-amber-300' : 'bg-rose-600 text-white shadow-xs'
                        }`}>
                          {rowViolations}
                        </span>
                      )}
                    </button>

                    <button
                      ref={(el) => { tabBtnRefs.current['ai'] = el; }}
                      onClick={() => setActiveTab('ai')}
                      className={`relative z-10 flex items-center gap-1.5 px-2.5 xl:px-3 h-8 text-xs rounded-lg whitespace-nowrap shrink-0 cursor-pointer font-bold transition-colors duration-200 active:scale-[0.97] ${
                        activeTab === 'ai'
                          ? `${indicator.ready ? 'bg-transparent' : 'bg-amber-400 border border-amber-300 shadow-md shadow-amber-400/20'} text-slate-950`
                          : 'text-slate-100 hover:text-white hover:bg-slate-800/60 border border-transparent hover:border-slate-700/50'
                      }`}
                    >
                      <BarChart3 className={`w-3.5 h-3.5 shrink-0 transition-transform duration-200 ${activeTab === 'ai' ? 'text-slate-950 scale-110' : 'text-amber-400'}`} />
                      <span>GROW AI</span>
                    </button>

                    <button
                      ref={(el) => { tabBtnRefs.current['spk'] = el; }}
                      onClick={() => setActiveTab('spk')}
                      className={`relative z-10 flex items-center gap-1.5 px-2.5 xl:px-3 h-8 text-xs rounded-lg whitespace-nowrap shrink-0 cursor-pointer font-bold transition-colors duration-200 active:scale-[0.97] ${
                        activeTab === 'spk'
                          ? `${indicator.ready ? 'bg-transparent' : 'bg-amber-400 border border-amber-300 shadow-md shadow-amber-400/20'} text-slate-950`
                          : 'text-slate-100 hover:text-white hover:bg-slate-800/60 border border-transparent hover:border-slate-700/50'
                      }`}
                    >
                      <FileText className={`w-3.5 h-3.5 shrink-0 transition-transform duration-200 ${activeTab === 'spk' ? 'text-slate-950 scale-110' : 'text-amber-400'}`} />
                      <span className="hidden 2xl:inline">Surat Kerja</span>
                      <span>(SPK)</span>
                    </button>

                    <button
                      ref={(el) => { tabBtnRefs.current['kmz'] = el; }}
                      onClick={() => setActiveTab('kmz')}
                      className={`relative z-10 flex items-center gap-1.5 px-2.5 xl:px-3 h-8 text-xs rounded-lg whitespace-nowrap shrink-0 cursor-pointer font-bold transition-colors duration-200 active:scale-[0.97] ${
                        activeTab === 'kmz'
                          ? `${indicator.ready ? 'bg-transparent' : 'bg-amber-400 border border-amber-300 shadow-md shadow-amber-400/20'} text-slate-950`
                          : 'text-slate-100 hover:text-white hover:bg-slate-800/60 border border-transparent hover:border-slate-700/50'
                      }`}
                    >
                      <Upload className={`w-3.5 h-3.5 shrink-0 transition-transform duration-200 ${activeTab === 'kmz' ? 'text-slate-950 scale-110' : 'text-amber-400'}`} />
                      <span>Unggah KMZ</span>
                    </button>

                    <button
                      ref={(el) => { tabBtnRefs.current['users'] = el; }}
                      onClick={() => setActiveTab('users')}
                      className={`relative z-10 flex items-center gap-1.5 px-2.5 xl:px-3 h-8 text-xs rounded-lg whitespace-nowrap shrink-0 cursor-pointer font-bold transition-colors duration-200 active:scale-[0.97] ${
                        activeTab === 'users'
                          ? `${indicator.ready ? 'bg-transparent' : 'bg-amber-400 border border-amber-300 shadow-md shadow-amber-400/20'} text-slate-950`
                          : 'text-slate-100 hover:text-white hover:bg-slate-800/60 border border-transparent hover:border-slate-700/50'
                      }`}
                      title="Kelola Pengguna & Akun Akses Sistem"
                    >
                      <Users className={`w-3.5 h-3.5 shrink-0 transition-transform duration-200 ${activeTab === 'users' ? 'text-slate-950 scale-110' : 'text-amber-400'}`} />
                      <span className="hidden 2xl:inline">Management</span>
                      <span>User</span>
                    </button>
                  </>
                )}
              </nav>
            </div>

            {/* Actions */}
            <div className="flex items-center gap-1.5 lg:gap-2 shrink-0">
              {/* Theme Toggle Button (Dark / Light Mode) - Fixed width on 2xl prevents horizontal nav shift */}
              <button
                onClick={toggleTheme}
                className="flex items-center justify-center gap-1.5 bg-slate-950/70 hover:bg-slate-900 text-teal-200 hover:text-white border border-teal-500/40 px-2.5 2xl:px-3 2xl:w-[118px] h-9 rounded-xl text-xs font-bold cursor-pointer transition-colors shadow-xs whitespace-nowrap btn-tactile group shrink-0"
                title={isDark ? "Beralih ke Mode Terang (Light Mode)" : "Beralih ke Mode Gelap (Dark Mode)"}
                aria-label="Toggle theme"
              >
                {isDark ? (
                  <>
                    <Sun className="w-3.5 h-3.5 text-amber-300 shrink-0 transition-transform duration-300 group-hover:rotate-45" />
                    <span className="hidden 2xl:inline-block w-[76px] text-center">Mode Terang</span>
                  </>
                ) : (
                  <>
                    <Moon className="w-3.5 h-3.5 text-cyan-300 shrink-0 transition-transform duration-300 group-hover:-rotate-12" />
                    <span className="hidden 2xl:inline-block w-[76px] text-center">Mode Gelap</span>
                  </>
                )}
              </button>

              {/* Mobile App PWA Install Button */}
              <button
                onClick={() => setShowPwaModal(true)}
                className="flex items-center gap-1.5 bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 hover:text-white border border-emerald-500/40 px-2.5 h-9 rounded-xl text-xs font-bold cursor-pointer transition shadow-xs whitespace-nowrap btn-tactile"
                title="Pasang aplikasi GROW di HP Android & iPhone petugas"
              >
                <Smartphone className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span className="hidden 2xl:inline">App Mobile</span>
              </button>

              {/* Kirim Laporan WhatsApp Button */}
              {onOpenWhatsAppReport && (
                <button
                  onClick={onOpenWhatsAppReport}
                  className="flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white border border-emerald-400/50 px-3 h-9 rounded-xl text-xs font-bold shadow-md cursor-pointer whitespace-nowrap btn-tactile hover:shadow-emerald-500/30"
                  title="Kirim Laporan Resmi (SPK, Rekap Harian, Anomali Tiang) ke Chat WhatsApp"
                >
                  <WhatsAppIcon className="w-4 h-4 text-white shrink-0" />
                  <span className="hidden lg:inline">Laporan WA</span>
                </button>
              )}



              {/* Logout Button */}
              {onLogout && (
                <button
                  onClick={onLogout}
                  className="flex items-center gap-1.5 bg-rose-500/15 hover:bg-rose-600 text-rose-300 hover:text-white border border-rose-500/35 hover:border-rose-400 px-3 h-9 rounded-xl text-xs font-bold cursor-pointer transition-all duration-150 shadow-md btn-tactile shrink-0"
                  title="Keluar dari Sistem GROW"
                >
                  <LogOut className="w-3.5 h-3.5 shrink-0" />
                  <span>Keluar</span>
                </button>
              )}
            </div>

          </div>
        </div>
      </header>

      {/* ========================================================
          MOBILE TOP BAR (Shown ONLY on non-map views: Clearance, AI, SPK, KMZ, Users)
          When on 'map', MapViewer renders the Google Maps floating search bar!
          ======================================================== */}
      {activeTab !== 'map' && (
        <div className="md:hidden relative shrink-0 w-full z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 px-3.5 py-2.5 flex items-center justify-between text-slate-900 dark:text-white shadow-md select-none transition-colors duration-200">
          <div className="flex items-center gap-2.5">
            <button
              onClick={() => setActiveTab('map')}
              className="p-1.5 -ml-1 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800/90 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 transition-colors"
              title="Kembali ke Peta"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <div key={activeTab} className="flex flex-col animate-tab-title">
              <h1 className="font-extrabold text-sm text-slate-900 dark:text-white tracking-tight leading-tight">
                {activeTab === 'rowTrees' && 'Form Peta Pohon'}
                {activeTab === 'rowRecap' && 'Rekap Harian Inspeksi ROW'}
                {activeTab === 'clearance' && 'Jarak ROW & Kabel'}
                {activeTab === 'ai' && 'GROW AI Predictive'}
                {activeTab === 'spk' && 'Surat Perintah Kerja (SPK)'}
                {activeTab === 'kmz' && 'Unggah Master File KMZ'}
                {activeTab === 'users' && 'Manajemen Pengguna'}
              </h1>
              <span className="text-[10px] text-teal-600 dark:text-teal-300 font-semibold leading-none mt-0.5">
                PLN ULP Baguala
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Quick Mobile Theme Toggle */}
            <button
              onClick={toggleTheme}
              className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:text-amber-500 dark:hover:text-amber-300 border border-slate-200 dark:border-slate-700 flex items-center justify-center cursor-pointer transition-colors shadow-xs"
              title={isDark ? "Beralih ke Mode Terang" : "Beralih ke Mode Gelap"}
            >
              {isDark ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-cyan-600" />}
            </button>

            <button
              onClick={() => setShowMobileMenu(true)}
              className="w-8 h-8 rounded-full bg-gradient-to-tr from-cyan-600 to-teal-500 text-white font-black text-xs flex items-center justify-center border border-teal-300 shadow-md cursor-pointer"
              title="Menu Akun & Sistem"
            >
              {currentUser ? (currentUser.name?.charAt(0) || currentUser.userId?.charAt(0) || 'U') : 'P'}
            </button>
          </div>
        </div>
      )}

      {/* ========================================================
          MOBILE BOTTOM NAVIGATION BAR (Google Maps Mobile UI Style)
          Tabs: Peta (Jelajahi), ROW & Kabel (Disimpan/Inspeksi), GROW AI (Asisten), SPK, Menu
          ======================================================== */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-40 h-14 bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl border-t border-slate-200 dark:border-slate-800/90 shadow-[0_-4px_20px_rgba(0,0,0,0.06)] dark:shadow-[0_-4px_20px_rgba(0,0,0,0.5)] px-2 flex items-center justify-around select-none transition-colors duration-200">
        
        {/* Tab 1: Peta */}
        <button
          onClick={() => setActiveTab('map')}
          className={`flex flex-col items-center justify-center py-1 px-2.5 rounded-2xl active:scale-95 transition-colors duration-150 cursor-pointer ${
            activeTab === 'map'
              ? 'text-cyan-600 dark:text-cyan-400 font-bold'
              : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 font-bold'
          }`}
        >
          <div className={`px-3.5 py-0.5 rounded-full transition-all duration-200 ease-out ${
            activeTab === 'map' ? 'bg-cyan-500/20 text-cyan-700 dark:text-cyan-300 shadow-xs scale-105 -translate-y-0.5' : 'scale-100'
          }`}>
            <Map className="w-5 h-5" />
          </div>
          <span className="text-[10px] mt-0.5 tracking-tight">Peta GIS</span>
        </button>

        {isPetugasRow ? (
          <>
            {/* Tab 2 (Petugas ROW): Form Peta Pohon */}
            {canAccessRowTreeMenu && (
              <button
                onClick={() => setActiveTab('rowTrees')}
                className={`flex flex-col items-center justify-center py-1 px-2.5 rounded-2xl relative active:scale-95 transition-colors duration-150 cursor-pointer ${
                  activeTab === 'rowTrees'
                    ? 'text-emerald-600 dark:text-emerald-400 font-bold'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 font-bold'
                }`}
              >
                <div className={`px-3.5 py-0.5 rounded-full transition-all duration-200 ease-out relative ${
                  activeTab === 'rowTrees' ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 shadow-xs scale-105 -translate-y-0.5' : 'scale-100'
                }`}>
                  <TreePine className="w-5 h-5" />
                  {pendingRowTreesCount > 0 && (
                    <span className="absolute -top-1 -right-1 bg-amber-500 text-slate-950 text-[9px] w-4 h-4 rounded-full flex items-center justify-center font-black ring-2 ring-white dark:ring-slate-900">
                      {pendingRowTreesCount}
                    </span>
                  )}
                </div>
                <span className="text-[10px] mt-0.5 tracking-tight">Form Pohon</span>
              </button>
            )}

            {/* Tab 3 (Petugas ROW): Rekap Harian ROW */}
            <button
              onClick={() => setActiveTab('rowRecap')}
              className={`flex flex-col items-center justify-center py-1 px-2.5 rounded-2xl active:scale-95 transition-colors duration-150 cursor-pointer ${
                activeTab === 'rowRecap'
                  ? 'text-emerald-600 dark:text-emerald-400 font-bold'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 font-bold'
              }`}
            >
              <div className={`px-3.5 py-0.5 rounded-full transition-all duration-200 ease-out ${
                activeTab === 'rowRecap' ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 shadow-xs scale-105 -translate-y-0.5' : 'scale-100'
              }`}>
                <ClipboardCheck className="w-5 h-5" />
              </div>
              <span className="text-[10px] mt-0.5 tracking-tight">Rekap ROW</span>
            </button>

            {/* Tab 4 (Petugas ROW): Laporan WA */}
            {onOpenWhatsAppReport && (
              <button
                onClick={onOpenWhatsAppReport}
                className="flex flex-col items-center justify-center py-1 px-2.5 rounded-2xl active:scale-95 transition-colors duration-150 cursor-pointer text-emerald-600 dark:text-emerald-400 hover:text-emerald-700 font-bold"
              >
                <div className="px-3.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 shadow-xs">
                  <WhatsAppIcon className="w-5 h-5" />
                </div>
                <span className="text-[10px] mt-0.5 tracking-tight">Laporan WA</span>
              </button>
            )}
          </>
        ) : (
          <>
            {/* Tab 2: ROW & Kabel */}
            <button
              onClick={() => setActiveTab('clearance')}
              className={`flex flex-col items-center justify-center py-1 px-2.5 rounded-2xl relative active:scale-95 transition-colors duration-150 cursor-pointer ${
                activeTab === 'clearance'
                  ? 'text-amber-600 dark:text-amber-400 font-bold'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 font-bold'
              }`}
            >
              <div className={`px-3.5 py-0.5 rounded-full transition-all duration-200 ease-out relative ${
                activeTab === 'clearance' ? 'bg-amber-500/20 text-amber-700 dark:text-amber-300 shadow-xs scale-105 -translate-y-0.5' : 'scale-100'
              }`}>
                <AlertTriangle className="w-5 h-5" />
                {rowViolations > 0 && (
                  <span className="absolute -top-1 -right-1 bg-rose-600 text-white text-[9px] w-4 h-4 rounded-full flex items-center justify-center font-black ring-2 ring-white dark:ring-slate-900 animate-pulse">
                    {rowViolations}
                  </span>
                )}
              </div>
              <span className="text-[10px] mt-0.5 tracking-tight">ROW</span>
            </button>

            {/* Tab 3: GROW AI */}
            <button
              onClick={() => setActiveTab('ai')}
              className={`flex flex-col items-center justify-center py-1 px-2.5 rounded-2xl active:scale-95 transition-colors duration-150 cursor-pointer ${
                activeTab === 'ai'
                  ? 'text-amber-600 dark:text-amber-400 font-bold'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 font-bold'
              }`}
            >
              <div className={`px-3.5 py-0.5 rounded-full transition-all duration-200 ease-out ${
                activeTab === 'ai' ? 'bg-amber-500/20 text-amber-700 dark:text-amber-300 shadow-xs scale-105 -translate-y-0.5' : 'scale-100'
              }`}>
                <BarChart3 className="w-5 h-5" />
              </div>
              <span className="text-[10px] mt-0.5 tracking-tight">GROW AI</span>
            </button>

            {/* Tab 4: SPK */}
            <button
              onClick={() => setActiveTab('spk')}
              className={`flex flex-col items-center justify-center py-1 px-2.5 rounded-2xl active:scale-95 transition-colors duration-150 cursor-pointer ${
                activeTab === 'spk'
                  ? 'text-cyan-600 dark:text-cyan-400 font-bold'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 font-bold'
              }`}
            >
              <div className={`px-3.5 py-0.5 rounded-full transition-all duration-200 ease-out ${
                activeTab === 'spk' ? 'bg-cyan-500/20 text-cyan-700 dark:text-cyan-300 shadow-xs scale-105 -translate-y-0.5' : 'scale-100'
              }`}>
                <FileText className="w-5 h-5" />
              </div>
              <span className="text-[10px] mt-0.5 tracking-tight">SPK</span>
            </button>
          </>
        )}

        {/* Tab Menu / Lainnya */}
        <button
          onClick={() => setShowMobileMenu(true)}
          className={`flex flex-col items-center justify-center py-1 px-2.5 rounded-2xl active:scale-95 transition-colors duration-150 cursor-pointer ${
            ['kmz', 'users', 'rowTrees', 'rowRecap'].includes(activeTab) || showMobileMenu
              ? 'text-cyan-600 dark:text-cyan-400 font-bold'
              : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 font-bold'
          }`}
        >
          <div className={`px-3.5 py-0.5 rounded-full transition-all duration-200 ease-out ${
            ['kmz', 'users', 'rowTrees', 'rowRecap'].includes(activeTab) || showMobileMenu ? 'bg-cyan-500/20 text-cyan-700 dark:text-cyan-300 shadow-xs scale-105 -translate-y-0.5' : 'scale-100'
          }`}>
            <Grid className="w-5 h-5" />
          </div>
          <span className="text-[10px] mt-0.5 tracking-tight">Menu</span>
        </button>
      </nav>

      {/* ========================================================
          MOBILE MENU BOTTOM SHEET / DRAWER (Google Maps Style)
          ======================================================== */}
      {showMobileMenu && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex flex-col justify-end md:hidden animate-fade-in select-none">
          {/* Backdrop Click */}
          <div className="flex-1" onClick={() => setShowMobileMenu(false)} />
          
          <div className="bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-700 rounded-t-3xl p-5 shadow-2xl space-y-4 max-h-[85vh] overflow-y-auto text-slate-900 dark:text-white transition-colors duration-200 animate-sheet-up">
            {/* Sheet Handle */}
            <div className="w-12 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto" />

            {/* User Profile Header */}
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-cyan-600 via-teal-600 to-emerald-500 text-white font-black text-lg flex items-center justify-center border-2 border-teal-300 shadow-lg">
                  {currentUser ? (currentUser.name?.charAt(0) || currentUser.userId?.charAt(0) || 'U') : 'P'}
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="font-extrabold text-sm text-slate-900 dark:text-white">
                      {currentUser?.name || currentUser?.userId || 'Petugas PLN'}
                    </h3>
                    <span className="text-[10px] font-bold bg-amber-400/20 text-amber-700 dark:text-amber-300 border border-amber-400/40 px-2 py-0.5 rounded-full">
                      {currentUser?.role || 'User'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 font-mono mt-0.5">
                    {currentUser?.userId} • {currentUser?.unit || 'ULP Baguala'}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setShowMobileMenu(false)}
                className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center cursor-pointer transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Quick Metrics */}
            <div className="grid grid-cols-3 gap-2">
              <div className="bg-slate-100 dark:bg-slate-950/60 p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 text-center">
                <div className="text-sm font-black text-slate-900 dark:text-white">{totalPoles}</div>
                <div className="text-[10px] text-slate-500 dark:text-slate-400 font-medium">Total Tiang</div>
              </div>
              <div className="bg-slate-100 dark:bg-slate-950/60 p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 text-center">
                <div className="text-sm font-black text-amber-600 dark:text-amber-400">{rowViolations}</div>
                <div className="text-[10px] text-slate-500 dark:text-slate-400 font-medium">Bahaya ROW</div>
              </div>
              <div className="bg-slate-100 dark:bg-slate-950/60 p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 text-center">
                <div className="text-sm font-black text-rose-600 dark:text-rose-400">{criticalPoles}</div>
                <div className="text-[10px] text-slate-500 dark:text-slate-400 font-medium">Kritis</div>
              </div>
            </div>

            {/* Dedicated Theme Selector Card */}
            <div className="bg-slate-50 dark:bg-slate-950/60 p-3 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider">
                  Pilihan Tema Tampilan
                </span>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-teal-500/15 text-teal-700 dark:text-teal-300 border border-teal-500/30 min-w-[112px] text-center whitespace-nowrap">
                  {isDark ? 'Mode Gelap Aktif' : 'Mode Terang Aktif'}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={() => setTheme('dark')}
                  className={`flex items-center justify-center gap-2 py-2 px-3 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                    isDark
                      ? 'bg-slate-900 text-cyan-300 border border-cyan-400/50 shadow-md'
                      : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-800 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Moon className="w-4 h-4 text-cyan-400 shrink-0" />
                  <span>Mode Gelap</span>
                </button>
                <button
                  onClick={() => setTheme('light')}
                  className={`flex items-center justify-center gap-2 py-2 px-3 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                    !isDark
                      ? 'bg-amber-400 text-slate-950 border border-amber-300 shadow-md'
                      : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-800 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Sun className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>Mode Terang</span>
                </button>
              </div>
            </div>

            {/* Install PWA Mobile App Card */}
            <button
              onClick={() => {
                setShowMobileMenu(false);
                setShowPwaModal(true);
              }}
              className="w-full flex items-center justify-between p-3.5 rounded-2xl bg-gradient-to-r from-emerald-950/90 via-teal-950/80 to-slate-900 border border-emerald-500/40 text-left transition-all cursor-pointer shadow-lg active:scale-98"
            >
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center border border-emerald-500/30 shrink-0">
                  <Smartphone className="w-5 h-5 text-emerald-400" />
                </div>
                <div>
                  <div className="text-xs font-black text-white flex items-center gap-1.5">
                    <span>Install Aplikasi GROW ke HP</span>
                    <span className="text-[9px] bg-emerald-500 text-slate-950 font-black px-1.5 py-0.2 rounded-full">PWA</span>
                  </div>
                  <div className="text-[10px] text-emerald-300/80 mt-0.5">
                    Akses cepat offline &amp; layar penuh untuk Android / iPhone
                  </div>
                </div>
              </div>
              <span className="text-sm text-emerald-400 font-bold">›</span>
            </button>

            {/* Feature Actions Grid */}
            <div className="space-y-1.5 pt-1">
              <div className="text-[11px] font-bold text-slate-400 uppercase tracking-wider px-1">
                Menu & Fitur Sistem
              </div>

              {/* Form Peta Pohon (Khusus User ID petugasrow & 9925045ZY) */}
              {canAccessRowTreeMenu && (
                <button
                  onClick={() => {
                    setActiveTab('rowTrees');
                    setShowMobileMenu(false);
                  }}
                  className="w-full flex items-center justify-between p-3 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 dark:bg-emerald-950/40 dark:hover:bg-emerald-900/40 border border-emerald-500/35 text-left transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0 shadow-sm">
                      <TreePine className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="text-xs font-black text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
                        <span>Form Peta Pohon (Inspeksi ROW)</span>
                        {pendingRowTreesCount > 0 && (
                          <span className="text-[9px] bg-amber-500 text-slate-950 font-black px-1.5 py-0.2 rounded-full">
                            {pendingRowTreesCount} Pending
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] text-emerald-600/80 dark:text-emerald-400/80">
                        Input inspeksi sebelum &amp; sesudah rabas pohon + pin Peta GIS
                      </div>
                    </div>
                  </div>
                  <span className="text-xs text-emerald-500 font-bold">›</span>
                </button>
              )}

              {/* Rekap Pelaksanaan Pekerjaan Harian Inspeksi ROW */}
              <button
                onClick={() => {
                  setActiveTab('rowRecap');
                  setShowMobileMenu(false);
                }}
                className="w-full flex items-center justify-between p-3 rounded-xl bg-teal-500/10 hover:bg-teal-500/20 dark:bg-teal-950/40 dark:hover:bg-teal-900/40 border border-teal-500/35 text-left transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 rounded-lg bg-teal-600 text-white flex items-center justify-center shrink-0 shadow-sm">
                    <ClipboardCheck className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="text-xs font-black text-teal-800 dark:text-teal-300 flex items-center gap-1.5">
                      <span>Rekap Harian Inspeksi ROW</span>
                      {totalRowTreesCount > 0 && (
                        <span className="text-[9px] bg-teal-600 text-white font-black px-1.5 py-0.2 rounded-full">
                          {totalRowTreesCount}
                        </span>
                      )}
                    </div>
                    <div className="text-[10px] text-teal-600/80 dark:text-teal-400/80">
                      Rekapan pelaksanaan pekerjaan harian &amp; kirim laporan WA
                    </div>
                  </div>
                </div>
                <span className="text-xs text-teal-500 font-bold">›</span>
              </button>

              {/* Kirim Laporan WhatsApp */}
              {onOpenWhatsAppReport && (
                <button
                  onClick={() => {
                    setShowMobileMenu(false);
                    onOpenWhatsAppReport();
                  }}
                  className="w-full flex items-center justify-between p-3 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 dark:bg-emerald-950/40 dark:hover:bg-emerald-900/40 border border-emerald-500/30 text-left transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-lg bg-emerald-500 text-white flex items-center justify-center shrink-0 shadow-sm">
                      <WhatsAppIcon className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="text-xs font-black text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
                        <span>Kirim Laporan ke WhatsApp</span>
                        <span className="text-[9px] bg-emerald-500 text-slate-950 font-black px-1.5 py-0.2 rounded-full">Baru</span>
                      </div>
                      <div className="text-[10px] text-emerald-600/80 dark:text-emerald-400/80">Kirim SPK, anomali tiang, &amp; rekap harian ke chat WA</div>
                    </div>
                  </div>
                  <span className="text-xs text-emerald-500 font-bold">›</span>
                </button>
              )}
              
              {!isPetugasRow && (
                <>
                  <button
                    onClick={() => {
                      setActiveTab('kmz');
                      setShowMobileMenu(false);
                    }}
                    className="w-full flex items-center justify-between p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700/60 text-left transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded-lg bg-teal-500/20 text-teal-600 dark:text-teal-300 flex items-center justify-center">
                        <Upload className="w-4 h-4" />
                      </div>
                      <div>
                        <div className="text-xs font-bold text-slate-900 dark:text-white">Unggah & Kelola Master KMZ</div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400">Import KML/KMZ atau restore data bawaan</div>
                      </div>
                    </div>
                    <span className="text-xs text-slate-400 dark:text-slate-500 font-bold">›</span>
                  </button>

                  <button
                    onClick={() => {
                      setActiveTab('users');
                      setShowMobileMenu(false);
                    }}
                    className="w-full flex items-center justify-between p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700/60 text-left transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded-lg bg-blue-500/20 text-blue-600 dark:text-blue-300 flex items-center justify-center">
                        <Users className="w-4 h-4" />
                      </div>
                      <div>
                        <div className="text-xs font-bold text-slate-900 dark:text-white">Management User & Hak Akses</div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400">Kelola akun administrator & tim lapangan</div>
                      </div>
                    </div>
                    <span className="text-xs text-slate-400 dark:text-slate-500 font-bold">›</span>
                  </button>
                </>
              )}

              {onOpenFeederDrawer && (
                <button
                  onClick={() => {
                    setShowMobileMenu(false);
                    onOpenFeederDrawer();
                  }}
                  className="w-full flex items-center justify-between p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700/60 text-left transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-lg bg-amber-500/20 text-amber-600 dark:text-amber-300 flex items-center justify-center">
                      <Zap className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="text-xs font-bold text-slate-900 dark:text-white">Kelola Penyulang & Jalur</div>
                      <div className="text-[10px] text-slate-500 dark:text-slate-400">Atur visibilitas dan warna kabel feeder</div>
                    </div>
                  </div>
                  <span className="text-xs text-slate-400 dark:text-slate-500 font-bold">›</span>
                </button>
              )}

              {onAddCustomPole && (
                <button
                  onClick={() => {
                    setShowMobileMenu(false);
                    onAddCustomPole();
                  }}
                  className="w-full flex items-center justify-between p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700/60 text-left transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-lg bg-emerald-500/20 text-emerald-600 dark:text-emerald-300 flex items-center justify-center">
                      <Plus className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="text-xs font-bold text-slate-900 dark:text-white">Tambah Titik Tiang Lapangan</div>
                      <div className="text-[10px] text-slate-500 dark:text-slate-400">Input tiang baru dengan koordinat GPS</div>
                    </div>
                  </div>
                  <span className="text-xs text-slate-400 dark:text-slate-500 font-bold">›</span>
                </button>
              )}
            </div>

            {/* Logout Button */}
            {onLogout && (
              <div className="pt-2">
                <button
                  onClick={() => {
                    setShowMobileMenu(false);
                    onLogout();
                  }}
                  className="w-full flex items-center justify-center gap-2 p-3 rounded-xl bg-rose-600/20 hover:bg-rose-600 text-rose-300 hover:text-white border border-rose-500/40 text-xs font-bold transition-colors cursor-pointer"
                >
                  <LogOut className="w-4 h-4" />
                  <span>Keluar dari Akun Sistem GROW</span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* PWA Mobile Installation Modal */}
      <PwaInstallModal
        isOpen={showPwaModal}
        onClose={() => setShowPwaModal(false)}
      />
    </>
  );
};
