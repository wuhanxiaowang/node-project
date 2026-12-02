import { NextResponse } from 'next/server';

// 健康检查接口，用于部署后确认 Node 服务是否正常
export const runtime = 'nodejs';

export function GET() {
  return NextResponse.json({
    status: 'ok',
    uptime: process.uptime(),
    timestamp: new Date().toISOString(),
  });
}
