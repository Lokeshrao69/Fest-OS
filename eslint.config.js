import js from '@eslint/js';
import hooks from 'eslint-plugin-react-hooks';
import ts from 'typescript-eslint';
export default ts.config(
  { ignores: ['**/dist/**', 'playwright-report/**', 'test-results/**', '.pgdata/**'] },
  js.configs.recommended, ...ts.configs.recommended,
  { rules: { '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }] } },
  { files: ['**/*.{js,mjs}'], languageOptions: { globals: { document: 'readonly', localStorage: 'readonly', console: 'readonly', process: 'readonly', setInterval: 'readonly', self: 'readonly', caches: 'readonly', fetch: 'readonly', Response: 'readonly', URL: 'readonly', Headers: 'readonly' } } },
  { files: ['apps/web/**/*.{ts,tsx}'], plugins: { 'react-hooks': hooks }, rules: { 'react-hooks/rules-of-hooks': 'error', 'react-hooks/exhaustive-deps': 'warn' } },
);
