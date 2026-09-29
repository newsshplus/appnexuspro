import js from "@eslint/js";
import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["dist"] },
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    files: ["**/*.{ts,tsx}"],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
    },
    plugins: {
      "react-hooks": reactHooks,
      "react-refresh": reactRefresh,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      "react-refresh/only-export-components": ["warn", { allowConstantExport: true }],
      "@typescript-eslint/no-unused-vars": "off",
      // Dívida pré-existente: ~830 usos de `any` espalhados pelo app. Manter como
      // aviso para não bloquear o pipeline; a remoção é um refactor por módulo.
      "@typescript-eslint/no-explicit-any": "warn",
      // Padrões intencionais do app: `catch {}` usado como fallback silencioso.
      "no-empty": ["error", { allowEmptyCatch: true }],
      // Usado de propósito para remover caracteres de controle vindos de respostas de IA.
      "no-control-regex": "off",
      "@typescript-eslint/ban-ts-comment": ["warn", { "ts-ignore": true }],
    },
  },
);
