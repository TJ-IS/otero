import { ToolbarGroup, GlassButtonGroupItem } from '@/components/glass/toolbar';
import { overlayGlass } from '@/components/glass/materials';
import { Action, NoteField, Spinner } from '@/components/glass/actions';
import { DataGrid, GlassSymbol, Notice, TintLayer } from '@/components/glass/data';
import {
  GlassDialog,
  GlassDialogContent,
  GlassDialogClose,
  GlassDialogTitle,
  GlassDialogDescription,
  GlassDialogFooter,
} from '@/components/liquid-glass/glass-dialog';
import { GlassCard } from '@/components/liquid-glass/glass-card';
import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useScope } from './scope-provider';
import { getAuthToken } from '@/api/client';
import { useTranslation } from 'react-i18next';
import { useChat } from '@ai-sdk/react';
import { TextStreamChatTransport } from 'ai';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Sparkles, X, Send, Trash2, User } from 'lucide-react';
import { useIsMobile } from '@/hooks/useMediaQuery';
import { getChatPresets, clearChatHistory, loadChatHistory, saveChatHistory } from '@/lib/chat';

function messageText(message) {
  return message.parts
    .filter((p) => p.type === 'text')
    .map((p) => p.text)
    .join('');
}

function TypingDots() {
  return (
    <span className="chat-typing">
      <span className="chat-typing-dot" style={{ animationDelay: '-0.3s' }} />
      <span className="chat-typing-dot" style={{ animationDelay: '-0.15s' }} />
      <span className="chat-typing-dot" />
    </span>
  );
}

function BodyPortal({ children }) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  return mounted ? createPortal(children, document.body) : null;
}

const chatMarkdown = {
  table: ({ children }) => <DataGrid>{children}</DataGrid>,
};

function fitChatSheet(frame) {
  const sheet = frame?.closest('.chat-sheet');
  const viewport = window.visualViewport;
  if (!sheet || !viewport) return;
  function resize() {
    if (viewport.scale !== 1) return;
    sheet.style.setProperty('--chat-top', `${viewport.offsetTop}px`);
    sheet.style.setProperty('--chat-height', `${viewport.height}px`);
  }
  resize();
  viewport.addEventListener('resize', resize);
  viewport.addEventListener('scroll', resize);
  return () => {
    viewport.removeEventListener('resize', resize);
    viewport.removeEventListener('scroll', resize);
  };
}

function ChatBubble({ role, text, streaming }) {
  const { t } = useTranslation('item');
  const isUser = role === 'user';
  const isEmpty = !text;
  return (
    <article
      className="chat-message"
      data-role={isUser ? 'user' : 'assistant'}
      data-glass-host={isUser ? '' : undefined}
    >
      {isUser && <TintLayer />}
      <div className="chat-message-meta">
        {isUser ? <User className="size-3" /> : <Sparkles className="size-3" />}
        {isUser ? t('chat.you') : 'Otero'}
      </div>
      <div className="chat-message-body">
        {isEmpty ? (
          streaming ? (
            <TypingDots />
          ) : null
        ) : isUser ? (
          <span className="whitespace-pre-wrap break-words">{text}</span>
        ) : (
          <div className="chat-prose">
            <ReactMarkdown remarkPlugins={[remarkGfm]} components={chatMarkdown}>
              {text}
            </ReactMarkdown>
          </div>
        )}
        {streaming && !isEmpty && <span className="chat-streaming-caret" aria-hidden="true" />}
      </div>
    </article>
  );
}

