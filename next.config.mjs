/** @type {import('next').NextConfig} */
export default {
  output: "standalone",                 // small self-contained build for Docker/hosting
  serverExternalPackages: ["pg", "playwright"],
  poweredByHeader: false,
  allowedDevOrigins: ["127.0.0.1", "localhost", "192.168.*.*", "10.*.*.*"],
  async headers() {
    return [
      { source: "/api/v1/:path*", headers: [
        { key: "Access-Control-Allow-Origin", value: "*" },
        { key: "Access-Control-Allow-Methods", value: "GET, POST, OPTIONS" },
        { key: "Access-Control-Allow-Headers", value: "Content-Type" } ] },
      { source: "/api/health", headers: [{ key: "Access-Control-Allow-Origin", value: "*" }] },
      { source: "/:path*", headers: [
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        { key: "X-Frame-Options", value: "SAMEORIGIN" },
        { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" } ] },
    ];
  },
};
