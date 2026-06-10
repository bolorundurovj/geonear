// @ts-check
import js from "@eslint/js";
import tseslint from "typescript-eslint";
import prettier from "eslint-config-prettier";

export default tseslint.config(
  {
    // Generated / vendored output and binary assets are never linted.
    ignores: [
      "dist/",
      "dist-test/",
      "node_modules/",
      "data/",
      "coverage/",
      "_*.mjs",
      "rg_cities1000.csv",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: "module",
    },
    rules: {
      // TypeScript already checks for undefined identifiers; avoids needing
      // to declare Node/DOM globals (process, fetch, TextEncoder, ...).
      "no-undef": "off",
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
    },
  },
  {
    // Dev tooling can be a little looser.
    files: ["scripts/**/*.ts", "test/**/*.ts"],
    rules: {
      "@typescript-eslint/no-explicit-any": "off",
    },
  },
  // Must be last: turns off rules that conflict with Prettier formatting.
  prettier,
);
