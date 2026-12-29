// ============================================================
// Party Survivors — herní data a všechna laditelná čísla hry
// (hrdinové, útoky a perky, upgrady, klíče, nepřátelé, bossové, balanc).
// Logika ve scénách a systémech čísla jen čte; vzhled efektů (barvy, délky
// animací) zůstává u kódu, který je kreslí.
// ============================================================
window.PS = window.PS || {};

// Registr scén — každý soubor scény se sem přidá, main.js z toho staví hru
PS.scenes = [];

// ---------- Paleta (ladí s neonovým stylem webu) ----------
PS.COLORS = {
  bg:      0x030008, // temná klubová čerň
  pink:    0xff2bd6,
  cyan:    0x00ffff,
  yellow:  0xffe600,
  green:   0x39ff14,
  orange:  0xff9100,
  purple:  0xb44cff,
  red:     0xff3b3b,
  white:   0xffffff,
  dark:    0x030008,
  confetti: [0xff2bd6, 0x00ffff, 0xffe600, 0x39ff14, 0xff9100, 0xb44cff],
};

PS.STORAGE = {
  keys: 'ps_keys',     // nastavení kláves
  best: 'ps_best',     // LEGACY — starý rekord bez jména; v menu se maže
  record: 'ps_record', // rekord — JSON { time, name } (od zavedení jmen)
  name: 'ps_name',     // naposledy zadané herní jméno (předvyplňuje se)
  touch: 'ps_touch',   // dotykové volby — JSON { size, opacity } (joystick)
  muted: 'ps_muted',   // vypnutý zvuk (M) — '1' / '0'
};

// ---------- Hudba na pozadí ----------
// Seznam tracků (PS.MUSIC) je v js/playlist.js — AUTOGENEROVANÝ skriptem
// tools/build-music.js (komprese masterů z music/ na 128k MP3 + tento seznam).
// Přehrávání řeší js/music.js (sekvenčně podle abecedy, ve smyčce, s crossfade).

// ---------- Hrdinové (list „Hrdinové") ----------
// intro1/intro2 = doslovné texty ze sloupců „Intro 1. řádek" / „Intro 2. řádek"
PS.HEROES = [
  {
    id: 'rashid', name: 'Rashid', attackId: 'bliti', color: 0x39ff14,
    intro1: 'Primární útok: blití',
    intro2: 'Speciální schopnost: Udílí o 16 % vyšší poškození.',
    passive: { type: 'damage', value: 0.16 },
  },
  {
    id: 'poskok', name: 'Poskok', attackId: 'chcani', color: 0xffe600,
    intro1: 'Primární útok: chcaní',
    intro2: 'Speciální schopnost: Pohybuje se o 22 % rychleji.',
    passive: { type: 'moveSpeed', value: 0.22 },
  },
  {
    id: 'dong', name: 'Don G', attackId: 'tagovani', color: 0xff2bd6,
    intro1: 'Primární útok: tagování',
    intro2: 'Speciální schopnost: Každý XP point mu přidá o 6 % více XP.',
    passive: { type: 'xpGain', value: 0.06 },
  },
  {
    id: 'kaar', name: 'Kaar', attackId: 'lahvac', color: 0xc77b30,
    intro1: 'Primární útok: házení lahváčem',
    intro2: 'Speciální schopnost: Regeneruje navíc 1 HP každou sekundu.',
    passive: { type: 'regen', value: 1 },
  },
  {
    id: 'fjodor', name: 'Fjodor Ket', attackId: 'vajgly', color: 0xa8c020,
    intro1: 'Primární útok: plivání vajglů',
    intro2: 'Speciální schopnost: Všechny jeho útoky mají o 12 % kratší cooldown (rychlejší útoky).',
    passive: { type: 'cooldown', value: 0.12 },
  },
  {
    id: 'extreme', name: 'eXtreme', attackId: 'pivo', color: 0xffb400,
    intro1: 'Primární útok: rozlejvání piva',
    intro2: 'Speciální schopnost: Má o 20 % vyšší maximální HP.',
    passive: { type: 'maxHp', value: 0.20 },
  },
  {
    id: 'fadadevada', name: 'fadadevada', attackId: 'dym', color: 0x9fb8c8,
    intro1: 'Primární útok: vypouštění dýmu',
    intro2: 'Speciální schopnost: Má 12 % šanci na kritický zásah za dvojnásobné poškození.',
    passive: { type: 'crit', value: 0.12, mult: 2 },
  },
  {
    id: 'zlozik', name: 'Zložík', attackId: 'panaky', color: 0xff3b3b,
    intro1: 'Primární útok: kopání panáků',
    intro2: 'Speciální schopnost: Sbírá XP a powerupy z o 20 % větší vzdálenosti (větší dosah magnetu).',
    passive: { type: 'magnet', value: 0.20 },
  },
  {
    id: 'sajmic', name: 'Sajmič Uraka', attackId: 'list', color: 0x2ecc40,
    intro1: 'Primární útok: facka listem',
    intro2: 'Speciální schopnost: Pohlcuje 12 % příchozího poškození (pasivní brnění).',
    passive: { type: 'armor', value: 0.12 },
  },
];

