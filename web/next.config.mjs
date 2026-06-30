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
};
