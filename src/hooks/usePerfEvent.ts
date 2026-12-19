// 在组件中记录性能日志事件：message 变化且不为 null 时记一条（见 lib/perfLog.ts）
import { useEffect } from 'react';
import { perfEvent } from '../lib/perfLog';

export const usePerfEvent = (message: string | null) => {
  useEffect(() => {
    if (message) perfEvent(message);
  }, [message]);
};
