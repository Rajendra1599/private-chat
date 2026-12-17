import { useEffect, useState, useCallback } from 'react';
import {
  Shield,
  Plus,
  Copy,
  Check,
  Share2,
  Sun,
  Moon,
  Search,
  History,
  MessageCircle,
  UserCheck,
  Clock,
  PhoneOff,
  Play,
  Sparkles,
  ExternalLink,
  KeyRound,
  LogOut,
  Eye,
  EyeOff,
  Loader2,
} from 'lucide-react';
import { ownerApi, OWNER_TOKEN_KEY } from '../services/api';
import { createRoleSocket } from '../services/socket';
import type { ChatSession } from '../types';
import { useTheme } from '../hooks/useTheme';
import { ChatWindow } from '../components/ChatWindow';
import { OwnerHistoryModal } from '../components/OwnerHistoryModal';
import { ProtectedImage } from '../components/ProtectedImage';

export function OwnerDashboard() {
  const { dark, toggleTheme } = useTheme();
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [inviteLinks, setInviteLinks] = useState<Record<string, string>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [creating, setCreating] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [historySessionId, setHistorySessionId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Admin Portal auth state
  const [authChecking, setAuthChecking] = useState(true);
  const [authenticated, setAuthenticated] = useState(false);
  const [requiresAccessKey, setRequiresAccessKey] = useState(false);
  const [accessKeyInput, setAccessKeyInput] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [unlocking, setUnlocking] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const fetchSessions = useCallback(async () => {
    try {
      const res = await ownerApi.get('/api/owner/sessions');
      setSessions(res.data.sessions || []);
    } catch {
      // ignore if not initialized yet
    }
  }, []);

  useEffect(() => {
    let active = true;
    async function checkStatus() {
      try {
        const res = await ownerApi.get('/api/owner/status');
        if (!active) return;
        setRequiresAccessKey(Boolean(res.data.requiresAccessKey));
        if (res.data.authenticated) {
          setAuthenticated(true);
        } else if (!res.data.requiresAccessKey) {
          const initRes = await ownerApi.post('/api/owner/init');
          if (initRes.data.ownerToken) {
            localStorage.setItem(OWNER_TOKEN_KEY, initRes.data.ownerToken);
          }
          if (active) setAuthenticated(true);
        }
      } catch {
        if (active) setErrorMsg('Unable to connect to backend server.');
      } finally {
        if (active) setAuthChecking(false);
      }
    }
    checkStatus();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!authenticated) return;
    fetchSessions();
    const socket = createRoleSocket('owner');
    socket.on('session-verified', () => fetchSessions());
    socket.on('start-chat', () => fetchSessions());
    socket.on('session-ended', () => fetchSessions());

    return () => {
      socket.disconnect();
    };
  }, [authenticated, fetchSessions]);

  const handleAdminUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessKeyInput.trim()) return;
    setUnlocking(true);
    setAuthError(null);
    try {
      const res = await ownerApi.post('/api/owner/init', {
        accessKey: accessKeyInput.trim(),
      });
      if (res.data.ownerToken) {
        localStorage.setItem(OWNER_TOKEN_KEY, res.data.ownerToken);
      }
      setAccessKeyInput('');
      setAuthenticated(true);
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ||
        'Invalid Admin Access Key';
      setAuthError(msg);
    } finally {
      setUnlocking(false);
    }
  };

  const handleAdminLogout = async () => {
    try {
      await ownerApi.post('/api/owner/logout');
    } catch {
      // ignore
    }
    localStorage.removeItem(OWNER_TOKEN_KEY);
    setAuthenticated(false);
    setSessions([]);
    setSelectedId(null);
  };

  const handleCreateSession = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setCreating(true);
    setErrorMsg(null);
    try {
      const res = await ownerApi.post('/api/session/create', {
        title: newTitle.trim() || 'Private Verified Chat',
      });
      if (res.data.ownerToken) {
        localStorage.setItem(OWNER_TOKEN_KEY, res.data.ownerToken);
      }
      const created: ChatSession = res.data.session;
      const url: string =
        res.data.invitationUrl ||
        `${window.location.origin}/invite/${res.data.invitationToken}`;

      setInviteLinks((prev) => ({ ...prev, [created.sessionId]: url }));
      setSessions((prev) => [created, ...prev]);
      setSelectedId(created.sessionId);
      setNewTitle('');
      setShowCreateModal(false);
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ||
        'Failed to create chat session';
      setErrorMsg(msg);
    } finally {
      setCreating(false);
    }
  };

  const handleCopyLink = async (sessionId: string) => {
    const link = inviteLinks[sessionId];
    if (!link) return;
    await navigator.clipboard.writeText(link);
    setCopiedId(sessionId);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleShareLink = async (sessionId: string, title: string) => {
    const link = inviteLinks[sessionId];
    if (!link) return;
    if (navigator.share) {
      try {
        await navigator.share({
          title: `PrivChat Invitation: ${title}`,
          text: 'Join my private face-verified chat:',
          url: link,
        });
      } catch {
        // user cancelled
      }
    } else {
      await handleCopyLink(sessionId);
    }
  };

  const handleStartChat = async (sessionId: string) => {
    try {
      await ownerApi.post('/api/session/start', { sessionId });
      await fetchSessions();
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ||
        'Could not start chat';
      setErrorMsg(msg);
    }
  };

  const handleEndSession = async (sessionId: string) => {
    try {
      await ownerApi.post('/api/session/end', {
        sessionId,
        reason: 'ended_by_owner',
      });
      await fetchSessions();
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ||
        'Could not end session';
      setErrorMsg(msg);
    }
  };

  const selectedSession = sessions.find((s) => s.sessionId === selectedId) || null;
  const filteredSessions = sessions.filter((s) =>
    s.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
    s.sessionId.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const statusBadge = (status: ChatSession['sessionStatus']) => {
    const styles: Record<string, string> = {
      pending: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300',
      verified: 'bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-300',
      active: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300',
      ended: 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-300',
      terminated: 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300',
      expired: 'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400',
    };
    return (
      <span
        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
          styles[status] || styles.pending
        }`}
      >
        {status}
      </span>
    );
  };

  if (authChecking) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-[#f0f2f5] dark:bg-[#111b21]">
        <Loader2 className="h-8 w-8 animate-spin text-emerald-600" />
      </div>
    );
  }

  if (!authenticated && requiresAccessKey) {
    return (
      <div className="flex min-h-screen w-screen items-center justify-center bg-gradient-to-br from-emerald-50 via-white to-teal-50 p-6 dark:from-[#0b141a] dark:via-[#111b21] dark:to-[#0b141a]">
        <div className="w-full max-w-md rounded-2xl border border-emerald-200/70 bg-white p-8 shadow-xl dark:border-emerald-900/40 dark:bg-[#202c33]">
          <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-600 text-white shadow-md">
            <KeyRound className="h-7 w-7" />
          </div>
          <h1 className="text-center text-2xl font-bold text-slate-900 dark:text-white">
            PrivChat Admin Portal
          </h1>
          <p className="mt-1.5 text-center text-xs text-slate-500 dark:text-slate-400">
            Enter your Admin Access Key to generate invitation links and manage all private chats.
          </p>

          <form onSubmit={handleAdminUnlock} className="mt-6 space-y-4">
            {authError && (
              <div className="rounded-xl bg-red-50 p-3 text-xs font-medium text-red-700 dark:bg-red-900/25 dark:text-red-300">
                {authError}
              </div>
            )}

            <div className="relative">
              <input
                type={showKey ? 'text' : 'password'}
                value={accessKeyInput}
                onChange={(e) => setAccessKeyInput(e.target.value)}
                placeholder="Enter Admin Access Key..."
                className="w-full rounded-xl border border-slate-300 bg-white py-3 pr-11 pl-4 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-[#111b21] dark:text-white"
              />
              <button
                type="button"
                onClick={() => setShowKey((s) => !s)}
                className="absolute top-3 right-3 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
              >
                {showKey ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
              </button>
            </div>

            <button
              type="submit"
              disabled={unlocking || !accessKeyInput.trim()}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-700 disabled:opacity-50"
            >
              {unlocking ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Shield className="h-4 w-4" />
              )}
              {unlocking ? 'Unlocking...' : 'Unlock Admin Portal'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-[#f0f2f5] text-slate-900 dark:bg-[#111b21] dark:text-slate-100">
      {/* Left Sidebar (Conversations / Sessions) */}
      <aside
        className={`${
          selectedSession ? 'hidden md:flex' : 'flex'
        } h-full w-full flex-col border-r border-slate-200 bg-white md:w-96 dark:border-slate-800 dark:bg-[#111b21]`}
      >
        {/* Sidebar Header */}
        <div className="flex items-center justify-between bg-[#f0f2f5] px-4 py-3 dark:bg-[#202c33]">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-sm">
              <Shield className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-bold tracking-tight">PrivChat Admin</h1>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Admin Portal • Ephemeral Chat
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            {requiresAccessKey && (
              <button
                onClick={handleAdminLogout}
                className="rounded-full p-2 text-slate-600 transition hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-700"
                title="Lock Admin Portal"
              >
                <LogOut className="h-4 w-4" />
              </button>
            )}
            <button
              onClick={toggleTheme}
              className="rounded-full p-2 text-slate-600 transition hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-700"
              title="Toggle theme"
            >
              {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <button
              onClick={() => setShowCreateModal(true)}
              className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-emerald-700"
            >
              <Plus className="h-4 w-4" />
              New Chat
            </button>
          </div>
        </div>

        {/* Search Bar */}
        <div className="border-b border-slate-100 p-2.5 dark:border-slate-800">
          <div className="relative">
            <Search className="absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search sessions..."
              className="w-full rounded-xl bg-[#f0f2f5] py-2 pr-3 pl-9 text-xs text-slate-800 placeholder-slate-400 focus:outline-none dark:bg-[#202c33] dark:text-slate-200"
            />
          </div>
        </div>

        {/* Session List */}
        <div className="flex-1 overflow-y-auto">
          {filteredSessions.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
              <MessageCircle className="mb-3 h-10 w-10 text-emerald-500/60" />
              <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                No private sessions yet
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Click &ldquo;New Chat&rdquo; to generate a secure, single-use invitation link.
              </p>
            </div>
          ) : (
            filteredSessions.map((sess) => {
              const active = sess.sessionId === selectedId;
              return (
                <button
                  key={sess.sessionId}
                  onClick={() => setSelectedId(sess.sessionId)}
                  className={`flex w-full items-center gap-3 border-b border-slate-100 px-4 py-3 text-left transition dark:border-slate-800/70 ${
                    active
                      ? 'bg-[#f0f2f5] dark:bg-[#2a3942]'
                      : 'hover:bg-slate-50 dark:hover:bg-[#202c33]/60'
                  }`}
                >
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-emerald-600/15 font-bold text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300">
                    {sess.title.charAt(0).toUpperCase()}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-semibold">
                        {sess.title}
                      </span>
                      {statusBadge(sess.sessionStatus)}
                    </div>
                    <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                      <span>
                        {sess.sessionStatus === 'active'
                          ? 'Conversation Active'
                          : sess.sessionStatus === 'pending'
                          ? 'Awaiting Recipient'
                          : 'Session Closed'}
                      </span>
                      <span>
                        {new Date(sess.createdAt).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </aside>

      {/* Main Right Panel */}
      <main
        className={`${
          selectedSession ? 'flex' : 'hidden md:flex'
        } h-full flex-1 flex-col`}
      >
        {!selectedSession ? (
          <div className="flex h-full flex-col items-center justify-center bg-[#f8f9fa] p-8 text-center dark:bg-[#222e35]">
            <div className="mb-5 flex h-20 w-20 items-center justify-center rounded-3xl bg-emerald-100 text-emerald-600 dark:bg-emerald-900/30 dark:text-emerald-400">
              <Sparkles className="h-10 w-10" />
            </div>
            <h2 className="text-2xl font-bold text-slate-900 dark:text-white">
              PrivChat Owner Dashboard
            </h2>
            <p className="mt-2 max-w-md text-sm text-slate-500 dark:text-slate-400">
              Create an invitation-only private chat. As soon as your recipient clicks the
              link, the conversation starts directly.
            </p>
            <button
              onClick={() => setShowCreateModal(true)}
              className="mt-6 inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-3 text-sm font-semibold text-white shadow-md transition hover:bg-emerald-700"
            >
              <Plus className="h-4 w-4" />
              Create New Chat Session
            </button>
          </div>
        ) : selectedSession.sessionStatus === 'active' ? (
          <div className="flex h-full flex-col">
            <ChatWindow
              key={selectedSession.sessionId}
              session={selectedSession}
              role="owner"
              onSessionEnded={() => fetchSessions()}
              onBackMobile={() => setSelectedId(null)}
            />
          </div>
        ) : (
          <div className="flex h-full flex-col overflow-y-auto bg-[#f8f9fa] p-6 sm:p-10 dark:bg-[#0b141a]">
            <div className="mx-auto w-full max-w-2xl space-y-6">
              <div className="flex items-center justify-between">
                <button
                  onClick={() => setSelectedId(null)}
                  className="text-xs font-semibold text-emerald-600 md:hidden"
                >
                  ← All Sessions
                </button>
                <div className="flex items-center gap-2">
                  {statusBadge(selectedSession.sessionStatus)}
                  <button
                    onClick={() => setHistorySessionId(selectedSession.sessionId)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-[#202c33] dark:text-slate-200"
                  >
                    <History className="h-3.5 w-3.5" />
                    History &amp; Verification
                  </button>
                </div>
              </div>

              {errorMsg && (
                <div className="rounded-xl bg-red-50 p-3 text-xs text-red-700 dark:bg-red-900/20 dark:text-red-300">
                  {errorMsg}
                </div>
              )}

              {/* Session Status Card */}
              <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-[#202c33]">
                <h2 className="text-xl font-bold text-slate-900 dark:text-white">
                  {selectedSession.title}
                </h2>
                <p className="mt-1 font-mono text-xs text-slate-400">
                  {selectedSession.sessionId}
                </p>

                <div className="mt-5 grid gap-3 sm:grid-cols-3">
                  <div className="rounded-xl bg-slate-50 p-3 dark:bg-[#111b21]">
                    <div className="flex items-center gap-1.5 text-xs text-slate-500">
                      <Clock className="h-3.5 w-3.5" />
                      Session Status
                    </div>
                    <p className="mt-1 text-sm font-semibold capitalize">
                      {selectedSession.sessionStatus}
                    </p>
                  </div>
                  <div className="rounded-xl bg-slate-50 p-3 dark:bg-[#111b21]">
                    <div className="flex items-center gap-1.5 text-xs text-slate-500">
                      <UserCheck className="h-3.5 w-3.5" />
                      Recipient Face
                    </div>
                    <p className="mt-1 text-sm font-semibold capitalize">
                      {selectedSession.verificationStatus}
                    </p>
                  </div>
                  <div className="rounded-xl bg-slate-50 p-3 dark:bg-[#111b21]">
                    <div className="flex items-center gap-1.5 text-xs text-slate-500">
                      <MessageCircle className="h-3.5 w-3.5" />
                      Stored Messages
                    </div>
                    <p className="mt-1 text-sm font-semibold">
                      {selectedSession.messageCount ?? 0}
                    </p>
                  </div>
                </div>

                {/* Invitation Link Box */}
                {inviteLinks[selectedSession.sessionId] &&
                  selectedSession.sessionStatus === 'pending' && (
                    <div className="mt-6 rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 dark:border-emerald-900/50 dark:bg-emerald-950/30">
                      <p className="mb-2 text-xs font-semibold text-emerald-800 dark:text-emerald-300">
                        Single-Use Invitation Link (Share with Recipient)
                      </p>
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                        <input
                          type="text"
                          readOnly
                          value={inviteLinks[selectedSession.sessionId]}
                          className="flex-1 rounded-lg border border-emerald-200 bg-white px-3 py-2 font-mono text-xs text-slate-700 dark:border-slate-700 dark:bg-[#111b21] dark:text-slate-200"
                        />
                        <div className="flex gap-2">
                          <button
                            onClick={() => handleCopyLink(selectedSession.sessionId)}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                          >
                            {copiedId === selectedSession.sessionId ? (
                              <>
                                <Check className="h-3.5 w-3.5" /> Copied
                              </>
                            ) : (
                              <>
                                <Copy className="h-3.5 w-3.5" /> Copy
                              </>
                            )}
                          </button>
                          <button
                            onClick={() =>
                              handleShareLink(
                                selectedSession.sessionId,
                                selectedSession.title
                              )
                            }
                            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-600 px-3 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 dark:text-emerald-300 dark:hover:bg-emerald-900/40"
                          >
                            <Share2 className="h-3.5 w-3.5" /> Share
                          </button>
                          <a
                            href={inviteLinks[selectedSession.sessionId]}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-[#111b21] dark:text-slate-300"
                            title="Open link in new tab"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                          </a>
                        </div>
                      </div>
                    </div>
                  )}

                {/* Recipient Captured Face Preview (shown to Owner before starting chat) */}
                {selectedSession.verification?.secureImageReference && (
                  <div className="mt-6 rounded-xl border border-sky-200 bg-sky-50/70 p-4 dark:border-sky-900/50 dark:bg-sky-950/25">
                    <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
                      <ProtectedImage
                        src={selectedSession.verification.secureImageReference}
                        alt="Recipient verification face"
                        role="owner"
                        className="h-32 w-32 shrink-0 rounded-xl border-2 border-emerald-500 object-cover shadow-md"
                      />
                      <div className="space-y-1.5">
                        <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">
                          <UserCheck className="h-3.5 w-3.5" />
                          Recipient Face Verified
                        </div>
                        <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                          Review the recipient&apos;s photo before starting the chat
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          Captured:{' '}
                          {new Date(
                            selectedSession.verification.consentTimestamp
                          ).toLocaleString()}
                          {' • '}
                          Liveness:{' '}
                          {selectedSession.verification.livenessChecked
                            ? 'Passed'
                            : 'Checked'}
                        </p>
                      </div>
                    </div>
                  </div>
                )}

                {/* Action Buttons */}
                <div className="mt-6 flex flex-wrap gap-3">
                  {selectedSession.verificationStatus === 'verified' &&
                    selectedSession.sessionStatus === 'verified' && (
                      <button
                        onClick={() => handleStartChat(selectedSession.sessionId)}
                        className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-700"
                      >
                        <Play className="h-4 w-4" />
                        Approve &amp; Start Chat
                      </button>
                    )}

                  {(selectedSession.sessionStatus === 'pending' ||
                    selectedSession.sessionStatus === 'verified') && (
                    <button
                      onClick={() => handleEndSession(selectedSession.sessionId)}
                      className="inline-flex items-center gap-2 rounded-xl border border-red-300 bg-red-50 px-4 py-2.5 text-sm font-semibold text-red-700 transition hover:bg-red-100 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300"
                    >
                      <PhoneOff className="h-4 w-4" />
                      End Chat Session
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Create New Chat Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <form
            onSubmit={handleCreateSession}
            className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl dark:bg-[#202c33]"
          >
            <h3 className="text-lg font-bold text-slate-900 dark:text-white">
              Create Private Chat
            </h3>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Generates a secure single-use invitation link. The conversation starts
              immediately when the recipient opens the link.
            </p>
            <div className="mt-4">
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Session Title
              </label>
              <input
                type="text"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="e.g. Confidential Sync"
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-[#111b21] dark:text-white"
              />
            </div>
            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="rounded-xl px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={creating}
                className="rounded-xl bg-emerald-600 px-5 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {creating ? 'Generating...' : 'Generate Invitation Link'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Owner History & Verification Images Modal */}
      {historySessionId && (
        <OwnerHistoryModal
          sessionId={historySessionId}
          onClose={() => setHistorySessionId(null)}
        />
      )}
    </div>
  );
}
