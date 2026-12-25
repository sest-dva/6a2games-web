// ============================================================
// ESLint — kontrola chyb v kódu repa (viz docs/kod.md).
// ------------------------------------------------------------
// Hlídá chyby, ne formátování. Tady nejsou žádné ignores, protože soubory
// vybírají volající: scripts/check.js předává jen soubory v gitu,
// scripts/hook-lint.js jeden právě upravený soubor (i nový, který v gitu ještě
// není) a složky, které do gitu nepatří, si přeskakuje sám.
// CommonJS, protože jde o vývojářský nástroj v Node — pravidlo „bez ES modulů"
// platí pro web, ne pro nástroje.
// ============================================================
const js = require('@eslint/js');
const globals = require('globals');
const html = require('eslint-plugin-html');

// Úpravy doporučené sady pravidel platné pro celý projekt.
const PROJECT_RULES = {
  eqeqeq: ['error', 'always', { null: 'ignore' }],
  'no-var': 'error',
  'prefer-const': ['error', { destructuring: 'all' }],
  // Nepoužité parametry a chyba v catch se nehlásí: zpětná volání (Phaser, události) mají
  // parametry dané signaturou a kód píše catch (e) i tam, kde chybu dál nepotřebuje.
  'no-unused-vars': ['error', { args: 'none', caughtErrors: 'none' }],
  // Prázdný catch je v projektu záměrný (localStorage v soukromém režimu, audio).
  'no-empty': ['error', { allowEmptyCatch: true }],
  // Odstraňování řídicích znaků z textu je záměrné (jméno v žebříčku, export textů).
  'no-control-regex': 'off',
};

module.exports = [
  {
    ...js.configs.recommended,
    rules: { ...js.configs.recommended.rules, ...PROJECT_RULES },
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
