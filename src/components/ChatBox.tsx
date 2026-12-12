import { MessageSquare, Send, X } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import type { ChatMessage } from '../../shared/types.ts';

interface ChatBoxProps {
  messages: ChatMessage[];
  chatOpen: boolean;
  touchMode: boolean;
  onOpenChat: () => void;
  onCloseChat: () => void;
  onSendMessage: (text: string) => void;
}

export const ChatBox: React.FC<ChatBoxProps> = ({
  messages,
  chatOpen,
  touchMode,
  onOpenChat,
  onCloseChat,
  onSendMessage,
}) => {
  const [draft, setDraft] = useState('');
  const [now, setNow] = useState(() => Date.now());
  const inputRef = useRef<HTMLInputElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 2000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (chatOpen) {
      window.setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [chatOpen]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages.length, chatOpen]);

  const visibleMessages = chatOpen
    ? messages.slice(-30)
    : messages.filter((m) => now - m.timestamp < 10000).slice(-5);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = draft.trim();
    if (clean) {
      onSendMessage(clean);
      setDraft('');
    }
    onCloseChat();
  };

  if (!chatOpen && visibleMessages.length === 0) {
    return null;
  }

  return (
    <div
      className={`fixed left-2.5 sm:left-3 z-20 w-[min(21rem,calc(100vw-1.25rem))] flex flex-col gap-1.5 pointer-events-auto ${
        touchMode ? 'bottom-48' : 'bottom-16'
      }`}
    >
      {chatOpen && (
        <div className="flex items-center justify-between px-3 py-1.5 rounded-t-lg bg-[rgba(12,16,22,0.94)] border border-b-0 border-white/12">
          <span className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-200">
            <MessageSquare className="w-3.5 h-3.5 text-sky-400" />
            Squad Chat
          </span>
          <button
            type="button"
            onClick={onCloseChat}
            className="p-0.5 rounded text-slate-400 hover:text-white"
            aria-label="Close chat"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {visibleMessages.length > 0 && (
        <div
          ref={scrollRef}
          onClick={!chatOpen ? onOpenChat : undefined}
          className={`px-3 py-2 space-y-1 overflow-y-auto text-xs border border-white/10 ${
            chatOpen
              ? 'max-h-48 bg-[rgba(12,16,22,0.92)] border-t-white/6'
              : 'max-h-32 rounded-lg bg-[rgba(12,16,22,0.72)] cursor-pointer'
          } ${chatOpen ? '' : 'rounded-lg'}`}
        >
          {visibleMessages.map((m) => (
            <div key={m.id} className="leading-snug break-words">
              {m.system ? (
                <span className="text-[11px] text-slate-400 italic">{m.text}</span>
              ) : (
                <>
                  <span
                    className="font-semibold mr-1.5"
                    style={{ color: m.senderColor || '#f59e0b' }}
                  >
                    {m.senderName}:
                  </span>
                  <span className="text-slate-100">{m.text}</span>
                </>
              )}
            </div>
          ))}
        </div>
      )}

      {chatOpen && (
        <form
          onSubmit={handleSubmit}
          className="flex items-center gap-1.5 p-1.5 rounded-b-lg bg-[rgba(12,16,22,0.94)] border border-t-0 border-white/12"
        >
          <input
            ref={inputRef}
            type="text"
            maxLength={160}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                onCloseChat();
              }
            }}
            placeholder="Message squad... (Enter to send)"
            className="flex-1 min-w-0 px-2.5 py-1.5 rounded bg-[#0b0f15] border border-white/10 text-xs text-slate-100 focus:outline-none focus:border-sky-400"
          />
          <button
            type="submit"
            className="p-1.5 rounded bg-sky-500 hover:bg-sky-400 text-slate-950 shrink-0"
            aria-label="Send message"
          >
            <Send className="w-3.5 h-3.5" />
          </button>
        </form>
      )}
    </div>
  );
};
