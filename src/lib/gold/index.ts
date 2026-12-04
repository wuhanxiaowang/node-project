export interface GoldQuote {
  price: number;
  change: number;
  changePercent: number;
  source: string;
  updatedAt: string;
}

interface GoldApiResponse {
  success: boolean;
  resultData: {
    success: boolean;
    data: {
      lastPrice: number;
      raise: number;
      raisePercent: number;
      preClose: number;
      tradeDateTime: {
        year: number;
        monthValue: number;
        dayOfMonth: number;
        hour: number;
        minute: number;
        second: number;
      };
    };
  };
}

export async function getGoldPrice(): Promise<GoldQuote | null> {
  const url = 'https://api.jdjygold.com/gw2/generic/produTools/h5/m/getGoldPrice?goldCode=CZB-JCJ';

  try {
    const response = await fetch(url, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        Accept: 'application/json, text/plain, */*',
        Referer: 'https://jdjygold.com/',
        Origin: 'https://jdjygold.com',
      },
      // 不缓存：每次请求都实时查询京东，前端 30 秒轮询一次即为 30 秒刷新
      cache: 'no-store',
      signal: AbortSignal.timeout(10000),
    });

    if (!response.ok) return null;

    const json = (await response.json()) as GoldApiResponse;
    const data = json.resultData?.data;
    if (!json.success || !json.resultData?.success || !data?.lastPrice) return null;

    const { year, monthValue, dayOfMonth, hour, minute, second } = data.tradeDateTime;
    // 京东返回的是北京时间字段，显式按 UTC-8 换算，避免受服务器本地时区影响
    const updatedAt = new Date(
      Date.UTC(year, monthValue - 1, dayOfMonth, hour - 8, minute, second),
    ).toISOString();

    return {
      price: data.lastPrice,
      change: data.raise ?? 0,
      changePercent: (data.raisePercent ?? 0) * 100,
      source: '浙商银行积存金',
      updatedAt,
    };
  } catch {
    return null;
  }
}
