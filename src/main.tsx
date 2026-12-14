import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { loadUserSettings } from './lib/userSettings'

// 尽早读取用户设置（音量），不等待读取完成就开始渲染；读到后音量和界面会自动更新
loadUserSettings()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
