import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['**/node_modules/**', '**/dist/**', 'apps/web/test-results/**', 'tools/parity/out/**', '**/.turbo/**', 'apps/ios/**', 'packages/db/migrations/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: { globals: { ...globals.node } },
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', destructuredArrayIgnorePattern: '^_' }],
      '@typescript-eslint/no-non-null-assertion': 'off',
      '@typescript-eslint/no-empty-object-type': 'off',
    },
  },
  {
    // Browser code: the marketing site's script (Pages Functions stay on the node/worker globals above).
    files: ['apps/site/public/**/*.js'],
    languageOptions: { globals: { ...globals.browser } },
  },
  {
    // The web app runs in browsers (its vite.config.ts runs in Node and keeps the node globals too).
    files: ['apps/web/**/*.{ts,tsx}'],
    languageOptions: { globals: { ...globals.browser } },
  },
  {
    // The core must stay category-agnostic and use exact money math.
    files: ['packages/core/src/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { group: ['@rip/category-*', '**/categories/fragrances/**', '**/categories/_template/**'], message: 'Core may not import a category. Go through the CategoryRegistry.' },
          ],
        },
      ],
      'no-restricted-globals': [
        'error',
        { name: 'parseFloat', message: 'No floats in core. Money is bigint cents.' },
      ],
      'no-restricted-properties': [
        'error',
        { object: 'Math', property: 'random', message: 'Use node:crypto. Randomness in core must be cryptographic.' },
        { object: 'Number', property: 'parseFloat', message: 'No floats in core. Money is bigint cents.' },
      ],
    },
  },
);
