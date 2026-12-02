import type { NewsSource } from './types';

// 复用参考项目 funds-new-back 中选用的新闻来源
export const NEWS_SOURCES: NewsSource[] = [
  { id: 'wallstreetcn-hot', name: '华尔街见闻', type: 'newsnow' },
  { id: 'thepaper', name: '澎湃新闻', type: 'newsnow' },
  { id: 'cls-hot', name: '财联社热门', type: 'newsnow' },
  { id: '36kr', name: '36氪', type: 'rss', url: 'https://www.36kr.com/feed' },
];