// ---------- Útoky — rebalanc ve stylu Vampire Survivors ----------
// Každý útok má unikátní profil. Osy různorodosti:
//   aim:   'nearest'  = míří na nejbližšího nepřítele (chcaní, vajgly, list);
//                       lahváč = náhodný z několika nejbližších (auto-cíl)
//          'crowd'    = míří tam, kde zasáhne nejvíc nepřátel (blití)
//          'toughest' = míří na nejodolnějšího nepřítele v dosahu (pivo)
//          'self'     = vzor kolem hrdiny (tagování, dým, panáky); první
//                       obláček dýmu přitom vyrazí k nejbližšímu
//          Blití a pivo bez nepřátel na dosah míří na nejbližšího do aimRange; když není
//          ani ten, míří útok tam, kam hrdina naposledy šel.
//   DMG/CD profil: nuke (lahváč: velký zásah, dlouhý cooldown) … rychlopalba (vajgly)
//   multi-target:  pierce (chcaní) / odrazy mezi nepřáteli (vajgly) /
//                  neomezené AoE (blití, pivo, dým) / limit cílů (list)
//   control:       knockback 0–4, stun (list, lahváč), slow (vajgly, dým, kaluže)
// Popisná pole (kód je nečte, jen třídí útoky pro člověka): aim, pierce: Infinity
// u plošných útoků, knockback: 0.
// desc = text na level-up kartě (gameplay), anim = popis vizuálu
// POZN. tempo hry: všechny rychlosti i vzdálenosti ve hře jsou globálně ×0,7
// (zpomalení hry); časy (CD, tiky, trvání) zůstaly — balanc v časové doméně
// je beze změny. Při ladění drž poměr rychlost:vzdálenost.
PS.ATTACKS = {
  bliti: {
    name: 'blití', archetype: 'cone', aim: 'crowd',
    anim: 'nepřetržitý zelený proud chrlený tam, kde je nejvíc nepřátel',
    desc: 'Nepřetržitý proud blitek do největšího davu na dosah. Slabší jednotlivý zásah, ale zasažené navíc otravuje (poškození v čase). Rychlopalba na blízko.',
    // TRVALÝ proud (žádný cd/duration): tiká každých `tick` s. Plynulý proud zasahuje
    // skoro pořád, proto je poškození jednoho tiku nízké.
    dmg: 6, tick: 0.32, angle: 62, range: 95,
    dot: { dps: 4, dur: 2.5 }, knockback: 0, pierce: Infinity,
  },
  chcani: {
    name: 'chcaní', archetype: 'beam', aim: 'nearest',
    anim: 'žlutý proud z pasu hrdiny mířící k nejbližšímu nepříteli; zanechává kaluž',
    desc: 'Nejdelší dosah: proud chcaní na nejbližšího nepřítele probodne až 4 v řadě. Kaluž zpomaluje.',
    // Nerf na dálku („daň za bezpečí") — pořád nejdelší reach, ale platí za něj.
    dmg: 15, cd: 1.05, range: 125, width: 22, pierce: 4,
    puddle: { r: 28, dur: 3, slow: 0.30 }, knockback: 0,
  },
  tagovani: {
    name: 'tagování', archetype: 'zone', aim: 'self',
    anim: 'hrdina sprejem stříkne barevný tag na zem, kde právě stojí',
    desc: 'Položí tag v místě, kde hrdina stojí. Kdo v něm je, dostává tikající DMG. Max 2 zóny.',
    cd: 3.8, r: 46, dur: 6, dmg: 6, tick: 0.5, maxZones: 2, knockback: 0,
  },
  lahvac: {
    name: 'házení lahváčem', archetype: 'lob', aim: 'nearest',
    anim: 'hrdina obloukem hodí plný lahváč, který se po dopadu roztříští na střepy',
    desc: 'Nuke: nejvyšší DMG, dlouhý cooldown. Sám zamíří na náhodného z několika nejbližších nepřátel; přímý zásah omračuje, střepy plošně zasáhnou okolí dopadu.',
    // Nerf na dálku („daň za bezpečí"): kratší dolet, delší CD, nižší DMG —
    // hráč s ním drží distanc bez rizika, takže nesmí konkurovat melee DPS.
    dmg: 18, cd: 4.2,
    targetRange: 170, targetPool: 4, // auto-cíl: náhodný z N nejbližších v dosahu
    hitR: 16,                        // poloměr přímého zásahu (plný DMG + stun)
    flightMs: 430,                   // doba letu lahváče k cíli
    missFan: 0.42,                   // rad — rozestup hodů naprázdno (perk „hod navíc", bez cílů)
    burst: { r: 52, dmg: 8 },
    shards: { r: 40, dur: 4, dmg: 3, tick: 0.5 },
    knockback: 2, // střední
    stun: { chance: 0.20, dur: 0.6 },
  },
  vajgly: {
    name: 'plivání vajglů', archetype: 'bounce', aim: 'nearest',
    anim: 'zelenožlutý vajgl vystřelený od úst hrdiny, odrážející se mezi nepřáteli',
    desc: 'Rychlopalba: nejkratší cooldown, malý DMG. Vajgl se odráží až mezi 4 nepřáteli a zpomaluje je.',
    // Nerf na dálku („daň za bezpečí") — slabší a kratší, pořád nejrychlejší.
    dmg: 7, cd: 0.55, range: 110, bounces: 3, bounceRange: 110,
    slow: { pct: 0.20, dur: 1.2 }, knockback: 0,
    // let vajglu: rychlost × život = dolet (rychlost podléhá tempu ×0,7, laď je spolu)
    speed: 300, life: 1.2,
    homingTurn: 3.0,     // rad/s — jak ostře se vajgl stáčí za cílem
    bounceMinLife: 0.6,  // s — po odrazu vajgl žije aspoň tak dlouho, ať k dalšímu doletí
    secondSpread: 0.45,  // rad — perk „dvojité plivnutí" bez druhého cíle: odchylka od směru pohledu
  },
  pivo: {
    name: 'rozlejvání piva', archetype: 'sweep', aim: 'toughest',
    anim: 'pohnutí půllitrem plného piva směrem k nejodolnějšímu nepříteli a jeho vylití',
    desc: 'Těžké máchnutí po nejodolnějším nepříteli na dosah: široký oblouk, vysoký DMG a odhoz. Kaluž zpomaluje.',
    // Anti-AFK: ani s perky „dozadu" + „šířka" nesmí vzniknout neprůchodná 360°
    // zeď s odhozem — proto užší oblouk, jen střední odhoz a delší CD.
    dmg: 23, cd: 1.7, angle: 120, range: 105, pierce: Infinity,
    // kaluž leží ve směru máchnutí, `offset` = podíl dosahu od hrdiny
    puddle: { r: 38, dur: 2.5, slow: 0.20, offset: 0.6 }, knockback: 2, // střední
  },
  dym: {
    name: 'vypouštění dýmu', archetype: 'ricochet', aim: 'self',
    anim: 'obláček dýmu z vaporizéru se líně převaluje kolem hrdiny a odráží se od neviditelných stěn',
    desc: 'Obláček dýmu se převaluje v poli kolem hrdiny, odráží se od neviditelných stěn a dusí každého, kým prostoupí. Za sebou nechává zpomalující clonu.',
    // Pomalý valivý obláček (ne střela) + slow stopa (trail v GameScene
    // .updateProjectiles): část DPS nahrazuje utilita clony.
    // obláček zasahuje svým fyzikálním tělem (GameScene.updateProjectiles)
    dmg: 9, cd: 1.8, speed: 200, life: 2.4, box: 115, rehit: 0.55,
    slow: { pct: 0.2, dur: 0.5 }, knockback: 0,
    trail: { every: 0.25, r: 26, slow: 0.25, dur: 1.6 }, // zpomalující clona za obláčkem
  },
  panaky: {
    name: 'kopání panáků', archetype: 'orbit', aim: 'self',
    anim: 'štamprlata (panáky) vykopnutá do orbitu, krouží kolem hrdiny',
    desc: 'Obranný perimetr: 2 panáky krouží kolem hrdiny — stálý kontaktní DMG a malý odhoz.',
    count: 2, r: 56, period: 1.4, dmg: 8, rehit: 0.95, knockback: 1, // malý
    hitR: 22, // poloměr zásahu jednoho panáku
  },
  list: {
    name: 'facka listem', archetype: 'slap', aim: 'nearest',
    anim: 'hrdina švihne velkým marihuanovým listem do nejbližšího nepřítele',
    desc: 'Rychlé facky do oblouku (až 4 cíle): KAŽDÝ zásah odráží + 25% šance na stun.',
    dmg: 24, cd: 0.68, angle: 72, range: 96, targets: 4,
    knockback: 4, // obrovský — odrazí každého zasaženého
    dmgPerLevel: 0.35, // strmější růst DMG než PS.BALANCE.weaponDmgPerLevel → efektivní late-game na blízko
    stun: { chance: 0.25, dur: 0.5 },
  },
};