export const ChatPanel = memo(function ChatPanel({ itemKey, open, setOpen }) {
  const { t } = useTranslation(['item', 'common']);
  const isMobile = useIsMobile();
  const [panelPresent, setPanelPresent] = useState(false);
  const [panelState, setPanelState] = useState('closed');
  const [input, setInput] = useState('');
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false);
  const scrollRef = useRef(null);
  const presets = getChatPresets(t);

  const { scope } = useScope();
  const transport = useRef(null);
  if (!transport.current || transport.current.itemKey !== itemKey) {
    transport.current = Object.assign(
      new TextStreamChatTransport({
        api: `/api/items/${itemKey}/chat?scope=${scope.code}`,
        headers: () => (getAuthToken() ? { Authorization: `Bearer ${getAuthToken()}` } : {}),
      }),
      { itemKey },
    );
  }

  const { messages, sendMessage, status, setMessages, stop, error, clearError } = useChat({
    id: itemKey,
    transport: transport.current,
    messages: loadChatHistory(itemKey),
  });

  const sending = status === 'submitted' || status === 'streaming';

  useEffect(() => {
    let frame;
    let closeTimer;

    if (open) {
      setPanelPresent(true);
      frame = requestAnimationFrame(() => setPanelState('open'));
    } else {
      setPanelState('closed');
      closeTimer = setTimeout(() => setPanelPresent(false), 220);
    }

    return () => {
      if (frame) cancelAnimationFrame(frame);
      if (closeTimer) clearTimeout(closeTimer);
    };
  }, [open]);

  useEffect(() => {
    setMessages(loadChatHistory(itemKey));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [itemKey]);

  useEffect(() => {
    saveChatHistory(itemKey, messages);
  }, [itemKey, messages]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, open, panelPresent, isMobile, error]);

  useEffect(() => () => stop(), [stop]);

  const send = useCallback(
    (text) => {
      const trimmed = text.trim();
      if (!trimmed || sending) return;
      sendMessage({ text: trimmed });
      setInput('');
    },
    [sending, sendMessage],
  );

  const handleSubmit = useCallback(
    (e) => {
      e.preventDefault();
      send(input);
    },
    [input, send],
  );

  const handleKeyDown = useCallback(
    (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
        e.preventDefault();
        send(input);
      }
    },
    [input, send],
  );

  const handleClear = useCallback(() => {
    clearChatHistory(itemKey);
    clearError();
    setMessages([]);
  }, [itemKey, setMessages, clearError]);

  const panelContent = (mobile = false) => (
    <div
      id="item-assistant-panel"
      ref={mobile ? fitChatSheet : undefined}
      className={mobile ? 'chat-frame chat-frame--mobile' : 'chat-frame'}
      data-state={mobile ? 'open' : panelState}
      aria-label={t('chat.assistant')}
    >
      <div className="chat-header">
        <div className="chat-title">
          <Sparkles className="size-4" />
          {t('chat.assistant')}
        </div>
        <ToolbarGroup className="chat-header-actions" size="sm" aria-label={t('chat.assistant')}>
          <GlassButtonGroupItem
            className="tool-icon"
            onClick={() => setClearConfirmOpen(true)}
            disabled={messages.length === 0}
            title={t('chat.clear')}
            aria-label={t('chat.clear')}
          >
            <Trash2 className="size-3.5" />
          </GlassButtonGroupItem>
          <GlassButtonGroupItem
            className="tool-icon"
            onClick={() => setOpen(false)}
            title={t('common:close')}
            aria-label={t('common:close')}
          >
            <X className="size-3.5" />
          </GlassButtonGroupItem>
        </ToolbarGroup>
      </div>

      <div ref={scrollRef} className="chat-messages" role="log" aria-label={t('chat.assistant')}>
        {messages.length === 0 && (
          <div className="chat-hint">
            <GlassSymbol>
              <Sparkles size={26} />
            </GlassSymbol>
            <p>{t('chat.hint')}</p>
          </div>
        )}
        {messages.map((m, i) => (
          <ChatBubble
            key={m.id ?? i}
            role={m.role}
            text={messageText(m)}
            streaming={sending && i === messages.length - 1 && m.role === 'assistant'}
          />
        ))}
        {sending && messages.at(-1)?.role === 'user' && <ChatBubble role="assistant" streaming />}
        {error && <Notice tone="error">{t('chat.failed')}</Notice>}
      </div>

      <div className="chat-composer">
        <div className="chat-presets">
          {presets.map((preset) => (
            <Action
              key={preset.label}
              type="button"
              size="sm"
              disabled={sending}
              onClick={() => send(preset.prompt)}
            >
              {preset.label}
            </Action>
          ))}
        </div>
        <form onSubmit={handleSubmit} className="chat-form">
          <NoteField
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            aria-label={t('chat.question')}
            placeholder={t('chat.placeholder')}
            className="chat-input"
            disabled={sending}
          />
          <Action
            type="submit"
            primary
            compact
            className="chat-send"
            disabled={sending || !input.trim()}
            aria-label={t('chat.send')}
          >
            {sending ? <Spinner size="sm" /> : <Send className="size-4" />}
          </Action>
        </form>
      </div>
    </div>
  );

  return (
    <>
      <Action
        type="button"
        compact
        onClick={() => setOpen(!open)}
        className="chat-launcher"
        aria-label={t('chat.title')}
        title={t('chat.title')}
        aria-expanded={open}
        aria-controls="item-assistant-panel"
      >
        <Sparkles className="size-4" />
      </Action>

      {isMobile ? (
        <GlassDialog open={open} onOpenChange={setOpen}>
          <GlassDialogContent {...overlayGlass} className="chat-sheet">
            <GlassDialogTitle className="sr-only">{t('chat.assistant')}</GlassDialogTitle>
            {panelContent(true)}
          </GlassDialogContent>
        </GlassDialog>
      ) : panelPresent ? (
        <BodyPortal>
          <GlassCard
            {...overlayGlass}
            className="chat-panel"
            role="region"
            data-state={panelState}
            aria-label={t('chat.assistant')}
          >
            {panelContent(false)}
          </GlassCard>
        </BodyPortal>
      ) : null}

      <GlassDialog alert open={clearConfirmOpen} onOpenChange={setClearConfirmOpen}>
        <GlassDialogContent {...overlayGlass}>
          <header>
            <GlassDialogTitle>{t('chat.clearConfirmTitle')}</GlassDialogTitle>
            <GlassDialogDescription>{t('chat.clearConfirmDesc')}</GlassDialogDescription>
          </header>
          <GlassDialogFooter>
            <GlassDialogClose>{t('common:cancel')}</GlassDialogClose>
            <GlassDialogClose
              variant="destructive"
              onClick={() => {
                handleClear();
                setClearConfirmOpen(false);
              }}
            >
              {t('chat.clearConfirmAction')}
            </GlassDialogClose>
          </GlassDialogFooter>
        </GlassDialogContent>
      </GlassDialog>
    </>
  );
});
