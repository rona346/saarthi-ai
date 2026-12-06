const config = {
  // Turbopack already compiles Tailwind through its loader in next.config.ts.
  plugins: process.env.TURBOPACK ? {} : { "@tailwindcss/postcss": {} },
};

export default config;
