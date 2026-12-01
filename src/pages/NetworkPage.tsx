import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Clock,
  Mail,
  MessageSquare,
  Search,
  Send,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '../components/ui/Button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/Card';
import { Input } from '../components/ui/Input';
import { cn } from '../components/ui/cn';
import { useTrackFlow } from '../context/TrackFlowContext';
import type { WorkloadStatus } from '../types/trackflow';
import { buildConversationId, filterAvailableUsers } from '../utils/networkDirectory';
import { getWorkloadLabel } from '../utils/workload';

type NetworkTab = 'people' | 'messaging';

function statusTextColor(status: WorkloadStatus): string {
  if (status === 'free') return 'text-emerald-600 dark:text-emerald-400';
  if (status === 'medium') return 'text-amber-600 dark:text-amber-400';
  return 'text-red-600 dark:text-red-400';
}

function statusBarColor(status: WorkloadStatus): string {
  if (status === 'free') return 'bg-emerald-500';
  if (status === 'medium') return 'bg-amber-500';
  return 'bg-red-500';
}

function formatMessageTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

export function NetworkPage() {
  const {
    currentUser,
    networkPeople,
    networkWorkloads,
    networkRequests,
    incomingNetworkRequests,
    outgoingNetworkRequests,
    directMessages,
    publicProfiles,
    findRegisteredUserByEmail,
    sendNetworkRequest,
    acceptNetworkRequest,
    declineNetworkRequest,
    cancelNetworkRequest,
    removeNetworkPerson,
    sendDirectMessage,
  } = useTrackFlow();

  const [activeTab, setActiveTab] = useState<NetworkTab>('people');

  // Tab 1: Find & Request existing users
  const [emailQuery, setEmailQuery] = useState('');
  const [emailLookupError, setEmailLookupError] = useState<string | null>(null);
  const [isLookingUpEmail, setIsLookingUpEmail] = useState(false);
  const [directorySearch, setDirectorySearch] = useState('');
  const [sendingUserId, setSendingUserId] = useState<string | null>(null);

  // Tab 2: Messaging & Requests
  const [selectedContactUid, setSelectedContactUid] = useState<string | null>(null);
  const [messageDraft, setMessageDraft] = useState('');
  const [isSendingMsg, setIsSendingMsg] = useState(false);
  const [processingReqId, setProcessingReqId] = useState<string | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  const freeCount = networkWorkloads.filter((p) => p.workloadStatus === 'free').length;
  const mediumCount = networkWorkloads.filter((p) => p.workloadStatus === 'medium').length;
  const busyCount = networkWorkloads.filter((p) => p.workloadStatus === 'busy').length;

  const directoryUsers = useMemo(() => {
    return filterAvailableUsers({
      profiles: publicProfiles,
      currentUserId: currentUser?.id ?? '',
      existingNetworkPeople: networkPeople,
      networkRequests,
      searchQuery: directorySearch,
    });
  }, [publicProfiles, currentUser?.id, networkPeople, networkRequests, directorySearch]);

  const messagableContacts = useMemo(() => {
    return networkWorkloads.filter((p): p is typeof p & { linkedUserId: string } =>
      Boolean(p.linkedUserId && p.linkedUserId !== currentUser?.id),
    );
  }, [networkWorkloads, currentUser?.id]);

  useEffect(() => {
    if (messagableContacts.length === 0) {
      setSelectedContactUid(null);
      return;
    }
    if (!selectedContactUid || !messagableContacts.some((c) => c.linkedUserId === selectedContactUid)) {
      setSelectedContactUid(messagableContacts[0].linkedUserId);
    }
  }, [messagableContacts, selectedContactUid]);

  const activeContact = useMemo(
    () => messagableContacts.find((c) => c.linkedUserId === selectedContactUid) ?? null,
    [messagableContacts, selectedContactUid],
  );

  const activeConversationMessages = useMemo(() => {
    if (!currentUser?.id || !activeContact?.linkedUserId) return [];
    const convoId = buildConversationId(currentUser.id, activeContact.linkedUserId);
    return directMessages.filter((m) => m.conversationId === convoId);
  }, [currentUser?.id, activeContact?.linkedUserId, directMessages]);

  useEffect(() => {
    if (activeTab === 'messaging') {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [activeTab, activeConversationMessages.length, selectedContactUid]);

  const handleFindAndRequestByEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = emailQuery.trim().toLowerCase();
    if (!cleanEmail) {
      setEmailLookupError('Enter a registered TrackFlow user email.');
      return;
    }

    setEmailLookupError(null);
    setIsLookingUpEmail(true);
    try {
      const found = await findRegisteredUserByEmail(cleanEmail);
      if (!found) {
        const msg = 'No existing TrackFlow user found with that email.';
        setEmailLookupError(msg);
        toast.error(msg);
        return;
      }

      await sendNetworkRequest(found);
      toast.success(`Connection request sent to ${found.name}. Status: Pending.`);
      setEmailQuery('');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not send connection request.';
      setEmailLookupError(msg);
      toast.error(msg);
    } finally {
      setIsLookingUpEmail(false);
    }
  };

  const handleSendRequestFromDirectory = async (user: (typeof directoryUsers)[number]) => {
    setSendingUserId(user.id);
    try {
      await sendNetworkRequest({
        userId: user.id,
        name: user.name,
        roleLabel: user.roleLabel,
        skills: user.skills,
      });
      toast.success(`Connection request sent to ${user.name}.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not send connection request.');
    } finally {
      setSendingUserId(null);
    }
  };

  const handleAcceptRequest = async (reqId: string, senderName: string) => {
    setProcessingReqId(reqId);
    try {
      await acceptNetworkRequest(reqId);
      toast.success(`Perfect connection! You and ${senderName} are now in each other's Network.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not accept request.');
    } finally {
      setProcessingReqId(null);
    }
  };

  const handleDeclineRequest = async (reqId: string) => {
    setProcessingReqId(reqId);
    try {
      await declineNetworkRequest(reqId);
      toast.info('Connection request declined.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not decline request.');
    } finally {
      setProcessingReqId(null);
    }
  };

  const handleCancelRequest = async (reqId: string) => {
    setProcessingReqId(reqId);
    try {
      await cancelNetworkRequest(reqId);
      toast.info('Connection request canceled.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not cancel request.');
    } finally {
      setProcessingReqId(null);
    }
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeContact?.linkedUserId || !messageDraft.trim()) return;
    setIsSendingMsg(true);
    try {
      await sendDirectMessage(activeContact.linkedUserId, messageDraft);
      setMessageDraft('');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to send message.');
    } finally {
      setIsSendingMsg(false);
    }
  };

  const openChatWithPerson = (linkedUserId: string) => {
    setSelectedContactUid(linkedUserId);
    setActiveTab('messaging');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Network
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Connect with registered TrackFlow users, accept requests, and message teammates 1-on-1.
          </p>
        </div>

        {/* 2 Tabs: Add People vs Messaging & Requests */}
        <div
          role="tablist"
          aria-label="Network sections"
          className="inline-flex rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-1 self-start sm:self-auto"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'people'}
            onClick={() => setActiveTab('people')}
            className={cn(
              'inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs sm:text-sm font-medium transition-colors cursor-pointer whitespace-nowrap',
              activeTab === 'people'
                ? 'bg-indigo-600 text-white'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800',
            )}
          >
            <Users className="h-4 w-4" />
            <span>Add People ({networkWorkloads.length})</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'messaging'}
            onClick={() => setActiveTab('messaging')}
            className={cn(
              'inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs sm:text-sm font-medium transition-colors cursor-pointer whitespace-nowrap',
              activeTab === 'messaging'
                ? 'bg-indigo-600 text-white'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800',
            )}
          >
            <MessageSquare className="h-4 w-4" />
            <span>
              Messaging
              {incomingNetworkRequests.length > 0 ? ` (${incomingNetworkRequests.length} req)` : ''}
            </span>
          </button>
        </div>
      </div>

      {/* Workload Overview Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Card>
          <CardContent className="pt-4">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Connected People</p>
            <p className="mt-1 font-display text-2xl font-bold tabular-nums">{networkWorkloads.length}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-4">
            <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400">Free (0–40%)</p>
            <p className="mt-1 font-display text-2xl font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
              {freeCount}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-4">
            <p className="text-xs font-medium text-amber-600 dark:text-amber-400">Medium (41–70%)</p>
            <p className="mt-1 font-display text-2xl font-bold tabular-nums text-amber-600 dark:text-amber-400">
              {mediumCount}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-4">
            <p className="text-xs font-medium text-red-600 dark:text-red-400">Busy (71%+)</p>
            <p className="mt-1 font-display text-2xl font-bold tabular-nums text-red-600 dark:text-red-400">
              {busyCount}
            </p>
          </CardContent>
        </Card>
      </div>

      {activeTab === 'people' ? (
        <div className="space-y-6">
          {/* Add Existing TrackFlow User */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <UserPlus className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                Connect with Existing TrackFlow Users
              </CardTitle>
              <CardDescription>
                Send a connection request to a registered user. Once they accept, you are both added to each other&apos;s Network.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              <form onSubmit={handleFindAndRequestByEmail} className="space-y-2">
                <div className="flex flex-col gap-2.5 sm:flex-row">
                  <div className="relative flex-1">
                    <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <Input
                      type="email"
                      value={emailQuery}
                      onChange={(e) => {
                        setEmailQuery(e.target.value);
                        if (emailLookupError) setEmailLookupError(null);
                      }}
                      placeholder="Find registered user by email (e.g. teammate@gmail.com)"
                      aria-label="Registered user email"
                      className="pl-9"
                    />
                  </div>
                  <Button
                    type="submit"
                    disabled={isLookingUpEmail || !emailQuery.trim()}
                    className="shrink-0"
                  >
                    <UserPlus className="h-4 w-4" />
                    {isLookingUpEmail ? 'Sending…' : 'Send Request'}
                  </Button>
                </div>
                {emailLookupError && (
                  <p role="alert" className="text-xs text-red-600 dark:text-red-400">
                    {emailLookupError}
                  </p>
                )}
              </form>

              <div className="border-t border-slate-200 dark:border-slate-800 pt-4 space-y-3">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Registered Users Directory ({directoryUsers.length})
                  </p>
                  <div className="relative w-full sm:w-72">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                    <Input
                      value={directorySearch}
                      onChange={(e) => setDirectorySearch(e.target.value)}
                      placeholder="Filter by name, role, or skill..."
                      aria-label="Filter registered users"
                      className="h-9 pl-8 text-xs"
                    />
                  </div>
                </div>

                {directoryUsers.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-slate-200 dark:border-slate-800 px-4 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                    {directorySearch.trim()
                      ? 'No registered TrackFlow users match that search.'
                      : 'No other discoverable TrackFlow users found yet. Invite teammates to sign in, or look them up by exact email above.'}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                    {directoryUsers.map((user) => (
                      <div
                        key={user.id}
                        className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40 px-3.5 py-3"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex items-center gap-2">
                            <p className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                              {user.name}
                            </p>
                            <span
                              className={cn(
                                'text-[11px] font-semibold tabular-nums shrink-0',
                                statusTextColor(user.workloadStatus),
                              )}
                            >
                              {user.workloadPct}% {getWorkloadLabel(user.workloadStatus)}
                            </span>
                          </div>
                          <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                            {user.roleLabel}
                            {user.skills.length > 0 ? ` · ${user.skills.slice(0, 3).join(', ')}` : ''}
                          </p>
                        </div>

                        {user.connectionState === 'connected' ? (
                          <span className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 px-2.5 py-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-300 shrink-0">
                            <Check className="h-3.5 w-3.5" />
                            Connected
                          </span>
                        ) : user.connectionState === 'pending_outgoing' ? (
                          <span className="inline-flex items-center gap-1 rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 px-2.5 py-1.5 text-xs font-medium text-amber-700 dark:text-amber-300 shrink-0">
                            <Clock className="h-3.5 w-3.5" />
                            Pending
                          </span>
                        ) : user.connectionState === 'pending_incoming' && user.pendingRequestId ? (
                          <Button
                            type="button"
                            size="sm"
                            disabled={processingReqId === user.pendingRequestId}
                            onClick={() => void handleAcceptRequest(user.pendingRequestId!, user.name)}
                            aria-label={`Accept ${user.name}'s request`}
                            className="shrink-0"
                          >
                            <Check className="h-3.5 w-3.5" />
                            Accept
                          </Button>
                        ) : (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={sendingUserId === user.id}
                            onClick={() => void handleSendRequestFromDirectory(user)}
                            aria-label={`Add ${user.name} to Network`}
                            className="shrink-0"
                          >
                            <UserPlus className="h-3.5 w-3.5" />
                            {sendingUserId === user.id ? 'Sending…' : 'Add'}
                          </Button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </CardContent>
          </Card>

          {/* Connected People List */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Users className="h-4 w-4 text-slate-500" />
                Your Network ({networkWorkloads.length})
              </CardTitle>
            </CardHeader>
            <CardContent>
              {networkWorkloads.length === 0 ? (
                <div className="rounded-lg border border-dashed border-slate-200 dark:border-slate-800 py-10 text-center text-sm text-slate-500 dark:text-slate-400">
                  Your Network is empty. Send a connection request above or accept an incoming request in the Messaging tab.
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {networkWorkloads.map((person) => (
                    <div
                      key={person.personId}
                      className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex items-center gap-1.5">
                            <p className="font-display text-base font-semibold text-slate-900 dark:text-slate-100 truncate">
                              {person.name}
                            </p>
                            {person.linkedUserId && (
                              <span
                                title="Connected TrackFlow user"
                                className="inline-flex items-center text-indigo-600 dark:text-indigo-400 shrink-0"
                              >
                                <UserCheck className="h-3.5 w-3.5" />
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                            {person.roleLabel}
                            {person.email ? ` · ${person.email}` : ''}
                          </p>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          {person.linkedUserId && (
                            <button
                              type="button"
                              aria-label={`Message ${person.name}`}
                              onClick={() => openChatWithPerson(person.linkedUserId!)}
                              className="rounded-lg p-1.5 text-slate-500 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 hover:text-indigo-600 cursor-pointer"
                            >
                              <MessageSquare className="h-4 w-4" />
                            </button>
                          )}
                          <button
                            type="button"
                            aria-label={`Remove ${person.name}`}
                            onClick={() => void removeNetworkPerson(person.personId)}
                            className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 dark:hover:bg-red-950/40 hover:text-red-600 cursor-pointer"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>

                      {person.skills.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {person.skills.slice(0, 5).map((skill) => (
                            <span
                              key={skill}
                              className="rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-2 py-0.5 text-[11px] text-slate-600 dark:text-slate-300"
                            >
                              {skill}
                            </span>
                          ))}
                        </div>
                      )}

                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-slate-500 dark:text-slate-400 tabular-nums">
                            {person.totalActiveTasks} active ({person.personalTaskCount} personal +{' '}
                            {person.projectTaskCount} project)
                          </span>
                          <span
                            className={cn(
                              'font-semibold tabular-nums',
                              statusTextColor(person.workloadStatus),
                            )}
                          >
                            {person.workloadPct}% {getWorkloadLabel(person.workloadStatus)}
                          </span>
                        </div>
                        <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                          <div
                            className={cn('h-full transition-all', statusBarColor(person.workloadStatus))}
                            style={{ width: `${person.workloadPct}%` }}
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      ) : (
        /* Tab 2: Left = 1-on-1 Direct Messaging, Right = Requests */
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
          {/* Left / Main: Person-to-Person Messaging */}
          <Card className="lg:col-span-8">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <MessageSquare className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                Direct Messages
              </CardTitle>
              <CardDescription>
                Person-to-person messaging with people connected in your Network.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {messagableContacts.length === 0 ? (
                <div className="rounded-lg border border-dashed border-slate-200 dark:border-slate-800 px-4 py-12 text-center space-y-3">
                  <p className="text-sm text-slate-500 dark:text-slate-400">
                    Connect with a teammate first to start person-to-person messaging.
                  </p>
                  <Button type="button" variant="outline" size="sm" onClick={() => setActiveTab('people')}>
                    Find People in Directory
                  </Button>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
                  {/* Contact List */}
                  <div className="md:col-span-4 space-y-1.5 border-b md:border-b-0 md:border-r border-slate-200 dark:border-slate-800 pb-3 md:pb-0 md:pr-3 max-h-60 md:max-h-[420px] overflow-y-auto">
                    {messagableContacts.map((contact) => {
                      const isSelected = contact.linkedUserId === selectedContactUid;
                      const convoId = currentUser?.id
                        ? buildConversationId(currentUser.id, contact.linkedUserId)
                        : '';
                      const lastMsg = [...directMessages]
                        .reverse()
                        .find((m) => m.conversationId === convoId);

                      return (
                        <button
                          key={contact.personId}
                          type="button"
                          onClick={() => setSelectedContactUid(contact.linkedUserId)}
                          className={cn(
                            'w-full rounded-xl px-3 py-2.5 text-left transition-colors cursor-pointer border',
                            isSelected
                              ? 'border-indigo-200 dark:border-indigo-900 bg-indigo-50/80 dark:bg-indigo-950/40'
                              : 'border-transparent hover:bg-slate-100/80 dark:hover:bg-slate-800/60',
                          )}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                              {contact.name}
                            </span>
                            <span
                              className={cn(
                                'text-[10px] font-semibold tabular-nums shrink-0',
                                statusTextColor(contact.workloadStatus),
                              )}
                            >
                              {getWorkloadLabel(contact.workloadStatus)}
                            </span>
                          </div>
                          <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                            {lastMsg ? lastMsg.text : contact.roleLabel}
                          </p>
                        </button>
                      );
                    })}
                  </div>

                  {/* Conversation Thread */}
                  <div className="md:col-span-8 flex flex-col h-[380px] sm:h-[420px]">
                    {activeContact ? (
                      <>
                        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
                          <div className="min-w-0">
                            <p className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                              {activeContact.name}
                            </p>
                            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                              {activeContact.roleLabel} · {activeContact.workloadPct}%{' '}
                              {getWorkloadLabel(activeContact.workloadStatus)}
                            </p>
                          </div>
                          <span className="inline-flex items-center gap-1 rounded-md border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300 shrink-0">
                            <UserCheck className="h-3 w-3" />
                            Connected
                          </span>
                        </div>

                        <div className="flex-1 overflow-y-auto py-3 space-y-2.5 pr-1">
                          {activeConversationMessages.length === 0 ? (
                            <div className="h-full flex items-center justify-center text-center px-4">
                              <p className="text-xs text-slate-500 dark:text-slate-400">
                                No messages yet. Say hello to {activeContact.name}!
                              </p>
                            </div>
                          ) : (
                            activeConversationMessages.map((msg) => {
                              const isMine = msg.senderId === currentUser?.id;
                              return (
                                <div
                                  key={msg.id}
                                  className={cn(
                                    'flex flex-col max-w-[82%]',
                                    isMine ? 'ml-auto items-end' : 'mr-auto items-start',
                                  )}
                                >
                                  <div
                                    className={cn(
                                      'rounded-2xl px-3.5 py-2 text-sm leading-relaxed break-words',
                                      isMine
                                        ? 'bg-indigo-600 text-white rounded-br-sm'
                                        : 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-bl-sm',
                                    )}
                                  >
                                    {msg.text}
                                  </div>
                                  <span className="mt-1 px-1 text-[10px] text-slate-400 tabular-nums">
                                    {isMine ? 'You' : msg.senderName} · {formatMessageTime(msg.createdAt)}
                                  </span>
                                </div>
                              );
                            })
                          )}
                          <div ref={chatEndRef} />
                        </div>

                        <form
                          onSubmit={handleSendMessage}
                          className="pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center gap-2"
                        >
                          <Input
                            value={messageDraft}
                            onChange={(e) => setMessageDraft(e.target.value)}
                            placeholder={`Message ${activeContact.name}...`}
                            aria-label={`Message ${activeContact.name}`}
                            maxLength={2000}
                          />
                          <Button
                            type="submit"
                            disabled={isSendingMsg || !messageDraft.trim()}
                            aria-label="Send direct message"
                            className="shrink-0"
                          >
                            <Send className="h-4 w-4" />
                            Send
                          </Button>
                        </form>
                      </>
                    ) : null}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Right: Connection Requests */}
          <div className="lg:col-span-4 space-y-4">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center justify-between gap-2 text-base">
                  <span className="flex items-center gap-2">
                    <UserPlus className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                    Connection Requests
                  </span>
                  <span className="text-xs font-mono font-semibold text-indigo-600 dark:text-indigo-400 tabular-nums">
                    {incomingNetworkRequests.length}
                  </span>
                </CardTitle>
                <CardDescription>
                  Accept to connect both of you in each other&apos;s Network.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {incomingNetworkRequests.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-slate-200 dark:border-slate-800 px-3 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                    No incoming connection requests right now.
                  </div>
                ) : (
                  incomingNetworkRequests.map((req) => (
                    <div
                      key={req.id}
                      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-3.5 space-y-3"
                    >
                      <div className="min-w-0">
                        <p className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {req.senderName}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                          {req.senderRoleLabel} · wants to connect
                        </p>
                        {req.senderSkills.length > 0 && (
                          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {req.senderSkills.slice(0, 3).join(', ')}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        <Button
                          type="button"
                          size="sm"
                          disabled={processingReqId === req.id}
                          onClick={() => void handleAcceptRequest(req.id, req.senderName)}
                          aria-label={`Accept connection from ${req.senderName}`}
                          className="flex-1"
                        >
                          <Check className="h-3.5 w-3.5" />
                          Accept
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={processingReqId === req.id}
                          onClick={() => void handleDeclineRequest(req.id)}
                          aria-label={`Decline connection from ${req.senderName}`}
                        >
                          <X className="h-3.5 w-3.5" />
                          Decline
                        </Button>
                      </div>
                    </div>
                  ))
                )}

                {/* Pending Sent Requests */}
                {outgoingNetworkRequests.length > 0 && (
                  <div className="border-t border-slate-200 dark:border-slate-800 pt-3 space-y-2.5">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Pending Sent ({outgoingNetworkRequests.length})
                    </p>
                    {outgoingNetworkRequests.map((req) => (
                      <div
                        key={req.id}
                        className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-slate-800 dark:text-slate-200 truncate">
                            {req.receiverName}
                          </p>
                          <p className="text-[11px] text-amber-600 dark:text-amber-400 flex items-center gap-1">
                            <Clock className="h-3 w-3" />
                            Pending
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleCancelRequest(req.id)}
                          disabled={processingReqId === req.id}
                          aria-label={`Cancel request to ${req.receiverName}`}
                          className="text-xs text-slate-500 hover:text-red-600 dark:text-slate-400 dark:hover:text-red-400 cursor-pointer px-2 py-1"
                        >
                          Cancel
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
