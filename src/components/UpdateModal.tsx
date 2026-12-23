import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowUpCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Loader2,
  RefreshCw,
  X,
} from 'lucide-react';
import { CURRENT_APP_VERSION, useUpdateStore } from '@/store/useUpdateStore';

interface UpdateModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const UpdateModal: React.FC<UpdateModalProps> = ({ isOpen, onClose }) => {
  const updateInfo = useUpdateStore((s) => s.updateInfo);
  const isChecking = useUpdateStore((s) => s.isChecking);
  const customUrl = useUpdateStore((s) => s.customUrl);
  const setCustomUrl = useUpdateStore((s) => s.setCustomUrl);
  const checkForUpdate = useUpdateStore((s) => s.checkForUpdate);
  const dismissUpdate = useUpdateStore((s) => s.dismissUpdate);

  const [urlInput, setUrlInput] = useState(customUrl);
  const [showAdvanced, setShowAdvanced] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setUrlInput(customUrl);
      if (!updateInfo && !isChecking) {
        void checkForUpdate();
      }
    }
  }, [isOpen, customUrl, updateInfo, isChecking, checkForUpdate]);

  if (!isOpen) return null;

  const handleManualCheck = async () => {
    setCustomUrl(urlInput);
    await checkForUpdate(urlInput);
  };

  const handleOpenDownload = async () => {
    const url = updateInfo?.downloadUrl || 'https://github.com/truongthehoc/QA-Album/releases';
    if (window.albumflow?.openExternal) {
      await window.albumflow.openExternal(url);
      return;
    }
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const formattedDate = updateInfo?.publishedAt
    ? new Date(updateInfo.publishedAt).toLocaleDateString('vi-VN')
    : null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-6"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg bg-[#1E1E22] border border-[#2E2E35] rounded-xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-[#2E2E35] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div
              className={`w-8 h-8 rounded-lg flex items-center justify-center border ${
                updateInfo?.hasUpdate
                  ? 'bg-[#38BDF8]/15 border-[#38BDF8]/40 text-[#38BDF8]'
                  : 'bg-[#D4A853]/15 border-[#D4A853]/40 text-[#D4A853]'
              }`}
            >
              <ArrowUpCircle className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-[#F2F2F5]">Cập nhật AlbumFlow Studio</h2>
              <p className="text-[11px] text-[#8B8B95]">
                Phiên bản hiện tại: <span className="text-[#C8C8D2] font-mono">v{CURRENT_APP_VERSION}</span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-md text-[#8B8B95] hover:text-[#F2F2F5] hover:bg-[#2A2A32]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4">
          {isChecking ? (
            <div className="py-6 flex flex-col items-center justify-center gap-2 text-xs text-[#C8C8D2]">
              <Loader2 className="w-5 h-5 animate-spin text-[#D4A853]" />
              <span>Đang kiểm tra phiên bản mới...</span>
            </div>
          ) : updateInfo?.error ? (
            <div className="p-3.5 rounded-lg bg-[#EF4444]/10 border border-[#EF4444]/40 flex items-start gap-2.5 text-xs text-[#FCA5A5]">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <div className="font-semibold">Không thể kiểm tra cập nhật</div>
                <p className="text-[11px] opacity-90 mt-0.5">{updateInfo.error}</p>
              </div>
            </div>
          ) : updateInfo?.hasUpdate ? (
            <div className="space-y-3">
              <div className="p-3.5 rounded-lg bg-[#38BDF8]/10 border border-[#38BDF8]/40 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#7DD3FC]">
                    Đã có phiên bản mới: v{updateInfo.latestVersion}
                  </span>
                  {updateInfo.mandatory && (
                    <span className="px-1.5 py-0.5 rounded bg-[#EF4444]/20 border border-[#EF4444]/40 text-[10px] font-semibold text-[#FCA5A5]">
                      Khuyên cập nhật ngay
                    </span>
                  )}
                </div>
                <div className="text-[11px] text-[#BAE6FD]">
                  {updateInfo.releaseName}
                  {formattedDate ? ` • Phát hành ${formattedDate}` : ''}
                </div>
              </div>

              {updateInfo.releaseNotes && (
                <div className="space-y-1">
                  <div className="text-[11px] font-medium text-[#C8C8D2]">Nội dung cập nhật</div>
                  <div className="max-h-40 overflow-y-auto bg-[#121214] border border-[#2E2E35] rounded-md p-3 text-xs text-[#D4D4DC] whitespace-pre-wrap leading-relaxed select-text">
                    {updateInfo.releaseNotes}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="p-3.5 rounded-lg bg-[#22C55E]/10 border border-[#22C55E]/40 flex items-start gap-2.5 text-xs text-[#86EFAC]">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <div className="font-semibold">Bạn đang dùng phiên bản mới nhất!</div>
                <p className="text-[11px] text-[#BBF7D0]/85 mt-0.5">
                  AlbumFlow Studio v{CURRENT_APP_VERSION} đã cập nhật đầy đủ các tính năng mới nhất.
                </p>
              </div>
            </div>
          )}

          {/* Optional Custom Update Manifest URL */}
          <div>
            <button
              type="button"
              onClick={() => setShowAdvanced((v) => !v)}
              className="flex items-center gap-1 text-[11px] text-[#8B8B95] hover:text-[#D4A853] transition-colors"
            >
              {showAdvanced ? (
                <ChevronDown className="w-3.5 h-3.5" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5" />
              )}
              Nguồn kiểm tra cập nhật (mặc định: GitHub Releases)
            </button>
            {showAdvanced && (
              <div className="mt-2 space-y-1">
                <input
                  type="url"
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                  placeholder="https://yourdomain.com/latest.json (để trống = GitHub Releases)"
                  className="w-full bg-[#121214] border border-[#2E2E35] rounded-md px-2.5 py-1.5 text-xs text-[#F2F2F5] focus:outline-none focus:border-[#D4A853] select-text"
                />
                <p className="text-[10px] text-[#8B8B95]">
                  JSON tùy chỉnh trả về: <code>{`{ "version": "0.2.0", "releaseNotes": "...", "downloadUrl": "https://..." }`}</code>
                </p>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-[#2E2E35] flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={handleManualCheck}
            disabled={isChecking}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#26262B] border border-[#35353E] hover:border-[#D4A853] text-xs font-medium text-[#E5E5EB] disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isChecking ? 'animate-spin' : ''}`} />
            Kiểm tra lại
          </button>

          <div className="flex items-center gap-2">
            {updateInfo?.hasUpdate && !updateInfo.mandatory && (
              <button
                type="button"
                onClick={() => {
                  dismissUpdate(updateInfo.latestVersion);
                  onClose();
                }}
                className="px-3 py-1.5 rounded-md text-xs font-medium text-[#8B8B95] hover:text-[#F2F2F5] hover:bg-[#26262B]"
              >
                Bỏ qua bản này
              </button>
            )}
            {updateInfo?.hasUpdate ? (
              <button
                type="button"
                onClick={handleOpenDownload}
                className="flex items-center gap-1.5 px-4 py-1.5 rounded-md bg-[#38BDF8] hover:bg-[#7DD3FC] text-[#0B1220] text-xs font-semibold"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Tải bản v{updateInfo.latestVersion}
              </button>
            ) : (
              <button
                type="button"
                onClick={onClose}
                className="px-3 py-1.5 rounded-md text-xs font-medium text-[#C8C8D2] hover:bg-[#26262B]"
              >
                Đóng
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
