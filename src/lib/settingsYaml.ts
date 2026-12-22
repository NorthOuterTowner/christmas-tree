// 用户设置文件（YAML）的读写，分 volume（音量）和 display（画面）两组。
// 设置文件只有"分组 → 键: 值"两层，值为数字、true / false 或不带空格的单词，
// 这里只实现这部分 YAML 语法，不引入完整的 YAML 库：
//   - 支持 # 注释、空行、两层缩进的映射
//   - 不支持的写法（列表、行内 {}、多行字符串等）所在的行会被跳过，对应的设置使用默认值
import { AUDIO_CHANNELS, gainToSlider } from './audio';
import type { AudioChannel, VolumeSettings } from './audio';
import { isAuroraQuality } from './displaySettings';
import type { DisplaySettings } from './displaySettings';

type Scalar = number | boolean | string;

// 设置文件中音量值的含义：perceptual 为按听感变化的滑块位置
const VOLUME_SCALE = 'perceptual';
type YamlDoc = Record<string, Record<string, Scalar>>;

const parseScalar = (raw: string): Scalar => {
  const v = raw.trim().replace(/^(['"])(.*)\1$/, '$2');
  if (/^(true|false)$/i.test(v)) return v.toLowerCase() === 'true';
  const n = Number(v);
  return v !== '' && Number.isFinite(n) ? n : v;
};

// 去掉行尾注释：# 位于行首或前面是空白时才算注释
const stripComment = (line: string) => {
  const i = line.search(/(^|\s)#/);
  return i < 0 ? line : line.slice(0, i);
};

export const parseYaml = (text: string): YamlDoc => {
  const doc: YamlDoc = {};
  let section: Record<string, Scalar> | null = null;
  for (const rawLine of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const line = stripComment(rawLine).trimEnd();
    if (!line.trim()) continue;
    const m = /^( *)([A-Za-z_][\w-]*)\s*:\s*(.*)$/.exec(line);
    if (!m) continue;
    const [, indent, key, value] = m;
    if (indent.length === 0) {
      // 顶层键：值为空时开始一个分组
      section = value === '' ? (doc[key] = {}) : null;
    } else if (section && value !== '') {
      section[key] = parseScalar(value);
    }
  }
  return doc;
};

// 从设置文件中取出音量设置；缺少或格式不对的项不出现在结果中，由调用方用默认值补齐
export const readVolumeSettings = (doc: YamlDoc): Partial<Omit<VolumeSettings, 'channels'>> & { channels: Partial<Record<AudioChannel, number>> } => {
  const v = doc.volume ?? {};
  // 旧版设置文件没有 scale 项，里面存的是线性增益（直接乘到声音上的系数）。
  // 换算成按听感变化的滑块位置，保证升级后听到的音量不变
  const legacy = v.scale !== VOLUME_SCALE;
  const toSlider = (x: number) => (legacy ? gainToSlider(x) : x);
  const num = (x: Scalar | undefined) =>
    typeof x === 'number' && Number.isFinite(x) ? toSlider(Math.min(1, Math.max(0, x))) : undefined;
  const channels: Partial<Record<AudioChannel, number>> = {};
  for (const c of AUDIO_CHANNELS) {
    const n = num(v[c]);
    if (n !== undefined) channels[c] = n;
  }
  return {
    master: num(v.master),
    muted: typeof v.muted === 'boolean' ? v.muted : undefined,
    channels
  };
};

// 各项在设置文件中的说明
const CHANNEL_NOTES: Record<AudioChannel, string> = {
  fireworks: '开场烟花',
  blizzard: '暴风雪',
  music: '圣诞背景音乐',
  parchment: '卷轴的羊皮纸声',
  voice: '语音条'
};

// 从设置文件中取出画面设置；缺少或格式不对的项不出现在结果中，由调用方用默认值补齐
export const readDisplaySettings = (doc: YamlDoc): Partial<DisplaySettings> => {
  const d = doc.display ?? {};
  return { aurora: isAuroraQuality(d.aurora) ? d.aurora : undefined };
};

const fmt = (n: number) => String(Math.round(n * 100) / 100);

type Row = [string, string, string];

// 一个分组：键、值、行尾说明对齐
const section = (name: string, rows: Row[]) => {
  const width = Math.max(...rows.map(([k, v]) => k.length + v.length + 2));
  return [`${name}:`, ...rows.map(([k, v, note]) => `  ${`${k}: ${v}`.padEnd(width)}  # ${note}`)];
};

export const serializeUserSettings = (volume: VolumeSettings, display: DisplaySettings) => {
  const volumeRows: Row[] = [
    ['scale', VOLUME_SCALE, '音量按听感变化；没有这一项时按旧版的线性增益读取并换算'],
    ['master', fmt(volume.master), '总音量（右下角的喇叭）'],
    ['muted', String(volume.muted), '是否静音，与总音量分开保存，取消静音后回到原来的总音量'],
    ...AUDIO_CHANNELS.map((c): Row => [c, fmt(volume.channels[c]), CHANNEL_NOTES[c]])
  ];
  const displayRows: Row[] = [
    ['aurora', display.aurora, '极光画质：off 不显示，medium 中等，full 完全体（配置较低的电脑选 off 或 medium）']
  ];
  return [
    '# 圣诞树的用户设置，由应用在调节后自动写入。',
    '# 可以手动修改；缺少的项或格式不对的项使用 src/config.ts 中的默认值（CONFIG.volume、CONFIG.aurora.defaultQuality）。',
    '# 音量取值 0~1，表示听起来的响度：听到的响度 ≈ master × 该类声音的比例（muted 为 true 时为 0）',
    ...section('volume', volumeRows),
    '',
    '# 画面设置',
    ...section('display', displayRows),
    ''
  ].join('\n');
};
