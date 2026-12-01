import React from 'react';
import { Moon, Sun } from 'lucide-react';
import { useTrackFlow } from '../context/TrackFlowContext';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';

export function AuthPage() {
  const { signInWithGoogle, enterDemoMode, authError, darkMode, toggleDarkMode } = useTrackFlow();

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col justify-between p-4 sm:p-8">
      <div className="mx-auto flex w-full max-w-5xl items-center justify-between">
        <span className="font-display text-xl font-bold tracking-tight text-slate-900 dark:text-white">
          TrackFlow
        </span>
        <button
          type="button"
          onClick={toggleDarkMode}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
        >
          {darkMode ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
          <span>{darkMode ? 'Light' : 'Dark'}</span>
        </button>
      </div>

      <main className="mx-auto w-full max-w-md py-12">
        <Card className="p-6 sm:p-8 space-y-6">
          <div className="space-y-2">
            <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
              Sign in to TrackFlow
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              Organize your day by time and priority, capture messy thoughts by text or voice, and collaborate with workload-aware AI.
            </p>
          </div>

          {authError && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 p-3.5 text-xs text-red-700 dark:text-red-300 leading-relaxed"
            >
              {(() => {
                try {
                  const parsed = JSON.parse(authError) as { error?: string; operationType?: string; path?: string };
                  if (parsed && typeof parsed.error === 'string') {
                    return `${parsed.error} (${parsed.operationType ?? 'operation'} on ${parsed.path ?? 'resource'})`;
                  }
                } catch {
                  // Plain string error
                }
                return authError;
              })()}
            </div>
          )}

          <div className="space-y-3">
            <Button
              type="button"
              onClick={() => void signInWithGoogle()}
              className="w-full h-11 text-sm font-semibold"
            >
              <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="currentColor"
                  d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27c3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10c5.35 0 9.25-3.67 9.25-9.09c0-1.15-.15-1.81-.15-1.81Z"
                />
              </svg>
              <span>Continue with Google</span>
            </Button>

            <Button
              type="button"
              variant="outline"
              onClick={enterDemoMode}
              className="w-full h-10 text-xs font-medium"
            >
              Try Demo Workspace
            </Button>
          </div>

          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            Supports English, বাংলা (Bangla), and हिन्दी (Hindi) voice and text input. AI always previews changes before saving.
          </p>
        </Card>
      </main>

      <footer className="mx-auto w-full max-w-5xl text-center text-xs text-slate-500 dark:text-slate-400">
        TrackFlow · Personal &amp; Collaborative Task Management
      </footer>
    </div>
  );
}