// ---------- Perky útoků — druhá osa vylepšování vedle zesílení útoku o level ----------
// Každý vlastněný útok nabízí při level-upu kromě DMG i perk(y) s vlastním
// malým stropem (cap). Důraz na počty: projektily/odrazy/cíle/zóny navíc.
// `value` = účinek JEDNÉ úrovně perku (jednotka u každého perku v komentáři);
// perk bez `value` je přepínač se stropem 1. Popis `desc` musí s `value` sedět.
// Efekty čte PS.Weapon přes perk(id) a perkBonus(id) — viz weapons.js.
// ID perků jsou i klíče textů ve wording.xlsx — nepřejmenovávat.
PS.WEAPON_PERKS = {
  bliti: [
    { id: 'davka', name: 'hustší proud', cap: 2, value: 0.82, desc: 'Blití chrlí rychleji (kratší prodleva mezi útoky).' }, // násobek prodlevy proudu
    { id: 'kuzel', name: 'širší kužel',  cap: 2, value: 15,   desc: 'Kužel blití je o 15° širší.' },                         // ° navíc
  ],
  chcani: [
    { id: 'pierce',  name: 'silnější proud', cap: 2, value: 2, desc: 'Proud chcanek probodne o 2 nepřátele víc.' }, // nepřátel navíc
    { id: 'dvojity', name: 'dvojitý proud',  cap: 1,           desc: 'Zasáhne i druhého nejbližšího nepřítele.' },
  ],
  tagovani: [
    { id: 'tag', name: 'další tag', cap: 2, value: 1, desc: 'Na zemi může ležet o 1 tag víc.' }, // zón navíc
  ],
  lahvac: [
    { id: 'runda', name: 'hod navíc', cap: 2, value: 1, desc: 'Hází o 1 lahváč víc (na dalšího nepřítele).' }, // hodů navíc
  ],
  vajgly: [
    { id: 'odraz',   name: 'lepivý vajgl',     cap: 2, value: 1, desc: 'Vajgl se odrazí o 1 nepřítele dál.' }, // odrazů navíc
    { id: 'dvojite', name: 'dvojité plivnutí', cap: 1,           desc: 'Plivne 2 vajgly najednou, každý na jiný cíl.' },
  ],
  pivo: [
    { id: 'dozadu', name: 'máchnutí dozadu', cap: 1,            desc: 'Druhé máchnutí pokryje i opačnou stranu.' },
    { id: 'sirka',  name: 'širší oblouk',    cap: 2, value: 15, desc: 'Oblouk máchnutí je o 15° širší.' }, // ° navíc
  ],
  dym: [
    { id: 'sipka',  name: 'další obláček', cap: 2, value: 1, desc: 'Vypustí o 1 obláček dýmu víc (na jiný směr).' },          // obláčků navíc
    { id: 'odrazy', name: 'hustší dým',  cap: 1, value: 1, desc: 'Obláček vydrží dýmit o 1 s déle — víc odrazů a zásahů.' }, // s života navíc
  ],
  panaky: [
    { id: 'panak',  name: 'další panák',    cap: 2, value: 1,   desc: 'Přidá 1 orbitující panák.' },        // panáků navíc
    { id: 'rotace', name: 'rychlejší oběh', cap: 1, value: 0.2, desc: 'Panáky obíhají o 25 % rychleji.' }, // podíl, o který se zkrátí doba oběhu (−20 % doby = +25 % rychlosti)
  ],
  list: [
    { id: 'cile', name: 'víc plácanců',      cap: 3, value: 1,    desc: 'Facka zasáhne o 1 cíl víc.' }, // cílů navíc
    { id: 'stun', name: 'jistější plácnutí', cap: 1, value: 0.10, desc: 'Šance na omráčení +10 %.' },   // šance navíc
  ],
};

