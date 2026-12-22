'use client';

import { X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';

const SEGMENT_COLORS = [
  ['#FF6B6B', '#ee5a5a'], ['#4ECDC4', '#3dbdb5'], ['#FFE66D', '#eed55c'],
  ['#1A535C', '#12434b'], ['#FF9F1C', '#ee8e0b'], ['#2EC4B6', '#1db3a5'],
  ['#E71D36', '#d60c25'], ['#011627', '#000818'], ['#FFBF00', '#eeae00'],
  ['#06D6A0', '#05c590'], ['#EF476F', '#de365e'], ['#118AB2', '#0a79a1'],
  ['#FFD166', '#eec055'], ['#073B4C', '#063a3b'], ['#F78C6B', '#e67b5a'],
];

function getWheelSize(): number {
  if (typeof window === 'undefined') return 560;
  return Math.min(560, window.innerWidth - 48);
}

// ── Web Audio 音效引擎 ──
let audioCtx: AudioContext | null = null;
let lastTickAngle = -1;

function getAudioCtx(): AudioContext {
  if (!audioCtx) audioCtx = new AudioContext();
  return audioCtx;
}

function playTick() {
  try {
    const ctx = getAudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(800, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(200, ctx.currentTime + 0.06);
    gain.gain.setValueAtTime(0.03, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.06);
    osc.connect(gain).connect(ctx.destination);
    osc.start(ctx.currentTime);
    osc.stop(ctx.currentTime + 0.06);
  } catch { /* muted */ }
}

function playWin() {
  try {
    const ctx = getAudioCtx();
    const notes = [523, 659, 784, 1047]; // C5 E5 G5 C6
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, ctx.currentTime + i * 0.12);
      gain.gain.setValueAtTime(0.08, ctx.currentTime + i * 0.12);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.12 + 0.4);
      osc.connect(gain).connect(ctx.destination);
      osc.start(ctx.currentTime + i * 0.12);
      osc.stop(ctx.currentTime + i * 0.12 + 0.4);
    });
  } catch { /* muted */ }
}

// ── 绘制 ──
interface SpinningWheelProps {
  items: { id: number; title: string }[];
  onResult: (item: { id: number; title: string }) => void;
  open: boolean;
  onClose: () => void;
}

function drawWheel(
  ctx: CanvasRenderingContext2D,
  size: number,
  items: { id: number; title: string }[],
  rotation: number
) {
  const cx = size / 2;
  const cy = size / 2;
  const radius = size / 2 - 6;
  const sliceAngle = items.length > 0 ? (2 * Math.PI) / items.length : 0;

  ctx.clearRect(0, 0, size, size);

  if (items.length === 0) {
    ctx.fillStyle = '#333';
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, 2 * Math.PI);
    ctx.fill();
    ctx.fillStyle = '#999';
    ctx.font = "bold 16px 'Montserrat', sans-serif";
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('暂无菜品', cx, cy);
    return;
  }

  items.forEach((item, i) => {
    const startAngle = rotation + i * sliceAngle;
    const endAngle = startAngle + sliceAngle;

    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, radius, startAngle, endAngle);
    ctx.closePath();

    const grad = ctx.createLinearGradient(cx, cy - radius, cx, cy + radius);
    grad.addColorStop(0, SEGMENT_COLORS[i % SEGMENT_COLORS.length][0]);
    grad.addColorStop(1, SEGMENT_COLORS[i % SEGMENT_COLORS.length][1]);
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.strokeStyle = 'rgba(255,255,255,0.3)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(startAngle + sliceAngle / 2);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#fff';
    const fontSize = Math.max(12, Math.min(18, size / 30));
    ctx.font = `bold ${fontSize}px 'Montserrat', sans-serif`;
    ctx.shadowColor = 'rgba(0,0,0,0.5)';
    ctx.shadowBlur = 3;
    const maxLen = Math.max(4, Math.floor(size / 50));
    const text = item.title.length > maxLen ? item.title.slice(0, maxLen + 3) + '..' : item.title;
    ctx.fillText(text, radius - size * 0.04, fontSize * 0.33);
    ctx.restore();
  });

  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, 2 * Math.PI);
  ctx.strokeStyle = 'rgba(251,191,36,0.8)';
  ctx.lineWidth = Math.max(3, size / 90);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cy, radius - 1, 0, 2 * Math.PI);
  ctx.strokeStyle = 'rgba(255,255,255,0.2)';
  ctx.lineWidth = 1;
  ctx.stroke();

  const hubSize = size * 0.07;
  const hubGrad = ctx.createRadialGradient(cx, cy, 0, cx, cy, hubSize * 0.7);
  hubGrad.addColorStop(0, '#fff');
  hubGrad.addColorStop(0.7, '#f5f5f5');
  hubGrad.addColorStop(1, '#ddd');
  ctx.beginPath();
  ctx.arc(cx, cy, hubSize, 0, 2 * Math.PI);
  ctx.fillStyle = hubGrad;
  ctx.fill();
  ctx.strokeStyle = 'rgba(251,191,36,0.8)';
  ctx.lineWidth = Math.max(2, size / 180);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cy, hubSize * 0.3, 0, 2 * Math.PI);
  ctx.fillStyle = '#fbbf24';
  ctx.fill();
}

