import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  // Set only by the Dockerfile. Amplify must not get a standalone build: it breaks routing.
  output: process.env.BUILD_STANDALONE === 'true' ? 'standalone' : undefined,
  turbopack: {
    root: process.cwd(),
  },
}

export default nextConfig