// ---------- Upgrady (list „Upgrady") — pasivky při level-upu ----------
PS.UPGRADES = [
  { id: 'odpocinek',  name: 'odpočinek',           desc: 'navýšení max HP o 30 %',                              effect: { type: 'maxHp', value: 0.30 } },
  { id: 'naslapnuto', name: 'našlápnuto',          desc: 'Všechny útoky udílí o 15 % větší damage.',             effect: { type: 'damage', value: 0.15 } },
  { id: 'rozjezd',    name: 'rozjezd',             desc: 'Všechny útoky mají zkrácený cooldown o 10 %.',        effect: { type: 'cooldown', value: 0.10 } },
  { id: 'poldove',    name: 'utíkám před poldama', desc: 'Zvýšení rychlosti pohybu hrdiny o 16 %.',             effect: { type: 'moveSpeed', value: 0.16 } },
  { id: 'pracky',     name: 'delší pracky',        desc: 'Všechny útoky mají zvětšenou zásahovou plochu a dosah o 25 %.', effect: { type: 'area', value: 0.25 } },
  { id: 'nenasyta',   name: 'nenasyta',            desc: 'Zvětšení dosahu sběru XP a powerupů (magnet) o 40 %.', effect: { type: 'magnet', value: 0.40 } },
  { id: 'kebab',      name: 'kebab v 5 ráno',      desc: 'Regenerace 1,5 HP každou sekundu.',                   effect: { type: 'regen', value: 1.5 } },
  { id: 'krusta',     name: 'poblitá mikina',      desc: 'Mikina tak nasáklá pivem a blitkama, že ztvrdla na krunýř. Pohlcuje 8 % příchozího poškození.', effect: { type: 'armor', value: 0.08 } },
  { id: 'beef',       name: 'beef s headlinerem',  desc: 'Osobní spor s každou hvězdou večera. +25 % poškození bossům.', effect: { type: 'bossDmg', value: 0.25 } },
  { id: 'ruleta',     name: 'panáková ruleta',     desc: 'Co panák, to risk. +7 % šance na kritický zásah za dvojnásobné poškození.', effect: { type: 'crit', value: 0.07 } },
  { id: 'smelina',    name: 'šmelina u baru',      desc: 'Vrací cizí kelímky na baru. +8 % XP ze všech gemů.', effect: { type: 'xpGain', value: 0.08 } },
  { id: 'mrchozrout', name: 'dokalování cizích piv', desc: 'Doráží nedopité drinky po padlých. 8% šance na +1 HP za každý kill.', effect: { type: 'killHeal', value: 0.08 } },
];

