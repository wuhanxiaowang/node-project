/**
 * 「宽基份额追踪」图的事件标注与阶段色带配置。
 *
 * 说明：
 * - 内容由公开新闻/公告人工整理，仅供图示参考，不构成投资建议。
 * - 日期会自动吸附到「<= 目标日」的最近一个交易日，所以不必是精确交易日。
 * - 想增删标注或阶段，只改本文件即可，无需改动图表组件。
 * - 带 ⚠️ 注释的日期为近似值（取自事件区间的边界或月份），如需严谨请核对官方原文后再改。
 */

export type EventTone = 'up' | 'down' | 'neutral';

/** 事件标注节点 */
export interface MarketEvent {
  /** 目标日期，图上自动吸附到该日或之前的最近交易日 */
  date: string;
  /** 图上竖线顶部的短标签（建议 4~6 字，避免拥挤） */
  label: string;
  /** 鼠标悬停到该竖线附近时显示的详情 */
  detail: string;
  /** 配色：up 偏绿、down 偏红、neutral 偏棕 */
  tone: EventTone;
}

export const EVENTS: MarketEvent[] = [
  { date: '2024-09-24', label: '924行情', detail: '一揽子稳增长政策出台，市场情绪反转、放量上涨', tone: 'up' },
  { date: '2025-04-07', label: '类平准基金', detail: '中央汇金公告认可A股配置价值并增持ETF，定位明确', tone: 'up' },
  // ⚠️ 近似：取「2026-01-15 ~ 02-02」净流出区间的结束日
  { date: '2026-02-02', label: '第一波减持', detail: '高位兑现：宽基ETF区间净流出约8975亿元', tone: 'down' },
  // ⚠️ 近似：取「2026-04-09 ~ 05-28」净流出区间的结束日
  { date: '2026-05-28', label: '第二波减持', detail: '继续降温：区间净流出约3963亿元', tone: 'down' },
  // ⚠️ 近似：取「2026-07-13 ~ 07-17」单周净流入区间的末日
  { date: '2026-07-17', label: '低位回补', detail: '重新入场，7月股票型ETF净流入创单月历史纪录', tone: 'up' },
  // ⚠️ 近似：仅查到「2026年11月国常会」，未核实确切日期，暂取 11-12
  { date: '2026-11-12', label: '国常会定调', detail: '明确优化中央汇金「类平准基金」功能', tone: 'neutral' },
  { date: '2026-12-10', label: '稳市机制', detail: '中央经济工作会议提出完善资本市场稳市机制', tone: 'neutral' },
];

/** 阶段色带（图上按区间铺淡色背景） */
export interface PhaseBand {
  start: string;
  end: string;
  label: string;
  tone: EventTone;
}

export const PHASES: PhaseBand[] = [
  { start: '2024-07-01', end: '2025-04-30', label: '增持期', tone: 'up' },
  { start: '2026-01-01', end: '2026-05-31', label: '减持期', tone: 'down' },
  { start: '2026-07-01', end: '2026-12-31', label: '回补期', tone: 'neutral' },
];
