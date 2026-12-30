/** The rules that keep Egret readable, as far as a tool can check them. */
import tseslint from 'typescript-eslint'

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/',
      '**/dist*/',
      '.versions/',
      '.same/',
      '.workbench/',
      'src/praxis/',
    ],
  },
  {
    files: ['**/*.ts', '**/*.mjs'],
    languageOptions: { parser: tseslint.parser },
    plugins: { '@typescript-eslint': tseslint.plugin },
    rules: {
      // A line can be read at once. A long text or pattern is not broken up for it.
      'max-len': [
        'error',
        {
          code: 100,
          ignoreUrls: true,
          ignoreStrings: true,
          ignoreTemplateLiterals: true,
          ignoreRegExpLiterals: true,
        },
      ],
      'max-statements-per-line': ['error', { max: 1 }],
      'one-var': ['error', 'never'],
      'no-sequences': 'error',
      'no-nested-ternary': 'error',
      // A function does one thing, and a file has one subject.
      'max-lines-per-function': ['error', { max: 50 }],
      'max-lines': ['error', { max: 300 }],
      // A name means one thing where it is seen.
      '@typescript-eslint/no-shadow': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none' },
      ],
      'prefer-const': 'error',
      eqeqeq: 'error',
      curly: ['error', 'multi-line', 'consistent'],
    },
  },
)
