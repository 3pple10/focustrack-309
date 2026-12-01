import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { AlarmClock, ArrowRight, Check, Loader2, Sparkles, Star, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '../components/ui/Button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/Card';
import { Textarea } from '../components/ui/Input';
import { cn } from '../components/ui/cn';
import { VoiceMicButton } from '../components/VoiceMicButton';
import { useTrackFlow } from '../context/TrackFlowContext';
import type { AiOrganizedTaskDraft, TaskPriority } from '../types/trackflow';
import { sortPersonalTasksForDisplay } from '../utils/workload';

export function QuickCapturePage() {
  const { savePersonalTaskDrafts } = useTrackFlow();

  const [rawText, setRawText] = useState('');
  const [isCleaning, setIsCleaning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cleanedSummary, setCleanedSummary] = useState<string | null>(null);
  const [assistantMessage, setAssistantMessage] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<AiOrganizedTaskDraft[]>([]);
  const [isSaving, setIsSaving] = useState(false);
  const [savedSuccess, setSavedSuccess] = useState(false);

  const handleVoiceAppend = (spoken: string) => {
    setRawText((prev) => (prev.trim() ? `${prev.trim()} ${spoken}` : spoken));
  };

  const handleCleanText = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = rawText.trim();
    if (!trimmed) {
      setError('Type or speak your thoughts first.');
      return;
    }

    setIsCleaning(true);
    setError(null);
    setSavedSuccess(false);
    try {
      const res = await fetch('/api/ai/quick-capture', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: trimmed,
          currentLocalTime: new Date().toISOString(),
        }),
      });
      const data = (await res.json()) as {
        assistantMessage?: string;
        cleanedSummary?: string;
        tasks?: AiOrganizedTaskDraft[];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || 'Could not clean your note.');
      }

      const proposed = Array.isArray(data.tasks) ? data.tasks : [];
      if (proposed.length === 0) {
        setError('Could not extract clear tasks from that note. Try adding a bit more detail.');
        return;
      }

      setAssistantMessage(data.assistantMessage ?? null);
      setCleanedSummary(data.cleanedSummary ?? null);
      setDrafts(sortPersonalTasksForDisplay(proposed));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Quick Capture AI failed.');
    } finally {
      setIsCleaning(false);
    }
  };

  const updateDraft = (id: string, patch: Partial<AiOrganizedTaskDraft>) => {
    setDrafts((prev) => prev.map((d) => (d.id === id ? { ...d, ...patch } : d)));
  };

  const removeDraft = (id: string) => {
    setDrafts((prev) => prev.filter((d) => d.id !== id));
  };

  const handleConfirmSave = async () => {
    if (drafts.length === 0) return;
    setIsSaving(true);
    try {
      await savePersonalTaskDrafts(drafts, 'quick_capture');
      toast.success(`Saved ${drafts.length} cleaned task${drafts.length === 1 ? '' : 's'} to your Dashboard.`);
      setDrafts([]);
      setCleanedSummary(null);
      setAssistantMessage(null);
      setRawText('');
      setSavedSuccess(true);
    } catch {
      toast.error('Failed to save tasks.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDiscard = () => {
    setDrafts([]);
    setCleanedSummary(null);
    setAssistantMessage(null);
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
          Quick Capture
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Dump messy thoughts by typing or voice in English, Bangla, or Hindi. AI cleans them into clear tasks for you to confirm.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Brain Dump</CardTitle>
          <CardDescription>
            Don&apos;t worry about formatting. Just write or speak whatever is on your mind.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <form onSubmit={handleCleanText} className="space-y-4">
            <Textarea
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              placeholder="e.g. uhh need to pay electricity bill before 5pm, also tell Tanjil about the login bug tomorrow morning and remember to buy groceries on the way home..."
              className="min-h-[190px] text-base leading-relaxed"
            />

            <div className="flex flex-wrap items-center justify-between gap-3">
              <VoiceMicButton onTranscript={handleVoiceAppend} />

              <div className="flex items-center gap-2">
                {rawText && (
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => setRawText('')}
                    disabled={isCleaning}
                  >
                    Clear
                  </Button>
                )}
                <Button type="submit" disabled={isCleaning || !rawText.trim()}>
                  {isCleaning ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Cleaning…
                    </>
                  ) : (
                    <>
                      <Sparkles className="h-4 w-4" />
                      Clean & Preview Tasks
                    </>
                  )}
                </Button>
              </div>
            </div>
          </form>

          {error && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 px-3.5 py-2.5 text-sm text-red-700 dark:text-red-300"
            >
              {error}
            </div>
          )}

          {savedSuccess && (
            <div className="flex items-center justify-between gap-3 rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-200">
              <span>Cleaned tasks saved to your Dashboard.</span>
              <Link
                to="/dashboard"
                className="inline-flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-300 hover:underline"
              >
                View Dashboard
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          )}
        </CardContent>
      </Card>

      {drafts.length > 0 && (
        <Card className="border-indigo-200 dark:border-indigo-900/70">
          <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle>Cleaned Version — Review Before Saving</CardTitle>
              <CardDescription>
                {assistantMessage || 'Edit anything below, then click Confirm to save.'}
              </CardDescription>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <Button type="button" variant="outline" size="sm" onClick={handleDiscard}>
                Discard
              </Button>
              <Button type="button" size="sm" onClick={handleConfirmSave} disabled={isSaving}>
                {isSaving ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Check className="h-3.5 w-3.5" />
                )}
                Confirm & Save
              </Button>
            </div>
          </CardHeader>

          <CardContent className="space-y-4">
            {cleanedSummary && (
              <div className="rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3.5 py-2.5 text-sm text-slate-700 dark:text-slate-300">
                <span className="font-medium text-slate-900 dark:text-slate-100">Cleaned summary: </span>
                {cleanedSummary}
              </div>
            )}

            <div className="space-y-2.5">
              {drafts.map((draft) => (
                <div
                  key={draft.id}
                  className="flex flex-col gap-3 rounded-lg border border-slate-200 dark:border-slate-800 p-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex items-start gap-2.5 min-w-0 flex-1">
                    <button
                      type="button"
                      aria-label={draft.starred ? 'Unstar task' : 'Star task'}
                      onClick={() => updateDraft(draft.id, { starred: !draft.starred })}
                      className="mt-0.5 rounded p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                    >
                      <Star
                        className={cn(
                          'h-4 w-4',
                          draft.starred ? 'fill-amber-400 text-amber-500' : 'text-slate-400',
                        )}
                      />
                    </button>

                    <div className="min-w-0 flex-1">
                      <input
                        type="text"
                        value={draft.title}
                        onChange={(e) => updateDraft(draft.id, { title: e.target.value })}
                        className="w-full bg-transparent text-sm font-medium text-slate-900 dark:text-slate-100 focus:outline-none focus:underline"
                        aria-label="Cleaned task title"
                      />
                      {draft.notes && (
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{draft.notes}</p>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pl-7 sm:pl-0">
                    <label className="flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400">
                      <span>Time</span>
                      <input
                        type="time"
                        value={draft.scheduledTime ?? ''}
                        onChange={(e) =>
                          updateDraft(draft.id, { scheduledTime: e.target.value || null })
                        }
                        className="h-8 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 text-xs text-slate-800 dark:text-slate-200"
                      />
                    </label>

                    <label className="flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400">
                      <AlarmClock className="h-3.5 w-3.5" />
                      <input
                        type="time"
                        aria-label="Alarm time"
                        value={draft.alarmTime ?? ''}
                        onChange={(e) =>
                          updateDraft(draft.id, { alarmTime: e.target.value || null })
                        }
                        className="h-8 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 text-xs text-slate-800 dark:text-slate-200"
                      />
                    </label>

                    <select
                      aria-label="Task priority"
                      value={draft.priority}
                      onChange={(e) =>
                        updateDraft(draft.id, { priority: e.target.value as TaskPriority })
                      }
                      className="h-8 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 text-xs font-medium text-slate-700 dark:text-slate-200"
                    >
                      <option value="high">High</option>
                      <option value="medium">Medium</option>
                      <option value="low">Low</option>
                    </select>

                    <button
                      type="button"
                      aria-label="Remove cleaned task"
                      onClick={() => removeDraft(draft.id)}
                      className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-red-600 cursor-pointer"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
