// ============================================================
// ESLint — kontrola chyb v kódu webu (spouští scripts/check.js, viz docs/kod.md).
// ------------------------------------------------------------
// Hlídá chyby, ne formátování. Kontrolují se jen soubory v gitu; jejich
// seznam předává scripts/check.js, proto tu nejsou žádné ignores.
// CommonJS, protože jde o vývojářský nástroj v Node — pravidlo „bez ES modulů"
// platí pro web, ne pro nástroje.
// ============================================================
const js = require('@eslint/js');
const globals = require('globals');
const html = require('eslint-plugin-html');

const ERROR_RULES = {
  eqeqeq: ['error', 'always', { null: 'ignore' }],
  'no-var': 'error',
  'prefer-const': ['error', { destructuring: 'all' }],
  'no-unused-vars': ['error', { args: 'none', caughtErrors: 'none' }],
  // Prázdný catch je v projektu záměrný (localStorage v soukromém režimu, audio).
  'no-empty': ['error', { allowEmptyCatch: true }],
  // Odstraňování řídicích znaků z textu je záměrné (jméno v žebříčku, export textů).
  'no-control-regex': 'off',
};

module.exports = [
  {
    ...js.configs.recommended,
    rules: { ...js.configs.recommended.rules, ...ERROR_RULES },
  },

  // Web: klasické skripty v prohlížeči (žádné moduly)
  {
    files: ['**/*.html', 'menu-ambient.js', 'games/*/js/**/*.js'],
    plugins: { html },
    languageOptions: {
      sourceType: 'script',
      globals: { ...globals.browser },
    },
  },

  // Party Survivors: vše visí na window.PS, Phaser se načítá z CDN
  {
    files: ['games/party-survivors/js/**/*.js'],
    languageOptions: {
      globals: { PS: 'readonly', Phaser: 'readonly' },
    },
  },

  // Leaderboard backend: Cloudflare Worker (ES modul, prostředí service workeru)
  {
    files: ['games/party-survivors/leaderboard-server/src/**/*.js'],
    languageOptions: {
      sourceType: 'module',
      globals: { ...globals.serviceworker },
    },
  },

  // Vývojářské nástroje v Node
  {
    files: ['eslint.config.cjs', 'scripts/**/*.js', 'games/*/tools/**/*.js'],
    languageOptions: {
      sourceType: 'commonjs',
      globals: { ...globals.node },
    },
  },
];
