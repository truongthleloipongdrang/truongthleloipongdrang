import React, { useState } from 'react';
import {
  Plus,
  Type,
  Heading2,
  List,
  ListOrdered,
  Image as ImageIcon,
  Video as VideoIcon,
  ArrowUp,
  ArrowDown,
  Trash2,
  Edit3,
  Eye,
  PenLine,
  Bold,
  Italic,
  Link2,
  X,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import type { ArticleBlock, VideoAttachment } from '../types';
import { moveArrayItem, validateHttpsImageUrl } from '../mediaHelpers';
import {
  buildVideoAttachmentFromUrl,
  parseVideoUrl,
  validateSafeHttpsLink,
} from '../videoHelpers';
import { ImageUrlPreview } from './ImageUrlPreview';
import { ResponsiveVideoPlayer } from './ResponsiveVideoPlayer';
import { RichArticleRenderer } from './RichArticleRenderer';

interface MultimediaArticleEditorProps {
  blocks: ArticleBlock[];
  onChangeBlocks: (nextBlocks: ArticleBlock[]) => void;
  label?: string;
  helperText?: string;
}

const makeBlockId = (prefix: string) =>
  `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

export const MultimediaArticleEditor: React.FC<MultimediaArticleEditorProps> = ({
  blocks,
  onChangeBlocks,
  label = 'Trình soạn thảo nội dung trực quan (Văn bản, Hình ảnh, Video)',
  helperText = 'Không cần biết HTML. Thêm đoạn văn, tiêu đề phụ, danh sách, ảnh ImageKit hoặc video YouTube / Shorts / TikTok / Facebook rồi sắp xếp vị trí tùy ý.',
}) => {
  const [mode, setMode] = useState<'edit' | 'preview'>('edit');

  // Video Insert/Edit Modal state
  const [videoModalOpen, setVideoModalOpen] = useState(false);
  const [editingVideoBlockId, setEditingVideoBlockId] = useState<string | null>(null);
  const [videoUrlInput, setVideoUrlInput] = useState('');
  const [videoCaptionInput, setVideoCaptionInput] = useState('');
  const [videoThumbInput, setVideoThumbInput] = useState('');
  const [videoModalError, setVideoModalError] = useState('');

  // Image Insert/Edit Modal state
  const [imageModalOpen, setImageModalOpen] = useState(false);
  const [editingImageBlockId, setEditingImageBlockId] = useState<string | null>(null);
  const [imageUrlInput, setImageUrlInput] = useState('');
  const [imageCaptionInput, setImageCaptionInput] = useState('');
  const [imageModalError, setImageModalError] = useState('');

  // Inline link helper state
  const [linkModalBlockId, setLinkModalBlockId] = useState<string | null>(null);
  const [linkLabelInput, setLinkLabelInput] = useState('');
  const [linkUrlInput, setLinkUrlInput] = useState('');
  const [linkModalError, setLinkModalError] = useState('');

  const addParagraph = () => {
    onChangeBlocks([
      ...blocks,
      { id: makeBlockId('p'), type: 'paragraph', text: '' },
    ]);
  };

  const addSubheading = () => {
    onChangeBlocks([
      ...blocks,
      { id: makeBlockId('h'), type: 'subheading', text: '' },
    ]);
  };

  const addListBlock = (style: 'bullet' | 'numbered') => {
    onChangeBlocks([
      ...blocks,
      { id: makeBlockId('lst'), type: 'list', style, items: [''] },
    ]);
  };

  const openVideoModal = (existingBlock?: Extract<ArticleBlock, { type: 'video' }>) => {
    setVideoModalError('');
    if (existingBlock) {
      setEditingVideoBlockId(existingBlock.id);
      setVideoUrlInput(existingBlock.video.url || existingBlock.video.canonicalUrl);
      setVideoCaptionInput(existingBlock.video.caption || '');
      setVideoThumbInput(existingBlock.video.thumbnailUrl || '');
    } else {
      setEditingVideoBlockId(null);
      setVideoUrlInput('');
      setVideoCaptionInput('');
      setVideoThumbInput('');
    }
    setVideoModalOpen(true);
  };

  const handleSaveVideoBlock = () => {
    setVideoModalError('');
    if (videoThumbInput.trim()) {
      const thumbCheck = validateHttpsImageUrl(videoThumbInput);
      if (!thumbCheck.valid) {
        setVideoModalError(thumbCheck.error || 'Ảnh thu nhỏ video phải là URL HTTPS hợp lệ.');
        return;
      }
    }
    const built = buildVideoAttachmentFromUrl(videoUrlInput, {
      caption: videoCaptionInput.trim() || undefined,
      thumbnailUrl: videoThumbInput.trim() || undefined,
    });
    if (!built.valid || !built.video) {
      setVideoModalError(built.error || 'Liên kết video không hợp lệ.');
      return;
    }

    if (editingVideoBlockId) {
      onChangeBlocks(
        blocks.map((b) =>
          b.id === editingVideoBlockId
            ? { id: b.id, type: 'video', video: built.video as VideoAttachment }
            : b
        )
      );
    } else {
      onChangeBlocks([
        ...blocks,
        { id: makeBlockId('vid'), type: 'video', video: built.video },
      ]);
    }
    setVideoModalOpen(false);
  };

  const openImageModal = (existingBlock?: Extract<ArticleBlock, { type: 'image' }>) => {
    setImageModalError('');
    if (existingBlock) {
      setEditingImageBlockId(existingBlock.id);
      setImageUrlInput(existingBlock.imageUrl);
      setImageCaptionInput(existingBlock.caption || '');
    } else {
      setEditingImageBlockId(null);
      setImageUrlInput('');
      setImageCaptionInput('');
    }
    setImageModalOpen(true);
  };

  const handleSaveImageBlock = () => {
    setImageModalError('');
    const check = validateHttpsImageUrl(imageUrlInput);
    if (!check.valid || !check.normalizedUrl) {
      setImageModalError(check.error || 'URL hình ảnh không hợp lệ (bắt buộc https://).');
      return;
    }

    if (editingImageBlockId) {
      onChangeBlocks(
        blocks.map((b) =>
          b.id === editingImageBlockId
            ? {
                id: b.id,
                type: 'image',
                imageUrl: check.normalizedUrl!,
                caption: imageCaptionInput.trim() || undefined,
              }
            : b
        )
      );
    } else {
      onChangeBlocks([
        ...blocks,
        {
          id: makeBlockId('img'),
          type: 'image',
          imageUrl: check.normalizedUrl,
          caption: imageCaptionInput.trim() || undefined,
        },
      ]);
    }
    setImageModalOpen(false);
  };

  const updateBlock = (id: string, updater: (b: ArticleBlock) => ArticleBlock) => {
    onChangeBlocks(blocks.map((b) => (b.id === id ? updater(b) : b)));
  };

  const deleteBlock = (id: string) => {
    onChangeBlocks(blocks.filter((b) => b.id !== id));
  };

  const moveBlock = (index: number, direction: 'up' | 'down') => {
    onChangeBlocks(moveArrayItem(blocks, index, direction));
  };

  const appendFormatSnippet = (blockId: string, snippet: string) => {
    updateBlock(blockId, (b) => {
      if (b.type !== 'paragraph') return b;
      const sep = b.text && !b.text.endsWith(' ') ? ' ' : '';
      return { ...b, text: `${b.text}${sep}${snippet}` };
    });
  };

  const handleConfirmInlineLink = () => {
    if (!linkModalBlockId) return;
    setLinkModalError('');
    const cleanLabel = linkLabelInput.trim();
    if (!cleanLabel) {
      setLinkModalError('Vui lòng nhập chữ hiển thị cho liên kết.');
      return;
    }
    const safeUrl = validateSafeHttpsLink(linkUrlInput);
    if (!safeUrl) {
      setLinkModalError('Liên kết bắt buộc bắt đầu bằng https:// hợp lệ và an toàn.');
      return;
    }
    appendFormatSnippet(linkModalBlockId, `[${cleanLabel}](${safeUrl})`);
    setLinkModalBlockId(null);
    setLinkLabelInput('');
    setLinkUrlInput('');
  };

  const liveVideoCheck = videoUrlInput.trim() ? parseVideoUrl(videoUrlInput) : null;
  const liveVideoPreview =
    liveVideoCheck?.valid && !liveVideoCheck.isEmpty
      ? buildVideoAttachmentFromUrl(videoUrlInput, {
          caption: videoCaptionInput.trim() || undefined,
          thumbnailUrl: videoThumbInput.trim() || undefined,
        }).video
      : undefined;

  return (
    <div className="rounded-2xl border border-slate-200 bg-slate-50/70 overflow-hidden">
      {/* Editor Header & Mode Switch */}
      <div className="bg-white border-b border-slate-200 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-xs font-extrabold text-slate-900">{label}</div>
          <p className="text-[11px] text-slate-500 mt-0.5">{helperText}</p>
        </div>
        <div className="inline-flex rounded-xl bg-slate-100 p-0.5 text-[11px] font-bold shrink-0">
          <button
            type="button"
            onClick={() => setMode('edit')}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg cursor-pointer transition-colors ${
              mode === 'edit' ? 'bg-white text-emerald-800 shadow-2xs' : 'text-slate-600'
            }`}
          >
            <PenLine className="w-3 h-3" />
            <span>Soạn thảo ({blocks.length} khối)</span>
          </button>
          <button
            type="button"
            onClick={() => setMode('preview')}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg cursor-pointer transition-colors ${
              mode === 'preview' ? 'bg-white text-emerald-800 shadow-2xs' : 'text-slate-600'
            }`}
          >
            <Eye className="w-3 h-3" />
            <span>Xem trước</span>
          </button>
        </div>
      </div>

      {/* Quick Insert Action Bar */}
      {mode === 'edit' && (
        <div className="bg-emerald-50/70 border-b border-emerald-200/80 px-3 py-2 flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={addParagraph}
            className="inline-flex items-center gap-1 bg-white hover:bg-emerald-100 text-slate-800 border border-slate-300 text-[11px] font-bold px-2.5 py-1.5 rounded-lg cursor-pointer transition-colors"
          >
            <Type className="w-3.5 h-3.5 text-emerald-700" />
            <span>+ Thêm đoạn văn</span>
          </button>
          <button
            type="button"
            onClick={addSubheading}
            className="inline-flex items-center gap-1 bg-white hover:bg-emerald-100 text-slate-800 border border-slate-300 text-[11px] font-bold px-2.5 py-1.5 rounded-lg cursor-pointer transition-colors"
          >
            <Heading2 className="w-3.5 h-3.5 text-emerald-700" />
            <span>+ Thêm tiêu đề phụ</span>
          </button>
          <button
            type="button"
            onClick={() => addListBlock('bullet')}
            className="inline-flex items-center gap-1 bg-white hover:bg-emerald-100 text-slate-800 border border-slate-300 text-[11px] font-bold px-2.5 py-1.5 rounded-lg cursor-pointer transition-colors"
          >
            <List className="w-3.5 h-3.5 text-emerald-700" />
            <span>+ Danh sách</span>
          </button>
          <button
            type="button"
            onClick={() => openImageModal()}
            className="inline-flex items-center gap-1 bg-white hover:bg-sky-50 text-sky-900 border border-sky-300 text-[11px] font-bold px-2.5 py-1.5 rounded-lg cursor-pointer transition-colors"
          >
            <ImageIcon className="w-3.5 h-3.5 text-sky-700" />
            <span>+ Thêm hình ảnh</span>
          </button>
          <button
            type="button"
            onClick={() => openVideoModal()}
            className="inline-flex items-center gap-1 bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-bold px-3 py-1.5 rounded-lg shadow-2xs cursor-pointer transition-colors"
          >
            <VideoIcon className="w-3.5 h-3.5 text-amber-300" />
            <span>+ Thêm video</span>
          </button>
        </div>
      )}

      {/* Body: Edit Blocks or Live Preview */}
      <div className="p-3.5 space-y-3">
        {mode === 'preview' ? (
          <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-6">
            {blocks.length === 0 ? (
              <p className="text-xs text-slate-400 text-center py-6">
                Chưa có nội dung nào để xem trước. Hãy thêm đoạn văn, hình ảnh hoặc video.
              </p>
            ) : (
              <RichArticleRenderer blocks={blocks} eagerVideos />
            )}
          </div>
        ) : blocks.length === 0 ? (
          <div className="text-center py-8 bg-white rounded-xl border border-dashed border-slate-300 space-y-2.5 px-4">
            <p className="text-xs text-slate-500">
              Bài viết chưa có khối nội dung nào. Chọn nút bên trên để bắt đầu soạn bài:
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={addParagraph}
                className="inline-flex items-center gap-1 bg-slate-100 hover:bg-emerald-100 text-slate-800 text-xs font-bold px-3 py-1.5 rounded-lg cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Thêm đoạn văn đầu tiên
              </button>
              <button
                type="button"
                onClick={() => openVideoModal()}
                className="inline-flex items-center gap-1 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold px-3 py-1.5 rounded-lg cursor-pointer"
              >
                <VideoIcon className="w-3.5 h-3.5" /> Chèn video ngay
              </button>
            </div>
          </div>
        ) : (
          blocks.map((block, index) => (
            <div
              key={block.id}
              className="bg-white border border-slate-200 rounded-xl p-3 space-y-2 shadow-2xs"
            >
              {/* Block Header & Ordering Controls */}
              <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-100">
                <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-600">
                  <span className="w-5 h-5 rounded-md bg-slate-100 text-slate-700 inline-flex items-center justify-center text-[10px]">
                    {index + 1}
                  </span>
                  {block.type === 'paragraph' && <span>Đoạn văn bản</span>}
                  {block.type === 'subheading' && (
                    <span className="text-emerald-800">Tiêu đề phụ</span>
                  )}
                  {block.type === 'list' && (
                    <span className="text-emerald-800">
                      {block.style === 'numbered' ? 'Danh sách đánh số' : 'Danh sách gạch đầu dòng'}
                    </span>
                  )}
                  {block.type === 'image' && <span className="text-sky-800">Hình ảnh ImageKit</span>}
                  {block.type === 'video' && (
                    <span className="text-red-700">
                      Video ({block.video.platformLabel} • {block.video.aspectRatio})
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1">
                  {block.type === 'video' && (
                    <button
                      type="button"
                      onClick={() => openVideoModal(block)}
                      className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-800 bg-amber-50 hover:bg-amber-100 px-2 py-1 rounded-lg cursor-pointer"
                    >
                      <Edit3 className="w-3 h-3" />
                      <span>Đổi video</span>
                    </button>
                  )}
                  {block.type === 'image' && (
                    <button
                      type="button"
                      onClick={() => openImageModal(block)}
                      className="inline-flex items-center gap-1 text-[11px] font-bold text-sky-800 bg-sky-50 hover:bg-sky-100 px-2 py-1 rounded-lg cursor-pointer"
                    >
                      <Edit3 className="w-3 h-3" />
                      <span>Sửa ảnh</span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={index === 0}
                    onClick={() => moveBlock(index, 'up')}
                    className="p-1 rounded-lg border border-slate-200 hover:bg-slate-100 disabled:opacity-35 text-slate-600 cursor-pointer"
                    title="Di chuyển khối lên trên"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={index === blocks.length - 1}
                    onClick={() => moveBlock(index, 'down')}
                    className="p-1 rounded-lg border border-slate-200 hover:bg-slate-100 disabled:opacity-35 text-slate-600 cursor-pointer"
                    title="Di chuyển khối xuống dưới"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteBlock(block.id)}
                    className="p-1 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 cursor-pointer"
                    title="Xóa khối này"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Block Input Area */}
              {block.type === 'paragraph' && (
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-1">
                    <button
                      type="button"
                      onClick={() => appendFormatSnippet(block.id, '**chữ in đậm**')}
                      className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
                      title="Chèn chữ in đậm"
                    >
                      <Bold className="w-3 h-3" /> Đậm
                    </button>
                    <button
                      type="button"
                      onClick={() => appendFormatSnippet(block.id, '*chữ in nghiêng*')}
                      className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
                      title="Chèn chữ in nghiêng"
                    >
                      <Italic className="w-3 h-3" /> Nghiêng
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setLinkModalBlockId(block.id);
                        setLinkLabelInput('');
                        setLinkUrlInput('');
                        setLinkModalError('');
                      }}
                      className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded bg-slate-100 hover:bg-emerald-100 text-emerald-800 cursor-pointer"
                      title="Chèn liên kết HTTPS an toàn"
                    >
                      <Link2 className="w-3 h-3" /> Chèn link HTTPS
                    </button>
                  </div>
                  <textarea
                    rows={3}
                    value={block.text}
                    onChange={(e) =>
                      updateBlock(block.id, (b) =>
                        b.type === 'paragraph' ? { ...b, text: e.target.value } : b
                      )
                    }
                    placeholder="Nhập nội dung đoạn văn bản tại đây..."
                    className="w-full border border-slate-300 focus:border-emerald-600 rounded-lg px-3 py-2 text-xs text-slate-900 leading-relaxed outline-none"
                  />
                </div>
              )}

              {block.type === 'subheading' && (
                <input
                  type="text"
                  value={block.text}
                  onChange={(e) =>
                    updateBlock(block.id, (b) =>
                      b.type === 'subheading' ? { ...b, text: e.target.value } : b
                    )
                  }
                  placeholder="Nhập tiêu đề mục phụ (VD: 1. Không khí rộn ràng ngày hội)..."
                  className="w-full border border-slate-300 focus:border-emerald-600 rounded-lg px-3 py-2 text-sm font-bold text-slate-900 outline-none"
                />
              )}

              {block.type === 'list' && (
                <div className="space-y-2">
                  <div className="flex items-center gap-2 text-[11px]">
                    <button
                      type="button"
                      onClick={() =>
                        updateBlock(block.id, (b) =>
                          b.type === 'list' ? { ...b, style: 'bullet' } : b
                        )
                      }
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded font-bold cursor-pointer ${
                        block.style === 'bullet'
                          ? 'bg-emerald-700 text-white'
                          : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      <List className="w-3 h-3" /> Gạch đầu dòng
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        updateBlock(block.id, (b) =>
                          b.type === 'list' ? { ...b, style: 'numbered' } : b
                        )
                      }
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded font-bold cursor-pointer ${
                        block.style === 'numbered'
                          ? 'bg-emerald-700 text-white'
                          : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      <ListOrdered className="w-3 h-3" /> Đánh số 1, 2, 3
                    </button>
                  </div>
                  <textarea
                    rows={3}
                    value={block.items.join('\n')}
                    onChange={(e) =>
                      updateBlock(block.id, (b) =>
                        b.type === 'list'
                          ? { ...b, items: e.target.value.split('\n') }
                          : b
                      )
                    }
                    placeholder="Mỗi dòng là một mục trong danh sách..."
                    className="w-full border border-slate-300 focus:border-emerald-600 rounded-lg px-3 py-2 text-xs text-slate-900 leading-relaxed outline-none"
                  />
                </div>
              )}

              {block.type === 'image' && (
                <div className="flex flex-col sm:flex-row gap-3 items-start">
                  <img
                    src={block.imageUrl}
                    alt={block.caption || 'Ảnh bài viết'}
                    className="w-full sm:w-44 h-28 object-cover rounded-lg border border-slate-200 shrink-0"
                  />
                  <div className="flex-1 min-w-0 space-y-1 text-xs">
                    <div className="font-mono text-[11px] text-slate-500 break-all line-clamp-2">
                      {block.imageUrl}
                    </div>
                    {block.caption ? (
                      <p className="text-slate-700 italic">Chú thích: {block.caption}</p>
                    ) : (
                      <p className="text-slate-400">Chưa có chú thích ảnh</p>
                    )}
                  </div>
                </div>
              )}

              {block.type === 'video' && (
                <div className="space-y-2">
                  <ResponsiveVideoPlayer video={block.video} eager compact />
                </div>
              )}
            </div>
          ))
        )}
      </div>

      {/* ================= MODAL: INSERT / EDIT VIDEO ================= */}
      {videoModalOpen && (
        <div
          className="fixed inset-0 z-80 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-3"
          onClick={() => setVideoModalOpen(false)}
        >
          <div
            className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-xl w-full max-h-[90vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 bg-emerald-900 text-white flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2 font-bold text-sm">
                <VideoIcon className="w-4 h-4 text-amber-300" />
                <span>{editingVideoBlockId ? 'Chỉnh Sửa Video' : 'Chèn Video Đa Nền Tảng'}</span>
              </div>
              <button
                type="button"
                onClick={() => setVideoModalOpen(false)}
                className="text-emerald-200 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4">
              {videoModalError && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs font-semibold flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  <span>{videoModalError}</span>
                </div>
              )}

              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-700">
                  Dán liên kết video (HTTPS) *
                </label>
                <input
                  type="url"
                  value={videoUrlInput}
                  onChange={(e) => {
                    setVideoUrlInput(e.target.value);
                    setVideoModalError('');
                  }}
                  placeholder="https://www.youtube.com/watch?v=... | /shorts/... | tiktok.com/@.../video/... | facebook.com/reel/..."
                  className="w-full border border-slate-300 focus:border-emerald-600 rounded-xl px-3 py-2 text-xs font-mono outline-none"
                />
                <p className="text-[11px] text-slate-500">
                  Hỗ trợ: <strong>YouTube</strong>, <strong>YouTube Shorts</strong>,{' '}
                  <strong>TikTok</strong>, <strong>Facebook Video</strong>,{' '}
                  <strong>Facebook Reels</strong>, <strong>Vimeo</strong>,{' '}
                  <strong>Google Drive</strong>. Không tải tệp video trực tiếp lên hệ thống.
                </p>

                {liveVideoCheck && !liveVideoCheck.isEmpty && (
                  liveVideoCheck.valid ? (
                    <div className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-lg">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                      <span>
                        Đã nhận diện: {liveVideoCheck.platformLabel} (Khung{' '}
                        {liveVideoCheck.aspectRatio})
                      </span>
                    </div>
                  ) : (
                    <div className="text-xs font-semibold text-red-600">
                      {liveVideoCheck.error}
                    </div>
                  )
                )}
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Chú thích video (hiển thị dưới video)
                </label>
                <input
                  type="text"
                  value={videoCaptionInput}
                  onChange={(e) => setVideoCaptionInput(e.target.value)}
                  placeholder="VD: Tiết mục múa hát chào mừng ngày 20/11 của học sinh lớp 5A"
                  className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Ảnh bìa dự phòng từ ImageKit.io (tùy chọn, dùng khi nền tảng gốc hạn chế nhúng)
                </label>
                <input
                  type="url"
                  value={videoThumbInput}
                  onChange={(e) => setVideoThumbInput(e.target.value)}
                  placeholder="https://ik.imagekit.io/... (bỏ trống sẽ dùng ảnh mặc định / YouTube thumbnail)"
                  className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs font-mono outline-none"
                />
              </div>

              {liveVideoPreview && (
                <div className="space-y-1.5 pt-1">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Xem trước trình phát video
                  </div>
                  <ResponsiveVideoPlayer video={liveVideoPreview} eager compact />
                </div>
              )}
            </div>

            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-end gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setVideoModalOpen(false)}
                className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-200 cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={handleSaveVideoBlock}
                className="px-4 py-2 rounded-xl text-xs font-extrabold bg-emerald-700 hover:bg-emerald-800 text-white cursor-pointer shadow-xs"
              >
                {editingVideoBlockId ? 'Lưu thay đổi video' : 'Chèn video vào bài'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL: INSERT / EDIT IMAGE ================= */}
      {imageModalOpen && (
        <div
          className="fixed inset-0 z-80 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-3"
          onClick={() => setImageModalOpen(false)}
        >
          <div
            className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-lg w-full overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 bg-emerald-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-2 font-bold text-sm">
                <ImageIcon className="w-4 h-4 text-amber-300" />
                <span>{editingImageBlockId ? 'Chỉnh Sửa Hình Ảnh' : 'Chèn Hình Ảnh ImageKit'}</span>
              </div>
              <button
                type="button"
                onClick={() => setImageModalOpen(false)}
                className="text-emerald-200 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3.5">
              {imageModalError && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs font-semibold">
                  {imageModalError}
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  URL Hình ảnh từ ImageKit.io (https://...) *
                </label>
                <input
                  type="url"
                  value={imageUrlInput}
                  onChange={(e) => {
                    setImageUrlInput(e.target.value);
                    setImageModalError('');
                  }}
                  placeholder="https://ik.imagekit.io/..."
                  className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs font-mono outline-none mb-2"
                />
                <ImageUrlPreview url={imageUrlInput} alt={imageCaptionInput} aspectClass="h-44" />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Chú thích dưới ảnh (tùy chọn)
                </label>
                <input
                  type="text"
                  value={imageCaptionInput}
                  onChange={(e) => setImageCaptionInput(e.target.value)}
                  placeholder="VD: Các em học sinh khối 4 tham gia ngày hội đọc sách"
                  className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs outline-none"
                />
              </div>
            </div>

            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setImageModalOpen(false)}
                className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-200 cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={handleSaveImageBlock}
                className="px-4 py-2 rounded-xl text-xs font-extrabold bg-emerald-700 hover:bg-emerald-800 text-white cursor-pointer"
              >
                {editingImageBlockId ? 'Cập nhật ảnh' : 'Chèn ảnh vào bài'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL: INSERT SAFE HTTPS LINK ================= */}
      {linkModalBlockId && (
        <div
          className="fixed inset-0 z-80 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-3"
          onClick={() => setLinkModalBlockId(null)}
        >
          <div
            className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-md w-full overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3 bg-emerald-900 text-white flex items-center justify-between">
              <span className="font-bold text-sm flex items-center gap-1.5">
                <Link2 className="w-4 h-4 text-amber-300" /> Chèn Liên Kết An Toàn (HTTPS)
              </span>
              <button
                type="button"
                onClick={() => setLinkModalBlockId(null)}
                className="text-emerald-200 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3">
              {linkModalError && (
                <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs font-semibold">
                  {linkModalError}
                </div>
              )}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Nội dung chữ hiển thị *
                </label>
                <input
                  type="text"
                  value={linkLabelInput}
                  onChange={(e) => setLinkLabelInput(e.target.value)}
                  placeholder="VD: Xem thông báo chi tiết tại đây"
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Đường dẫn liên kết (bắt buộc https://) *
                </label>
                <input
                  type="url"
                  value={linkUrlInput}
                  onChange={(e) => setLinkUrlInput(e.target.value)}
                  placeholder="https://..."
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 text-xs font-mono"
                />
              </div>
            </div>
            <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setLinkModalBlockId(null)}
                className="px-3.5 py-1.5 rounded-lg text-xs font-bold text-slate-600 hover:bg-slate-200 cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={handleConfirmInlineLink}
                className="px-3.5 py-1.5 rounded-lg text-xs font-bold bg-emerald-700 hover:bg-emerald-800 text-white cursor-pointer"
              >
                Chèn liên kết
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
