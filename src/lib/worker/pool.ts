import { Worker } from 'node:worker_threads';
import { existsSync } from 'node:fs';
import path from 'node:path';

/**
 * 在 Node 运行时中启动一个 worker 线程，等待其返回结果后自动回收。
 * 注意：只能在服务端（runtime = 'nodejs'）调用，例如 API Route / Server Action。
 */
export function runWorker<T>(filename: string, workerData: unknown = {}): Promise<T> {
  // 开发环境从源码目录加载；standalone 部署时从打包产物目录加载。
  const candidates = [
    path.join(process.cwd(), 'src', 'workers', filename),
    path.join(process.cwd(), '.next', 'standalone', 'src', 'workers', filename),
  ];
  const workerPath = candidates.find((candidate) => existsSync(candidate));

  if (!workerPath) {
    return Promise.reject(
      new Error(`找不到 worker 脚本 ${filename}，已尝试路径：${candidates.join(' / ')}`),
    );
  }

  return new Promise<T>((resolve, reject) => {
    const worker = new Worker(workerPath, { workerData });
    let settled = false;

    worker.once('message', (message: T) => {
      settled = true;
      resolve(message);
      void worker.terminate();
    });
    worker.once('error', (error) => {
      settled = true;
      reject(error);
    });
    worker.once('exit', (code) => {
      if (!settled) {
        reject(new Error(`Worker 异常退出，code=${code}`));
      }
    });
  });
}
