/**
 * 宽基份额追踪图右轴可切换的指数配置。
 * symbol 为新浪财经日K线接口代码（sh=上交所，sz=深交所），均已通过接口验证。
 */

export interface IndexConfig {
  /** 前端切换用的 key，同时作为快照文件名 */
  key: string;
  /** 新浪财经日K线 symbol */
  symbol: string;
  /** 展示名称 */
  name: string;
  /** 指数代码 */
  code: string;
}

export const INDEX_CONFIG: IndexConfig[] = [
  { key: 'hs300', symbol: 'sh000300', name: '沪深300', code: '000300' },
  { key: 'sz50', symbol: 'sh000016', name: '上证50', code: '000016' },
  { key: 'csi500', symbol: 'sh000905', name: '中证500', code: '000905' },
  { key: 'csi1000', symbol: 'sh000852', name: '中证1000', code: '000852' },
  { key: 'gem', symbol: 'sz399006', name: '创业板指', code: '399006' },
  { key: 'star50', symbol: 'sh000688', name: '科创50', code: '000688' },
];

export const DEFAULT_INDEX_KEY = 'gem';

export function getIndexConfig(key: string | null | undefined): IndexConfig {
  return INDEX_CONFIG.find((item) => item.key === key) ?? INDEX_CONFIG[0];
}

export function isIndexKey(key: string): boolean {
  return INDEX_CONFIG.some((item) => item.key === key);
}
