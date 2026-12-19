import tailwindcss from "@tailwindcss/vite";

export default {
  plugins: [tailwindcss()],
  server: {
    fs: {
      deny: [
        ".env",
        ".env.*",
        "*.{crt,pem}",
        "**/.git/**",
        "**/private/**",
        "**/imports/**",
        "**/.dev.vars*",
      ],
    },
  },
};
