/** The rules that keep Egret readable, as far as a tool can check them. */
import tseslint from 'typescript-eslint'

/** The folders of src, in the order of a quiz's life. Each may use only those before it. */
const FOLDERS = [
  'shared',
  'storage',
  'praxis',
  'quiz',
  'paper',
  'printing',
  'scan',
  'grades',
  'names',
  'course',
  'update',
  'web',
  'commands',
]
const only = (files, group, message) => ({
  files,
  rules: { 'no-restricted-imports': ['error', { patterns: [{ group, message }] }] },
})
const folderOrder = FOLDERS.map((folder, place) =>
  only(
    [`src/${folder}/**`],
    [...FOLDERS.slice(place + 1).map(later => `**/${later}/*`), '**/program', '**/egret'],
    `src/${folder} may use only the folders before it in FOLDERS (tools/eslint.config.mjs)`,
  ),
)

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
  ...folderOrder,
  // Taking in a scan records what was read, so this one file of the scan folder uses the results.
  only(
    ['src/scan/read-scan.ts'],
    ['**/names/*', '**/course/*', '**/update/*', '**/web/*', '**/commands/*'],
    'src/scan/read-scan.ts may also use src/grades/results, and nothing else that comes later',
  ),
  // The starter first installed is never replaced, so what it is made of stays as little as can be.
  {
    files: ['src/egret.ts', 'src/update/starter.ts', 'src/update/versions.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: String.raw`^\.(?!.*/(starter|versions)$)`,
              message: 'the starter uses nothing of Egret but src/update/versions.ts',
            },
          ],
        },
      ],
    },
  },
)
