import { useState, useEffect, useCallback } from 'react';
import type { ChatMessage } from '../types';

export interface ActiveEphemeralMessage extends ChatMessage {
  remainingMs: number;
  totalDurationMs: number;
}

export function useEphemeralMessages(defaultDurationMs = 10000) {
  const [messages, setMessages] = useState<ActiveEphemeralMessage[]>([]);

  const addMessage = useCallback(
    (msg: ChatMessage) => {
      setMessages((prev) => {
        if (
          prev.some(
            (m) =>
              m._id === msg._id ||
              (msg.clientMessageId && m.clientMessageId === msg.clientMessageId)
          )
        ) {
          return prev;
        }
        const now = Date.now();
        const expiresAtMs = msg.expiresAt
          ? new Date(msg.expiresAt).getTime()
          : now + defaultDurationMs;
        // Ensure at least a full countdown from reception if server clock slightly differs
        const effectiveExpiry = Math.max(expiresAtMs, now + defaultDurationMs);
        const remainingMs = Math.max(0, effectiveExpiry - now);

        return [
          ...prev,
          {
            ...msg,
            expiresAt: new Date(effectiveExpiry).toISOString(),
            remainingMs,
            totalDurationMs: defaultDurationMs,
          },
        ];
      });
    },
    [defaultDurationMs]
  );

  const markDelivered = useCallback((messageId: string) => {
    setMessages((prev) =>
      prev.map((m) =>
        m._id === messageId ? { ...m, deliveryStatus: 'delivered' } : m
      )
    );
  }, []);

  const clearMessages = useCallback(() => {
    setMessages([]);
  }, []);

  useEffect(() => {
    if (messages.length === 0) return;

    const interval = setInterval(() => {
      const now = Date.now();
      setMessages((prev) =>
        prev
          .map((m) => ({
            ...m,
            remainingMs: Math.max(0, new Date(m.expiresAt).getTime() - now),
          }))
          .filter((m) => m.remainingMs > 0)
      );
    }, 100);

    return () => clearInterval(interval);
  }, [messages.length]);

  return { messages, addMessage, markDelivered, clearMessages };
}
