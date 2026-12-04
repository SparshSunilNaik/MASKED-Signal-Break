// ESLint flat config. Server, shared and test code is CommonJS on Node; the client is
// plain browser scripts that share globals through `window`.
const js = require('@eslint/js');
const globals = require('globals');

module.exports = [
  { ignores: ['node_modules/**', 'docs/**'] },
  js.configs.recommended,
  {
    files: ['server/**/*.js', 'test/**/*.js', 'eslint.config.js'],
    languageOptions: { sourceType: 'commonjs', globals: { ...globals.node } },
  },
  {
    // Loaded by both: require() on the server, a <script> tag in the browser.
    files: ['shared/**/*.js'],
    languageOptions: { sourceType: 'script', globals: { ...globals.node, ...globals.browser } },
  },
  {
    files: ['client/**/*.js', 'script.js'],
    languageOptions: { sourceType: 'script', globals: { ...globals.browser, io: 'readonly' } },
  },
  {
    rules: {
      'no-unused-vars': ['error', { args: 'none', caughtErrors: 'none' }],
      'no-empty': ['error', { allowEmptyCatch: true }],
      eqeqeq: ['error', 'always', { null: 'ignore' }],
      'prefer-const': 'error',
      'no-var': 'error',
    },
  },
  {
    // The mini-game module was written in ES5 style on purpose; leave its `var`s alone.
    files: ['client/js/tasks.js'],
    rules: { 'no-var': 'off', 'prefer-const': 'off' },
  },
];
