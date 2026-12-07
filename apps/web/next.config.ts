import { resolve } from 'node:path';
import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  allowedDevOrigins: ['127.0.0.1'],
  output: 'standalone',
  outputFileTracingRoot: resolve(import.meta.dirname, '../..'),
  outputFileTracingIncludes: {
    '/**': [
      './node_modules/swagger-ui-dist/package.json',
      './node_modules/swagger-ui-dist/swagger-ui.css',
      './node_modules/swagger-ui-dist/swagger-ui-bundle.js',
      '../../node_modules/swagger-ui-dist/package.json',
      '../../node_modules/swagger-ui-dist/swagger-ui.css',
      '../../node_modules/swagger-ui-dist/swagger-ui-bundle.js',
    ],
  },
  reactStrictMode: true,
};

export default nextConfig;
