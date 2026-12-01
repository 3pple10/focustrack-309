import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Toaster } from 'sonner';
import { TrackFlowProvider, useTrackFlow } from './context/TrackFlowContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AppLayout } from './components/AppLayout';
import { AuthPage } from './pages/AuthPage';
import { DashboardPage } from './pages/DashboardPage';
import { QuickCapturePage } from './pages/QuickCapturePage';
import { ProjectsPage } from './pages/ProjectsPage';
import { SingleProjectPage } from './pages/SingleProjectPage';
import { NetworkPage } from './pages/NetworkPage';
import { ProfilePage } from './pages/ProfilePage';

function AppRoutes() {
  const { mode, currentUser } = useTrackFlow();

  if (mode === 'loading') {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center">
        <div className="space-y-3 text-center">
          <div className="mx-auto h-7 w-7 animate-spin rounded-full border-2 border-indigo-600 border-t-transparent" />
          <p className="text-sm text-slate-500 dark:text-slate-400">Loading TrackFlow...</p>
        </div>
      </div>
    );
  }

  if (mode === 'unauthenticated' || !currentUser) {
    return <AuthPage />;
  }

  return (
    <AppLayout>
      <Routes>
        <Route path="/" element={<Navigate to="/dashboard" replace />} />
        <Route path="/dashboard" element={<DashboardPage />} />
        <Route path="/quick-capture" element={<QuickCapturePage />} />
        <Route path="/projects" element={<ProjectsPage />} />
        <Route path="/projects/:projectId" element={<SingleProjectPage />} />
        <Route path="/network" element={<NetworkPage />} />
        <Route path="/profile" element={<ProfilePage />} />
        <Route path="*" element={<Navigate to="/dashboard" replace />} />
      </Routes>
    </AppLayout>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <TrackFlowProvider>
        <BrowserRouter>
          <AppRoutes />
          <Toaster position="top-right" offset={64} richColors />
        </BrowserRouter>
      </TrackFlowProvider>
    </ErrorBoundary>
  );
}
