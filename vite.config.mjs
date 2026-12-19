export default {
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
