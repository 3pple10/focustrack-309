import React, { useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import {
  FolderKanban,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Sparkles,
  Sun,
  User,
  Users,
  X,
} from 'lucide-react';
import { useTrackFlow } from '../context/TrackFlowContext';
import { getWorkloadLabel } from '../utils/workload';
import { cn } from './ui/cn';

const NAV_ITEMS = [
  { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/quick-capture', label: 'Quick Capture', icon: Sparkles },
  { to: '/projects', label: 'My Projects', icon: FolderKanban },
  { to: '/network', label: 'Network', icon: Users },
  { to: '/profile', label: 'Profile', icon: User },
];

export function AppLayout({ children }: { children: React.ReactNode }) {
  const {
    currentUser,
    mode,
    darkMode,
    toggleDarkMode,
    signOut,
    selfWorkload,
    incomingNetworkRequests,
    incomingProjectInvites,
  } = useTrackFlow();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const location = useLocation();

  const pageTitle = (() => {
    if (location.pathname.startsWith('/quick-capture')) return 'Quick Capture';
    if (location.pathname.startsWith('/projects/')) return 'Project Workspace';
    if (location.pathname.startsWith('/projects')) return 'My Projects';
    if (location.pathname.startsWith('/network')) return 'Network';
    if (location.pathname.startsWith('/profile')) return 'Profile';
    return 'Dashboard';
  })();

  const workloadToneClass =
    selfWorkload.workloadStatus === 'free'
      ? 'text-emerald-700 dark:text-emerald-400'
      : selfWorkload.workloadStatus === 'medium'
      ? 'text-amber-700 dark:text-amber-400'
      : 'text-red-700 dark:text-red-400';

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between p-4">
      <div className="space-y-6">
        <div className="px-2 pt-1">
          <span className="font-display text-xl font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap">
            TrackFlow
          </span>
        </div>

        <nav className="space-y-1" aria-label="Primary navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const badgeCount =
              item.to === '/network'
                ? incomingNetworkRequests.length
                : item.to === '/projects'
                ? incomingProjectInvites.length
                : 0;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                onClick={() => setMobileMenuOpen(false)}
                className={({ isActive }) =>
                  cn(
                    'flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0',
                    isActive
                      ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/70 dark:hover:text-slate-100',
                  )
                }
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="flex-1">{item.label}</span>
                {badgeCount > 0 && (
                  <span className="rounded-md bg-indigo-600 px-1.5 py-0.5 text-[11px] font-semibold text-white tabular-nums">
                    {badgeCount}
                  </span>
                )}
              </NavLink>
            );
          })}
        </nav>
      </div>

      <div className="space-y-3 border-t border-slate-200 dark:border-slate-800 pt-4">
        <div className="px-2">
          <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
            {currentUser?.name ?? 'User'}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
            {mode === 'demo' ? 'Demo Workspace' : currentUser?.email}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={toggleDarkMode}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
          >
            {darkMode ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
            <span>{darkMode ? 'Light' : 'Dark'}</span>
          </button>

          <button
            type="button"
            onClick={() => void signOut()}
            title="Sign out"
            className="inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            aria-label="Sign out"
          >
            <LogOut className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-60 shrink-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="sticky top-0 h-screen">{sidebarContent}</div>
      </aside>

      {/* Mobile Sidebar Overlay */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/50"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 w-64 max-w-[80vw] bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 h-full">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              className="absolute right-3 top-3 rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              aria-label="Close navigation menu"
            >
              <X className="h-4 w-4" />
            </button>
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-sm">
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 sm:px-6 h-14">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                className="lg:hidden inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
                aria-label="Open navigation menu"
              >
                <Menu className="h-4 w-4" />
              </button>
              <h1 className="font-display text-base sm:text-lg font-semibold text-slate-900 dark:text-white truncate">
                {pageTitle}
              </h1>
            </div>

            <div className="flex items-center gap-4 text-xs sm:text-sm shrink-0">
              <div className="flex items-center gap-2 whitespace-nowrap">
                <span className="text-slate-500 dark:text-slate-400">Workload</span>
                <span className={cn('font-mono font-semibold tabular-nums', workloadToneClass)}>
                  {selfWorkload.workloadPct}% · {getWorkloadLabel(selfWorkload.workloadStatus)}
                </span>
              </div>
            </div>
          </div>
        </header>

        <main className="flex-1 mx-auto w-full max-w-6xl px-4 sm:px-6 py-6 sm:py-8">
          {children}
        </main>
      </div>
    </div>
  );
}
