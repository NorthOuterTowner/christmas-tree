// 右下角的声音设置：齿轮按钮打开模态弹窗，分别调节烟花、暴风雪、圣诞音乐、羊皮纸和语音的音量比例。
// 实际音量 = 总音量（喇叭按钮）× 这里的比例，100% 为原样。比例作用在 lib/audio.ts 的分类增益上，
// 调节后保存到设置文件（lib/userSettings.ts）。
// 弹窗用 portal 挂在 body 上，盖住卷轴和场景；样式在 soundSettings.css
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { useVolumeSettings } from '../hooks/useVolumeSettings';
import type { AudioChannel } from '../lib/audio';
import { updateVolumeSettings } from '../lib/userSettings';
import './soundSettings.css';

// 新增可调的声音分类时，同时在 CONFIG.volume.channels 中加上默认值
const CHANNELS: { channel: AudioChannel; label: string }[] = [
  { channel: 'fireworks', label: '烟花音量' },
  { channel: 'blizzard', label: '暴风雪音量' },
  { channel: 'music', label: '圣诞音乐音量' },
  { channel: 'parchment', label: '羊皮纸音量' },
  { channel: 'voice', label: '语音音量' }
];

// 齿轮图标（SVG 绘制）：八个齿加一个圆环，中间镂空
const GearIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    <g className="sound-settings__gear-teeth">
      {[0, 45, 90, 135, 180, 225, 270, 315].map(a => (
        <rect key={a} x="10.5" y="1.6" width="3" height="4.6" rx="0.7" transform={`rotate(${a} 12 12)`} />
      ))}
    </g>
    <circle className="sound-settings__gear-ring" cx="12" cy="12" r="5.3" />
  </svg>
);

export const SoundSettings = () => {
  const [open, setOpen] = useState(false);
  const levels = useVolumeSettings().channels;
  const buttonRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const close = useCallback(() => setOpen(false), []);

  useEffect(() => {
    if (!open) return;
    const button = buttonRef.current;
    // 打开时聚焦弹窗，关闭后焦点回到齿轮按钮
    dialogRef.current?.focus();
    // Esc 关闭：在捕获阶段处理并阻止继续传播，否则 ScrollLetter 在 window 上的监听会同时收起卷轴
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      button?.focus();
    };
  }, [open]);

  const change = (channel: AudioChannel, percent: number) => {
    const channels: Partial<Record<AudioChannel, number>> = {};
    channels[channel] = percent / 100;
    updateVolumeSettings({ channels });
  };

  // 弹窗内的按键不传到 window：滑块上的方向键不会让卷轴翻页。Tab 在弹窗内循环
  const onDialogKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (e.key !== 'Tab') return;
    const items = Array.from(dialogRef.current?.querySelectorAll<HTMLElement>('button, input') ?? []);
    if (items.length === 0) return;
    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement;
    if (e.shiftKey && (active === first || active === dialogRef.current)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && active === last) {
      e.preventDefault();
      first.focus();
    }
  };

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className="hud-scroll-btn hud-volume__btn"
        onClick={() => setOpen(true)}
        aria-label="声音设置"
        aria-haspopup="dialog"
        aria-expanded={open}
      >
        <GearIcon />
      </button>

      {open && createPortal(
        // 点击变暗的背景关闭
        <div className="sound-settings" onPointerDown={e => { if (e.target === e.currentTarget) close(); }}>
          <div
            ref={dialogRef}
            className="sound-settings__dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            tabIndex={-1}
            onKeyDown={onDialogKeyDown}
          >
            <button type="button" className="sound-settings__close" onClick={close} aria-label="关闭声音设置">
              ×
            </button>
            <h2 id={titleId} className="sound-settings__title">声音设置</h2>
            <p className="sound-settings__hint">实际音量为右下角的总音量乘以这里的比例，调节后自动保存</p>

            {CHANNELS.map(({ channel, label }) => {
              const percent = Math.round(levels[channel] * 100);
              const id = `${titleId}-${channel}`;
              return (
                <div key={channel} className="sound-settings__row">
                  <label htmlFor={id} className="sound-settings__label">{label}</label>
                  <span className="sound-settings__value" aria-hidden="true">{percent}%</span>
                  <input
                    id={id}
                    type="range"
                    className="sound-settings__range"
                    min={0}
                    max={100}
                    step={1}
                    value={percent}
                    aria-valuetext={`${percent}%`}
                    style={{ '--v': `${percent}%` } as CSSProperties}
                    onChange={e => change(channel, Number(e.target.value))}
                  />
                </div>
              );
            })}

            <button type="button" className="hud-scroll-btn sound-settings__done" onClick={close}>
              完成
            </button>
          </div>
        </div>,
        document.body
      )}
    </>
  );
};
