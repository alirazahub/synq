/** @type {import('next').NextConfig} */
export default {
  reactStrictMode: true,
  // The shared workspace package ships TypeScript source with ESM ".js"
  // import specifiers; teach webpack to bundle it.
  transpilePackages: ["@liveboard/shared"],
  webpack: (config) => {
    config.resolve.extensionAlias = { ".js": [".js", ".ts"] };
    return config;
  },
  // The meetings surface lives at /meet — catch the natural-guess URLs too.
  async redirects() {
    return [
      { source: "/meetings", destination: "/meet", permanent: false },
      { source: "/meetings/:code", destination: "/meet/:code", permanent: false },
      { source: "/meeting", destination: "/meet", permanent: false },
      { source: "/meeting/:code", destination: "/meet/:code", permanent: false },
    ];
  },
};
