// 界面覆盖层：右下角的卷轴快捷按钮、摄像头按钮和音量控制，顶部 AI 状态
import type { ReactNode } from 'react';
import { SCROLL_SHORTCUTS } from '../lib/letterGuide';
import type { LetterMenuAction } from '../lib/letterGuide';
import { SoundSettings } from './SoundSettings';
import { VolumeControl } from './VolumeControl';
import './hud.css';

// 右下角的按钮栏：children 放在摄像头按钮左侧，之后是音量控制和声音设置。
// 层级高于卷轴（z-index 20），音量轴向上弹出时不会被右侧卷轴挡住
export const DebugButton = ({ active, onToggle, children }: { active: boolean; onToggle: () => void; children?: ReactNode }) => (
  <div style={{ position: 'absolute', bottom: '30px', right: '40px', zIndex: 30, display: 'flex', alignItems: 'center', gap: '10px' }}>
    {children}
    {/* 样式与卷轴快捷按钮一致；打开摄像头画面时显示为按下状态 */}
    <button
      type="button"
      className={active ? 'hud-scroll-btn is-active' : 'hud-scroll-btn'}
      onClick={onToggle}
      aria-pressed={active}
    >
      {active ? '隐藏摄像头' : '显示摄像头'}
    </button>
    <VolumeControl />
    <SoundSettings />
  </div>
);

// 重新展开卷轴的快捷按钮，羊皮纸配色与卷轴一致。没有卷轴显示时才渲染；没有信时不显示"信件"
export const ScrollShortcuts = ({ hasLetter, onOpen }: { hasLetter: boolean; onOpen: (action: LetterMenuAction) => void }) => (
  <>
    {SCROLL_SHORTCUTS.filter(s => hasLetter || s.action !== 'letter').map(s => (
      <button key={s.action} type="button" className="hud-scroll-btn" onClick={() => onOpen(s.action)}>
        {s.label}
      </button>
    ))}
  </>
);

export const AiStatus = ({ status }: { status: string }) => (
  <div style={{ position: 'absolute', top: '20px', left: '50%', transform: 'translateX(-50%)', color: status.includes('ERROR') ? '#FF0000' : 'rgba(255, 215, 0, 0.4)', fontSize: '10px', letterSpacing: '2px', zIndex: 10, background: 'rgba(0,0,0,0.5)', padding: '4px 8px', borderRadius: '4px' }}>
    {status}
  </div>
);