// ---------- Powerupy (list „Powerups") — klíčky volně na mapě ----------
PS.POWERUPS = [
  { id: 'heal',     name: 'klíč - heal',         color: 0xff3b3b, colorName: 'červený',  desc: 'vyléčí 30 % životů (instaheal)',                          effect: { type: 'heal', value: 0.30 } },
  { id: 'freeze',   name: 'klíč - freeze',       color: 0x3b6cff, colorName: 'modrý',    desc: 'zmrazí všechny nepřátele na 8 sekund',                    effect: { type: 'freeze', dur: 8 } },
  { id: 'speed',    name: 'klíč - speed',        color: 0xffffff, colorName: 'bílý',     desc: 'zvýší rychlost pohybu hrdiny o 20 % na 27 sekund',        effect: { type: 'speed', value: 0.20, dur: 27 } },
  { id: 'damage',   name: 'klíč - damage',       color: 0x39ff14, colorName: 'zelený',   desc: 'zvýší udílený damage o 30 % na 17 sekund',                effect: { type: 'damage', value: 0.30, dur: 17 } },
  { id: 'magnet',   name: 'klíč - magnet',       color: 0xffe600, colorName: 'žlutý',    desc: 'okamžitě přitáhne všechny ležící XP a powerupy k hrdinovi', effect: { type: 'magnet' } },
  { id: 'immortal', name: 'klíč - nesmrtelnost', color: 0xb44cff, colorName: 'fialový',  desc: 'hrdina je 10 sekund nezranitelný',                        effect: { type: 'immortal', dur: 10 } },
  { id: 'cistka',   name: 'klíč - čistka',       color: 0xff9100, colorName: 'oranžový', desc: 'okamžitě zasáhne všechny nepřátele na obrazovce za 200 poškození', effect: { type: 'nuke', dmg: 200 } },
];

// ---------- Nepřátelé (list „Nepřátelé") ----------
// Tier n => typ = (n-1) % 5, level = floor((n-1)/5) + 1, síla = n (nekonečná progrese)
// speedMult: diverzifikace rychlosti typů — pikaři nejrychlejší, rodiče nejpomalejší.
// Strop: base max ~80 px/s × 1.25 ≈ 101 px/s « hrdina 126 px/s (a na hrdinu ve hře
// žádné zpomalení neexistuje) => hrdina je VŽDY nejrychlejší — neměnit bez rozmyslu!
PS.ENEMIES = [
  { id: 'gufrau',    name: 'gufrau',    vis: 'vtipně vypadající hipsteři, vypadají jako ta kapela Gufrau', color: 0x4ecdc4, speedMult: 1.0 },
  { id: 'kravataci', name: 'kravaťáci', vis: 'postavy v obleku s kravatou',                   color: 0x3b5bdb, speedMult: 0.9 },
  { id: 'pikari',    name: 'pikaři',    vis: 'ohnuté postavy ošklivě vypadající',             color: 0x7a9e2e, speedMult: 1.25 },
  { id: 'rodice',    name: 'rodiče',    vis: 'mužská a ženská postava v páru středního věku', color: 0xc98a5a, speedMult: 0.85 },
  { id: 'policiste', name: 'policisté', vis: 'postavy s policejní čepicí',                    color: 0x2255cc, speedMult: 1.1 },
];

// Vzhled úrovní: vyšší úroveň nepřítele (i bosse) je větší a jinak tónovaná,
// ať hráč pozná silnějšího soupeře. Tón se vrací i po bílém záblesku zásahu.
PS.LEVEL_LOOK = {
  enemyScalePerLevel: 0.13,                                         // zvětšení za každou úroveň nad první
  enemyTints: [null, 0xffc9c9, 0xff9e9e, 0xd49eff, 0x9effd2, 0xffe09e], // tón podle úrovně; poslední platí i výš
  bossScale: 2.1,
  bossScalePerLevel: 0.25,
  bossTint: 0xff9e9e,                                               // boss od 2. úrovně
};

// Animace hrdinů a nepřátel ve snímcích za sekundu; samotné snímky jsou v PS.Figures
// (WALK = krok, STAND = pohupování ve stoje).
PS.FIGURE_FPS = { walk: 8, stand: 1.8 };

