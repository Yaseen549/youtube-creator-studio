/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  images: {
    unoptimized: true,
  },
  experimental: {
    // Allow large direct video uploads (up to 600 MB) through Next.js middleware without 10 MB body truncation
    middlewareClientMaxBodySize: '600mb',
  },
  webpack: (config, { isServer }) => {
    if (isServer) {
      const existing = Array.isArray(config.externals) ? config.externals : [];
      config.externals = [...existing, { 'node:sqlite': 'commonjs node:sqlite' }];
    }
    return config;
  },
};

export default nextConfig;
