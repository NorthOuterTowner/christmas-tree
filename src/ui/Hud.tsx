// 界面覆盖层：右下角 DEBUG 按钮、顶部 AI 状态

export const DebugButton = ({ active, onToggle }: { active: boolean; onToggle: () => void }) => (
  <div style={{ position: 'absolute', bottom: '30px', right: '40px', zIndex: 10, display: 'flex', gap: '10px' }}>
    <button onClick={onToggle} style={{ padding: '12px 15px', backgroundColor: active ? '#00a6ff' : 'rgba(0,0,0,0.5)', border: '1px solid #FFD700', color: active ? '#000' : '#00a6ff', fontFamily: 'sans-serif', fontSize: '12px', fontWeight: 'bold', cursor: 'pointer', backdropFilter: 'blur(4px)' }}>
      {active ? 'Hide Camera' : '🛠 Show Camera'}
    </button>
  </div>
);

export const AiStatus = ({ status }: { status: string }) => (
  <div style={{ position: 'absolute', top: '20px', left: '50%', transform: 'translateX(-50%)', color: status.includes('ERROR') ? '#FF0000' : 'rgba(255, 215, 0, 0.4)', fontSize: '10px', letterSpacing: '2px', zIndex: 10, background: 'rgba(0,0,0,0.5)', padding: '4px 8px', borderRadius: '4px' }}>
    {status}
  </div>
);
