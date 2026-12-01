import React from 'react';
import { Mic, MicOff } from 'lucide-react';
import { useVoiceInput } from '../hooks/useVoiceInput';
import type { SpeechLanguage } from '../types/trackflow';
import { cn } from './ui/cn';

interface VoiceMicButtonProps {
  onTranscript: (text: string) => void;
  className?: string;
  compact?: boolean;
}

const LANGUAGE_OPTIONS: Array<{ value: SpeechLanguage; label: string }> = [
  { value: 'en-US', label: 'EN' },
  { value: 'bn-BD', label: 'বাংলা' },
  { value: 'hi-IN', label: 'हिन्दी' },
];

export function VoiceMicButton({ onTranscript, className, compact = false }: VoiceMicButtonProps) {
  const {
    isSupported,
    isListening,
    language,
    setLanguage,
    interimText,
    error,
    toggleListening,
  } = useVoiceInput({ onTranscript });

  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <div className="flex items-center gap-1.5">
        <select
          aria-label="Voice input language"
          value={language}
          onChange={(e) => setLanguage(e.target.value as SpeechLanguage)}
          disabled={isListening}
          className="h-9 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 text-xs font-medium text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-60"
        >
          {LANGUAGE_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>

        <button
          type="button"
          onClick={toggleListening}
          disabled={!isSupported}
          title={
            !isSupported
              ? 'Voice input is not supported in this browser'
              : isListening
              ? 'Stop voice input'
              : 'Speak in English, Bangla, or Hindi'
          }
          className={cn(
            'inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed',
            isListening
              ? 'border-red-500 bg-red-50 text-red-700 dark:bg-red-950/60 dark:text-red-300'
              : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800',
          )}
        >
          {isListening ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
          {!compact && <span>{isListening ? 'Listening…' : 'Voice'}</span>}
        </button>
      </div>

      {isListening && interimText && (
        <p className="text-xs text-indigo-600 dark:text-indigo-400 truncate max-w-xs">
          “{interimText}”
        </p>
      )}
      {error && (
        <p className="text-xs text-red-600 dark:text-red-400" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
