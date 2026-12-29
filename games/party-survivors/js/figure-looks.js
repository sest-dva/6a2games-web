// ============================================================
// PS.Figures.LOOKS — jak vypadá který hrdina a nepřítel
// ------------------------------------------------------------
// Kostru, krok a neonové pero má figures.js; tady je jen to, čím se postavy liší (bossové mají
// boss-looks.js). Nová postava = nový záznam s id z PS.HEROES nebo PS.ENEMIES. Kresebné funkce
// dostávají (ctx, joints, pen): klouby těla v daném snímku a pero, které části obarví. Souřadnice
// jsou v jednotkách kostry od chodidel, osa y míří dolů.
// ============================================================
window.PS = window.PS || {};

PS.Figures.LOOKS = (() => {
  'use strict';
  const { TAU, DARK, capsule, roundRect, headPath, glow, ink, dots } = PS.Figures.tools;
  const INK = '#1a0d12';                                           // oči, obočí, obroučky
  const MOUTH = '#3d1c18';                                         // ne úplně černá, v malém by to byla skvrna
  const HEAD_OUTLINE = '#ffb38a';                                  // obrys hlavy, společný skoro všem
  const WHITE = '#f4f4ff';
  const MAGENTA = '#ff2bd6';
  const CYAN = '#3de8e0';
  const VIOLET = '#9d6bff';
  const GOLD = '#ffcf3a';

  // ---------- co obsahuje záznam postavy ----------
  // Povinné:
  //   layout    velikost obrázku, kde v něm stojí chodidla (footX, footY) a zvětšení kostry
  //   colors    barvy obrysů jednotlivých částí
  //   skin      [barva kůže, její stín]
  //   frontArm  přední paže: angle = úhel od svislice, swings = houpe se při chůzi, bend = ohnutí
  //             v lokti (nepovinné)
  // Nepovinné:
  //   enemy       true = kreslí se tlumeným perem nepřátel
  //   boss        true = kreslí se perem bossů (do obrázku s víc body, viz BOSS_DENSITY)
  //   build       proporce těla (AVERAGE_BUILD ve figures.js)
  //   torsoShape  jiný tvar trupu než tričko (bunda, šaty, hrb)
  //   armFill     barva výplně paží (holé ruce)
  //   hasLettering  true = má nápis, který by zrcadlově nešel přečíst; snímky pro pohled doleva se
  //               kreslí zvlášť (isMirrored)
  //   drawWhole   vlastní kresba místo kostry i stínu na podlaze: (ctx, phase, pen), phase = 0–1
  //               průběh pohybu; z povinných polí pak stačí layout
  //   kresba navíc, v pořadí, v jakém se kreslí: behindBody (batoh), torsoDetails (oblečení),
  //               behindHead (vlasy za hlavou), headTop (účes nebo čepice), face, held (věc v ruce)
  // Skupina postav v jednom obrázku má jen layout, enemy a members: záznamy jednotlivých postav,
  // jejich vodorovný posun x a posun kroku frameShift, ať nejdou stejnou nohou.

  // ---------- díly, které sdílí víc postav ----------
  /** Kruhy kolem bodu jako jedna cesta (afro, kudrny). puffs = [dx, dy, poloměr]. */
  function puffsPath(ctx, center, puffs) {
    ctx.beginPath();
    puffs.forEach(([dx, dy, r]) => {
      ctx.moveTo(center.x + dx + r, center.y + dy);
      ctx.arc(center.x + dx, center.y + dy, r, 0, TAU);
    });
  }
  const pupils = (ctx, { x: hx, y: hy }) => dots(ctx, [[hx + 0.6, hy + 0.7, 0.8], [hx + 4.4, hy + 0.7, 0.75]], INK);
  /** Oči a obočí; browTilt > 0 = zamračené, < 0 = zvednuté. */
  function eyes(ctx, head, browTilt) {
    const { x: hx, y: hy } = head;
    ink(ctx, 0.8, INK, () => {
      ctx.moveTo(hx - 1.2, hy - 1.6 - browTilt); ctx.lineTo(hx + 1.6, hy - 1.6 + browTilt);
      ctx.moveTo(hx + 3.2, hy - 1.6 + browTilt); ctx.lineTo(hx + 5.8, hy - 1.6 - browTilt);
    });
    pupils(ctx, head);
  }
  /** Krátké vlasy od týla přes temeno na čelo; top = o kolik přečnívají nad hlavu. */
  function shortHairPath(ctx, { x: hx, y: hy }, top = 2) {
    ctx.beginPath();
    ctx.moveTo(hx - 6.6, hy + 1.6);
    ctx.bezierCurveTo(hx - 8.6, hy - 6, hx - 5, hy - 7 - top, hx + 0.6, hy - 7 - top);
    ctx.bezierCurveTo(hx + 5, hy - 7 - top, hx + 7, hy - 5.4, hx + 6, hy - 2.8);
    ctx.quadraticCurveTo(hx + 1, hy - 4.6, hx - 3.4, hy - 3.2);
    ctx.lineTo(hx - 4.2, hy + 1.4);
    ctx.closePath();
  }
  function collar(ctx, joints, pen, color) {                       // rozhalenka do V
    const s = joints.shoulder;
    pen.tube(color, 0.9, () => {
      ctx.moveTo(s.x - 2.2, s.y); ctx.lineTo(s.x + 1.2, s.y + 4); ctx.lineTo(s.x + 4.6, s.y);
    });
  }
  function smoke(ctx, puffs) {                                     // průsvitné obláčky; puffs = [x, y, poloměr]
    ctx.save();
    ctx.globalAlpha = 0.5;
    dots(ctx, puffs, '#7f93ad');
    ctx.globalAlpha = 0.9;
    ink(ctx, 0.6, '#dbe9ff', () => puffs.forEach(([x, y, r]) => {
      ctx.moveTo(x + r, y - r * 0.4); ctx.arc(x, y, r, -0.4, Math.PI + 0.6, true);
    }));
    ctx.restore();
  }
  function mouth(ctx, draw) {
    ink(ctx, 0.65, MOUTH, draw);
  }
  const HERO_CENTER_Y = 46;                                        // střed obrázku hrdiny
  const HERO_SCALE = 1.12;
  /**
   * Obrázek hrdiny. bodyHeight = výška postavy od chodidel po temeno v bodech obrázku, tedy výška
   * kostry × HERO_SCALE; podle ní stojí střed těla ve středu obrázku. Po změně build ji přepočítat.
   */
  const heroLayout = bodyHeight => ({
    width: 64, height: 92, footX: 31, footY: Math.round(HERO_CENTER_Y + bodyHeight / 2), scale: HERO_SCALE,
  });
  const enemyLayout = (footX, footY, scale = 0.95) => ({ width: 64, height: 64, footX, footY, scale });

  // ---------- rodiče: každý má vlastní kostru, dohromady je skládá záznam rodice ----------
  const MOTHER = {
    colors: {
      backLeg: '#d99a78', frontLeg: '#ffb999', shoes: '#ff5fa8', backArm: '#b8568a', frontArm: '#ff86bf',
      torso: '#ff86bf', head: HEAD_OUTLINE,
    },
    skin: ['#eec3a0', '#c0906c'],
    frontArm: { angle: 0, swings: true },
    torsoShape(ctx, joints) {                                      // šaty do áčka
      const { shoulder: s, hip: h } = joints;
      ctx.beginPath();
      ctx.moveTo(s.x - 7, s.y + 1);
      ctx.quadraticCurveTo(s.x, s.y - 2, s.x + 7, s.y + 1);
      ctx.lineTo(s.x + 5.6, s.y + 7); ctx.lineTo(h.x + 10, h.y + 6);
      ctx.lineTo(h.x - 10, h.y + 6); ctx.lineTo(s.x - 5.6, s.y + 7);
      ctx.closePath();
    },
    behindHead(ctx, joints, pen) {                                 // trvalá
      const center = { x: joints.head.x - 1, y: joints.head.y };
      const curls = [[-6, 2.4, 3.6], [-7, -2.6, 4], [-3.4, -7, 4.2], [2.4, -7.8, 4.2], [6.6, -4.4, 3.4]];
      pen.part(() => puffsPath(ctx, center, curls), '#ffb84a', 2.6);
    },
    headTop(ctx, joints) {
      ctx.fillStyle = DARK; puffsPath(ctx, joints.head, [[-4.6, -4.6, 3], [-0.6, -6, 2.8], [3.4, -5.8, 2.4]]);
      ctx.fill();
    },
    face(ctx, joints) {
      eyes(ctx, joints.head, 0.4);
      ink(ctx, 1.3, '#b0203a', () => {
        ctx.moveTo(joints.head.x + 1.8, joints.head.y + 4.4);
        ctx.lineTo(joints.head.x + 4.4, joints.head.y + 4.2);
      });
    },
    held(ctx, joints, pen) {                                       // kabelka
      const hand = joints.frontArm.hand;
      pen.part(() => { ctx.beginPath(); roundRect(ctx, hand.x - 4, hand.y + 2.6, 8, 6, 1.6); }, '#c58bff', 2.4);
      pen.tube('#c58bff', 1, () => {
        ctx.moveTo(hand.x - 2.4, hand.y + 2.6);
        ctx.quadraticCurveTo(hand.x, hand.y - 2.6, hand.x + 2.4, hand.y + 2.6);
      });
    },
  };
  const FATHER = {
    build: { width: 1.08 },
    colors: {
      backLeg: '#4f6a80', frontLeg: '#7f9fb8', shoes: '#d8c0a0', backArm: '#a8552e', frontArm: '#f08a55',
      torso: '#f08a55', head: HEAD_OUTLINE,
    },
    skin: ['#e7b083', '#b9835c'],
    frontArm: { angle: 1, bend: 0.55, swings: false },
    headTop(ctx, joints) {                                            // pleš, vlasy jen kolem ucha
      const { x: hx, y: hy } = joints.head;
      ink(ctx, 2.6, '#4a3526', () => {
        ctx.moveTo(hx - 5.8, hy - 2.6); ctx.quadraticCurveTo(hx - 6.6, hy + 1, hx - 5, hy + 3);
      });
    },
    face(ctx, joints) {
      const { x: hx, y: hy } = joints.head;
      eyes(ctx, joints.head, 0.5);
      ink(ctx, 2, '#4a3526', () => { ctx.moveTo(hx + 1, hy + 3.9); ctx.lineTo(hx + 5.2, hy + 3.9); });  // knír
    },
    torsoDetails(ctx, joints, pen) {                                      // vesta přes košili
      const { shoulder: s, hip: h } = joints;
      collar(ctx, joints, pen, WHITE);
      pen.tube('#f08a55', 0.8, () => { ctx.moveTo(s.x + 1.2, s.y + 4); ctx.lineTo(h.x + 1.2, h.y); });
    },
    held(ctx, joints, pen) {                                       // ukazuje prstem dopředu
      const hand = joints.frontArm.hand;
      const skin = pen.dimmed(FATHER.skin[0]);
      dots(ctx, [[hand.x, hand.y, 2.1]], skin);
      ink(ctx, 1.6, skin, () => {
        ctx.moveTo(hand.x, hand.y - 0.6); ctx.lineTo(hand.x + 6, hand.y - 1.6);
      });
    },
  };

  // ---------- Don G ----------
  const AFRO_PUFFS = [
    [-6.5, 1.5, 5.6], [-4.5, -4.5, 6], [1.5, -6.8, 6.2], [7, -3.5, 5.6], [8.2, 2.5, 4.6], [0, 0, 8.4], [-8, 6, 4.2],
  ];
  const FRINGE_PUFFS = [[-4.6, -6.2, 3.7], [0.2, -7.4, 4], [4.8, -7, 3.2], [-7, -2.6, 2.6]];
  /** Cesta v souřadnicích spreje: střed v přední ruce, mírně nakloněný dopředu. */
  function canPath(ctx, hand, shape) {
    ctx.save();
    ctx.translate(hand.x + 1.2, hand.y - 1.5);
    ctx.rotate(0.35);
    ctx.beginPath();
    shape();
    ctx.restore();
  }

  // ---------- pikař ----------
  const PIKAR_SKIN = '#cfc494';

  // ---------- všechny postavy ----------
  return {
    // ---- hrdinové ----

    // Don G: afro, tmavé brýle, zlatý řetěz, sprej v ruce.
    dong: {
      layout: heroLayout(44),
      colors: {
        backLeg: '#2f7bff', frontLeg: '#4d9bff', shoes: CYAN, backArm: '#b0148f', frontArm: MAGENTA,
        torso: MAGENTA, head: HEAD_OUTLINE,
      },
      skin: ['#93603a', '#6b4329'],
      frontArm: { angle: 0.12, swings: false },
      behindHead(ctx, joints, pen) {
        pen.part(() => puffsPath(ctx, { x: joints.head.x - 1.6, y: joints.head.y - 4.2 }, AFRO_PUFFS), VIOLET, 2.8);
      },
      headTop(ctx, joints) {                                          // kudrny do čela: tvář vykukuje z afra
        ctx.fillStyle = DARK; puffsPath(ctx, joints.head, FRINGE_PUFFS); ctx.fill();
      },
      face(ctx, joints, pen) {                                     // tmavé brýle se svítící obroučkou
        const { x: hx, y: hy } = joints.head;
        const lenses = () => {
          ctx.beginPath();
          roundRect(ctx, hx - 1.5, hy - 1, 3.5, 2.7, 0.9);
          roundRect(ctx, hx + 2.7, hy - 1, 3.2, 2.7, 0.9);
        };
        pen.tube(CYAN, 0.6, () => {                                // nožička k uchu a můstek
          ctx.moveTo(hx - 1.5, hy - 0.2); ctx.lineTo(hx - 5.6, hy - 0.6);
          ctx.moveTo(hx + 2, hy - 0.1); ctx.lineTo(hx + 2.7, hy - 0.1);
        });
        glow(ctx, CYAN, 3, () => { ctx.strokeStyle = CYAN; ctx.lineWidth = 1.1; lenses(); ctx.stroke(); });
        ctx.fillStyle = '#07040d'; lenses(); ctx.fill();
        ink(ctx, 0.5, 'rgba(255,255,255,0.85)', () => {            // odlesk skel
          ctx.moveTo(hx - 0.8, hy + 0.7); ctx.lineTo(hx + 0.2, hy - 0.4);
          ctx.moveTo(hx + 3.4, hy + 0.7); ctx.lineTo(hx + 4.3, hy - 0.4);
        });
        mouth(ctx, () => { ctx.moveTo(hx + 1.4, hy + 4.5); ctx.lineTo(hx + 4.6, hy + 4.3); });
      },
      torsoDetails(ctx, joints, pen) {
        pen.tube(MAGENTA, 0.9, () => {                             // kapsa
          ctx.moveTo(joints.hip.x - 4, joints.hip.y - 4); ctx.lineTo(joints.hip.x + 4.5, joints.hip.y - 4);
        });
        pen.tube(GOLD, 1.1, () => {                                // zlatý řetěz (rapové vychloubání)
          const s = joints.shoulder;
          ctx.moveTo(s.x - 4, s.y + 0.8); ctx.quadraticCurveTo(s.x + 0.6, s.y + 6, s.x + 5, s.y + 0.6);
        });
      },
      held(ctx, joints, pen) {
        const hand = joints.frontArm.hand;
        pen.part(() => canPath(ctx, hand, () => roundRect(ctx, -2.1, -6.5, 4.2, 8.5, 1.2)), CYAN, 2.2);
        glow(ctx, '#ffffff', 3, () => {
          ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1;
          canPath(ctx, hand, () => roundRect(ctx, -1.2, -8.6, 2.4, 2.4, 0.6)); ctx.stroke();
        });
      },
    },

    // Rashid (blití): vysoký, zatočený knír, na triku cákanec.
    rashid: {
      layout: heroLayout(51), build: { legs: 1.22, torso: 1.2, width: 0.96 },
      colors: {
        backLeg: '#6f4bd8', frontLeg: VIOLET, shoes: WHITE, backArm: '#1f9c0c', frontArm: '#39ff14',
        torso: '#39ff14', head: HEAD_OUTLINE,
      },
      skin: ['#e7b083', '#b9835c'],
      frontArm: { angle: 0, swings: true },
      headTop(ctx, joints, pen) { pen.part(() => shortHairPath(ctx, joints.head, 2.4), '#ff9f43', 1.9); },
      face(ctx, joints) {
        const { x: hx, y: hy } = joints.head;
        eyes(ctx, joints.head, -0.2);
        const hair = '#2a1408';
        ink(ctx, 2.4, hair, () => {
          ctx.moveTo(hx + 0.6, hy + 4.2); ctx.quadraticCurveTo(hx + 3, hy + 2.9, hx + 5.4, hy + 4.2);
        });
        ink(ctx, 1.2, hair, () => {                                // konce kníru zatočené nahoru
          ctx.moveTo(hx + 0.4, hy + 4.4); ctx.quadraticCurveTo(hx - 3, hy + 5.4, hx - 2.8, hy + 2);
          ctx.moveTo(hx + 5.6, hy + 4.4); ctx.quadraticCurveTo(hx + 9.2, hy + 5, hx + 8.6, hy + 1.6);
        });
      },
      torsoDetails(ctx, joints) {
        const s = joints.shoulder;
        glow(ctx, '#d6ff5a', 2, () => {                            // cákanec na prsou, dole stéká
          dots(ctx, [
            [s.x + 0.4, s.y + 5, 2.1], [s.x - 2.4, s.y + 4.2, 1.2],
            [s.x + 3, s.y + 4.4, 1.3], [s.x - 1.6, s.y + 7.4, 0.8],
          ], '#d6ff5a');
          ctx.fillRect(s.x + 0.2, s.y + 5, 1.2, 5);
        });
      },
    },

    // Poskok (chcaní): dlouhán, hubený, blonďatý ježek, pásek s přezkou.
    poskok: {
      layout: heroLayout(56), build: { legs: 1.42, torso: 1.3, width: 0.74 },
      colors: {
        backLeg: '#1f9c96', frontLeg: CYAN, shoes: MAGENTA, backArm: '#b3a100', frontArm: '#ffe600',
        torso: '#ffe600', head: HEAD_OUTLINE,
      },
      skin: ['#f0c79c', '#c0946c'],
      frontArm: { angle: 0, swings: true },
      headTop(ctx, joints, pen) {                                     // ježek: krátké štětinky kolem temene
        const { x: hx, y: hy } = joints.head;
        const BRISTLES = 9, FROM = -2.95, TO = -0.42;              // úhly od ucha přes temeno na čelo
        pen.part(() => {
          ctx.beginPath();
          ctx.moveTo(hx - 4.4, hy + 0.4);
          ctx.lineTo(hx - 6.8, hy + 0.4);
          for (let i = 0; i <= BRISTLES * 2; i++) {
            const angle = FROM + (TO - FROM) * i / (BRISTLES * 2), reach = i % 2 ? 9.8 : 7.8;
            ctx.lineTo(hx + Math.cos(angle) * reach * 0.94, hy + Math.sin(angle) * reach);
          }
          ctx.quadraticCurveTo(hx + 1, hy - 5.6, hx - 3.6, hy - 3.4);
          ctx.closePath();
        }, '#ffe9a3', 1.4, '#d9a93c');
      },
      face(ctx, joints) {
        const { x: hx, y: hy } = joints.head;
        eyes(ctx, joints.head, -0.3);
        mouth(ctx, () => {
          ctx.moveTo(hx + 1, hy + 4); ctx.quadraticCurveTo(hx + 3.6, hy + 5.6, hx + 5.4, hy + 3.4);
        });
      },
      torsoDetails(ctx, joints, pen) {
        const { hip: h } = joints;
        pen.tube('#ff9f1c', 1.3, () => { ctx.moveTo(h.x - 4.6, h.y - 0.4); ctx.lineTo(h.x + 4.8, h.y - 0.4); });
        glow(ctx, WHITE, 2, () => dots(ctx, [[h.x + 1.4, h.y - 0.4, 1.3]], WHITE));  // přezka
      },
    },

    // Kaar (házení lahváčem): rozcuchaný, přivřené oči, slina, lahváč v ruce.
    kaar: {
      layout: heroLayout(45),
      colors: {
        backLeg: '#4a3fd0', frontLeg: '#7a6cff', shoes: '#ffcf7a', backArm: '#a35a16', frontArm: '#ff8f2e',
        torso: '#ff8f2e', head: HEAD_OUTLINE,
      },
      skin: ['#dda374', '#ae7a50'],
      frontArm: { angle: 0.3, bend: 1, swings: false },
      headTop(ctx, joints, pen) {                                     // vrabčí hnízdo
        const { x: hx, y: hy } = joints.head;
        pen.part(() => {
          ctx.beginPath();
          ctx.moveTo(hx - 6.4, hy + 1.6);
          [
            [-9.4, -1.4], [-7, -3], [-9.2, -7], [-5, -6.8], [-5, -11.4], [-1, -8.6], [2, -12],
            [3.4, -8.2], [7.6, -9], [6.4, -3.2], [3, -4.6], [-0.4, -3.4], [-3.4, -4], [-4.2, 1.2],
          ].forEach(([dx, dy]) => ctx.lineTo(hx + dx, hy + dy));
          ctx.closePath();
        }, '#ffd23f', 1.8);
      },
      face(ctx, joints, pen) {
        const { x: hx, y: hy } = joints.head;
        ink(ctx, 0.95, INK, () => {                                // přivřená víčka
          ctx.moveTo(hx - 1, hy + 0.3); ctx.quadraticCurveTo(hx + 0.5, hy + 1.5, hx + 2, hy + 0.3);
          ctx.moveTo(hx + 3.4, hy + 0.3); ctx.quadraticCurveTo(hx + 4.6, hy + 1.4, hx + 5.8, hy + 0.3);
        });
        ink(ctx, 1.3, MOUTH, () => { ctx.moveTo(hx + 2, hy + 4.2); ctx.lineTo(hx + 4.4, hy + 4.2); });
        pen.tube(CYAN, 1, () => { ctx.moveTo(hx + 4.6, hy + 4.8); ctx.lineTo(hx + 4.6, hy + 8.4); });  // slina
      },
      torsoDetails(ctx, joints, pen) { collar(ctx, joints, pen, '#ff8f2e'); },
      held(ctx, joints, pen) {
        const hand = joints.frontArm.hand;
        pen.part(() => {
          ctx.beginPath();
          roundRect(ctx, hand.x - 1.4, hand.y - 6.6, 5, 9, 1.2);
          roundRect(ctx, hand.x + 0.1, hand.y - 11.4, 2, 5.4, 0.7);
        }, '#4dff9a', 2);
        ctx.fillStyle = '#ffe08a'; ctx.fillRect(hand.x - 0.6, hand.y - 4, 3.4, 3);  // etiketa
      },
    },

    // Fjodor Ket (plivání vajglů): vlasy sčesané dozadu, jantarové pilotky, cigareta.
    fjodor: {
      layout: heroLayout(46), build: { legs: 1.04, torso: 1.03 },
      colors: {
        backLeg: '#5a62c8', frontLeg: '#8f9bff', shoes: '#ff7a2f', backArm: '#7d9010', frontArm: '#cbe52e',
        torso: '#cbe52e', head: HEAD_OUTLINE,
      },
      skin: ['#d7b187', '#a98359'],
      frontArm: { angle: 0, swings: true },
      headTop(ctx, joints, pen) {
        const { x: hx, y: hy } = joints.head;
        pen.part(() => {                                           // ulízané z čela dozadu, kotleta před uchem
          ctx.beginPath();
          ctx.moveTo(hx - 4.4, hy + 2.6);
          ctx.lineTo(hx - 8.6, hy + 3.4);                          // vlasy na krku odstávají
          ctx.lineTo(hx - 7.8, hy + 0.6); ctx.lineTo(hx - 10.6, hy - 0.4); ctx.lineTo(hx - 8.4, hy - 3);
          ctx.quadraticCurveTo(hx - 7.4, hy - 9.4, hx - 0.4, hy - 9.2);
          ctx.quadraticCurveTo(hx + 4.6, hy - 8.8, hx + 5.2, hy - 5.4);
          ctx.quadraticCurveTo(hx, hy - 6.4, hx - 3.4, hy - 2.6);
          ctx.closePath();
        }, '#8f9bff', 1.9);
        pen.tube('#5a62c8', 0.7, () => {                           // prameny
          ctx.moveTo(hx + 3.4, hy - 6.8); ctx.quadraticCurveTo(hx - 3, hy - 8, hx - 6.6, hy - 2.8);
          ctx.moveTo(hx + 0.6, hy - 6); ctx.quadraticCurveTo(hx - 3.6, hy - 5.4, hx - 6.6, hy - 0.4);
        });
      },
      face(ctx, joints, pen) {
        const { x: hx, y: hy } = joints.head;
        const lenses = () => {                                     // pilotky: slzy, nahoře rovné
          ctx.beginPath();
          roundRect(ctx, hx - 1.8, hy - 1.3, 4, 3.6, [0.5, 0.5, 1.4, 1.8]);
          roundRect(ctx, hx + 2.9, hy - 1.3, 3.4, 3.6, [0.5, 0.5, 1.8, 1.4]);
        };
        pen.tube('#ffb02e', 0.6, () => {
          ctx.moveTo(hx - 1.8, hy - 0.8); ctx.lineTo(hx - 5.8, hy - 0.8); ctx.moveTo(hx + 2, hy - 1);
          ctx.lineTo(hx + 3, hy - 1);
        });
        glow(ctx, '#ffb02e', 3, () => {
          ctx.strokeStyle = '#ffb02e'; ctx.lineWidth = 1; lenses(); ctx.stroke();
        });
        ctx.fillStyle = '#4a2503'; lenses(); ctx.fill();
        mouth(ctx, () => { ctx.moveTo(hx + 1.6, hy + 4.8); ctx.lineTo(hx + 5, hy + 4.6); });
        pen.tube(WHITE, 1.2, () => { ctx.moveTo(hx + 5, hy + 4.6); ctx.lineTo(hx + 10, hy + 5.4); });
        glow(ctx, '#ff5a1f', 5, () => dots(ctx, [[hx + 11, hy + 5.6, 1.1]], '#ff5a1f'));  // žhavý konec
        smoke(ctx, [[hx + 13, hy + 1.4, 1.5], [hx + 14.6, hy - 2.6, 2]]);
      },
      torsoDetails(ctx, joints, pen) {
        collar(ctx, joints, pen, '#cbe52e');
        pen.tube('#cbe52e', 0.7, () => {
          ctx.moveTo(joints.shoulder.x + 1.2, joints.shoulder.y + 4);
          ctx.lineTo(joints.hip.x + 1.2, joints.hip.y);
        });
      },
    },

    // eXtreme (rozlejvání piva): sportovní bunda černá/modrá/červená, půllitr s pěnou.
    extreme: {
      layout: heroLayout(45), build: { width: 1.06 },
      colors: {
        backLeg: '#6d7199', frontLeg: '#aab0e6', shoes: '#ffb400', backArm: '#2f6bff', frontArm: '#ff3b3b',
        torso: '#2f6bff', head: HEAD_OUTLINE,
      },
      skin: ['#e5b187', '#b5835b'],
      frontArm: { angle: 0.25, bend: 1.1, swings: false },
      torsoShape(ctx, joints) {
        const { shoulder: s, hip: h } = joints;
        ctx.beginPath();
        roundRect(ctx, s.x - 9, s.y - 0.4, 18.4, h.y + 2 - (s.y - 0.4), [3.4, 3.4, 1.4, 1.4]);
      },
      headTop(ctx, joints, pen) { pen.part(() => shortHairPath(ctx, joints.head, 1.6), '#ffb400', 1.9); },
      face(ctx, joints) {
        const { x: hx, y: hy } = joints.head;
        eyes(ctx, joints.head, 0.4);
        mouth(ctx, () => { ctx.moveTo(hx + 1.2, hy + 4.4); ctx.lineTo(hx + 5, hy + 4); });
      },
      torsoDetails(ctx, joints, pen) {                                    // tři svislé pruhy, zip a stojáček
        const { shoulder: s, hip: h } = joints;
        const top = s.y + 0.6, height = h.y + 1 - top;
        ctx.fillStyle = '#12308a'; ctx.fillRect(s.x - 3, top, 6, height);
        ctx.fillStyle = '#7d1420'; ctx.fillRect(s.x + 3, top, 5.4, height);
        pen.tube(WHITE, 0.7, () => { ctx.moveTo(s.x + 1.2, top + 1); ctx.lineTo(h.x + 1.2, h.y + 1); });
        pen.tube('#ff3b3b', 1.5, () => {
          ctx.moveTo(s.x - 3, s.y); ctx.lineTo(s.x + 1.2, s.y + 1.8); ctx.lineTo(s.x + 5.4, s.y);
        });
      },
      held(ctx, joints, pen) {
        const hand = joints.frontArm.hand;
        pen.tube('#ffb400', 1.2, () => {
          ctx.arc(hand.x + 7.4, hand.y - 1.6, 1.8, -Math.PI / 2, Math.PI / 2);
        });
        pen.part(() => {
          ctx.beginPath(); roundRect(ctx, hand.x, hand.y - 5.4, 7, 7.6, 0.9);
        }, '#ffb400', 2, '#a86400');
        const { x, y } = hand;
        const foam = [[x + 1, y - 5.8, 1.7], [x + 3.6, y - 6.6, 2], [x + 6.2, y - 5.8, 1.7]];
        glow(ctx, '#ffffff', 3, () => dots(ctx, foam, '#ffffff'));
      },
    },

    // fadadevada (vypouštění dýmu): kšiltovka, prošedivělé vlasy, mikina, vape s oblakem.
    fadadevada: {
      layout: heroLayout(45), build: { width: 0.94 },
      colors: {
        backLeg: '#3b5f9e', frontLeg: '#5b8fe0', shoes: '#39c6ff', backArm: '#5f7c8c', frontArm: '#b6dcf0',
        torso: '#b6dcf0', head: HEAD_OUTLINE,
      },
      skin: ['#d9c0a2', '#a98f70'],
      frontArm: { angle: 0, swings: true },
      headTop(ctx, joints, pen) {
        const { x: hx, y: hy } = joints.head;
        // vlasy pod čepicí
        ink(ctx, 2.2, '#a9b0ba', () => { ctx.moveTo(hx - 5.6, hy - 2); ctx.lineTo(hx - 5.4, hy + 2.4); });
        pen.part(() => {                                           // koruna a kšilt dopředu
          ctx.beginPath();
          ctx.moveTo(hx - 7.2, hy - 2.4);
          ctx.bezierCurveTo(hx - 7.6, hy - 12, hx + 6.4, hy - 12, hx + 6.8, hy - 4);
          ctx.quadraticCurveTo(hx + 12.4, hy - 3.6, hx + 12.6, hy - 1.8);
          ctx.quadraticCurveTo(hx + 6, hy - 2.6, hx - 7.2, hy - 2.4);
          ctx.closePath();
        }, '#3d7bff', 2.2);
        pen.tube('#3d7bff', 0.8, () => { ctx.moveTo(hx - 6.6, hy - 4); ctx.lineTo(hx + 6.4, hy - 4.2); });
        glow(ctx, '#39c6ff', 3, () => dots(ctx, [[hx + 2.6, hy - 6.8, 1.3]], '#39c6ff'));  // znak
      },
      face(ctx, joints, pen) {
        const { x: hx, y: hy } = joints.head;
        pupils(ctx, joints.head);
        mouth(ctx, () => { ctx.moveTo(hx + 1.8, hy + 4.4); ctx.lineTo(hx + 5, hy + 4.2); });
        pen.tube('#8fa0b8', 1.8, () => { ctx.moveTo(hx + 5.4, hy + 4.2); ctx.lineTo(hx + 10.6, hy + 4.6); });
        glow(ctx, '#39c6ff', 4, () => dots(ctx, [[hx + 11.8, hy + 4.7, 0.9]], '#39c6ff'));  // dioda
        smoke(ctx, [[hx + 15, hy + 1, 2.4], [hx + 18.4, hy - 2.4, 3], [hx + 15, hy - 6, 2.4]]);
      },
      torsoDetails(ctx, joints, pen) {                                    // mikina: šňůrky a klokaní kapsa
        const { shoulder: s, hip: h } = joints;
        pen.tube(WHITE, 0.7, () => {
          ctx.moveTo(s.x - 0.4, s.y + 1.4); ctx.lineTo(s.x - 0.4, s.y + 5); ctx.moveTo(s.x + 2.8, s.y + 1.4);
          ctx.lineTo(s.x + 2.8, s.y + 5);
        });
        pen.tube('#b6dcf0', 0.8, () => {
          ctx.moveTo(h.x - 4.6, h.y - 0.6); ctx.lineTo(h.x - 2.8, h.y - 4.4); ctx.lineTo(h.x + 3.8, h.y - 4.4);
          ctx.lineTo(h.x + 5.4, h.y - 0.6);
        });
      },
    },

    // Zložík (kopání panáků): červené líce, kudrny, panák v ruce.
    zlozik: {
      layout: heroLayout(45),
      colors: {
        backLeg: '#2a5fb0', frontLeg: '#3f8cff', shoes: GOLD, backArm: '#a81f1f', frontArm: '#ff3b3b',
        torso: '#ff3b3b', head: HEAD_OUTLINE,
      },
      skin: ['#e4a778', '#b57a50'],
      frontArm: { angle: 0.35, bend: 1.3, swings: false },
      behindHead(ctx, joints, pen) {
        const curls = [[-6.4, -1, 2.8], [-5.6, -5, 3], [-2, -7.6, 3.1], [2.4, -7.6, 3], [5.6, -5.2, 2.6]];
        pen.part(() => puffsPath(ctx, joints.head, curls), '#ff8fd0', 2);
      },
      headTop(ctx, joints) {
        ctx.fillStyle = DARK;
        puffsPath(ctx, joints.head, [[-4.6, -4.8, 2.6], [-1.2, -5.8, 2.6], [2.6, -5.8, 2.4]]); ctx.fill();
      },
      face(ctx, joints) {
        const { x: hx, y: hy } = joints.head;
        eyes(ctx, joints.head, -0.4);
        dots(ctx, [[hx - 1, hy + 2.8, 1.2], [hx + 5.4, hy + 2.8, 0.9]], 'rgba(255,60,70,0.6)');  // zarudlé líce
        ctx.fillStyle = '#ffffff';                                 // široký úsměv
        ctx.beginPath(); ctx.moveTo(hx + 1, hy + 3.8); ctx.lineTo(hx + 5.2, hy + 3.6);
        ctx.quadraticCurveTo(hx + 3.6, hy + 6.4, hx + 1, hy + 3.8); ctx.fill();
        mouth(ctx, () => {
          ctx.moveTo(hx + 1, hy + 3.8); ctx.quadraticCurveTo(hx + 3.6, hy + 6.4, hx + 5.2, hy + 3.6);
        });
      },
      torsoDetails(ctx, joints, pen) {
        const { shoulder: s } = joints;
        pen.tube(WHITE, 1, () => { ctx.moveTo(s.x - 6.6, s.y + 6); ctx.lineTo(s.x + 7, s.y + 6); });  // pruh přes prsa
      },
      held(ctx, joints, pen) {                                     // panák: kalíšek s jantarovou
        const hand = joints.frontArm.hand;
        pen.part(() => {
          ctx.beginPath();
          ctx.moveTo(hand.x - 1, hand.y - 5.4); ctx.lineTo(hand.x + 5, hand.y - 5.4);
          ctx.lineTo(hand.x + 4, hand.y + 1); ctx.lineTo(hand.x, hand.y + 1); ctx.closePath();
        }, '#e8f6ff', 1.7, '#c87a12');
      },
    },

    // Sajmič Uraka (facka listem): batoh na zádech, list v ruce.
    sajmic: {
      layout: heroLayout(45),
      colors: {
        backLeg: '#a8752f', frontLeg: '#e0a552', shoes: WHITE, backArm: '#1a8a4c', frontArm: '#1fdc7a',
        torso: '#1fdc7a', head: HEAD_OUTLINE,
      },
      skin: ['#9c6c41', '#70492a'],
      frontArm: { angle: 0.35, bend: 1.2, swings: false },
      behindBody(ctx, joints, pen) {                               // batoh vykukuje za zády
        const { shoulder: s, hip: h } = joints;
        pen.part(() => {
          ctx.beginPath(); roundRect(ctx, s.x - 15.4, s.y + 0.4, 10, h.y - s.y - 0.6, 3);
        }, '#ff8f2e', 2.4);
        pen.tube('#ff8f2e', 0.9, () => { ctx.moveTo(s.x - 14.4, s.y + 6); ctx.lineTo(s.x - 9, s.y + 6); });
      },
      headTop(ctx, joints, pen) { pen.part(() => shortHairPath(ctx, joints.head, 1.2), '#c58bff', 1.8); },
      face(ctx, joints) {
        const { x: hx, y: hy } = joints.head;
        eyes(ctx, joints.head, 0.2);
        ink(ctx, 0.9, '#2a120c', () => {
          ctx.moveTo(hx + 1.2, hy + 4.2); ctx.quadraticCurveTo(hx + 3.4, hy + 5.4, hx + 5, hy + 3.8);
        });
      },
      torsoDetails(ctx, joints, pen) {                                    // popruh batohu
        const { shoulder: s } = joints;
        pen.tube('#ff8f2e', 1.3, () => {
          ctx.moveTo(s.x - 4.4, s.y + 0.4); ctx.quadraticCurveTo(s.x - 2.4, s.y + 5, s.x - 4.6, s.y + 9.4);
        });
      },
      held(ctx, joints, pen) {                                     // sedmicípý list jako u útoku ve hře
        const hand = joints.frontArm.hand;
        const LEAFLETS = [[0, 9.5], [30, 8.2], [-30, 8.2], [62, 6], [-62, 6], [95, 3.6], [-95, 3.6]];
        ctx.save(); ctx.translate(hand.x + 1.6, hand.y - 1.6); ctx.rotate(0.35);
        pen.part(() => {
          ctx.beginPath();
          LEAFLETS.forEach(([deg, len]) => {
            const a = (deg - 90) * Math.PI / 180, wide = len * 0.2;
            const tip = [Math.cos(a) * len, Math.sin(a) * len], mid = [tip[0] * 0.45, tip[1] * 0.45];
            ctx.moveTo(0, 0);
            ctx.quadraticCurveTo(mid[0] - Math.sin(a) * wide, mid[1] + Math.cos(a) * wide, tip[0], tip[1]);
            ctx.quadraticCurveTo(mid[0] + Math.sin(a) * wide, mid[1] - Math.cos(a) * wide, 0, 0);
          });
        }, '#8dff6a', 1.4, '#1c7a2a');
        ctx.restore();
      },
    },

    // ---- nepřátelé ----

    // Hipster z kapely: kulich s nášivkou, kulaté brýle, bez vousů, pracovní bunda ve stylu Carhartt
    // (hranatá, pískově hnědá, tmavý manšestrový límec, náprsní kapsa s nášivkou — bez loga), džíny.
    gufrau: {
      layout: enemyLayout(32, 51),
      enemy: true,
      colors: {
        backLeg: '#6a5cff', frontLeg: '#8576ff', shoes: '#e8e8ff', backArm: '#b9793a', frontArm: '#e6a95c',
        torso: '#e6a95c', head: HEAD_OUTLINE,
      },
      skin: ['#e0b08a', '#b98660'],
      frontArm: { angle: 0, swings: true },
      torsoShape(ctx, joints) {                                    // bunda: rovná, hranatá, delší než tričko
        const { shoulder: s, hip: h } = joints;
        ctx.beginPath();
        roundRect(ctx, s.x - 8.6, s.y - 0.6, 17.4, h.y + 2.6 - (s.y - 0.6), [3.2, 3.2, 1, 1]);
      },
      torsoDetails(ctx, joints, pen) {
        const { shoulder: s, hip: h } = joints;
        pen.tube('#e6a95c', 0.7, () => {                           // zapínání
          ctx.moveTo(s.x + 1.2, s.y + 2.4); ctx.lineTo(h.x + 1.2, h.y + 2);
        });
        pen.tube('#e6a95c', 0.6, () => { ctx.rect(s.x + 3.2, s.y + 4.4, 3.6, 3.4); });  // náprsní kapsa
        ctx.fillStyle = pen.dimmed(WHITE); ctx.fillRect(s.x + 4.4, s.y + 5.2, 1.3, 1.3);  // nášivka na kapse
        pen.tube('#a8672f', 1.7, () => {                           // manšestrový límec
          ctx.moveTo(s.x - 2.6, s.y - 0.4); ctx.lineTo(s.x + 1.2, s.y + 2.6); ctx.lineTo(s.x + 5, s.y - 0.4);
        });
      },
      headTop(ctx, joints, pen) {                                     // kulich: ohrnutý lem s nášivkou
        const { x: hx, y: hy } = joints.head;
        pen.part(() => {
          ctx.beginPath();
          ctx.moveTo(hx - 7, hy - 2.6);
          ctx.bezierCurveTo(hx - 7.4, hy - 12.5, hx + 7.4, hy - 12.5, hx + 7, hy - 2.6);
          ctx.closePath();
        }, '#4ecdc4', 2.2);
        pen.tube('#4ecdc4', 0.9, () => { ctx.moveTo(hx - 6.6, hy - 5); ctx.lineTo(hx + 6.6, hy - 5); });
        ctx.fillStyle = pen.dimmed(WHITE); ctx.fillRect(hx + 1.6, hy - 4.5, 1.5, 1.4);
      },
      face(ctx, joints) {
        const { x: hx, y: hy } = joints.head;
        ink(ctx, 0.75, INK, () => {                                // kulaté brýle
          ctx.arc(hx + 0.3, hy + 0.2, 1.7, 0, TAU);
          ctx.moveTo(hx + 6, hy + 0.2); ctx.arc(hx + 4.4, hy + 0.2, 1.6, 0, TAU);
          ctx.moveTo(hx + 2, hy + 0.2); ctx.lineTo(hx + 2.8, hy + 0.2);
          ctx.moveTo(hx - 1.4, hy + 0.1); ctx.lineTo(hx - 5.8, hy - 0.4);
        });
        mouth(ctx, () => {
          ctx.moveTo(hx + 1.5, hy + 4.5); ctx.quadraticCurveTo(hx + 3, hy + 4.9, hx + 4.5, hy + 4.4);
        });
      },
    },

    // Kravaťák: sako, bílá košile, červená kravata, ulízaná pěšinka, přísný pohled, kufřík.
    kravataci: {
      layout: enemyLayout(32, 51),
      enemy: true,
      colors: {
        backLeg: '#3550c8', frontLeg: '#4f6ff0', shoes: '#c9d4ff', backArm: '#3550c8', frontArm: '#4f6ff0',
        torso: '#4f6ff0', head: HEAD_OUTLINE,
      },
      skin: ['#e6b891', '#bd8c66'],
      frontArm: { angle: 0, swings: true },
      headTop(ctx, joints, pen) {                                     // ulízané vlasy s pěšinkou
        const { x: hx, y: hy } = joints.head;
        ctx.save(); headPath(ctx, joints); ctx.clip();
        ctx.fillStyle = pen.dimmed('#2a1d10');
        ctx.beginPath(); ctx.ellipse(hx - 1.2, hy - 6.4, 9, 4.6, 0.12, 0, TAU); ctx.fill();
        ctx.fillRect(hx - 8, hy - 7, 3.2, 8.5);                    // vlasy za uchem
        ctx.restore();
      },
      face(ctx, joints) {
        const { x: hx, y: hy } = joints.head;
        ink(ctx, 0.8, INK, () => {                                 // stažené obočí, níž než u eyes()
          ctx.moveTo(hx - 1.2, hy - 1.5); ctx.lineTo(hx + 1.6, hy - 0.8);
          ctx.moveTo(hx + 3.2, hy - 0.8); ctx.lineTo(hx + 5.8, hy - 1.5);
        });
        ctx.fillStyle = INK;
        ctx.beginPath(); ctx.arc(hx + 0.6, hy + 0.7, 0.75, 0, TAU); ctx.arc(hx + 4.4, hy + 0.7, 0.7, 0, TAU);
        ctx.fill();
        mouth(ctx, () => { ctx.moveTo(hx + 1.5, hy + 4.4); ctx.lineTo(hx + 4.4, hy + 4.6); });
      },
      torsoDetails(ctx, joints, pen) {
        const s = joints.shoulder;
        pen.tube(WHITE, 0.9, () => {                           // límeček košile do V
          ctx.moveTo(s.x - 1.8, s.y - 0.4); ctx.lineTo(s.x + 1.2, s.y + 4.2); ctx.lineTo(s.x + 4.2, s.y - 0.4);
        });
        pen.tube('#ff3b4e', 1.5, () => {                           // kravata
          ctx.moveTo(s.x + 1.2, s.y + 2.6); ctx.lineTo(s.x + 1.2, s.y + 8.6);
        });
      },
      held(ctx, joints, pen) {                                     // kufřík v přední ruce
        const hand = joints.frontArm.hand;
        pen.part(() => {
          ctx.beginPath(); roundRect(ctx, hand.x - 4.2, hand.y + 1.2, 8.4, 6, 1);
        }, '#ffb02e', 2);
        pen.tube('#ffb02e', 0.8, () => {
          ctx.moveTo(hand.x - 1.6, hand.y + 1.2); ctx.lineTo(hand.x - 1.6, hand.y - 0.2);
          ctx.lineTo(hand.x + 1.6, hand.y - 0.2); ctx.lineTo(hand.x + 1.6, hand.y + 1.2);
        });
      },
    },

    // Pikař: shrbený, hlava nízko a vpředu, pár mastných vlasů, křivý nos, kruhy pod očima,
    // vytahaná mikina.
    pikari: {
      layout: enemyLayout(30, 51),
      enemy: true,
      build: { torso: 0.92, width: 0.9, lean: 4.4, headDrop: 3.4 },
      colors: {
        backLeg: '#7c7a48', frontLeg: '#a5a262', shoes: '#c9c4a0', backArm: '#6f9428', frontArm: '#a6d13c',
        torso: '#a6d13c', head: '#d8d08a',
      },
      skin: [PIKAR_SKIN, '#93885c'],
      frontArm: { angle: 0.1, bend: 0.2, swings: true },
      torsoShape(ctx, joints) {                                    // hrb: záda vyklenutá dozadu
        const { shoulder: s, hip: h } = joints;
        ctx.beginPath();
        ctx.moveTo(h.x - 6.4, h.y + 1);
        ctx.bezierCurveTo(h.x - 10, h.y - 8, s.x - 9.6, s.y - 1.6, s.x, s.y - 1);
        ctx.quadraticCurveTo(s.x + 6.4, s.y + 0.4, s.x + 5.4, s.y + 5);
        ctx.lineTo(h.x + 6.6, h.y + 1);
        ctx.closePath();
      },
      torsoDetails(ctx, joints, pen) {                             // lem mikiny a díra, kterou je vidět kůže
        const { shoulder: s, hip: h } = joints;
        pen.tube('#a6d13c', 0.7, () => { ctx.moveTo(h.x - 5.6, h.y - 1.4); ctx.lineTo(h.x + 6.2, h.y - 1.4); });
        ctx.fillStyle = pen.dimmed(PIKAR_SKIN); ctx.beginPath();
        ctx.ellipse(s.x - 4, s.y + 6, 1.5, 1, 0.5, 0, TAU); ctx.fill();
      },
      headTop(ctx, joints, pen) {                                     // pár mastných pramenů přes pleš
        const { x: hx, y: hy } = joints.head;
        const strand = pen.dimmed('#4a3f1e');
        ink(ctx, 2.4, strand, () => {
          ctx.moveTo(hx - 5.6, hy - 3.4); ctx.quadraticCurveTo(hx - 7.6, hy + 1, hx - 6, hy + 5);
        });
        ink(ctx, 1.1, strand, () => {
          ctx.moveTo(hx - 5.4, hy - 4); ctx.quadraticCurveTo(hx - 1, hy - 9.4, hx + 4.6, hy - 4);
          ctx.moveTo(hx - 5.6, hy - 2.8); ctx.quadraticCurveTo(hx - 1.6, hy - 7, hx + 2, hy - 2.6);
          ctx.moveTo(hx - 3, hy - 7); ctx.lineTo(hx - 5, hy - 9.4);
          ctx.moveTo(hx, hy - 7.4); ctx.lineTo(hx - 0.4, hy - 10);
        });
      },
      face(ctx, joints) {
        const { x: hx, y: hy } = joints.head;
        dots(ctx, [[hx + 0.7, hy + 1, 1.7], [hx + 4.4, hy + 1, 1.5]], 'rgba(70,30,60,0.75)');  // kruhy pod očima
        dots(ctx, [[hx + 0.9, hy + 0.8, 0.65], [hx + 4.6, hy + 0.8, 0.6]], '#ffe9a0');
        ink(ctx, 1.5, '#2a0f12', () => {
          ctx.moveTo(hx + 1, hy + 4.6); ctx.lineTo(hx + 2.8, hy + 4); ctx.lineTo(hx + 4.8, hy + 4.8);
        });
        ink(ctx, 1.6, '#a39866', () => {                           // křivý nos
          ctx.moveTo(hx + 4.4, hy + 1.6); ctx.quadraticCurveTo(hx + 8.6, hy + 2, hx + 7.4, hy + 3.8);
        });
        ctx.fillStyle = '#efe6b8'; ctx.fillRect(hx + 2.2, hy + 3.8, 0.9, 1.2);  // poslední zub
      },
    },

    // Rodiče: dvojice středního věku v jednom obrázku. Máma s trvalou a kabelkou, táta poučuje prstem.
    rodice: {
      layout: enemyLayout(31, 48, 0.76),
      enemy: true,
      members: [{ look: MOTHER, x: -10.5, frameShift: 2 }, { look: FATHER, x: 9.5, frameShift: 0 }],
    },

    // Policista: brigadýrka s odznakem, reflexní pruhy, obušek.
    policiste: {
      layout: enemyLayout(32, 52),
      enemy: true,
      build: { width: 1.05 },
      colors: {
        backLeg: '#1f4fae', frontLeg: '#2f74ff', shoes: '#9fb4d8', backArm: '#1f63c8', frontArm: '#3f9dff',
        torso: '#3f9dff', head: HEAD_OUTLINE,
      },
      skin: ['#e6b891', '#bd8c66'],
      frontArm: { angle: 0.3, bend: 0.9, swings: false },
      torsoDetails(ctx, joints, pen) {
        const { shoulder: s, hip: h } = joints;
        // reflexní pruh
        pen.tube('#e6ff4a', 1.7, () => { ctx.moveTo(s.x - 6.6, s.y + 5.6); ctx.lineTo(s.x + 7, s.y + 5.6); });
        pen.tube(WHITE, 1, () => { ctx.moveTo(h.x - 6.4, h.y - 0.6); ctx.lineTo(h.x + 6.6, h.y - 0.6); });  // opasek
        collar(ctx, joints, pen, '#3f9dff');
      },
      headTop(ctx, joints, pen) {                                  // brigadýrka: široký vršek, štítek dopředu
        const { x: hx, y: hy } = joints.head;
        pen.part(() => {
          ctx.beginPath();
          ctx.moveTo(hx - 6.6, hy - 3.4);
          ctx.lineTo(hx - 9, hy - 8);
          ctx.quadraticCurveTo(hx, hy - 13, hx + 9, hy - 8.4);
          ctx.lineTo(hx + 6.8, hy - 4);
          ctx.quadraticCurveTo(hx + 10.4, hy - 2.8, hx + 10.2, hy - 1.6);
          ctx.quadraticCurveTo(hx + 4, hy - 3.2, hx - 6.6, hy - 3.4);
          ctx.closePath();
        }, '#3f9dff', 2.2);
        pen.tube(WHITE, 0.8, () => { ctx.moveTo(hx - 6.6, hy - 5); ctx.lineTo(hx + 6.8, hy - 5.2); });
        dots(ctx, [[hx + 2.4, hy - 7.8, 1.5]], pen.dimmed(GOLD));
      },
      face(ctx, joints) {
        const { x: hx, y: hy } = joints.head;
        eyes(ctx, joints.head, 0.5);
        ink(ctx, 1.5, '#3a2413', () => { ctx.moveTo(hx + 1.2, hy + 3.7); ctx.lineTo(hx + 5, hy + 3.7); });  // knírek
      },
      held(ctx, joints, pen) {                                     // obušek šikmo dopředu nahoru
        const hand = joints.frontArm.hand;
        pen.part(() => {
          ctx.beginPath();
          capsule(ctx, { x: hand.x - 0.6, y: hand.y + 1.4 }, { x: hand.x + 4.6, y: hand.y - 9 }, 1.3);
        }, '#dfe6ff', 2);
      },
    },
  };
})();
