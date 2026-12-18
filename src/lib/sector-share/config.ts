/**
 * 行业主题 ETF 配置：每个方向只选一只，共 6 只，全部为上交所 ETF。
 *
 * 筛选口径（2026-12-17 核对）：
 * - 跟踪指数能代表该行业整体，而非单一细分赛道
 * - 份额规模与日均成交额足够大，份额变化不易被申赎套利噪音主导
 * - 上交所 ETF 份额接口与新浪日K接口均可回补历史
 *
 * 份额来源：上交所 ETF 规模接口（query.sse.com.cn）
 * 价格来源：新浪财经日K（sh 前缀）
 */

export interface SectorEtfConfig {
  /** 东财 secid，1 = 上交所 */
  secid: string;
  /** 六位代码 */
  code: string;
  /** 展示名称（含管理人，便于区分同名产品） */
  name: string;
  /** 行业方向标签 */
  direction: string;
  /** 写入 etf_share.category 的分组名（与 direction 一致） */
  category: string;
  /** 跟踪指数名称 */
  indexName: string;
  /** 新浪日K symbol */
  symbol: string;
}

export const SECTOR_ETF_CONFIG: readonly SectorEtfConfig[] = [
  { secid: '1.512480', code: '512480', name: '半导体ETF（国联安）', direction: '半导体', category: '半导体', indexName: '中证全指半导体', symbol: 'sh512480' },
  { secid: '1.512690', code: '512690', name: '酒ETF（鹏华）', direction: '白酒', category: '白酒', indexName: '中证酒', symbol: 'sh512690' },
  { secid: '1.512660', code: '512660', name: '军工ETF（国泰）', direction: '军工', category: '军工', indexName: '中证军工', symbol: 'sh512660' },
  { secid: '1.515880', code: '515880', name: '通信ETF（国泰）', direction: '通信5G', category: '通信5G', indexName: '中证全指通信设备', symbol: 'sh515880' },
  { secid: '1.512170', code: '512170', name: '医疗ETF（华宝）', direction: '医药医疗', category: '医药医疗', indexName: '中证医疗', symbol: 'sh512170' },
  { secid: '1.515790', code: '515790', name: '光伏ETF（华泰柏瑞）', direction: '光伏新能源', category: '光伏新能源', indexName: '中证光伏产业', symbol: 'sh515790' },
] as const;

/** 顶部方向切换顺序 */
export const SECTOR_DIRECTIONS = SECTOR_ETF_CONFIG.map((item) => item.direction);

/** 进入页面默认展示半导体 */
export const DEFAULT_SECTOR_CODE = '512480';

export function getSectorEtf(code: string | null | undefined): SectorEtfConfig {
  return SECTOR_ETF_CONFIG.find((item) => item.code === code) ?? SECTOR_ETF_CONFIG[0];
}

export function isSectorCode(code: string): boolean {
  return SECTOR_ETF_CONFIG.some((item) => item.code === code);
}
