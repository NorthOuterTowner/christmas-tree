// 右下角的设置：齿轮按钮打开模态弹窗，分"声音"和"画面"两部分。
//   声音：分别调节烟花、暴风雪、圣诞音乐、羊皮纸和语音的音量比例。实际音量 = 总音量（喇叭按钮）× 这里的比例，
//         100% 为原样。比例作用在 lib/audio.ts 的分类增益上
//   画面：极光画质（无极光 / 中等 / 完全体），见 lib/displaySettings.ts 和 CONFIG.aurora.quality
// 调节后保存到设置文件（lib/userSettings.ts）。
// 弹窗用 portal 挂在 body 上，盖住卷轴和场景；样式在 soundSettings.css
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { useDisplaySettings } from '../hooks/useDisplaySettings';
import { useVolumeSettings } from '../hooks/useVolumeSettings';
import type { AudioChannel } from '../lib/audio';
import type { AuroraQuality } from '../lib/displaySettings';
import { updateDisplaySettings, updateVolumeSettings } from '../lib/userSettings';
import './soundSettings.css';

// 极光画质的选项，参数见 CONFIG.aurora.quality
const AURORA_OPTIONS: { value: AuroraQuality; label: string }[] = [
  { value: 'off', label: '无极光' },
  { value: 'medium', label: '中等' },
  { value: 'full', label: '完全体' }
];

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
  const aurora = useDisplaySettings().aurora;
  const buttonRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const auroraLabelId = `${titleId}-aurora`;

  // 极光选项：← → / ↑ ↓ 切换到上一个 / 下一个并立即生效，焦点跟着移动
  const onChoiceKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const i = AURORA_OPTIONS.findIndex(o => o.value === aurora);
    const next = AURORA_OPTIONS[(i + step + AURORA_OPTIONS.length) % AURORA_OPTIONS.length];
    updateDisplaySettings({ aurora: next.value });
    const buttons = e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]');
    buttons[AURORA_OPTIONS.indexOf(next)]?.focus();
  };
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
        aria-label="设置"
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
            <button type="button" className="sound-settings__close" onClick={close} aria-label="关闭设置">
              ×
            </button>
            <h2 id={titleId} className="sound-settings__title">设置</h2>
            <p className="sound-settings__hint">调节后自动保存</p>

            <h3 className="sound-settings__section">声音</h3>
            <p className="sound-settings__note">实际音量为右下角的总音量乘以这里的比例</p>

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

            <h3 className="sound-settings__section">画面</h3>
            <div className="sound-settings__row">
              <span id={auroraLabelId} className="sound-settings__label">极光</span>
              {/* 三选一：方向键在选项间移动（与原生单选按钮相同） */}
              <div
                className="sound-settings__choices"
                role="radiogroup"
                aria-labelledby={auroraLabelId}
                onKeyDown={onChoiceKeyDown}
              >
                {AURORA_OPTIONS.map(({ value, label }) => {
                  const checked = aurora === value;
                  return (
                    <button
                      key={value}
                      type="button"
                      role="radio"
                      aria-checked={checked}
                      tabIndex={checked ? 0 : -1}
                      className={`sound-settings__choice${checked ? ' is-checked' : ''}`}
                      onClick={() => updateDisplaySettings({ aurora: value })}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>
            <p className="sound-settings__note">极光最耗显卡，电脑较慢、画面卡顿时选"中等"或"无极光"</p>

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