// ---------- Bossové (list „Bossové") ----------
// Bossové chodí v tomhle pořadí podle časového plánu (bossFirst, bossInterval);
// n-tý boss má sílu n × bossStrengthStep. Po Schýzovi cyklus pokračuje znovu
// od Kata o úroveň výš.
// attack = útok bosse: každých `every` s, když je hrdina blíž než `range`
// (dmgMult násobí DMG bosse). Ostatní pole jsou specifická pro mechaniku.
PS.BOSSES = [
  { id: 'kato',   name: 'Kato',           vis: 'postava co vypadá jak bezdomovec',        color: 0x8a6d3b,
    attackName: 'plive zuby',                 mechanic: 'projectiles', mech: 'vějíř vyplivnutých zubů, damage jen při přímém zásahu',
    // vějíř zubů: teeth + teethPerLevel za každou úroveň bosse nad první; spread = rad mezi zuby
    attack: { every: 1.9, range: 420, dmgMult: 0.7, teeth: 3, teethPerLevel: 1, spread: 0.25, speed: 195, life: 3 } },
  { id: 'rohony', name: 'Rohony',         vis: 'divná postava s tetováním na obličeji',   color: 0xb44cff,
    attackName: 'vysílá negativní zvukové vlny', mechanic: 'pushwave',  mech: 'trychtýř odhazuje hrdinu, nedává damage',
    // vlna dosáhne na `range`; hrdinu odhodí rychlostí pushSpeed na pushMs
    attack: { every: 2.4, range: 240, pushSpeed: 450, pushMs: 280 } },
  { id: 'churaq', name: 'Churaq Sputnik', vis: 'inspirováno rapperem Churaq Sputnik',     color: 0xff9100,
    attackName: 'útok baseballovou holí',     mechanic: 'meleeswing',  mech: 'velký telegrafovaný švih pálkou do oblouku — odhodí hrdinu a dá střední damage',
    // po náběhu windupMs švihne do výseče swingRange × swingAngle (celý úhel, °)
    attack: { every: 3.2, range: 224, dmgMult: 0.7, swingRange: 210, swingAngle: 120, windupMs: 750 } },
  { id: 'haades', name: 'Haades',         vis: 'inspirováno rapperem Haades',             color: 0x666688,
    attackName: 'vyvolává Pikaře lvl 2 a 3',  mechanic: 'summoner',    mech: 'sám neútočí, vyvolává další nepřátele',
    // vyvolá nepřátele typu summonEnemy v úrovních summonLevels (u vyšší úrovně
    // bosse o tolik úrovní výš) do vzdálenosti summonR; na vzdálenost nehledí
    attack: { every: 3.2, range: Infinity, summonEnemy: 'pikari', summonLevels: [2, 2, 3], summonR: 50 } },
  { id: 'schyza', name: 'Schýza',         vis: 'černá hmota, která není postava',         color: 0x1a1a2e,
    attackName: 'hypnotizace',                mechanic: 'hypnosis',    mech: 'zmrazí hrdinu na 0,5 s a dá mu menší damage',
    attack: { every: 4.2, range: 330, dmgMult: 0.55, stunMs: 600 } },
];

