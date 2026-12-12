// 启动时读取卷轴信的内容：读取中为 undefined，读取失败或没有内容时为 null
import { useEffect, useState } from 'react';
import { LETTER_PATH } from '../config';
import { loadLetter } from '../lib/letter';
import type { LetterContent } from '../lib/letter';

export const useLetter = () => {
  const [letter, setLetter] = useState<LetterContent | null | undefined>(undefined);

  useEffect(() => {
    let cancelled = false;
    loadLetter(LETTER_PATH).then(content => {
      if (!cancelled) setLetter(content);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return letter;
};
