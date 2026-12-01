import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  Link2,
  Mail,
  MessageCircle,
  Send,
  Share2,
  Smartphone,
  X,
} from 'lucide-react';
import {
  ShareableArticlePayload,
  buildEmailShareUrl,
  buildFacebookShareUrl,
  buildTelegramShareUrl,
  buildWhatsAppShareUrl,
  copyShareUrlToClipboard,
  isWebShareApiSupported,
  triggerNativeWebShare,
} from '../shareHelpers';

interface ShareArticleModalProps {
  article: ShareableArticlePayload | null;
  onClose: () => void;
}

export const ShareArticleModal: React.FC<ShareArticleModalProps> = ({
  article,
  onClose,
}) => {
  const [copiedLink, setCopiedLink] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{
    text: string;
    externalHref?: string;
    externalLabel?: string;
  } | null>(null);

  useEffect(() => {
    setCopiedLink(false);
    setStatusMessage(null);
  }, [article?.url]);

  useEffect(() => {
    if (!article) return undefined;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [article, onClose]);

  if (!article) return null;

  const nativeShareAvailable = isWebShareApiSupported();
  const facebookUrl = buildFacebookShareUrl(article);
  const telegramUrl = buildTelegramShareUrl(article);
  const whatsAppUrl = buildWhatsAppShareUrl(article);
  const emailUrl = buildEmailShareUrl(article);

  const handleCopyLink = async () => {
    const ok = await copyShareUrlToClipboard(article.url);
    if (ok) {
      setCopiedLink(true);
      setStatusMessage({ text: 'Đã sao chép liên kết bài viết' });
      window.setTimeout(() => {
        setCopiedLink(false);
      }, 2800);
    } else {
      setStatusMessage({
        text: 'Không thể sao chép tự động. Vui lòng bôi đen đường dẫn phía dưới để sao chép.',
      });
    }
  };

  /**
   * Zalo & Messenger không còn hỗ trợ ổn định URL chia sẻ web trực tiếp (hoặc yêu cầu App ID riêng).
   * Trên điện thoại có Web Share API: mở bảng chia sẻ gốc của thiết bị (chọn thẳng Zalo/Messenger).
   * Trên máy tính / trình duyệt không hỗ trợ: tự động sao chép liên kết bài viết kèm lối tắt mở ứng dụng web.
   */
  const handleAppAssistedShare = async (platform: 'zalo' | 'messenger') => {
    const label = platform === 'zalo' ? 'Zalo' : 'Messenger';
    const webHref = platform === 'zalo' ? 'https://chat.zalo.me/' : 'https://www.messenger.com/';

    if (nativeShareAvailable) {
      const outcome = await triggerNativeWebShare(article);
      if (outcome === 'shared' || outcome === 'cancelled') {
        return;
      }
    }

    const ok = await copyShareUrlToClipboard(article.url);
    if (ok) {
      setCopiedLink(true);
      setStatusMessage({
        text: `Đã sao chép liên kết bài viết — dán vào cuộc trò chuyện ${label} để gửi ngay.`,
        externalHref: webHref,
        externalLabel: `Mở ${label}`,
      });
      window.setTimeout(() => setCopiedLink(false), 3200);
    } else {
      setStatusMessage({
        text: `Hãy sao chép đường dẫn bài viết bên dưới và dán vào ${label}.`,
        externalHref: webHref,
        externalLabel: `Mở ${label}`,
      });
    }
  };

  const handleNativeDeviceShare = async () => {
    const outcome = await triggerNativeWebShare(article);
    if (outcome === 'unsupported' || outcome === 'failed') {
      await handleCopyLink();
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Chia sẻ bài viết"
      onClick={onClose}
      className="fixed inset-0 z-[70] bg-slate-950/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-150"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl shadow-2xl border border-emerald-200/80 overflow-hidden max-h-[90vh] flex flex-col animate-in slide-in-from-bottom-4 sm:zoom-in-95 duration-200"
      >
        {/* Header - Branded Emerald Green */}
        <div className="bg-gradient-to-r from-emerald-800 to-emerald-700 text-white px-5 py-4 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-white/15 border border-white/20 flex items-center justify-center shrink-0">
              <Share2 className="w-4 h-4 text-amber-300" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-extrabold leading-tight truncate">
                Chia Sẻ Bài Viết
              </h3>
              <p className="text-[11px] text-emerald-100 truncate">
                Trường Tiểu học Lê Lợi – Pơng Drang
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng bảng chia sẻ"
            className="w-8 h-8 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center transition-colors shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-4">
          {/* Article Preview Strip */}
          <div className="flex items-start gap-3 bg-emerald-50/70 border border-emerald-200/80 rounded-2xl p-3">
            {article.imageUrl && (
              <img
                src={article.imageUrl}
                alt={article.title}
                className="w-16 h-16 rounded-xl object-cover border border-emerald-200 shrink-0 bg-white"
              />
            )}
            <div className="min-w-0 flex-1 space-y-1">
              {article.categoryLabel && (
                <span className="inline-block text-[10px] font-extrabold uppercase tracking-wider text-emerald-800 bg-white border border-emerald-200 px-2 py-0.5 rounded-md">
                  {article.categoryLabel}
                </span>
              )}
              <div className="text-xs sm:text-sm font-extrabold text-slate-900 line-clamp-2 leading-snug">
                {article.title}
              </div>
              <p className="text-[11px] text-slate-600 line-clamp-2 leading-relaxed">
                {article.description}
              </p>
              {article.hasStaticOgPage === false && (
                <p className="text-[10px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2 py-1 leading-snug">
                  Liên kết mở thẳng đúng bài viết ngay. Ảnh xem trước riêng trên Zalo/Facebook sẽ tự cập nhật sau lần đồng bộ GitHub Pages kế tiếp.
                </p>
              )}
            </div>
          </div>

          {/* Instant Feedback Banner */}
          {statusMessage && (
            <div
              role="status"
              aria-live="polite"
              className="bg-emerald-50 border border-emerald-300 text-emerald-950 rounded-2xl px-3.5 py-2.5 text-xs font-semibold flex flex-wrap items-center justify-between gap-2"
            >
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <Check className="w-4 h-4 text-emerald-700 shrink-0" />
                <span className="leading-snug">{statusMessage.text}</span>
              </div>
              {statusMessage.externalHref && statusMessage.externalLabel && (
                <a
                  href={statusMessage.externalHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 bg-emerald-700 hover:bg-emerald-800 text-white font-bold px-2.5 py-1 rounded-lg text-[11px] shrink-0 transition-colors"
                >
                  <span>{statusMessage.externalLabel}</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>
          )}

          {/* Priority Platforms (Vietnam: Facebook, Zalo, Messenger first) */}
          <div className="space-y-2">
            <div className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
              Chọn nền tảng chia sẻ
            </div>
            <div className="grid grid-cols-3 gap-2.5">
              {/* 1. Facebook */}
              <a
                href={facebookUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex flex-col items-center justify-center gap-1.5 p-3 rounded-2xl border border-slate-200 hover:border-blue-400 hover:bg-blue-50/70 transition-all text-center group"
              >
                <span className="w-10 h-10 rounded-xl bg-[#1877F2] text-white font-black text-lg flex items-center justify-center shadow-xs group-hover:scale-105 transition-transform">
                  f
                </span>
                <span className="text-xs font-bold text-slate-800">Facebook</span>
              </a>

              {/* 2. Zalo */}
              <button
                type="button"
                onClick={() => handleAppAssistedShare('zalo')}
                className="flex flex-col items-center justify-center gap-1.5 p-3 rounded-2xl border border-slate-200 hover:border-sky-400 hover:bg-sky-50/70 transition-all text-center cursor-pointer group"
              >
                <span className="w-10 h-10 rounded-xl bg-[#0068FF] text-white font-black text-xs tracking-tight flex items-center justify-center shadow-xs group-hover:scale-105 transition-transform">
                  Zalo
                </span>
                <span className="text-xs font-bold text-slate-800">Zalo</span>
              </button>

              {/* 3. Messenger */}
              <button
                type="button"
                onClick={() => handleAppAssistedShare('messenger')}
                className="flex flex-col items-center justify-center gap-1.5 p-3 rounded-2xl border border-slate-200 hover:border-indigo-400 hover:bg-indigo-50/70 transition-all text-center cursor-pointer group"
              >
                <span className="w-10 h-10 rounded-xl bg-gradient-to-tr from-[#0099FF] via-[#A033FF] to-[#FF5280] text-white flex items-center justify-center shadow-xs group-hover:scale-105 transition-transform">
                  <MessageCircle className="w-5 h-5" />
                </span>
                <span className="text-xs font-bold text-slate-800">Messenger</span>
              </button>

              {/* 4. Telegram */}
              <a
                href={telegramUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex flex-col items-center justify-center gap-1.5 p-3 rounded-2xl border border-slate-200 hover:border-sky-400 hover:bg-sky-50/70 transition-all text-center group"
              >
                <span className="w-10 h-10 rounded-xl bg-[#229ED9] text-white flex items-center justify-center shadow-xs group-hover:scale-105 transition-transform">
                  <Send className="w-4 h-4" />
                </span>
                <span className="text-xs font-bold text-slate-800">Telegram</span>
              </a>

              {/* 5. WhatsApp */}
              <a
                href={whatsAppUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex flex-col items-center justify-center gap-1.5 p-3 rounded-2xl border border-slate-200 hover:border-emerald-400 hover:bg-emerald-50/70 transition-all text-center group"
              >
                <span className="w-10 h-10 rounded-xl bg-[#25D366] text-white flex items-center justify-center shadow-xs group-hover:scale-105 transition-transform">
                  <MessageCircle className="w-5 h-5" />
                </span>
                <span className="text-xs font-bold text-slate-800">WhatsApp</span>
              </a>

              {/* 6. Email */}
              <a
                href={emailUrl}
                className="flex flex-col items-center justify-center gap-1.5 p-3 rounded-2xl border border-slate-200 hover:border-amber-400 hover:bg-amber-50/70 transition-all text-center group"
              >
                <span className="w-10 h-10 rounded-xl bg-amber-500 text-slate-950 flex items-center justify-center shadow-xs group-hover:scale-105 transition-transform">
                  <Mail className="w-5 h-5" />
                </span>
                <span className="text-xs font-bold text-slate-800">Email</span>
              </a>
            </div>
          </div>

          {/* Copy Direct Per-Article Link */}
          <div className="space-y-1.5">
            <label
              htmlFor="share-article-url-input"
              className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500 flex items-center gap-1"
            >
              <Link2 className="w-3.5 h-3.5 text-emerald-700" />
              <span>Đường dẫn riêng của bài viết</span>
            </label>
            <div className="flex items-center gap-2">
              <input
                id="share-article-url-input"
                type="text"
                readOnly
                value={article.url}
                onFocus={(e) => e.currentTarget.select()}
                className="flex-1 min-w-0 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs text-slate-700 font-medium focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
              <button
                type="button"
                onClick={handleCopyLink}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-extrabold shrink-0 transition-all cursor-pointer shadow-xs ${
                  copiedLink
                    ? 'bg-emerald-600 text-white'
                    : 'bg-emerald-700 hover:bg-emerald-800 text-white'
                }`}
              >
                {copiedLink ? (
                  <>
                    <Check className="w-4 h-4" />
                    <span>Đã chép</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-4 h-4" />
                    <span>Sao chép liên kết</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Native Mobile Web Share API Button */}
          {nativeShareAvailable && (
            <button
              type="button"
              onClick={handleNativeDeviceShare}
              className="w-full flex items-center justify-center gap-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 border border-emerald-300 font-extrabold text-xs sm:text-sm py-3 px-4 rounded-2xl transition-colors cursor-pointer"
            >
              <Smartphone className="w-4 h-4 text-emerald-700" />
              <span>Chia sẻ bằng ứng dụng khác trên điện thoại</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
