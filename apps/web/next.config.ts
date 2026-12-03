import type { NextConfig } from 'next';
import { securityHeaders } from './src/config/security-headers';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  headers() {
    const headers = securityHeaders({ isProduction: process.env.NODE_ENV === 'production' });
    return Promise.resolve([{ source: '/:path*', headers }]);
  },
};

export default nextConfig;
