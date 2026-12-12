// 界面覆盖层：右下角的卷轴快捷按钮和 DEBUG 按钮、顶部 AI 状态
import type { ReactNode } from 'react';
import { SCROLL_SHORTCUTS } from '../lib/letterGuide';
import type { LetterMenuAction } from '../lib/letterGuide';
import './hud.css';

// 右下角的按钮栏：children 放在摄像头按钮左侧
export const DebugButton = ({ active, onToggle, children }: { active: boolean; onToggle: () => void; children?: ReactNode }) => (
  <div style={{ position: 'absolute', bottom: '30px', right: '40px', zIndex: 10, display: 'flex', alignItems: 'center', gap: '10px' }}>
    {children}
    <button onClick={onToggle} style={{ padding: '12px 15px', backgroundColor: active ? '#00a6ff' : 'rgba(0,0,0,0.5)', border: '1px solid #FFD700', color: active ? '#000' : '#00a6ff', fontFamily: 'sans-serif', fontSize: '12px', fontWeight: 'bold', cursor: 'pointer', backdropFilter: 'blur(4px)' }}>
      {active ? 'Hide Camera' : '🛠 Show Camera'}
    </button>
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
