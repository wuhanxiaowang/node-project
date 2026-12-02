'use strict';

const { parentPort, workerData } = require('node:worker_threads');

if (!parentPort) {
  throw new Error('该文件只能作为 worker_threads 的 worker 启动');
}

const numbers = Array.isArray(workerData && workerData.numbers) ? workerData.numbers : [];

parentPort.postMessage({
  sum: numbers.reduce((total, n) => total + n, 0),
});
