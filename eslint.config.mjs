import nextVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";

const ignored = [
  ".next/**",
  // Downloaded emulator distribution for the offline Linux packaging test.
  ".local/engine249/linux/**/libv86.{js,mjs}",
  ".local/engine249/linux/v86.d.ts",
  "dist/**",
  "node_modules/**",
  "src/generated/**",
  "public/assets/**"
];

const config = [
  {
    ignores: ignored
  },
  ...nextVitals,
  ...nextTypescript,
  {
    rules: {
      "@next/next/no-img-element": "off"
    }
  }
];

export default config;
