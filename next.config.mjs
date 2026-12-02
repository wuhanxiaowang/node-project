/** @type {import('next').NextConfig} */
const nextConfig = {
  // 生成可独立运行的 Node 服务端产物：.next/standalone/server.js
  output: 'standalone',

  // 确保 worker 脚本被打包进 standalone 产物，部署后仍可用
  outputFileTracingIncludes: {
    '/**': ['./src/workers/**/*'],
  },
};

export default nextConfig;