export default function SpinningWheel({ items, onResult, open, onClose }: SpinningWheelProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [spinning, setSpinning] = useState(false);
  const [showResult, setShowResult] = useState(false);
  const [resultIndex, setResultIndex] = useState<number | null>(null);
  const [confetti, setConfetti] = useState<{ x: number; color: string; delay: number }[]>([]);
  const [wheelSize, setWheelSize] = useState(560);
  const spinItemsRef = useRef(items);
  const rotationRef = useRef(0);
  const animRef = useRef<number>(0);

  useEffect(() => {
    const updateSize = () => setWheelSize(getWheelSize());
    updateSize();
    window.addEventListener('resize', updateSize);
    return () => window.removeEventListener('resize', updateSize);
  }, []);

  // Sync items to ref (MUST run BEFORE draw effect)
  useEffect(() => { spinItemsRef.current = items; }, [items]);

  useEffect(() => {
    if (!open || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = wheelSize * dpr;
    canvas.height = wheelSize * dpr;
    canvas.style.width = wheelSize + 'px';
    canvas.style.height = wheelSize + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawWheel(ctx, wheelSize, spinItemsRef.current, rotationRef.current);
  }, [open, items, wheelSize]);

  const redraw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawWheel(ctx, wheelSize, spinItemsRef.current, rotationRef.current);

    // 播放 tick 音效（指针越过扇区边界时）
    const sliceAngle = (2 * Math.PI) / (spinItemsRef.current.length || 1);
    const normRotation = ((rotationRef.current % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
    const pointerAngle = (2 * Math.PI - normRotation + Math.PI / 2) % (2 * Math.PI); // 12 点方向
    const currentTick = Math.floor(pointerAngle / sliceAngle);
    if (currentTick !== lastTickAngle) {
      lastTickAngle = currentTick;
      playTick();
    }

    ctx.restore();
  }, [wheelSize]);

  const spin = () => {
    if (spinning || items.length === 0) return;
    setSpinning(true);
    setShowResult(false);
    setResultIndex(null);
    lastTickAngle = -1;

    const snapshot = [...spinItemsRef.current];
    const segmentAngle = (2 * Math.PI) / snapshot.length;
    if (snapshot.length === 0) return;
    const targetIndex = Math.floor(Math.random() * snapshot.length);
    const targetAngle = -Math.PI / 2 - (targetIndex * segmentAngle + segmentAngle / 2);
    const fullSpins = 8 + Math.floor(Math.random() * 5);
    const targetRotation = rotationRef.current - fullSpins * 2 * Math.PI + targetAngle;

    const startRotation = rotationRef.current;
    const startTime = performance.now();
    const duration = 4000 + Math.random() * 2000;

    const animate = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(elapsed / duration, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      rotationRef.current = startRotation + (targetRotation - startRotation) * eased;

      redraw();

      if (progress < 1) {
        animRef.current = requestAnimationFrame(animate);
      } else {
        setSpinning(false);
        setResultIndex(targetIndex);
        spinItemsRef.current = snapshot;
        setShowResult(true);
        playWin();

        const colors = ['#FF6B6B', '#4ECDC4', '#FFE66D', '#FF9F1C', '#2EC4B6', '#EF476F', '#FFBF00', '#06D6A0'];
        setConfetti(
          Array.from({ length: 50 }, (_, i) => ({
            x: Math.random() * 100,
            color: colors[i % colors.length],
            delay: Math.random() * 0.6,
          }))
        );
      }
    };

    animRef.current = requestAnimationFrame(animate);
  };

  const handleResult = () => {
    if (resultIndex !== null) {
      onResult(spinItemsRef.current[resultIndex]);
      setShowResult(false);
      setConfetti([]);
    }
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center" onClick={onClose}>
      <div className="absolute inset-0 bg-black/70 backdrop-blur-md" />

      {confetti.map((p, i) => (
        <div
          key={i}
          className="absolute confetti-particle"
          style={{
            left: `${p.x}%`,
            top: '0%',
            backgroundColor: p.color,
            animationDelay: `${p.delay}s`,
          }}
        />
      ))}

      <div className="relative z-10 flex flex-col items-center px-4" onClick={(e) => e.stopPropagation()}>
        <h2 className="font-serif text-2xl sm:text-4xl font-bold text-white mb-4 sm:mb-8 drop-shadow-lg">
          🎰 美食大转盘
        </h2>

        <div className="relative">
          <div className={`absolute inset-[-14px] rounded-full bg-gradient-to-r from-amber-400 via-yellow-300 to-amber-500 opacity-50 blur-2xl ${spinning ? 'animate-pulse' : ''}`} />
          <div className="absolute inset-[-8px] rounded-full border-[3px] border-dashed border-amber-400/40 animate-spin" style={{ animationDuration: '20s' }} />

          <canvas
            ref={canvasRef}
            className="relative rounded-full shadow-2xl"
            style={{ width: wheelSize, height: wheelSize }}
          />

          <div className={`absolute -top-2 left-1/2 -translate-x-1/2 z-20 transition-transform ${spinning ? 'scale-110' : ''}`}>
            <svg width="36" height="50" viewBox="0 0 28 40">
              <defs>
                <filter id="ps">
                  <feDropShadow dx="0" dy="2" stdDeviation="3" floodColor="#000" floodOpacity="0.4" />
                </filter>
              </defs>
              <polygon points="18,46 4,0 32,0" fill="#fff" stroke="#fbbf24" strokeWidth="2" filter="url(#ps)" />
            </svg>
          </div>
        </div>

        <div className="mt-6 sm:mt-10 flex items-center gap-4">
          <button
            onClick={spin}
            disabled={spinning}
            className="px-8 sm:px-12 py-3 sm:py-3.5 rounded-2xl bg-gradient-to-r from-amber-500 to-yellow-500 text-white font-bold text-base sm:text-lg shadow-xl shadow-amber-500/30 hover:from-amber-400 hover:to-yellow-400 transition-all disabled:opacity-50 disabled:cursor-not-allowed active:scale-95"
          >
            {spinning ? (
              <span className="flex items-center gap-2">
                <span className="animate-spin inline-block">🎲</span> 转动中...
              </span>
            ) : (
              '🎲 开始转动'
            )}
          </button>
          <button
            onClick={onClose}
            className="w-11 h-11 rounded-xl bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {showResult && resultIndex !== null && (
          <div className="mt-6 sm:mt-8">
            <div className="glass px-6 sm:px-10 py-4 sm:py-6 flex flex-col items-center gap-3 sm:gap-4 bg-white/95 border-amber-400/50">
              <p className="text-muted text-sm">🎉 恭喜中奖！</p>
              <p className="font-serif text-xl sm:text-2xl font-bold">{spinItemsRef.current[resultIndex]?.title || ''}</p>
              <div className="flex gap-3">
                <button onClick={handleResult} className="px-5 sm:px-6 py-2.5 rounded-xl bg-primary text-white font-semibold text-sm hover:bg-primary-light transition-colors">
                  加入餐单
                </button>
                <button onClick={() => { setShowResult(false); setConfetti([]); }} className="px-5 sm:px-6 py-2.5 rounded-xl bg-surface border border-border text-sm hover:bg-surface-hover transition-colors">
                  再转一次
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
