import { NextResponse } from 'next/server';
import { runWorker } from '@/lib/worker/pool';

// 多线程示例接口：用 worker 线程执行计算，避免阻塞主线程
export const runtime = 'nodejs';
export const maxDuration = 30;

export async function GET() {
  try {
    const result = await runWorker<{ sum: number }>('example.worker.js', {
      numbers: [1, 2, 3, 4, 5],
    });
    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Unknown error' },
      { status: 500 },
    );
  }
}