// ---------- Balanc — výchozí rámec ----------
PS.BALANCE = {
  // baseRegen = velmi slabá základní regenerace HP/s, kterou mají VŠICHNI hrdinové
  // (0,5 = 1 HP za 2 s). Pasivka/upgrade regenerace se přičítá nad tento základ.
  // hitInvulnMs = krátká nezranitelnost po každém zásahu (dotek davu nebere HP každý snímek);
  // critMult = násobek kritického zásahu, pokud ho pasivka neurčí jinak
  player: { hp: 100, speed: 126, magnet: 35, baseRegen: 0.5, hitInvulnMs: 400, critMult: 2 }, // rychlosti+vzdálenosti globálně ×0,7

  // Hitboxy těl (px) — hrdina, běžný nepřítel, boss
  bodies: { player: { w: 30, h: 40 }, enemy: { w: 28, h: 38 }, boss: { w: 40, h: 50 } },

  // Sbírání: gem se sebere blíž než gemR; v dosahu magnetu letí k hrdinovi
  // rychlostí pullSpeed, po klíči-magnetu rychlostí magnetKeyPullSpeed (gemy
  // i klíčky). Runda panclů se sebere blíž než rundaR.
  pickup: { gemR: 26, pullSpeed: 240, magnetKeyPullSpeed: 380, rundaR: 38 },

  // Útoky mířící na nejbližšího (a blití s pivem, když nemají nikoho na dosah) hledají cíl
  // do aimRange; dál míří kam je hrdina otočený
  aimRange: 560,
  // Útok mířící do největšího davu počítá bosse za tolik obyčejných nepřátel — ať ho kvůli
  // pár nepřátelům opodál nenechá být
  crowdAimBossWeight: 3,

  // Prostorové dotazy útoků počítají s tělem nepřítele: k poloměru kruhu
  // a polovině šířky paprsku se přičte `radius`, k dosahu kužele a paprsku `reach`.
  enemyHitPad: { radius: 14, reach: 16 },

  // Odhoz síly s (pole `knockback` útoku, 1–4): rychlost speed + s × speedPerStrength,
  // doba durMs + s × durMsPerStrength. Odolnost roste s ÚROVNÍ nepřítele
  // (účinek 1 / (1 + resistPerLevel × (úroveň − 1))) → od 2. úrovně nepřátel se dav
  // protlačí přes jakýkoli odhozový perimetr (anti-AFK pojistka, žádná builda
  // nesmí umožnit stát na místě donekonečna). Bossové mají účinek jen bossResist.
  knockback: { speed: 84, speedPerStrength: 56, durMs: 90, durMsPerStrength: 40, resistPerLevel: 0.55, bossResist: 0.25 },

  // DoT (blití) tiká po dotTick s; zóna bez vlastního tiku tiká po zoneTick s
  // a její zpomalení drží zoneSlowDur s po každém tiku (kdo vyjde, zpomalení brzy pustí)
  dotTick: 0.25,
  zoneTick: 0.4,
  zoneSlowDur: 0.45,

  // Nepřítel síly s. Ani síla 1 neumírá na jeden zásah slabých útoků → early
  // game vyžaduje snahu, ne jen sběr XP.
  enemyHp:   (s) => Math.round(9 * Math.pow(s, 1.3)),
  // DMG roste do síly 6 rychle, pak VÝRAZNĚ pomaleji — late game smrt přichází
  // z TLAKU davu, ne z toho, že pár doteků zabije.
  enemyDmg:  (s) => Math.round(3 + 1.5 * Math.min(s, 6) + 0.55 * Math.max(0, s - 6)),
  enemySpeed:(s) => (55 + Math.min(60, s * 4)) * 0.7, // base ×0,7; násobí se speedMult typu (spawner)

  // Boss síly B — bossové mají být VÝZVA, ne heal pauza (zpětná vazba testerů)
  bossHp:  (B) => 150 * B,
  bossDmg: (B) => Math.round(10 + 2.6 * B),
  bossSpeed: (level) => 42 + 3 * (level - 1), // px/s jako player.speed (už po tempu ×0,7) — hluboko pod hrdinou
  bossContactDmgMult: 0.7, // dotek bosse bolí míň — jeho síla je v telegrafovaných útocích
  // Boss se objeví bossArriveDelayMs po uzavření ringu, náhodně uvnitř ringu
  // (minR–maxR jako podíl poloměru) a aspoň minPlayerDist od hrdiny (nejvýš `tries` pokusů)
  bossArriveDelayMs: 2000,
  bossSpawn: { minR: 0.25, maxR: 0.70, minPlayerDist: 150, tries: 8 },
  bossGems: { perRing: 8, radii: [45, 80] }, // poražený boss rozsype gemy do dvou kruhů

  // Plán bossů: první v bossFirst, další à bossInterval (čas runu bez soubojů).
  // n-tý boss má sílu n × bossStrengthStep (drží cyklus skinů i škálování).
  bossFirst:    150, // s — první boss (~2:30)
  bossInterval: 270, // s — rozestup mezi bossy (~4:30)
  bossStrengthStep: 5,

  // Časová osa obtížnosti: nový tier každých ~80 s — plynulý růst síly
  // nepřátel bez zlomů.
  tierSeconds: 80,

  // XP potřebné na level N — ZÁMĚRNĚ strmé (10, 28, 56, 94…): levelování je
  // pomalejší, hráč za run NEMÁ šanci vymaxovat vše → volba karet je
  // strategická. Kvadratický růst => tempo levelování klesá celou hru,
  // nikdy se „nerozjede" do nesmrtelnosti (VS styl).
  xpForLevel: (n) => 10 + 13 * (n - 1) + 5 * (n - 1) * (n - 1),

  // ---------- Spawn — NEROVNOMĚRNÝ proud (VS styl) ----------
  // Slabší STÁLÝ proud `spawnRate` (nepřátel/s) + krátké VLNKY (`surge`) +
  // občas velká telegrafovaná HORDA (`horde`). Cíl: hráč se snaží od první
  // minuty; většina runů končí ~13.–18. min, 18–23 velmi dobré, 23+ insane.
  // Tlak (rate × HP nepřátel) roste rychleji než jakýkoli DPS hráče → smrt
  // je nakonec nevyhnutelná (žádné nesmrtelné kombo). Ladí se v
  // tools/spawn-curve.js (čte tyhle konstanty přímo).
  spawnRate: (t) => { const m = t / 60; return 1.05 + 0.22 * m + 0.012 * m * m; },
  spawnBacklogMax: 4, // strop nastřádaného proudu — po plném stropu nepřátel nenaskáčou naráz
  // Vlnka ~à 50 s, ×2,4 na 7 s; horda ~à 2,7 min. První přijde po `firstAt` × period,
  // další po `gap` × period (náhodně v rozsahu min–max).
  surge: { period: 50, dur: 7, mult: 2.4, firstAt: { min: 0.5, max: 0.9 }, gap: { min: 0.8, max: 1.3 } },
  horde: {
    period: 160, size: (tier) => 14 + Math.round(tier * 2.8),
    firstAt: { min: 0.8, max: 1.2 }, gap: { min: 0.85, max: 1.2 },
    mix: [0.50, 0.30],             // podíl síly tier a tier − 1 (zbytek tier − 2) — horda je o něco slabší
    dist: { min: 470, max: 660 },  // vzdálenost od hrdiny
    arc: 1.4,                      // rad — šířka oblouku, ze kterého horda přijde
  },
  // Stálý proud: síla podle `trickleMix` (podíl tier a tier − 1, zbytek tier − 2),
  // na prstenci trickleRing kolem hrdiny, přednostně ve směru jeho pohybu (spawnBias:
  // s pravděpodobností `chance` v oblouku `arc` kolem směru, jen když jde rychleji
  // než minSpeed) → před davem nejde utíkat donekonečna.
  trickleMix: [0.60, 0.25],
  trickleRing: { min: 490, max: 595 },
  spawnBias: { chance: 0.65, arc: Math.PI * 1.2, minSpeed: 10 },
  // Nepřátelé dál než farDist se každých everyMs přesunou zpět na prstenec `ring`
  recycle: { everyMs: 3000, farDist: 1050, ring: { min: 525, max: 595 } },

  // Level-up volby
  levelUpChoices: 3,      // karet v nabídce (LevelUpScene je vybírá klávesami 1–3)
  maxWeapons: 6,          // max útoků na hrdinu (jako VS)
  weaponMaxLevel: 8,      // max level útoku
  weaponDmgPerLevel: 0.25,// +25 % DMG za level útoku
  passiveMaxLevel: 5,     // max úroveň pasivky

  // Váha nabídky „vylepšení už vlastněného útoku" při level-upu (VS styl):
  // žádné pevné pravidlo, jen vyšší pravděpodobnost. V prvních levelech
  // výrazná (hráč rozvíjí svůj útok od začátku), s levelem klesá k 1.6;
  // ostatní volby (nový útok, pasivka) mají váhu 1.
  weaponUpWeight: (lvl) => Math.max(1.6, 7 - (lvl - 2) * 0.5),

  // Mapa a výkon — velká mapa, ať hrdina prakticky nedojde na okraj. Hustota
  // nepřátel na velikosti mapy nezávisí: spawn je relativní k hrdinovi (viz
  // Spawner.ringPosition / recycleFar). Podlaha se dláždí nekonečně
  // (tileSprite se scrollFactor 0), takže velikost neovlivní výkon.
  mapSize: 40000,
  maxEnemies: 300,
  // Co vznikne u okraje mapy, drží od něj aspoň tolik px (nepřátelé, klíčky, Runda)
  mapEdgeMargin: { enemy: 30, powerup: 40, runda: 60 },
  // Stropy poolů objektů. Gem, na který nezbude místo, přičte XP k dalšímu;
  // plovoucí číslo poškození se při plném poolu nezobrazí.
  pools: { enemies: 400, gems: 600, projectiles: 120, enemyProjectiles: 80, powerups: 20, damageTexts: 48 },
  mobileZoom: 1.2, // mobil: mírné přiblížení kamery → větší postavy, o něco užší výhled

  // Boss aréna: při příchodu bosse utvoří běžní nepřátelé neprostupný ring.
  // Během souboje se POMALU stahuje (časový tlak — souboj nejde beztrestně
  // natahovat a léčit se): po `arenaShrinkDelay` s od začátku se poloměr
  // lineárně zmenší z `arenaRadius` na `arenaMinRadius` během `arenaShrinkDur` s.
  arenaRadius: 450,   // poloměr ringu kolem hrdiny
  arenaMinRadius: 260,
  arenaShrinkDelay: 10,
  arenaShrinkDur: 45,
  arenaSlotGap: 46,   // rozestup nepřátel ve zdi (sprite-based, neškáluje se) → ~61 slotů
  arenaMapMargin: 80, // střed arény drží tak daleko od okraje mapy, ať se ring vejde celý
  // Formování ringu: arenaFormMs od příchodu bosse se zeď řadí sprintem (rychlost
  // aspoň min, jinak mult × vlastní rychlost), pak aspoň arenaWallSpeedMin.
  // Neporušuje „hrdina nejrychlejší" — zeď nepronásleduje, jen se řadí.
  arenaFormMs: 11000,
  arenaFormSpeed: { min: 170, mult: 1.6 },
  arenaWallSpeedMin: 90,
  arenaFillDist: { min: 100, max: 210 }, // prázdné sloty dospawnuje tak daleko za ringem

  // Powerupy: vzácné, ~1 spawn za 60–90 s, ve vzdálenosti powerupSpawnMin–Max od hrdiny
  powerupIntervalMin: 60,
  powerupIntervalMax: 90,
  powerupSpawnMin: 270,
  powerupSpawnMax: 455,

  // Runda panclů — vzácný „treasure" (VS styl): průměrně 1 za ~5 minut.
  // Zůstává na mapě, dokud ji hrdina nesebere (max 1 zároveň); HUD šipka vede k ní.
  rundaIntervalMin: 240,             // s
  rundaIntervalMax: 360,             // s
  rundaRetryMs: 25000,               // padne-li spawn do boss fightu nebo na nesebranou Rundu, zkusí se znovu za tolik
  // Spawn vzdálenost od HRDINY (NE od mapy) — drží se relativně k němu, takže se
  // ani na velké mapě nikdy neobjeví přes půl mapy. ~obrazovku daleko: pár sekund
  // cesty, HUD šipka k ní vede.
  rundaSpawnMin: 1100,
  rundaSpawnMax: 1700,
  rundaKeys:     { min: 2, max: 4 }, // časově omezené klíče (náhodné, bez duplicit)
  rundaUpgrades: { min: 1, max: 3 }, // stálé upgrady: vylepšení vlastněných útoků + pasivky
};
