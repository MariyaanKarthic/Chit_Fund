import { useEffect, useRef, useState } from 'react';
import { RotateCw, ZoomIn, ZoomOut } from 'lucide-react';
import Modal from './Modal';

interface Props {
  imageSrc: string;
  onApply: (dataUrl: string) => void;
  onClose: () => void;
}

export default function ImageCropperModal({ imageSrc, onApply, onClose }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0); // in degrees: 0, 90, 180, 270
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const isDragging = useRef(false);
  const dragStart = useRef({ x: 0, y: 0, panX: 0, panY: 0 });

  // Load image
  useEffect(() => {
    const i = new Image();
    i.crossOrigin = 'anonymous';
    i.onload = () => {
      setImg(i);
      setZoom(1);
      setPan({ x: 0, y: 0 });
      setRotation(0);
    };
    i.src = imageSrc;
  }, [imageSrc]);

  // Redraw preview canvas whenever img, zoom, rotation, or pan changes
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !img) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const size = canvas.width; // 300
    ctx.clearRect(0, 0, size, size);

    // Save and transform
    ctx.save();
    ctx.translate(size / 2 + pan.x, size / 2 + pan.y);
    ctx.rotate((rotation * Math.PI) / 180);
    ctx.scale(zoom, zoom);

    // Scale so the shortest side covers the box
    const baseScale = Math.max(size / img.width, size / img.height);
    const drawW = img.width * baseScale;
    const drawH = img.height * baseScale;
    ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
    ctx.restore();

    // Draw dark semi-transparent vignette outside the 1:1 circle
    ctx.save();
    ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
    ctx.beginPath();
    ctx.rect(0, 0, size, size);
    ctx.arc(size / 2, size / 2, size / 2 - 4, 0, Math.PI * 2, true);
    ctx.fill();

    // Circle outline border
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, size / 2 - 4, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }, [img, zoom, rotation, pan]);

  const onMouseDown = (e: React.MouseEvent) => {
    e.preventDefault();
    isDragging.current = true;
    dragStart.current = { x: e.clientX, y: e.clientY, panX: pan.x, panY: pan.y };
  };

  const onMouseMove = (e: React.MouseEvent) => {
    if (!isDragging.current) return;
    const dx = e.clientX - dragStart.current.x;
    const dy = e.clientY - dragStart.current.y;
    setPan({ x: dragStart.current.panX + dx, y: dragStart.current.panY + dy });
  };

  const onMouseUp = () => {
    isDragging.current = false;
  };

  const onTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length === 1) {
      isDragging.current = true;
      const t = e.touches[0];
      dragStart.current = { x: t.clientX, y: t.clientY, panX: pan.x, panY: pan.y };
    }
  };

  const onTouchMove = (e: React.TouchEvent) => {
    if (!isDragging.current || e.touches.length !== 1) return;
    const t = e.touches[0];
    const dx = t.clientX - dragStart.current.x;
    const dy = t.clientY - dragStart.current.y;
    setPan({ x: dragStart.current.panX + dx, y: dragStart.current.panY + dy });
  };

  const applyCrop = () => {
    if (!img) return;
    const exportSize = 256;
    const canvas = document.createElement('canvas');
    canvas.width = exportSize;
    canvas.height = exportSize;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const ratio = exportSize / 300; // 300 is preview canvas width
    ctx.save();
    ctx.translate(exportSize / 2 + pan.x * ratio, exportSize / 2 + pan.y * ratio);
    ctx.rotate((rotation * Math.PI) / 180);
    ctx.scale(zoom, zoom);

    const baseScale = Math.max(exportSize / img.width, exportSize / img.height);
    const drawW = img.width * baseScale;
    const drawH = img.height * baseScale;
    ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
    ctx.restore();

    const dataUrl = canvas.toDataURL('image/jpeg', 0.88);
    onApply(dataUrl);
  };

  return (
    <Modal title="Adjust photo (1:1)" onRequestClose={onClose}>
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16 }}>
        <p className="muted small" style={{ margin: 0, textAlign: 'center' }}>
          Drag the photo to position it inside the circle. Use the slider or buttons to zoom and rotate.
        </p>

        {/* 1:1 Canvas Viewport */}
        <div
          style={{
            width: 300,
            height: 300,
            borderRadius: 'var(--r-md)',
            overflow: 'hidden',
            backgroundColor: '#111',
            boxShadow: 'var(--shadow)',
            cursor: 'grab',
            position: 'relative',
          }}
          onMouseDown={onMouseDown}
          onMouseMove={onMouseMove}
          onMouseUp={onMouseUp}
          onMouseLeave={onMouseUp}
          onTouchStart={onTouchStart}
          onTouchMove={onTouchMove}
          onTouchEnd={onMouseUp}
          onWheel={(e) => {
            e.preventDefault();
            setZoom((z) => Math.max(1, Math.min(3, +(z - e.deltaY * 0.002).toFixed(2))));
          }}
        >
          <canvas ref={canvasRef} width={300} height={300} style={{ display: 'block', width: '100%', height: '100%' }} />
        </div>

        {/* Adjustment Controls: Zoom & Rotate */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, width: '100%', maxWidth: 320 }}>
          <button
            type="button"
            className="btn btn-utility btn-square"
            title="Zoom out"
            aria-label="Zoom out"
            onClick={() => setZoom((z) => Math.max(1, +(z - 0.1).toFixed(2)))}
          >
            <ZoomOut size={16} />
          </button>
          <input
            type="range"
            min={1}
            max={3}
            step={0.01}
            value={zoom}
            aria-label="Zoom photo"
            style={{ flex: 1, accentColor: 'var(--ink)' }}
            onChange={(e) => setZoom(Number(e.target.value))}
          />
          <button
            type="button"
            className="btn btn-utility btn-square"
            title="Zoom in"
            aria-label="Zoom in"
            onClick={() => setZoom((z) => Math.min(3, +(z + 0.1).toFixed(2)))}
          >
            <ZoomIn size={16} />
          </button>
          <button
            type="button"
            className="btn btn-utility btn-square"
            title="Rotate 90 degrees"
            aria-label="Rotate 90 degrees"
            onClick={() => setRotation((r) => (r + 90) % 360)}
          >
            <RotateCw size={16} />
          </button>
        </div>

        {/* Action Buttons */}
        <div className="modal-actions" style={{ width: '100%', marginTop: 8 }}>
          <button type="button" className="btn btn-utility" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn btn-primary" onClick={applyCrop}>
            Apply photo
          </button>
        </div>
      </div>
    </Modal>
  );
}
