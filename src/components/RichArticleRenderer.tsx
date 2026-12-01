import React from 'react';
import { ExternalLink } from 'lucide-react';
import type { ArticleBlock, VideoAttachment } from '../types';
import {
  parseArticleContentPayload,
  parseSafeInlineTokens,
  sanitizeDisplayText,
} from '../videoHelpers';
import { ResponsiveVideoPlayer } from './ResponsiveVideoPlayer';

interface RichArticleRendererProps {
  content?: string | null;
  blocks?: ArticleBlock[];
  videos?: VideoAttachment[];
  legacyVideoUrl?: string;
  /** Nếu true, tải ngay video (dùng cho màn hình xem trước biên tập) */
  eagerVideos?: boolean;
  className?: string;
}

const SafeInlineText: React.FC<{ text: string }> = ({ text }) => {
  const safeText = sanitizeDisplayText(text);
  const tokens = parseSafeInlineTokens(safeText);
  return (
    <>
      {tokens.map((token, idx) => {
        if (token.type === 'bold') {
          return (
            <strong key={idx} className="font-bold text-slate-900">
              {token.text}
            </strong>
          );
        }
        if (token.type === 'italic') {
          return (
            <em key={idx} className="italic text-slate-800">
              {token.text}
            </em>
          );
        }
        if (token.type === 'link') {
          return (
            <a
              key={idx}
              href={token.href}
              target="_blank"
              rel="noopener noreferrer"
              className="text-emerald-700 hover:text-emerald-900 underline decoration-emerald-400 underline-offset-2 font-semibold inline-flex items-center gap-0.5 break-words"
            >
              <span>{token.text}</span>
              <ExternalLink className="w-3 h-3 inline shrink-0" />
            </a>
          );
        }
        return <React.Fragment key={idx}>{token.text}</React.Fragment>;
      })}
    </>
  );
};

export const RichArticleRenderer: React.FC<RichArticleRendererProps> = ({
  content,
  blocks,
  videos,
  legacyVideoUrl,
  eagerVideos = false,
  className = '',
}) => {
  const parsed = parseArticleContentPayload({
    content,
    blocks,
    videos,
    legacyVideoUrl,
  });

  // Lọc các video bổ sung không bị trùng với video đã chèn trực tiếp trong blocks
  const blockVideoUrls = new Set(
    parsed.blocks
      .filter((b): b is Extract<ArticleBlock, { type: 'video' }> => b.type === 'video')
      .map((b) => b.video.canonicalUrl)
  );
  const extraVideos = parsed.videos.filter((v) => !blockVideoUrls.has(v.canonicalUrl));

  return (
    <div
      className={`space-y-5 text-[15px] sm:text-[16px] leading-[1.82] text-slate-800 break-words ${className}`}
    >
      {/* 1. Render structured blocks (when authored with the visual block editor) */}
      {parsed.blocks.length > 0 ? (
        parsed.blocks.map((block) => {
          if (block.type === 'subheading') {
            return (
              <h3
                key={block.id}
                className="text-lg sm:text-xl font-extrabold text-slate-900 tracking-tight pt-3 border-b border-emerald-100 pb-1.5 leading-snug"
              >
                {sanitizeDisplayText(block.text)}
              </h3>
            );
          }

          if (block.type === 'paragraph') {
            return (
              <p key={block.id} className="whitespace-pre-line text-slate-800">
                <SafeInlineText text={block.text} />
              </p>
            );
          }

          if (block.type === 'list') {
            if (block.style === 'numbered') {
              return (
                <ol
                  key={block.id}
                  className="list-decimal pl-6 space-y-2 text-slate-800 marker:text-emerald-700 marker:font-bold"
                >
                  {block.items.map((item, idx) => (
                    <li key={idx} className="pl-1">
                      <SafeInlineText text={item} />
                    </li>
                  ))}
                </ol>
              );
            }
            return (
              <ul
                key={block.id}
                className="list-disc pl-6 space-y-2 text-slate-800 marker:text-emerald-600"
              >
                {block.items.map((item, idx) => (
                  <li key={idx} className="pl-1">
                    <SafeInlineText text={item} />
                  </li>
                ))}
              </ul>
            );
          }

          if (block.type === 'image') {
            const cleanCaption = block.caption ? sanitizeDisplayText(block.caption) : '';
            const cleanAlt = block.alt ? sanitizeDisplayText(block.alt) : '';
            return (
              <figure key={block.id} className="my-5 space-y-2">
                <div className="rounded-2xl overflow-hidden border border-slate-200 bg-slate-100 shadow-xs">
                  <img
                    src={block.imageUrl}
                    alt={cleanAlt || cleanCaption || 'Hình ảnh minh họa bài viết'}
                    loading="lazy"
                    className="w-full max-h-[520px] object-contain mx-auto bg-slate-50"
                  />
                </div>
                {cleanCaption && (
                  <figcaption className="text-center text-xs text-slate-500 italic px-2 leading-relaxed">
                    {cleanCaption}
                  </figcaption>
                )}
              </figure>
            );
          }

          if (block.type === 'video') {
            return (
              <ResponsiveVideoPlayer
                key={block.id}
                video={block.video}
                eager={eagerVideos}
              />
            );
          }

          return null;
        })
      ) : (
        /* 2. Backward-compatible rendering for legacy plain-text articles */
        parsed.plainText && (
          <div className="space-y-4">
            {parsed.plainText
              .split(/\n{2,}/)
              .map((para) => para.trim())
              .filter(Boolean)
              .map((para, idx) => (
                <p key={idx} className="whitespace-pre-line text-slate-800">
                  <SafeInlineText text={para} />
                </p>
              ))}
          </div>
        )
      )}

      {/* 3. Render additional attached videos (e.g., legacy videoUrl or standalone video list) */}
      {extraVideos.length > 0 && (
        <div className="space-y-4 pt-2">
          {extraVideos.length > 1 && (
            <div className="text-xs font-extrabold uppercase tracking-wider text-emerald-800 border-b border-emerald-100 pb-1.5">
              Video đính kèm ({extraVideos.length})
            </div>
          )}
          {extraVideos.map((vid) => (
            <ResponsiveVideoPlayer
              key={vid.id || vid.canonicalUrl}
              video={vid}
              eager={eagerVideos}
            />
          ))}
        </div>
      )}
    </div>
  );
};
