import next from "@next/eslint-plugin-next";
import parser from "@typescript-eslint/parser";
import hooks from "eslint-plugin-react-hooks";

export default [{
  files: ["src/**/*.{ts,tsx}", "tests/**/*.mts"],
  languageOptions: { parser },
  plugins: { "@next/next": next, "react-hooks": hooks },
  rules: {
    ...next.configs["core-web-vitals"].rules,
    "react-hooks/rules-of-hooks": "error",
    "react-hooks/exhaustive-deps": "warn",
    "no-debugger": "error",
    "no-unreachable": "error",
  },
}];
