import { useEffect, useRef, useState } from 'react';
import { Socket } from 'socket.io-client';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Send,
  ImagePlus,
  Smile,
  Check,
  CheckCheck,
  PhoneOff,
  ShieldAlert,
  Wifi,
  WifiOff,
  Timer,
  X,
  Lock,
  UploadCloud,
} from 'lucide-react';
import type { ChatMessage, ChatSession, Role } from '../types';
import { ownerApi, recipientApi } from '../services/api';
import { createRoleSocket } from '../services/socket';
import { useEphemeralMessages } from '../hooks/useEphemeralMessages';
import { saveLocalImage } from '../utils/localImageStore';
import { EmojiPicker } from './EmojiPicker';
import { ProtectedImage } from './ProtectedImage';
import { ThankYouScreen } from './ThankYouScreen';

interface ChatWindowProps {
  session: ChatSession;
  role: Role;
  onSessionEnded?: (reason?: string) => void;
  onBackMobile?: () => void;
}

export function ChatWindow({
  session,
  role,
  onSessionEnded,
  onBackMobile,
}: ChatWindowProps) {
  const api = role === 'owner' ? ownerApi : recipientApi;
  const displayDuration = session.messageDisplayDurationMs || 10000;
  const { messages, addMessage, markDelivered, clearMessages } =
    useEphemeralMessages(displayDuration);

  const [socketConnected, setSocketConnected] = useState(false);
  const [peerOnline, setPeerOnline] = useState(false);
  const [peerTyping, setPeerTyping] = useState(false);
  const [inputText, setInputText] = useState('');
  const [showEmoji, setShowEmoji] = useState(false);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [pendingPreview, setPendingPreview] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [dragging, setDragging] = useState(false);
  const [lightboxSrc, setLightboxSrc] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [viewportHeight, setViewportHeight] = useState<number | null>(null);

  // Session termination state
  const [ended, setEnded] = useState(
    session.sessionStatus === 'ended' || session.sessionStatus === 'terminated'
  );
  const [endReason, setEndReason] = useState<string | undefined>(
    session.terminationReason
  );

  const socketRef = useRef<Socket | null>(null);
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  // Connect Socket.IO and join session room
  useEffect(() => {
    if (ended) return;

    const socket = createRoleSocket(role);
    socketRef.current = socket;

    socket.on('connect', () => {
      setSocketConnected(true);
      socket.emit(
        'join-session',
        { sessionId: session.sessionId },
        (ack: { ok: boolean; error?: string; peerOnline?: boolean }) => {
          if (!ack?.ok && ack?.error) {
            setErrorBanner(ack.error);
          } else if (ack?.peerOnline) {
            setPeerOnline(true);
          }
        }
      );
    });

    socket.on('disconnect', () => {
      setSocketConnected(false);
    });

    socket.on('participant-online', () => {
      setPeerOnline(true);
    });

    socket.on('participant-disconnected', () => {
      setPeerOnline(false);
      setPeerTyping(false);
    });

    socket.on('typing', () => {
      setPeerTyping(true);
    });

    socket.on('stop-typing', () => {
      setPeerTyping(false);
    });

    const handleIncomingMessage = (msg: ChatMessage) => {
      addMessage(msg);
      // Automatically cache incoming images into Owner's local browser storage (IndexedDB)
      if (role === 'owner' && msg.messageType === 'image' && msg.imageReference) {
        ownerApi
          .get(msg.imageReference, { responseType: 'blob' })
          .then((res) =>
            saveLocalImage(
              msg.imageReference!,
              res.data as Blob,
              session.sessionId,
              msg.imageMeta?.originalName
            )
          )
          .catch(() => {});
      }
      if (msg.senderRole !== role) {
        socket.emit('message-delivered', {
          sessionId: session.sessionId,
          messageId: msg._id,
        });
      }
    };

    socket.on('receive-message', handleIncomingMessage);
    socket.on('image-received', handleIncomingMessage);

    socket.on('message-delivered', (data: { messageId: string }) => {
      markDelivered(data.messageId);
    });

    socket.on(
      'session-ended',
      (data: { sessionId: string; reason?: string }) => {
        if (data.sessionId === session.sessionId) {
          clearMessages();
          setEndReason(data.reason);
          setEnded(true);
          socket.disconnect();
          onSessionEnded?.(data.reason);
        }
      }
    );

    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, [
    session.sessionId,
    role,
    ended,
    addMessage,
    markDelivered,
    clearMessages,
    onSessionEnded,
  ]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  // Keep chat fitted above mobile virtual keyboard so header & messages stay visible
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;

    const handleViewportChange = () => {
      setViewportHeight(vv.height);
      if (window.scrollY !== 0) {
        window.scrollTo(0, 0);
      }
      setTimeout(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
      }, 60);
    };

    handleViewportChange();
    vv.addEventListener('resize', handleViewportChange);
    vv.addEventListener('scroll', handleViewportChange);
    return () => {
      vv.removeEventListener('resize', handleViewportChange);
      vv.removeEventListener('scroll', handleViewportChange);
    };
  }, []);

  const handleSendText = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (ended) return;
    if (pendingFile) {
      await handleSendPendingImage();
      return;
    }

    const trimmed = inputText.trim();
    if (!trimmed) return;

    const clientMessageId = `${role}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    setInputText('');
    setShowEmoji(false);
    socketRef.current?.emit('stop-typing', { sessionId: session.sessionId });

    if (socketRef.current?.connected) {
      socketRef.current.emit(
        'send-message',
        { sessionId: session.sessionId, text: trimmed, clientMessageId },
        (ack: { ok: boolean; message?: ChatMessage; error?: string }) => {
          if (ack?.ok && ack.message) {
            addMessage(ack.message);
          } else if (ack?.error) {
            setErrorBanner(ack.error);
          }
        }
      );
    } else {
      try {
        const res = await api.post('/api/message/send', {
          sessionId: session.sessionId,
          messageType: 'text',
          text: trimmed,
          clientMessageId,
        });
        addMessage(res.data.message);
      } catch (err: unknown) {
        const msg =
          (err as { response?: { data?: { error?: string } } })?.response?.data?.error ||
          'Failed to send message';
        setErrorBanner(msg);
      }
    }
  };

  const handleFileSelect = (file: File) => {
    const allowed = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
    if (!allowed.includes(file.type)) {
      setErrorBanner('Only JPG, JPEG, PNG, and WEBP images are supported.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setErrorBanner('Image exceeds the 5MB size limit.');
      return;
    }
    setPendingFile(file);
    const reader = new FileReader();
    reader.onload = () => setPendingPreview(reader.result as string);
    reader.readAsDataURL(file);
    setErrorBanner(null);
  };

  const clearPendingImage = () => {
    setPendingFile(null);
    setPendingPreview(null);
    setUploadProgress(null);
  };

  const handleSendPendingImage = async () => {
    if (!pendingFile || ended) return;

    const formData = new FormData();
    formData.append('sessionId', session.sessionId);
    formData.append('image', pendingFile);

    try {
      setUploadProgress(0);
      const uploadRes = await api.post('/api/upload/image', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
        onUploadProgress: (evt) => {
          if (evt.total) {
            setUploadProgress(Math.round((evt.loaded * 100) / evt.total));
          }
        },
      });

      const { imageReference, imageMeta } = uploadRes.data;
      const clientMessageId = `${role}_img_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const caption = inputText.trim() || undefined;
      setInputText('');
      clearPendingImage();

      if (socketRef.current?.connected) {
        socketRef.current.emit(
          'send-image',
          {
            sessionId: session.sessionId,
            imageReference,
            imageMeta,
            text: caption,
            clientMessageId,
          },
          (ack: { ok: boolean; message?: ChatMessage; error?: string }) => {
            if (ack?.ok && ack.message) {
              addMessage(ack.message);
            } else if (ack?.error) {
              setErrorBanner(ack.error);
            }
          }
        );
      } else {
        const res = await api.post('/api/message/send', {
          sessionId: session.sessionId,
          messageType: 'image',
          imageReference,
          imageMeta,
          text: caption,
          clientMessageId,
        });
        addMessage(res.data.message);
      }
    } catch (err: unknown) {
      setUploadProgress(null);
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ||
        'Image upload failed';
      setErrorBanner(msg);
    }
  };

  const handleEndSession = async () => {
    const reason = role === 'owner' ? 'ended_by_owner' : 'left_by_recipient';
    clearMessages();
    try {
      await api.post('/api/session/end', {
        sessionId: session.sessionId,
        reason,
      });
    } catch {
      socketRef.current?.emit('terminate-session', {
        sessionId: session.sessionId,
        reason,
      });
    }
    setEndReason(reason);
    setEnded(true);
    onSessionEnded?.(reason);
  };

  const handleInputChange = (val: string) => {
    setInputText(val);
    if (!socketRef.current?.connected) return;
    socketRef.current.emit('typing', { sessionId: session.sessionId });
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = setTimeout(() => {
      socketRef.current?.emit('stop-typing', { sessionId: session.sessionId });
    }, 1200);
  };

  if (ended) {
    return (
      <ThankYouScreen
        reason={endReason}
        showReturnButton={role === 'owner' && !!onBackMobile}
        onReturnHome={onBackMobile}
      />
    );
  }

  const peerName = role === 'owner' ? 'Recipient' : 'Chat Owner';

  return (
    <div
      style={viewportHeight ? { height: `${viewportHeight}px` } : undefined}
      className="relative flex h-full w-full flex-col overflow-hidden bg-[#efeae2] dark:bg-[#0b141a]"
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        const file = e.dataTransfer.files?.[0];
        if (file) handleFileSelect(file);
      }}
    >
      {/* Top Chat Header */}
      <div className="z-10 flex shrink-0 items-center justify-between border-b border-slate-200/80 bg-[#f0f2f5] px-4 py-3 dark:border-slate-800 dark:bg-[#202c33]">
        <div className="flex items-center gap-3">
          {onBackMobile && (
            <button
              onClick={onBackMobile}
              className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-200 md:hidden dark:text-slate-300 dark:hover:bg-slate-700"
            >
              ←
            </button>
          )}
          <div className="relative flex h-10 w-10 items-center justify-center rounded-full bg-emerald-600 font-semibold text-white">
            {peerName.charAt(0)}
            <span
              className={`absolute right-0 bottom-0 h-3 w-3 rounded-full border-2 border-[#f0f2f5] dark:border-[#202c33] ${
                peerOnline ? 'bg-emerald-400' : 'bg-slate-400'
              }`}
            />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                {session.title}
              </h2>
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">
                <Timer className="h-3 w-3" />
                {Math.round(displayDuration / 1000)}s Ephemeral
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {peerTyping ? (
                <span className="font-medium text-emerald-600 dark:text-emerald-400">
                  typing...
                </span>
              ) : peerOnline ? (
                `${peerName} • Online`
              ) : (
                `${peerName} • Waiting for connection`
              )}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {/* Connection status */}
          <span
            title={socketConnected ? 'Real-time connected' : 'Reconnecting...'}
            className={`hidden items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium sm:inline-flex ${
              socketConnected
                ? 'bg-emerald-100/80 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300'
                : 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300'
            }`}
          >
            {socketConnected ? (
              <Wifi className="h-3.5 w-3.5" />
            ) : (
              <WifiOff className="h-3.5 w-3.5" />
            )}
            {socketConnected ? 'Live' : 'Reconnecting'}
          </span>

          {/* End / Leave Chat */}
          <button
            type="button"
            onClick={handleEndSession}
            className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-red-700"
          >
            <PhoneOff className="h-3.5 w-3.5" />
            <span>{role === 'owner' ? 'End Chat' : 'Leave'}</span>
          </button>
        </div>
      </div>

      {/* Error Banner */}
      <AnimatePresence>
        {errorBanner && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            className="z-10 flex items-center justify-between bg-amber-500 px-4 py-2 text-xs font-medium text-slate-950"
          >
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 shrink-0" />
              <span>{errorBanner}</span>
            </div>
            <button onClick={() => setErrorBanner(null)} className="ml-2">
              <X className="h-4 w-4" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main Message Area */}
      <div className="chat-wallpaper relative min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-8">
        {/* Ephemeral notice */}
        <div className="mx-auto mb-4 flex max-w-md items-center justify-center gap-1.5 rounded-xl bg-amber-50/90 px-3 py-1.5 text-center text-[11px] font-medium text-amber-900 shadow-xs dark:bg-[#182229]/90 dark:text-amber-200">
          <Lock className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
          Messages disappear from this chat view after {Math.round(displayDuration / 1000)} seconds.
        </div>

        <div className="flex flex-col gap-2.5">
          <AnimatePresence initial={false}>
            {messages.map((msg) => {
              const isMine = msg.senderRole === role;
              const secondsLeft = (msg.remainingMs / 1000).toFixed(1);
              const pct = Math.max(
                0,
                Math.min(100, (msg.remainingMs / msg.totalDurationMs) * 100)
              );

              return (
                <motion.div
                  key={msg._id}
                  layout
                  initial={{ opacity: 0, y: 12, scale: 0.96 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.9, transition: { duration: 0.25 } }}
                  className={`flex ${isMine ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`relative max-w-[78%] overflow-hidden rounded-2xl px-3.5 py-2 shadow-sm sm:max-w-[65%] ${
                      isMine
                        ? 'rounded-tr-xs bg-[#d9fdd3] text-slate-900 dark:bg-[#005c4b] dark:text-white'
                        : 'rounded-tl-xs bg-white text-slate-900 dark:bg-[#202c33] dark:text-slate-100'
                    }`}
                  >
                    {msg.messageType === 'image' && msg.imageReference && (
                      <div className="mb-1.5 overflow-hidden rounded-lg">
                        <ProtectedImage
                          src={msg.imageReference}
                          alt={msg.imageMeta?.originalName || 'Shared image'}
                          role={role}
                          sessionId={session.sessionId}
                          downloadName={msg.imageMeta?.originalName}
                          showDownload={role === 'owner'}
                          onClick={() => setLightboxSrc(msg.imageReference!)}
                          className="max-h-64 w-full cursor-pointer rounded-lg object-cover transition hover:opacity-95"
                        />
                      </div>
                    )}

                    {msg.text && (
                      <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">
                        {msg.text}
                      </p>
                    )}

                    <div className="mt-1 flex items-center justify-end gap-2 text-[10px] opacity-75">
                      <span className="inline-flex items-center gap-0.5 font-mono font-semibold text-emerald-700 dark:text-emerald-300">
                        <Timer className="h-2.5 w-2.5" />
                        {secondsLeft}s
                      </span>
                      <span>
                        {new Date(msg.createdAt).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                      {isMine &&
                        (msg.deliveryStatus === 'delivered' ||
                        msg.deliveryStatus === 'read' ? (
                          <CheckCheck className="h-3.5 w-3.5 text-sky-500" />
                        ) : (
                          <Check className="h-3.5 w-3.5" />
                        ))}
                    </div>

                    {/* Bottom 10s countdown progress bar */}
                    <div
                      className="absolute right-0 bottom-0 left-0 h-0.5 bg-emerald-500/70 transition-all duration-100"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </motion.div>
              );
            })}
          </AnimatePresence>
          <div ref={messagesEndRef} />
        </div>
      </div>

      {/* Pending Image Preview Bar */}
      {pendingPreview && (
        <div className="flex items-center justify-between border-t border-slate-200 bg-slate-100 px-4 py-2.5 dark:border-slate-800 dark:bg-[#182229]">
          <div className="flex items-center gap-3">
            <img
              src={pendingPreview}
              alt="Preview"
              className="h-14 w-14 rounded-lg object-cover ring-1 ring-slate-300 dark:ring-slate-700"
            />
            <div>
              <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                {pendingFile?.name}
              </p>
              <p className="text-[11px] text-slate-500">
                {pendingFile ? `${(pendingFile.size / 1024).toFixed(1)} KB` : ''}
              </p>
              {uploadProgress !== null && (
                <div className="mt-1 h-1.5 w-36 overflow-hidden rounded-full bg-slate-300 dark:bg-slate-700">
                  <div
                    className="h-full bg-emerald-500 transition-all"
                    style={{ width: `${uploadProgress}%` }}
                  />
                </div>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={clearPendingImage}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Message Input Footer */}
      <form
        onSubmit={handleSendText}
        className="relative z-10 flex shrink-0 items-center gap-2 border-t border-slate-200/80 bg-[#f0f2f5] px-3 py-2.5 dark:border-slate-800 dark:bg-[#202c33]"
      >
        {showEmoji && (
          <div className="absolute bottom-16 left-3 z-30">
            <EmojiPicker
              onSelect={(emoji) => setInputText((prev) => prev + emoji)}
            />
          </div>
        )}

        <button
          type="button"
          onClick={() => setShowEmoji((s) => !s)}
          className="rounded-full p-2 text-slate-500 transition hover:bg-slate-200 dark:text-slate-400 dark:hover:bg-slate-700"
          title="Emoji"
        >
          <Smile className="h-5 w-5" />
        </button>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) handleFileSelect(file);
            e.target.value = '';
          }}
        />

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="rounded-full p-2 text-slate-500 transition hover:bg-slate-200 dark:text-slate-400 dark:hover:bg-slate-700"
          title="Share Image (JPG, PNG, WEBP)"
        >
          <ImagePlus className="h-5 w-5" />
        </button>

        <input
          type="text"
          value={inputText}
          onChange={(e) => handleInputChange(e.target.value)}
          onFocus={() => {
            setTimeout(() => {
              messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
            }, 150);
          }}
          placeholder={
            pendingFile
              ? 'Add an optional caption...'
              : 'Type a private message...'
          }
          className="flex-1 rounded-xl border border-transparent bg-white px-4 py-2.5 text-sm text-slate-900 placeholder-slate-400 focus:border-emerald-500 focus:outline-none dark:bg-[#2a3942] dark:text-white dark:placeholder-slate-400"
        />

        <button
          type="submit"
          disabled={!inputText.trim() && !pendingFile}
          className="flex h-10 w-10 items-center justify-center rounded-full bg-emerald-600 text-white shadow-sm transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-40"
          title="Send"
        >
          <Send className="h-4 w-4" />
        </button>
      </form>

      {/* Drag & Drop Overlay */}
      {dragging && (
        <div className="absolute inset-0 z-40 flex flex-col items-center justify-center bg-emerald-900/40 backdrop-blur-xs">
          <div className="rounded-2xl border-2 border-dashed border-white bg-emerald-800/90 px-8 py-6 text-center text-white shadow-2xl">
            <UploadCloud className="mx-auto mb-2 h-10 w-10" />
            <p className="text-base font-semibold">Drop image to share</p>
            <p className="text-xs opacity-80">JPG, JPEG, PNG, or WEBP up to 5MB</p>
          </div>
        </div>
      )}

      {/* Image Lightbox */}
      {lightboxSrc && (
        <div
          onClick={() => setLightboxSrc(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-6"
        >
          <button
            onClick={() => setLightboxSrc(null)}
            className="absolute top-4 right-4 rounded-full bg-white/15 p-2 text-white hover:bg-white/25"
          >
            <X className="h-6 w-6" />
          </button>
          <ProtectedImage
            src={lightboxSrc}
            alt="Full preview"
            role={role}
            className="max-h-[85vh] max-w-[90vw] rounded-xl object-contain"
          />
        </div>
      )}
    </div>
  );
}
