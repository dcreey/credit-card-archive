// Lints the tools (Node) and the site's scripts (common.js and the scripts inside each page).
const js = require('@eslint/js');
const globals = require('globals');
const html = require('eslint-plugin-html');

module.exports = [
  { ignores: ['node_modules/', 'dist/', 'snapshots/', 'sources/'] },
  js.configs.recommended,
  // Leaving out a field by destructuring ({ archive, ...rest }) is intended.
  { rules: { 'no-unused-vars': ['error', { ignoreRestSiblings: true }] } },
  { files: ['tools/**/*.js', 'test/**/*.js', 'eslint.config.js'], languageOptions: { sourceType: 'commonjs', globals: globals.node } },
  {
    files: ['common.js', '**/*.html'],
    plugins: { html },
    languageOptions: { sourceType: 'script', globals: { ...globals.browser, CW: 'readonly' } }, // CW: common.js's helpers
  },
];
