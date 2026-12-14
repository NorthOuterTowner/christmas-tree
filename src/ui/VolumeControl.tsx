// 右下角的音量控制：喇叭按钮点击静音 / 取消静音；鼠标悬停时在按钮上方弹出垂直音量轴，轴的顶部显示音量。
// 音量作用在 lib/audio.ts 的总音量节点上，调节后保存到设置文件（lib/userSettings.ts），样式在 hud.css。
// 静音和总音量分开保存：静音不改总音量，取消静音后回到原来的总音量
import { useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent, PointerEvent } from 'react';
import { CONFIG } from '../config';
import { useVolumeSettings } from '../hooks/useVolumeSettings';
import { updateVolumeSettings } from '../lib/userSettings';

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

// 喇叭图标（SVG 绘制）：静音时喇叭旁是一个叉，音量较小时一道声波，较大时两道
const SpeakerIcon = ({ level }: { level: number }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    <path className="hud-volume__speaker" d="M3.5 9.5h3.8L12 5.4v13.2l-4.7-4.1H3.5z" />
    {level === 0 ? (
      <path className="hud-volume__mute" d="M15.5 9.5l5 5M20.5 9.5l-5 5" />
    ) : (
      <>
        <path className="hud-volume__wave" d="M15.2 9.3a3.8 3.8 0 0 1 0 5.4" />
        {level > 0.5 && <path className="hud-volume__wave" d="M17.9 6.7a7.5 7.5 0 0 1 0 10.6" />}
      </>
    )}
  </svg>
);

export const VolumeControl = () => {
  const { master, muted } = useVolumeSettings();
  const [dragging, setDragging] = useState(false);
  const trackRef = useRef<HTMLDivElement>(null);
  // 显示的音量：静音时为 0
  const effective = muted ? 0 : master;
  const percent = Math.round(effective * 100);

  // 拖动或用键盘调节时自动取消静音
  const setLevel = (v: number) => updateVolumeSettings({ master: clamp01(v), muted: false });

  // 点击喇叭：有声音时静音（总音量不变）；没有声音时取消静音，总音量原来就是 0 时恢复到 CONFIG.volume.restore
  const toggleMute = () => {
    if (effective > 0) updateVolumeSettings({ muted: true });
    else updateVolumeSettings({ muted: false, master: master > 0 ? master : CONFIG.volume.restore });
  };

  // 指针位置对应的音量：轴的底部为 0，顶部为 1
  const levelAt = (clientY: number) => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.height === 0) return effective;
    return clamp01((rect.bottom - clientY) / rect.height);
  };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    // 捕获指针：拖出音量轴范围后仍能继续调节
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    setLevel(levelAt(e.clientY));
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) setLevel(levelAt(e.clientY));
  };
  const endDrag = () => setDragging(false);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = CONFIG.volume.step;
    const next: Record<string, number> = {
      ArrowUp: effective + step,
      ArrowRight: effective + step,
      ArrowDown: effective - step,
      ArrowLeft: effective - step,
      PageUp: effective + step * 4,
      PageDown: effective - step * 4,
      Home: 0,
      End: 1
    };
    if (!(e.key in next)) return;
    e.preventDefault();
    // 卷轴在 window 上监听 ← → 翻页，这里不让方向键继续传出去
    e.stopPropagation();
    setLevel(next[e.key]);
  };

  return (
    <div className={dragging ? 'hud-volume is-dragging' : 'hud-volume'}>
      <div className="hud-volume__popup">
        <div className="hud-volume__panel">
          <span className="hud-volume__value" aria-hidden="true">{percent}</span>
          <div
            ref={trackRef}
            className="hud-volume__track"
            role="slider"
            tabIndex={0}
            aria-label="音量"
            aria-orientation="vertical"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
            aria-valuetext={muted ? '静音' : `${percent}%`}
            style={{ '--v': effective } as CSSProperties}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            onLostPointerCapture={endDrag}
            onKeyDown={onKeyDown}
          >
            <span className="hud-volume__rail">
              <span className="hud-volume__fill" />
            </span>
            <span className="hud-volume__thumb" />
          </div>
        </div>
      </div>
      <button
        type="button"
        className="hud-scroll-btn hud-volume__btn"
        onClick={toggleMute}
        aria-label="静音"
        aria-pressed={effective === 0}
      >
        <SpeakerIcon level={effective} />
      </button>
    </div>
  );
};
