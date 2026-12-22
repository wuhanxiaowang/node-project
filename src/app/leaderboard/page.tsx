import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'AI 榜单 · 大模型排行榜',
  description: '嵌入 AIHOT 大模型实测排行榜，查看综合、编程、科研等方向的最新排名',
};

export default function LeaderboardPage() {
  return (
    <main className="embed-page">
      <div className="embed-toolbar">
        <span>AIHOT 大模型排行榜 · 内容来自 aihot.news，通过同源代理展示</span>
        <a href="https://aihot.news/leaderboard" target="_blank" rel="noopener noreferrer">
          在新窗口打开 ↗
        </a>
      </div>
      <iframe
        className="embed-frame"
        src="/api/aihot/leaderboard"
        title="AIHOT 大模型排行榜"
      />
    </main>
  );
}
