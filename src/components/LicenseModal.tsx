import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  Globe,
  KeyRound,
  Loader2,
  Lock,
  LogOut,
  ShieldCheck,
  WifiOff,
  X,
} from 'lucide-react';
import { useLicenseStore } from '@/store/useLicenseStore';
import { useAlbumStore } from '@/store/useAlbumStore';

interface LicenseModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const LicenseModal: React.FC<LicenseModalProps> = ({ isOpen, onClose }) => {
  const license = useLicenseStore((s) => s.license);
  const isSubmitting = useLicenseStore((s) => s.isSubmitting);
  const activate = useLicenseStore((s) => s.activate);
  const deactivate = useLicenseStore((s) => s.deactivate);
  const setStatusMessage = useAlbumStore((s) => s.setStatusMessage);

  const [keyInput, setKeyInput] = useState('');
  const [apiUrl, setApiUrl] = useState(license.apiUrl || '');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [copied, setCopied] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (isOpen) {
      setFeedback(null);
      if (license.apiUrl && !apiUrl) {
        setApiUrl(license.apiUrl);
      }
    }
  }, [isOpen, license.apiUrl, apiUrl]);

  if (!isOpen) return null;

  const handleCopyMachineId = async () => {
    try {
      await navigator.clipboard.writeText(license.machineId);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback if clipboard blocked
      setCopied(false);
    }
  };

  const handleActivate = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (!keyInput.trim()) {
      setFeedback({ type: 'error', text: 'Vui lòng dán mã Key kích hoạt (AFLOW-...).' });
      return;
    }
    const res = await activate(keyInput, apiUrl.trim() || undefined);
    if (res.success) {
      setFeedback({ type: 'success', text: res.message });
      setStatusMessage(res.message);
      setKeyInput('');
    } else {
      setFeedback({ type: 'error', text: res.message });
    }
  };

  const handleDeactivate = async () => {
    setFeedback(null);
    await deactivate();
    setStatusMessage('Đã hủy kích hoạt bản quyền trên máy này');
    setFeedback({ type: 'success', text: 'Đã hủy kích hoạt bản quyền. Ứng dụng trở về chế độ Dùng thử.' });
  };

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
                license.valid
                  ? 'bg-[#22C55E]/15 border-[#22C55E]/40 text-[#22C55E]'
                  : 'bg-[#D4A853]/15 border-[#D4A853]/40 text-[#D4A853]'
              }`}
            >
              {license.valid ? <ShieldCheck className="w-4 h-4" /> : <KeyRound className="w-4 h-4" />}
            </div>
            <div>
              <h2 className="text-sm font-semibold text-[#F2F2F5]">
                Kích hoạt Bản quyền AlbumFlow Studio
              </h2>
              <p className="text-[11px] text-[#8B8B95]">
                Xác thực Ed25519 Offline + tùy chọn đồng bộ Online • Gắn Mã máy & Thời hạn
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
          {/* Machine ID box */}
          <div className="bg-[#121214] border border-[#2E2E35] rounded-lg p-3 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[10px] uppercase tracking-wider text-[#8B8B95]">
                Mã máy của bạn (Machine ID)
              </div>
              <div className="text-sm font-mono font-semibold text-[#D4A853] mt-0.5 select-text">
                {license.machineId}
              </div>
            </div>
            <button
              type="button"
              onClick={handleCopyMachineId}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-[#26262B] border border-[#34343D] hover:border-[#D4A853] text-xs font-medium text-[#F2F2F5] shrink-0 transition-colors"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5 text-[#22C55E]" />
                  Đã chép
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 text-[#D4A853]" />
                  Sao chép
                </>
              )}
            </button>
          </div>

          {/* Current License Status */}
          {license.valid ? (
            <div className="bg-[#22C55E]/10 border border-[#22C55E]/40 rounded-lg p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#86EFAC]">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  Đã kích hoạt — Gói {license.plan}
                </div>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-black/25 text-[10px] text-[#BBF7D0]">
                  {license.verifiedMode === 'online' ? (
                    <>
                      <Globe className="w-3 h-3" />
                      Online
                    </>
                  ) : (
                    <>
                      <WifiOff className="w-3 h-3" />
                      Offline
                    </>
                  )}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-y-1 text-[11px] text-[#D1FAE5]">
                <div>
                  <span className="text-[#86EFAC]/75">Chủ sở hữu:</span>{' '}
                  <span className="font-medium">{license.holder}</span>
                </div>
                <div>
                  <span className="text-[#86EFAC]/75">Mã key:</span>{' '}
                  <span className="font-mono">{license.licenseId}</span>
                </div>
                <div className="col-span-2">
                  <span className="text-[#86EFAC]/75">Thời hạn:</span>{' '}
                  <span className="font-medium">
                    {license.isLifetime
                      ? 'Vĩnh viễn (Lifetime)'
                      : `${license.expiresAt} (còn ${license.daysRemaining ?? 0} ngày)`}
                  </span>
                </div>
              </div>
            </div>
          ) : (
            <div className="bg-[#D4A853]/10 border border-[#D4A853]/35 rounded-lg p-3 flex items-start gap-2.5 text-xs text-[#F3D792]">
              <Lock className="w-4 h-4 shrink-0 mt-0.5 text-[#D4A853]" />
              <div>
                <div className="font-semibold">
                  {license.status === 'expired'
                    ? 'Key bản quyền đã hết hạn'
                    : license.status === 'machine_mismatch'
                      ? 'Key không khớp Mã máy'
                      : license.status === 'clock_tampered'
                        ? 'Cảnh báo đồng hồ hệ thống'
                        : 'Chế độ Dùng thử (Chưa kích hoạt)'}
                </div>
                <p className="text-[11px] text-[#F3D792]/85 mt-0.5 leading-relaxed">
                  Bạn vẫn có thể nhập ảnh, Auto-Fill, chỉnh Typo và Preview không giới hạn. Hãy nhập Key kích hoạt để mở khóa <strong>Xuất file in ấn 300 DPI (JPG / PNG / PDF / PSD)</strong>.
                </p>
              </div>
            </div>
          )}

          {/* Activation Form */}
          <form onSubmit={handleActivate} className="space-y-3">
            <label className="block space-y-1">
              <span className="text-[11px] font-medium text-[#C8C8D2]">
                {license.valid ? 'Đổi / Nâng cấp Key mới' : 'Nhập Key kích hoạt (AFLOW-...)'}
              </span>
              <textarea
                rows={3}
                value={keyInput}
                onChange={(e) => setKeyInput(e.target.value)}
                placeholder="Dán mã kích hoạt bắt đầu bằng AFLOW-... tại đây"
                className="w-full bg-[#121214] border border-[#2E2E35] rounded-md px-3 py-2 text-xs font-mono text-[#F2F2F5] focus:outline-none focus:border-[#D4A853] resize-none select-text"
              />
            </label>

            {/* Optional Online Activation Server URL */}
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
                Cấu hình máy chủ kích hoạt Online (tùy chọn)
              </button>
              {showAdvanced && (
                <div className="mt-2 space-y-1">
                  <input
                    type="url"
                    value={apiUrl}
                    onChange={(e) => setApiUrl(e.target.value)}
                    placeholder="https://license.yourdomain.com/api (để trống = chỉ Offline)"
                    className="w-full bg-[#121214] border border-[#2E2E35] rounded-md px-2.5 py-1.5 text-xs text-[#F2F2F5] focus:outline-none focus:border-[#D4A853] select-text"
                  />
                  <p className="text-[10px] text-[#8B8B95]">
                    Khi có kết nối mạng, hệ thống sẽ gọi <code>POST /activate</code> để kiểm tra thu hồi & giới hạn thiết bị; nếu mất mạng sẽ tự fallback về xác thực chữ ký Ed25519 Offline.
                  </p>
                </div>
              )}
            </div>

            {feedback && (
              <div
                className={`p-2.5 rounded-md border text-xs flex items-start gap-2 ${
                  feedback.type === 'success'
                    ? 'bg-[#22C55E]/10 border-[#22C55E]/40 text-[#86EFAC]'
                    : 'bg-[#EF4444]/10 border-[#EF4444]/40 text-[#FCA5A5]'
                }`}
              >
                {feedback.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                )}
                <span>{feedback.text}</span>
              </div>
            )}

            <div className="pt-1 flex items-center justify-between gap-2">
              {license.valid ? (
                <button
                  type="button"
                  onClick={handleDeactivate}
                  disabled={isSubmitting}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#EF4444]/40 text-[#FCA5A5] hover:bg-[#EF4444]/15 text-xs font-medium disabled:opacity-50"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Hủy kích hoạt
                </button>
              ) : (
                <span />
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-3 py-1.5 rounded-md text-xs font-medium text-[#C8C8D2] hover:bg-[#26262B]"
                >
                  Đóng
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="flex items-center gap-1.5 px-4 py-1.5 rounded-md bg-[#D4A853] hover:bg-[#E5BC6A] text-[#121214] text-xs font-semibold disabled:opacity-50"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      Đang xác thực...
                    </>
                  ) : (
                    <>
                      <KeyRound className="w-3.5 h-3.5" />
                      Kích hoạt Key
                    </>
                  )}
                </button>
              </div>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};
