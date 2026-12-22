# SPEC.md — AlbumFlow Studio (Desktop Photobook & Album Auto-Layout Engine)

## 1. Mục tiêu & Nguyên tắc thiết kế
- Tên dự án: AlbumFlow Studio
- Nền tảng: Windows Desktop Application (Electron + React + Vite + TypeScript + Tailwind + Konva).
- Mục tiêu: Xây dựng phần mềm dàn trang album cưới, phóng sự, gia đình tự động tốc độ cao (tham chiếu Tizino Design, Pixellu SmartAlbums).
- Nguyên tắc cốt lõi:
  1. Tách rời dữ liệu (State) và hình học (Geometry): thêm/bớt ảnh hoặc đổi layout không làm mất `crop` và `typoLayers` đã chỉnh.
  2. Không render full-res lên Canvas: dùng thumbnail `.webp` (cạnh dài tối đa 1000px) để dựng; chỉ đọc ảnh gốc khi Export 300 DPI.
  3. Tọa độ chuẩn hóa (%): mọi slot và typo tính theo `0–100` của Spread để đổi khổ album không vỡ bố cục.
  4. Kho layout tạp chí: bất đối xứng, có khoảng thở, tràn viền, tương phản to-nhỏ; mọi layout đều có thumbnail trực quan.

## 2. Tech Stack & Cấu trúc thư mục
- Desktop Shell: Electron + `contextBridge` IPC
- Frontend: React 18 + Vite + TypeScript + Tailwind CSS + Lucide Icons
- Canvas: `react-konva` + `konva` (layer ảnh, crop nội bộ, typo transform, snap lề, vạch gáy)
- State: `zustand` (+ `immer`, `undo/redo`)
- Image & Export: `sharp` (EXIF, thumbnail, render 300 DPI JPG/PNG), `pdf-lib` (PDF print-ready), `ag-psd` (PSD tách layer)

albumflow-studio/
├── electron/
│   ├── main.ts
│   ├── preload.ts
│   └── services/
│       ├── imageScanner.ts
│       └── exportEngine.ts
├── src/
│   ├── types/album.ts
│   ├── store/useAlbumStore.ts
│   ├── utils/
│   │   ├── layoutMatcher.ts
│   │   └── thumbGenerator.ts
│   ├── components/
│   │   ├── TopBar.tsx
│   │   ├── LeftSidebar.tsx
│   │   ├── SpreadCanvas.tsx
│   │   ├── Filmstrip.tsx
│   │   └── PreviewModal.tsx
├── assets/
│   ├── presets.json
│   ├── templates.json
│   └── typos/
└── SPEC.md

## 3. Data Schema (src/types/album.ts)
- Orientation: 'landscape' | 'portrait' | 'square' (ratio > 1.12 -> landscape, < 0.88 -> portrait, còn lại -> square)
- PhotoAsset: id, fileName, originalPath, thumbPath, width, height, ratio, orientation, usedCount
- AlbumPreset: id, name, unit ('cm'), dpi (300), singleWidth, singleHeight, spreadWidth, spreadHeight, bindingType ('layflat' | 'gutter'), bleedMm, safeMarginMm, gutterWarningMm
- SlotDefinition: id, x (0..100), y (0..100), w (0..100), h (0..100), orientation ('landscape' | 'portrait' | 'square' | 'any'), isBleed?, zIndex?
- TextZone: x, y, w, h, align?
- LayoutTemplate: id, name, category, photoCount, slots, textZones?, allowMirror?
- SlotAssignment: slotId, assetId (string | null), crop ({ scale, offsetX, offsetY })
- TypoLayer: id, name, type ('svg' | 'png' | 'text'), src?, svgContent?, text?, fontFamily?, fontSize?, color, x, y, scale, rotation, opacity, anchor
- SpreadState: id, index, layoutMode ('auto' | 'manual'), templateId, isMirroredX, isMirroredY, gapPercent, paddingPercent, backgroundColor, overrideSlots?, assignments[], typoLayers[]
- AlbumProject: id, name, preset, assets[], spreads[], activeSpreadId

## 4. Quy tắc nghiệp vụ
- Import & Cache: quét đệ quy folder (.jpg, .jpeg, .png, .webp, .tif, .tiff), hash md5(path + mtimeMs + size), xoay EXIF, lưu .webp cạnh tối đa 1000px.
- Auto-Fill: chia ảnh chưa dùng thành cụm 2–5 ảnh, chấm điểm theo khớp số lượng, khớp orientation, sai số tỷ lệ khung (< 1.35), hỗ trợ biến thể Mirror.
- Shuffle & Mirror: đổi template / lật ngang nhưng giữ nguyên danh sách assetId trên spread.
- Custom số ảnh: bấm + / - slot ghi vào overrideSlots, giữ nguyên assetId, crop của slot cũ và giữ nguyên typoLayers. Kéo ảnh thả vào vùng trống tự tạo slot mới.
- Thumbnail layout: mọi layout đều có ảnh preview hoặc SVG vector mini (vẽ gáy đứt nét, ô L/P/S, textZones) có cache.
- Typo: nạp sẵn SVG/PNG từ assets/typos/, hỗ trợ Import file ngoài và Text tùy chỉnh; đổi màu SVG/text; cảnh báo đỏ khi chạm vùng gáy gutterWarningMm.
- Preview & Export: xem lưới toàn bộ album; xuất JPG (300 DPI, q=95), PNG (300 DPI), PDF print-ready (pdf-lib đúng kích thước cm), PSD tách layer (ag-psd: Background, Photo_i, Typo).

## 5. UI Layout (Dark Mode #121214 / #1E1E22)
- TopBar: Preset kích thước, Auto-Fill, Preview, Export.
- LeftSidebar: Tab Layout (lọc số ảnh, thumbnail layout, Shuffle, Mirror, + / - slot, Gap, Padding, Background) & Tab Typo (kho, Import, Text, màu).
- SpreadCanvas: Zoom/Pan, vạch gáy & vùng an toàn, click đúp ảnh để Crop nội bộ.
- Filmstrip: + Nhập ảnh/Folder, lọc Tất cả / Chưa dùng / Đã dùng, badge số lần dùng.

## 6. Thứ tự thực thi
- Bước 1: Scaffold Electron + React + Vite + TS + Tailwind + Konva, nạp assets/presets.json & assets/templates.json, Import & Thumbnail Filmstrip.
- Bước 2: SpreadCanvas, thumbGenerator SVG, Auto-Fill, Shuffle, Mirror, Crop nội bộ, + / - slot không mất dữ liệu.
- Bước 3: Kho Typo SVG/PNG mẫu, Import thủ công, đổi màu, cảnh báo gáy.
- Bước 4: PreviewModal & Export Engine (JPG, PNG, PDF, PSD).
