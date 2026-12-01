import React, { useEffect, useState } from 'react';
import { Check, Plus, Sparkles, User, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '../components/ui/Button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/Card';
import { Input } from '../components/ui/Input';
import { useTrackFlow } from '../context/TrackFlowContext';

const SUGGESTED_SKILLS = [
  'React',
  'TypeScript',
  'UX Design',
  'UI Design',
  'Node.js',
  'QA Testing',
  'Product Management',
  'API Integration',
];

const GENDER_OPTIONS = [
  { value: '', label: 'Prefer not to say' },
  { value: 'Male', label: 'Male' },
  { value: 'Female', label: 'Female' },
  { value: 'Non-binary', label: 'Non-binary' },
  { value: 'Other', label: 'Other' },
];

export function ProfilePage() {
  const { currentUser, selfWorkload, updateProfile } = useTrackFlow();

  const [name, setName] = useState(currentUser?.name ?? '');
  const [roleLabel, setRoleLabel] = useState(currentUser?.roleLabel ?? '');
  const [ageInput, setAgeInput] = useState(
    currentUser?.age != null ? String(currentUser.age) : '',
  );
  const [gender, setGender] = useState(currentUser?.gender ?? '');
  const [skills, setSkills] = useState<string[]>(currentUser?.skills ?? []);
  const [skillInput, setSkillInput] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!currentUser) return;
    setName(currentUser.name);
    setRoleLabel(currentUser.roleLabel ?? '');
    setAgeInput(currentUser.age != null ? String(currentUser.age) : '');
    setGender(currentUser.gender ?? '');
    setSkills(currentUser.skills ?? []);
  }, [currentUser]);

  const handleAddSkill = (rawSkill: string) => {
    const cleaned = rawSkill.trim();
    if (!cleaned) return;
    if (skills.length >= 10) {
      toast.error('You can save up to 10 skills.');
      return;
    }
    if (skills.some((s) => s.toLowerCase() === cleaned.toLowerCase())) {
      setSkillInput('');
      return;
    }
    setSkills((prev) => [...prev, cleaned.slice(0, 40)]);
    setSkillInput('');
  };

  const handleRemoveSkill = (skillToRemove: string) => {
    setSkills((prev) => prev.filter((s) => s !== skillToRemove));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      toast.error('Name cannot be empty.');
      return;
    }

    let parsedAge: number | null = null;
    if (ageInput.trim()) {
      const n = Number(ageInput.trim());
      if (!Number.isInteger(n) || n < 10 || n > 120) {
        toast.error('Please enter a valid age between 10 and 120.');
        return;
      }
      parsedAge = n;
    }

    setIsSaving(true);
    try {
      await updateProfile({
        name: trimmedName,
        age: parsedAge,
        gender: gender.trim() || null,
        roleLabel: roleLabel.trim() || 'Collaborator',
        skills,
      });
    } catch {
      toast.error('Could not save your profile.');
    } finally {
      setIsSaving(false);
    }
  };

  const remainingSuggestions = SUGGESTED_SKILLS.filter(
    (s) => !skills.some((existing) => existing.toLowerCase() === s.toLowerCase()),
  );

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
          Your Profile
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Keep your name, details, and skills up to date so collaborative projects can assign the right GTD tasks to you.
        </p>
      </div>

      <Card>
        <CardHeader className="flex flex-row items-center gap-3 space-y-0">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-400 shrink-0">
            <User className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <CardTitle className="truncate">{currentUser?.name ?? 'User'}</CardTitle>
            <CardDescription className="truncate">
              {currentUser?.email} · Current Workload {selfWorkload.workloadPct}%
            </CardDescription>
          </div>
        </CardHeader>

        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-5">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label
                  htmlFor="profile-name"
                  className="text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Full Name
                </label>
                <Input
                  id="profile-name"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Your name"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="profile-role"
                  className="text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Role / Specialty
                </label>
                <Input
                  id="profile-role"
                  value={roleLabel}
                  onChange={(e) => setRoleLabel(e.target.value)}
                  placeholder="e.g. Frontend Developer, UX Designer"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label
                  htmlFor="profile-age"
                  className="text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Age (optional)
                </label>
                <Input
                  id="profile-age"
                  type="number"
                  min={10}
                  max={120}
                  value={ageInput}
                  onChange={(e) => setAgeInput(e.target.value)}
                  placeholder="e.g. 26"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="profile-gender"
                  className="text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Gender (optional)
                </label>
                <select
                  id="profile-gender"
                  value={gender}
                  onChange={(e) => setGender(e.target.value)}
                  className="h-10 w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 px-3 text-sm text-slate-900 dark:text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                >
                  {GENDER_OPTIONS.map((opt) => (
                    <option key={opt.label} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="profile-skill-input"
                  className="text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Skills ({skills.length}/10)
                </label>
                <span className="inline-flex items-center gap-1 text-xs text-indigo-600 dark:text-indigo-400">
                  <Sparkles className="h-3 w-3" />
                  Used by Project AI &amp; GTD matching
                </span>
              </div>

              <div className="flex gap-2">
                <Input
                  id="profile-skill-input"
                  value={skillInput}
                  onChange={(e) => setSkillInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddSkill(skillInput);
                    }
                  }}
                  placeholder="Add a skill (e.g. React, Figma, QA)..."
                />
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => handleAddSkill(skillInput)}
                  disabled={!skillInput.trim() || skills.length >= 10}
                >
                  <Plus className="h-4 w-4" />
                  Add
                </Button>
              </div>

              {skills.length > 0 ? (
                <div className="flex flex-wrap gap-2 pt-1">
                  {skills.map((skill) => (
                    <span
                      key={skill}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 dark:border-indigo-900/70 bg-indigo-50 dark:bg-indigo-950/40 px-2.5 py-1 text-xs font-medium text-indigo-700 dark:text-indigo-300"
                    >
                      {skill}
                      <button
                        type="button"
                        onClick={() => handleRemoveSkill(skill)}
                        aria-label={`Remove skill ${skill}`}
                        className="rounded p-0.5 text-indigo-500 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 hover:text-indigo-800 cursor-pointer"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  No skills added yet. Add skills so Project AI knows what work suits you best.
                </p>
              )}

              {remainingSuggestions.length > 0 && skills.length < 10 && (
                <div className="space-y-1.5 pt-1">
                  <p className="text-[11px] font-medium uppercase tracking-wider text-slate-400 dark:text-slate-500">
                    Quick add
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {remainingSuggestions.slice(0, 6).map((suggestion) => (
                      <button
                        key={suggestion}
                        type="button"
                        onClick={() => handleAddSkill(suggestion)}
                        className="rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-2 py-1 text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        + {suggestion}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="flex items-center justify-end border-t border-slate-100 dark:border-slate-800 pt-4">
              <Button type="submit" disabled={isSaving || !name.trim()}>
                <Check className="h-4 w-4" />
                {isSaving ? 'Saving…' : 'Save Profile'}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
