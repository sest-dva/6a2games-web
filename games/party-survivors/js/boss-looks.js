// ============================================================
// Vzhled pěti bossů — doplňuje je do PS.Figures.LOOKS
// ------------------------------------------------------------
// Stejný zápis jako ve figure-looks.js (co znamená které pole, je popsané tam), jen s kresbou pro
// velký obrázek: víc detailů a tenčí obrysy. Nový boss = nový záznam s id z PS.BOSSES.
// Kato, Rohony, Churaq a Haades jsou karikatury skutečných rapperů, Schýza je beztvará hmota.
// ============================================================
window.PS = window.PS || {};

Object.assign(PS.Figures.LOOKS, (() => {
  'use strict';
  const { TAU, DARK, capsule, roundRect, glow, ink, dots } = PS.Figures.tools;
  const INK = '#14080e';                                           // zorničky a tmavé kresby
  const MOUTH = '#2a0a10';
  const HEAD_OUTLINE = '#ffb38a';
  const WHITE = '#f4f4ff';
  const GOLD = '#ffcf3a';
  const CYAN = '#3de8e0';
  const VIOLET = '#9d6bff';
  const PINK = '#ff4fd8';
  const LIME = '#b4dc3c';

  const SKIN = { kato: '#dba883', rohony: '#e2b08c', churaq: '#e3b38f', haades: '#d9b496' };

  /**
   * Rozměry obrázku bosse. Do 176 × 160 bodů obrazovky se vejde i s věcí v ruce a září; chodidla
   * (footX, footY, taky v bodech obrazovky) jsou zvolená tak, aby byl střed těla ve středu obrázku.
   */
  function bossLayout(footX, footY, scale) {
    const density = PS.Figures.BOSS_DENSITY;
    return {
      width: 176 * density, height: 160 * density,
      footX: footX * density, footY: footY * density, scale: scale * density,
    };
  }

  // ---------- kreslicí pomůcky ----------
  /** Zavolá draw s počátkem souřadnic v daném bodě těla. */
  function at(ctx, { x, y }, draw) {
    ctx.save(); ctx.translate(x, y); draw(); ctx.restore();
  }
  /** Kreslí jen uvnitř dané cesty. */
  function clipped(ctx, path, draw) {
    ctx.save(); path(); ctx.clip(); draw(); ctx.restore();
  }
  /** Lomená čára přidaná do rozdělané cesty. */
  function polyline(ctx, points) {
    points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  }
  /** Samostatné úsečky [x1, y1, x2, y2] přidané do rozdělané cesty. */
  function segments(ctx, list) {
    list.forEach(([x1, y1, x2, y2]) => { ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); });
  }

  // Celé cesty (začínají beginPath):
  function polygonPath(ctx, points) {
    ctx.beginPath(); polyline(ctx, points); ctx.closePath();
  }
  /** Mnohoúhelník přes dvě části těla: první body se počítají od a, další od b. */
  function spanPath(ctx, a, fromA, b, fromB) {
    const shifted = (origin, points) => points.map(([x, y]) => [origin.x + x, origin.y + y]);
    polygonPath(ctx, [...shifted(a, fromA), ...shifted(b, fromB)]);
  }
  function ellipsePath(ctx, x, y, radiusX, radiusY, rotation = 0) {
    ctx.beginPath(); ctx.ellipse(x, y, radiusX, radiusY, rotation, 0, TAU);
  }
  function rectPath(ctx, ...rect) {
    ctx.beginPath(); roundRect(ctx, ...rect);
  }
  function capsulePath(ctx, a, b, r) {
    ctx.beginPath(); capsule(ctx, a, b, r);
  }
  function fill(ctx, color, path) {
    ctx.fillStyle = color; path(); ctx.fill();
  }
  /** Krk: čtyřúhelník od brady k ramenům. */
  function neck(ctx, pen, { shoulder, head }, { fromHead, toShoulder, outline = HEAD_OUTLINE, skin }) {
    pen.part(() => spanPath(ctx, head, fromHead, shoulder, toShoulder), outline, 1.2, pen.dimmed(skin));
  }

  /** Obrys Schýzy: nepravidelná hrouda, podle wave pokaždé jinak přelitá; grow = o kolik je větší. */
  function blobPath(ctx, wave, grow) {
    const POINTS = 22, CENTER_Y = -19;
    const squash = Math.sin(wave) * 0.9;
    const outline = Array.from({ length: POINTS }, (_, i) => {
      const angle = i / POINTS * TAU;
      const bump = 2 * Math.sin(angle * 3 + 0.8) + 1.4 * Math.sin(angle * 5 + wave) + 1.2 * Math.sin(angle * 2 - wave);
      const sag = Math.max(0, Math.sin(angle)) * 2.6;              // dole se rozlévá do šířky
      return {
        x: Math.cos(angle) * (15.5 + bump + grow + squash + sag),
        y: Math.min(-0.4, CENTER_Y + Math.sin(angle) * (17.6 + bump + grow - squash)),              // ne pod podlahu
      };
    });
    ctx.beginPath();
    outline.forEach((point, i) => {
      const next = outline[(i + 1) % POINTS];
      const middle = { x: (point.x + next.x) / 2, y: (point.y + next.y) / 2 };
      if (i) ctx.quadraticCurveTo(point.x, point.y, middle.x, middle.y); else ctx.moveTo(middle.x, middle.y);
    });
    ctx.closePath();
  }

  return {
    // Bezdomovec: kostkovaná bekovka, plnovous, roztrhaný kabát přes špinavé triko, potetované
    // předloktí, pár posledních zubů a lahev v pytlíku.
    kato: {
      boss: true,
      layout: bossLayout(82, 141, 2.95),
      build: { legs: 0.95, torso: 1.12, width: 1.22, armWidth: 1.3, lean: 1.6, headDrop: 0.6 },
      colors: {
        backLeg: '#6e5a36', frontLeg: '#93794a', shoes: '#c9a36a',
        backArm: '#a8661f', frontArm: '#f0a040', torso: '#f0a040', head: HEAD_OUTLINE,
      },
      skin: [SKIN.kato, '#a8754c'],
      frontArm: { angle: 0.45, bend: 1.15, swings: false },
      torsoShape(ctx, { shoulder, hip }) {                         // kabát s roztřepeným lemem
        spanPath(ctx, shoulder, [[-9.6, 1.4], [-6, -0.8], [6, -0.8], [9.8, 1.6]],
          hip, [[10.6, 5], [9, 8.4], [7, 5.2], [4.6, 8.8], [2.2, 5.4], [-0.6, 8.2], [-3, 5.2], [-5.8, 8.8], [-7.8, 5], [-10.8, 7]]);
      },
      torsoDetails(ctx, { shoulder, hip }, pen) {
        pen.part(() => spanPath(ctx, shoulder, [[-3.4, -0.4], [6, -0.4]],
          hip, [[6.6, 2.4], [4.6, 1.4], [2.4, 3], [0.4, 1.6], [-2, 2.6]]), WHITE, 1.3, '#c9c6c4');  // triko
        at(ctx, hip, () => {
          fill(ctx, 'rgba(120,96,60,0.45)', () => ellipsePath(ctx, 1, -0.6, 2.4, 1.2, 0.3));         // flek
        });
        at(ctx, shoulder, () => {                                  // obrázek na triku
          fill(ctx, '#b8402f', () => rectPath(ctx, 0.2, 5.4, 4.6, 5, 0.3));
          fill(ctx, '#27406e', () => rectPath(ctx, 1.2, 6.4, 2.6, 3, 0.2));
          dots(ctx, [[2.5, 7.5, 0.8]], WHITE);
        });
        at(ctx, hip, () => {                                       // záplata a její stehy
          fill(ctx, '#2c4a26', () => rectPath(ctx, -8.4, -4.6, 4.6, 4.4, 0.4));
          ink(ctx, 0.5, '#d9c38a', () => segments(ctx, [0, 1.2, 2.4, 3.6].map(x => [x - 8, -5.2, x - 7.8, -4])));
        });
        pen.tube('#f0a040', 0.9, () => segments(ctx, [             // okraje rozepnutého kabátu
          [shoulder.x - 3.4, shoulder.y, hip.x - 2.4, hip.y + 5],
          [shoulder.x + 6.2, shoulder.y, hip.x + 7, hip.y + 4.6],
        ]));
      },
      headTop(ctx, { head }, pen) {
        const RED = '#ff4a3a', CHECK = '#d9583a';
        const capPath = () => {                                    // placka stažená dopředu
          ctx.beginPath(); ctx.moveTo(-7.6, -2.4);
          ctx.quadraticCurveTo(-9.8, -8, -3.6, -10);
          ctx.quadraticCurveTo(5, -11.4, 8.6, -5.4);
          ctx.lineTo(7, -3.6); ctx.closePath();
        };
        // šikmá mřížka: sedm čar každým směrem, první začíná na first; vodorovné jsou o raise výš
        const checks = (first, raise) => [0, 3, 6, 9, 12, 15, 18].forEach(step => {
          const i = first + step;
          segments(ctx, [[i, -12, i + 1.6, -1], [-10, i * 0.8 - raise, 10, i * 0.8 - raise - 1.4]]);
        });
        at(ctx, head, () => {
          ink(ctx, 2.2, '#3b261a', () => segments(ctx, [[-5.7, -2.6, -5.4, 3]]));                   // kotleta
          pen.part(capPath, RED, 2.4, '#6e1a16');
          clipped(ctx, capPath, () => {
            ink(ctx, 0.7, CHECK, () => checks(-9, 6));
            ink(ctx, 0.45, '#2a0a0c', () => checks(-8, 5.4));
          });
          pen.part(() => polygonPath(ctx, [[1, -4.2], [8, -5.4], [11.6, -2.8], [6.4, -2.6]]), RED, 1.6, '#4a100e');  // kšilt
          dots(ctx, [[-1.4, -10.4, 0.9]], CHECK);                  // knoflík
        });
      },
      face(ctx, { head }, pen) {
        const HAIR = '#43291b';
        at(ctx, head, () => {
          pen.part(() => {                                         // plnovous od ucha k ústům, dole rozcuchaný
            ctx.beginPath(); ctx.moveTo(-6.4, -0.4);
            ctx.quadraticCurveTo(-3.4, 2.4, -0.6, 2.6);
            ctx.quadraticCurveTo(3.4, 1.4, 7, 3);
            [[7.6, 6.4], [6.6, 9.6], [4.8, 9.2], [3.6, 11.6], [1.6, 10.2], [-0.4, 11.4], [-2, 9], [-4.4, 8.6], [-5.4, 5]]
              .forEach(([x, y]) => ctx.lineTo(x, y));
            ctx.closePath();
          }, '#a8683c', 1.4, HAIR);
          ink(ctx, 0.5, '#7d4d2e', () => segments(ctx, [
            [-3.6, 4, -3, 7.4], [-1.2, 6.4, -0.8, 9.6], [5.4, 7.4, 5, 9], [2.4, 8.2, 2.4, 10], [-4.8, 2.4, -4.6, 4.6],
          ]));
          fill(ctx, MOUTH, () => ellipsePath(ctx, 3.2, 5.4, 2.7, 1.6));
          ctx.fillStyle = '#ffe9a0';                               // zbylé zuby
          ctx.fillRect(1.5, 4, 1, 1.4); ctx.fillRect(4.1, 3.9, 1, 1.6);
          ink(ctx, 1.1, '#5c3825', () => {                         // knír
            ctx.moveTo(0.2, 3.4); ctx.quadraticCurveTo(3.2, 2, 6.6, 3.6);
          });
          dots(ctx, [[0.4, 0.3, 1.05], [4.5, 0.3, 0.95]], '#f2e6c8');
          dots(ctx, [[0.8, 0.4, 0.55], [4.9, 0.4, 0.5]], INK);
          ink(ctx, 0.95, HAIR, () => segments(ctx, [[-1.5, -1.7, 1.9, -1], [3.2, -1, 6, -1.7]]));   // obočí
          ink(ctx, 0.4, '#a8754c', () => segments(ctx, [[-1.6, 0.4, -3, -0.2], [-1.5, 1, -2.9, 1.2]]));  // vrásky u oka
        });
      },
      held(ctx, { frontArm: { elbow, hand } }, pen) {
        const skin = pen.dimmed(SKIN.kato);
        const cuff = { x: elbow.x + 1.6, y: elbow.y + 0.3 };       // kde končí rukáv
        pen.part(() => capsulePath(ctx, cuff, hand, 2.3), HEAD_OUTLINE, 1.3, skin);
        ink(ctx, 0.75, '#33406a', () => {                          // tetování podél předloktí
          [0.3, 0.52, 0.74].forEach((t, i) => {
            const x = cuff.x + (hand.x - cuff.x) * t, y = cuff.y + (hand.y - cuff.y) * t;
            polyline(ctx, [[x - 0.6, y - 1.7], [x + 0.5, y], [x - 0.6, y + 1.6]]);
            if (i < 2) segments(ctx, [[x + 1.1, y - 0.4, x + 1.2, y + 0.5]]);
          });
        });
        at(ctx, hand, () => {
          pen.part(() => rectPath(ctx, 1.2, -8.6, 2.2, 4, 0.5), '#4dff9a', 1.8);                    // hrdlo lahve
          pen.part(() => polygonPath(ctx, [[-1.2, -5], [0.6, -5.8], [2.2, -5], [4, -5.8], [5.8, -5], [5.2, 3.6], [-0.6, 3.6]]),
            '#c99a5a', 1.8, '#5c4020');                            // papírový pytlík
          dots(ctx, [[0.4, 0.4, 1.5], [0.2, 2.2, 1.3]], skin);     // prsty
        });
      },
    },

    // Desítka vytetovaná nad obočím, nápis přes krk, ofina, korálky a mikina; z mikrofonu jdou
    // negativní vlny.
    rohony: {
      boss: true,
      hasLettering: true,                                          // desítka nad obočím
      layout: bossLayout(80, 141, 2.8),
      build: { legs: 0.98, torso: 1.12, width: 1.16, armWidth: 1.35, headDrop: -0.8 },
      colors: {
        backLeg: '#4a2f8a', frontLeg: '#7a4fe0', shoes: WHITE,
        backArm: '#7d2bb8', frontArm: '#c45cff', torso: '#c45cff', head: HEAD_OUTLINE,
      },
      skin: [SKIN.rohony, '#ab7a58'],
      frontArm: { angle: 0.75, bend: 1.55, swings: false },
      torsoDetails(ctx, { shoulder, hip }, pen) {
        at(ctx, hip, () => {                                       // klokaní kapsa
          pen.tube('#8a3cc0', 0.9, () => polyline(ctx, [[-6, -0.8], [-4, -5], [4.6, -5], [6.6, -0.8]]));
        });
        at(ctx, shoulder, () => {                                  // šňůrka kapuce
          pen.tube(WHITE, 0.7, () => segments(ctx, [[-1.6, 3, -2, 8]]));
        });
      },
      behindHead(ctx, joints, pen) {
        const { shoulder, head } = joints;
        at(ctx, shoulder, () => {                                  // shozená kapuce
          pen.part(() => ellipsePath(ctx, -4.4, -0.6, 6.4, 3.4, -0.25), '#c45cff', 2.2);
        });
        at(ctx, head, () => {                                      // delší vlasy vzadu
          pen.part(() => polygonPath(ctx, [[-7, -1], [-8.6, 4.6], [-6.6, 4.2], [-6, 6.6], [-3, 4]]), '#8a5a3c', 1.2, '#2a1a14');
        });
        neck(ctx, pen, joints, { fromHead: [[-4.6, 3], [3.6, 5]], toShoulder: [[4.4, 1.2], [-4.6, 0.6]], skin: '#d29f7b' });
      },
      headTop(ctx, { shoulder, head }, pen) {
        at(ctx, shoulder, () => {                                  // co je na krku, až když je krk nakreslený
          ink(ctx, 0.62, '#3a2740', () => [0, 1, 2, 3, 4, 5].forEach(i => {                         // nápis přes krk
            const x = -2.8 + i * 1.2, y = -1.6 + i * 0.12;
            segments(ctx, [[x, y, x + 0.1, y + 1.5]]);
            if (i % 2) segments(ctx, [[x, y, x + 0.8, y]]);
          }));
          const BEADS = 8;                                         // korálky
          dots(ctx, Array.from({ length: BEADS }, (_, i) => {
            const t = i / (BEADS - 1);
            return [-4.4 + t * 9, 1 + Math.sin(t * Math.PI) * 1.9, 0.72];
          }), '#f6efe0');
        });
        at(ctx, head, () => {
          pen.part(() => {                                         // krátké vlasy s ofinou
            ctx.beginPath(); ctx.moveTo(-4.6, 1.6); ctx.lineTo(-7, 0.8);
            ctx.quadraticCurveTo(-8.8, -8.4, -1, -9.8);
            ctx.quadraticCurveTo(6.4, -10.4, 7.2, -4.4);
            [[5.6, -5.4], [4.8, -3.9], [3.2, -5.6], [2, -4.3], [0.2, -6], [-1.6, -4.9], [-3.6, -5.4], [-4.4, -2]]
              .forEach(([x, y]) => ctx.lineTo(x, y));
            ctx.closePath();
          }, '#b0744c', 1.8, '#2f1d15');
          ink(ctx, 0.5, '#6b4630', () => segments(ctx, [
            [-5.4, -4, -2, -8.4], [-2, -5.6, 0.4, -9], [1.4, -5.6, 3.2, -9], [4.2, -5.4, 5.4, -8],
          ]));
        });
      },
      face(ctx, { head, isMirrored }) {
        const BROWS = '#2f1d15';
        at(ctx, head, () => {
          ctx.save();
          ctx.translate(-2.9, -3.6); ctx.rotate(-0.08);
          if (isMirrored) { ctx.translate(1.2, 0); ctx.scale(-1, 1); ctx.translate(-1.2, 0); }      // kolem středu desítky
          ink(ctx, 0.95, '#2a2148', () => {                        // desítka nad obočím
            polyline(ctx, [[-0.7, 0.5], [0.3, -0.3], [0.3, 2.7]]);
            ctx.moveTo(3.1, 1.2); ctx.ellipse(2.2, 1.2, 0.95, 1.45, 0, 0, TAU);
          });
          ctx.restore();
          dots(ctx, [[0.6, 0.9, 1.1], [4.6, 0.9, 1]], WHITE);
          dots(ctx, [[1, 1.1, 0.6], [5, 1.1, 0.55]], INK);
          ctx.fillStyle = '#c9936e';                               // přivřená víčka
          ctx.fillRect(-0.7, -0.4, 2.7, 1.1); ctx.fillRect(3.5, -0.4, 2.3, 1.1);
          ink(ctx, 1.05, BROWS, () => segments(ctx, [[-1.4, -0.6, 2.1, -0.7], [3.3, -0.7, 6.1, -1.1]]));
          ink(ctx, 0.5, 'rgba(60,36,26,0.6)', () => segments(ctx, [[1.8, 3.6, 5, 3.5]]));           // knírek
          fill(ctx, MOUTH, () => ellipsePath(ctx, 3.5, 5.1, 1.8, 1.2, -0.1));
          ctx.fillStyle = WHITE; ctx.fillRect(2.4, 4.1, 2.2, 0.7);                                  // zuby
        });
      },
      held(ctx, { frontArm: { hand }, head }, pen) {
        const mic = { x: head.x + 9.4, y: head.y + 5.6 };          // hlava mikrofonu
        pen.part(() => capsulePath(ctx, { x: hand.x, y: hand.y + 1.4 }, mic, 0.9), '#9fb4d8', 1.5);
        pen.part(() => ellipsePath(ctx, mic.x, mic.y, 2.1, 2.1), '#dfe6ff', 1.6, '#4a5068');
        dots(ctx, [[hand.x, hand.y, 1.9]], pen.dimmed(SKIN.rohony));
        [4.4, 7.2, 10].forEach((radius, i) => {                    // vlny slábnou s dálkou
          ctx.save(); ctx.globalAlpha = 1 - i * 0.26;
          pen.tube(PINK, 1, () => ctx.arc(mic.x, mic.y, radius, -0.75, 0.75));
          ctx.restore();
        });
      },
    },

    // Vyholené boky a ježatá čupřina, sportovní brýle, cigareta, motokrosový dres a pálka
    // zvednutá k úderu.
    churaq: {
      boss: true,
      layout: bossLayout(77, 143, 2.72),
      build: { legs: 1.02, torso: 1.16, width: 1.26, armWidth: 1.35, lean: 0.8 },
      colors: {
        backLeg: '#4a4f66', frontLeg: '#8088a8', shoes: '#ff9a2e',
        backArm: '#c9ccdc', frontArm: WHITE, torso: '#ff3b3b', head: HEAD_OUTLINE,
      },
      skin: [SKIN.churaq, '#ab7a58'],
      frontArm: { angle: 0.95, bend: 1.35, swings: false },
      torsoDetails(ctx, { shoulder, hip, width }, pen) {
        const RED = '#c4161f', SIDE = '#e9eaf4', LOGO = '#d5d8e8';
        at(ctx, shoulder, () => {
          fill(ctx, RED, () => polygonPath(ctx, [[-7.4 * width, 1.2], [7.6 * width, 1.2], [5.6, 5], [0.8, 7.4], [-4.4, 5]]));
        });
        fill(ctx, SIDE, () => spanPath(ctx, shoulder, [[-8.4 * width, 4], [-5.4, 5.6]], hip, [[-5, 0.6], [-7.2 * width, 0.6]]));
        fill(ctx, SIDE, () => spanPath(ctx, shoulder, [[8.6 * width, 4], [6.6, 5.6]], hip, [[6.2, 0.6], [7.2 * width, 0.6]]));
        ink(ctx, 0.9, RED, () => segments(ctx, [                   // pruhy na bocích
          [shoulder.x - 6.8 * width, shoulder.y + 6, hip.x - 6 * width, hip.y - 0.6],
          [shoulder.x + 7.6 * width, shoulder.y + 6, hip.x + 6.6 * width, hip.y - 0.6],
        ]));
        at(ctx, shoulder, () => {
          pen.tube(GOLD, 0.8, () => polyline(ctx, [                // náznak nápisu na prsou
            [-4.2, 3.4], [-3.2, 2.2], [-2.4, 3.8], [-1.2, 2.3], [-0.2, 3.9], [1, 2.4], [2, 3.9], [3.2, 2.4], [4.4, 3.6], [5.4, 2.4],
          ]));
          ink(ctx, 0.75, LOGO, () => segments(ctx, [[-2.2, 8.4, 3.4, 8.4], [-1.4, 10.2, 2.6, 10.2]]));
        });
        at(ctx, hip, () => {                                       // loga sponzorů
          fill(ctx, LOGO, () => rectPath(ctx, -3.4, -3.2, 2.8, 1.8, 0.2));
          fill(ctx, RED, () => rectPath(ctx, 1.4, -3.2, 2.6, 1.8, 0.2));
        });
        at(ctx, shoulder, () => {                                  // límec
          pen.tube(WHITE, 1.1, () => { ctx.moveTo(-5, 0.6); ctx.quadraticCurveTo(0, 3, 5, 0.6); });
        });
      },
      behindHead(ctx, joints, pen) {
        neck(ctx, pen, joints, { fromHead: [[-4.6, 3], [3, 4.6]], toShoulder: [[4, 0.8], [-5, 0.4]], skin: '#cf9d79' });
        at(ctx, joints.shoulder, () => {                           // tetování na krku
          ink(ctx, 0.6, '#3a2740', () => {
            polyline(ctx, [[-3, -2.8], [-1.4, -0.6], [-0.4, -3]]);
            segments(ctx, [[-2.6, -1.4, 0, -1.8]]);
          });
        });
      },
      headTop(ctx, { head }, pen) {
        clipped(ctx, () => ellipsePath(ctx, head.x, head.y, 6.5, 7), () => {                        // vyholený bok
          ctx.fillStyle = 'rgba(58,36,24,0.6)'; ctx.fillRect(head.x - 7.4, head.y - 5.4, 4.2, 6.4);
        });
        at(ctx, head, () => {
          pen.part(() => polygonPath(ctx, [                        // čupřina
            [-6.8, -3.6], [-7.4, -7.2], [-5.4, -7.6], [-5.2, -9.8], [-3, -9.2], [-1.8, -11], [0.4, -9.8], [2.4, -11.2],
            [3.8, -9.6], [6.4, -9.8], [6.4, -7.2], [7.6, -5.8], [5.8, -4.4], [2.4, -5.4], [-1, -4.8], [-3.6, -5.2],
          ]), '#ff9a4a', 1.7, '#3a2418');
          ink(ctx, 0.8, '#a8754c', () => ctx.arc(-4.2, 1, 1.5, 0.6, 5));                            // ucho
        });
      },
      face(ctx, { head }, pen) {
        const FRAME = '#d8ff3a';
        const glassesPath = () => {
          ctx.beginPath(); ctx.moveTo(-2.2, -1.5);
          ctx.quadraticCurveTo(2.4, -2.4, 7, -1.4); ctx.lineTo(6.2, 1.5);
          ctx.quadraticCurveTo(4, 2, 3, 0.7); ctx.quadraticCurveTo(1.4, 2.3, -1.4, 1.6);
          ctx.closePath();
        };
        at(ctx, head, () => {
          pen.tube(FRAME, 1.2, () => segments(ctx, [[-2, -0.8, -5, -0.2]]));                        // nožička
          pen.part(glassesPath, FRAME, 1.5, '#10131c');
          ink(ctx, 0.6, 'rgba(255,255,255,0.8)', () => segments(ctx, [[-0.8, 0.7, 0.8, -1.1], [4.4, 0.6, 5.6, -0.8]]));
          ink(ctx, 1, '#3a2418', () => segments(ctx, [[-1.4, -3.4, 2, -2.8], [3.4, -2.8, 6, -3.3]]));  // obočí
          fill(ctx, 'rgba(60,40,34,0.28)', () => ellipsePath(ctx, 2.2, 5.2, 4, 1.7));               // strniště
          ink(ctx, 0.85, '#5a1f1c', () => { ctx.moveTo(1, 4.9); ctx.quadraticCurveTo(3.4, 3.9, 5.6, 4.5); });
          pen.tube(WHITE, 1.1, () => segments(ctx, [[5.2, 4.5, 9.4, 5.5]]));                        // cigareta
          glow(ctx, '#ff5a1f', 10, () => dots(ctx, [[10, 5.7, 0.85]], '#ff7a2f'));
          ink(ctx, 0.6, 'rgba(200,214,240,0.75)', () => {          // kouř
            ctx.moveTo(10.4, 4.4); ctx.bezierCurveTo(12, 2.4, 9.2, 1, 11, -1.4);
          });
        });
      },
      held(ctx, { frontArm: { hand } }, pen) {
        const BAT_END = { x: 7.4, y: -17 };
        at(ctx, hand, () => {
          pen.part(() => {                                         // pálka: rukojeť a tlustší konec
            ctx.beginPath();
            capsule(ctx, { x: -1.2, y: 3 }, { x: 2.4, y: -5.4 }, 1);
            capsule(ctx, { x: 3, y: -6.8 }, BAT_END, 2.3);
          }, '#ffd27a', 1.9, '#7a4a18');
          ink(ctx, 0.6, '#ffe6b0', () => segments(ctx, [[3.4, -8, BAT_END.x - 0.6, BAT_END.y + 1]]));  // lesk
          dots(ctx, [[0, 0, 2.6]], pen.dimmed(SKIN.churaq));
          ink(ctx, 0.5, '#a8754c', () => segments(ctx, [-1.2, 0.2, 1.6].map(y => [0.6, y, 2.6, y - 0.6])));  // prsty
        });
      },
    },

    // Nakrátko střižený, brýle vysunuté na hlavu, kostkovaná košile bez rukávů přes černé triko.
    // Zhuntovaný: shrbený, propadlý, oči navrch hlavy. Nad metalovým gestem má kouli, ze které
    // vyvolává pikaře.
    haades: {
      boss: true,
      layout: bossLayout(74, 142, 2.84),
      build: { legs: 1.06, torso: 1.12, width: 1.02, armWidth: 0.92, lean: 3.6, headDrop: 1.4 },
      colors: {
        backLeg: '#8f2230', frontLeg: '#e0394c', shoes: WHITE,
        backArm: '#a08068', frontArm: '#f0bf9c', torso: LIME, head: '#f0bf9c',
      },
      skin: [SKIN.haades, '#9a7862'],
      armFill: '#b89478',
      frontArm: { angle: 0.95, bend: 1.2, swings: false },
      torsoShape(ctx, { shoulder, hip }) {                         // vytahaná košile s potrhaným lemem
        spanPath(ctx, shoulder, [[-8.2, 7], [-7.6, 1], [-4, -0.6], [5, -0.6], [8, 1.2], [8.4, 6]],
          hip, [[8.2, 1.4], [6.6, 4.4], [5, 1.8], [2.6, 3], [0, 1.6], [-3, 2.4], [-4.6, 5], [-6, 2.2], [-8.4, 3.2]]);
      },
      torsoDetails(ctx, { shoulder, hip, width }, pen) {
        const backPanel = () => spanPath(ctx, shoulder, [[-7.2 * width, 6], [-7 * width, 1.4], [-2.6, 0.4], [-3.4, 6]],
          hip, [[-3.6, 2], [-7.2 * width, 2]]);
        const frontPanel = () => spanPath(ctx, shoulder, [[7.4 * width, 6], [7 * width, 1.2], [5, 0.4], [6.4, 6]],
          hip, [[5.8, 1.6], [7.2 * width, 1.6]]);
        const COLUMN_GAP = 3.4, ROW_GAP = 3.6;
        const plaid = (firstX, firstY) => {
          for (let x = firstX; x <= 12; x += COLUMN_GAP) segments(ctx, [[x, -2, x, 20]]);
          for (let y = firstY; y < 20; y += ROW_GAP) segments(ctx, [[-14, y, 14, y]]);
        };
        [backPanel, frontPanel].forEach(panel => clipped(ctx, panel, () => at(ctx, shoulder, () => {
          ctx.fillStyle = '#8a6420'; ctx.fillRect(-14, -2, 28, 24);
          ink(ctx, 1.15, '#262238', () => plaid(-12, 1));
          ink(ctx, 0.45, '#e8c25a', () => plaid(-10.4, 2.8));
        })));
        pen.tube(LIME, 0.9, () => {                                // okraje rozepnuté košile
          polyline(ctx, [[shoulder.x - 2.6, shoulder.y + 0.4], [shoulder.x - 3.4, shoulder.y + 6], [hip.x - 3.6, hip.y + 0.6]]);
          polyline(ctx, [[shoulder.x + 5, shoulder.y + 0.4], [shoulder.x + 6.4, shoulder.y + 6], [hip.x + 5.8, hip.y + 0.6]]);
        });
        at(ctx, shoulder, () => {                                  // potisk trika: křičící obličej a náznak nápisu
          fill(ctx, '#e8742e', () => ellipsePath(ctx, 1.4, 6.2, 1.9, 2.5, 0.1));
          dots(ctx, [[0.7, 5.6, 0.45], [2.1, 5.6, 0.45], [1.5, 7.4, 0.7]], INK);
          ink(ctx, 0.65, '#e8a05a', () => polyline(ctx, [
            [-1.8, 10.4], [-0.8, 9.6], [0.2, 10.6], [1.2, 9.6], [2.2, 10.6], [3.2, 9.6], [4.4, 10.4],
          ]));
        });
      },
      behindHead(ctx, joints, pen) {
        neck(ctx, pen, joints, {
          fromHead: [[-5, 2.4], [3.6, 4.6]], toShoulder: [[4.6, 0.8], [-5.4, 0.4]], outline: '#f0bf9c', skin: '#b89478',
        });
      },
      headTop(ctx, { head }, pen) {
        const glassesPath = () => {
          ctx.beginPath(); ctx.moveTo(-3, -7.8);
          ctx.quadraticCurveTo(2, -10, 6.6, -6.8); ctx.lineTo(6.4, -4.4);
          ctx.quadraticCurveTo(4.4, -4.2, 3, -6); ctx.quadraticCurveTo(1, -4.6, -2, -5.4);
          ctx.closePath();
        };
        at(ctx, head, () => {
          clipped(ctx, () => ellipsePath(ctx, 0, 0, 6.6, 7.1), () => {                              // krátké vlasy
            fill(ctx, 'rgba(52,40,38,0.78)', () => polygonPath(ctx, [
              [-8, -8], [5.4, -8], [4.2, -5], [1.4, -4.4], [-1.6, -4.8], [-3, -1.4], [-3.8, 1.2], [-8, 1],
            ]));
          });
          ink(ctx, 0.8, '#7d6c62', () => ctx.arc(-4.4, 1.2, 1.5, 0.6, 5));                          // ucho
          pen.tube('#8a90b0', 1, () => segments(ctx, [[-5.4, -1.4, -2.4, -6.2]]));                  // nožička brýlí
          pen.part(glassesPath, CYAN, 1.5, '#24305c');
          ink(ctx, 0.6, '#c78bff', () => segments(ctx, [[-1.4, -6.4, 1.2, -7.8], [4.2, -6, 5.4, -6.8]]));
        });
      },
      face(ctx, { head }) {
        at(ctx, head, () => {
          clipped(ctx, () => ellipsePath(ctx, 0, 0, 6.6, 7.1), () => {
            fill(ctx, 'rgba(60,44,44,0.34)', () => ellipsePath(ctx, 1.6, 6.4, 6.2, 2.8));           // strniště
            fill(ctx, 'rgba(70,44,50,0.38)', () => ellipsePath(ctx, -1.6, 4.3, 1.3, 2.4, 0.5));     // propadlá tvář
          });
          ink(ctx, 0.55, '#8f8175', () => segments(ctx, [[-3.2, 1.4, 0.2, 3.1]]));                  // lícní kost
          dots(ctx, [[0.5, 1.3, 2.3], [4.7, 1.3, 2.05]], 'rgba(92,48,74,0.5)');                     // kruhy pod očima
          dots(ctx, [[0.5, 0.8, 1.55], [4.7, 0.8, 1.4]], '#f3e6dc');
          ink(ctx, 0.35, '#d8404a', () => segments(ctx, [          // žilky v očích
            [-0.9, 0.5, -0.1, 0.8], [-0.7, 1.5, 0, 1.2], [5.9, 0.4, 5.3, 0.7], [5.8, 1.5, 5.2, 1.2],
          ]));
          dots(ctx, [[0.8, 0.7, 0.95], [4.9, 0.7, 0.88]], INK);    // rozšířené zorničky a odlesk
          dots(ctx, [[1.1, 0.4, 0.28], [5.2, 0.4, 0.26]], WHITE);
          ink(ctx, 0.6, 'rgba(84,42,66,0.8)', () => {              // váčky
            ctx.moveTo(-1, 3); ctx.quadraticCurveTo(0.7, 4, 2.2, 3);
            ctx.moveTo(3.6, 3); ctx.quadraticCurveTo(4.9, 3.8, 6, 2.8);
          });
          ink(ctx, 1, '#4a3730', () => segments(ctx, [[-1.6, -2.4, 1.9, -1.6], [3.5, -1.9, 6.1, -3]]));  // obočí
          fill(ctx, MOUTH, () => {
            ctx.beginPath(); ctx.moveTo(0.8, 5.2);
            ctx.quadraticCurveTo(3.2, 3.9, 5.8, 4.6); ctx.quadraticCurveTo(4.6, 6.8, 2, 6.4);
            ctx.closePath();
          });
          ctx.fillStyle = '#d8c98a';                               // zuby s mezerou
          ctx.fillRect(1.9, 4.7, 0.75, 0.9); ctx.fillRect(4.2, 4.4, 0.75, 1);
          ink(ctx, 0.45, '#a8433f', () => segments(ctx, [[-1.8, -0.4, -2.8, 0.4], [2.6, -3.4, 3.4, -3]]));  // škrábance
          dots(ctx, [[-3.4, -1.8, 0.55], [-3.1, -0.2, 0.4], [6.2, -1, 0.5]], '#bfe9ff');            // pot
        });
      },
      held(ctx, { frontArm: { elbow, hand } }, pen) {
        const skin = pen.dimmed(SKIN.haades);
        const ORB = { x: 3.4, y: -11.6 };
        ink(ctx, 0.5, 'rgba(96,72,140,0.85)', () => {              // žíla na předloktí
          ctx.moveTo(elbow.x + 0.8, elbow.y - 0.4);
          ctx.quadraticCurveTo((elbow.x + hand.x) / 2, (elbow.y + hand.y) / 2 + 1, hand.x - 1.6, hand.y + 1);
        });
        at(ctx, hand, () => {
          at(ctx, ORB, () => {
            glow(ctx, '#a6d13c', 22, () => dots(ctx, [[0, 0, 3.7]], 'rgba(166,209,60,0.35)'));
            pen.tube('#c8f04a', 0.9, () => ctx.arc(0, 0, 3.7, 0.4, TAU));
            pen.tube('#c8f04a', 0.7, () => ctx.arc(0, 0, 1.9, 2.6, TAU + 1));
            dots(ctx, [[-5.4, -1.4, 0.6], [5, -3, 0.8], [1, -6, 0.5]], '#c8f04a');
          });
          ink(ctx, 1.5, skin, () => segments(ctx, [[-1, -1, -1.6, -6], [2.2, -1, 3.6, -5.4]]));     // ukazovák a malíček
          dots(ctx, [[0.4, 0, 2.1]], skin);
          ink(ctx, 0.5, '#6f6058', () => segments(ctx, [           // pokrčené prsty a palec přes ně
            [-0.4, -1.6, -0.2, 0.2], [1, -1.6, 1.1, 0.2], [-1.4, 0.9, 1.8, 0.7],
          ]));
        });
      },
    },

    // Černá hmota, která není postava: přelévá se, mrká cizíma očima a uprostřed má hypnotickou
    // spirálu. Kostru nepoužívá.
    schyza: {
      boss: true,
      layout: bossLayout(88, 142, 2.95),
      drawWhole(ctx, phase, pen) {
        const wave = phase * TAU;
        const BODY = '#06040c';

        const shadow = ctx.createRadialGradient(0, 0, 0, 0, 0, 22);
        shadow.addColorStop(0, 'rgba(157,107,255,0.4)'); shadow.addColorStop(1, 'rgba(157,107,255,0)');
        fill(ctx, shadow, () => ellipsePath(ctx, 0, 0, 22, 5));

        // chapadla: pata, ohyb a špička; side = na kterou stranu od paty je chapadlo tlustší
        [
          { base: [-13, -12], bend: [-22, -20], tip: [-19, -29], side: 1 },
          { base: [13, -11], bend: [22, -17], tip: [20, -27], side: -1 },
          { base: [-5, -34], bend: [-8, -42], tip: [-1, -45], side: 1 },
          { base: [8, -32], bend: [13, -39], tip: [9, -44], side: -1 },
        ].forEach(({ base, bend, tip, side }, i) => {
          const sway = Math.sin(wave + i * 1.7) * 1.8;
          pen.part(() => {
            ctx.beginPath(); ctx.moveTo(base[0] - 3 * side, base[1] - 2);
            ctx.quadraticCurveTo(bend[0] + sway, bend[1], tip[0] + sway * 1.6, tip[1]);
            ctx.quadraticCurveTo(bend[0] + 4 * side + sway, bend[1] + 3, base[0] + 3 * side, base[1] + 4);
            ctx.closePath();
          }, VIOLET, 2, BODY);
        });

        pen.part(() => blobPath(ctx, wave, 0), VIOLET, 3.2, BODY);
        ctx.save(); ctx.globalAlpha = 0.45;
        pen.tube('#5a35c0', 0.8, () => blobPath(ctx, wave, -3.4));
        ctx.restore();

        at(ctx, { x: 3.2, y: -20 }, () => {                        // hypnotické oko
          pen.part(() => ellipsePath(ctx, 0, 0, 7.6, 6.6), PINK, 1.8, '#1a0522');
          const POINTS = 60, TURNS = 2.6;
          pen.tube('#ffd0f6', 1, () => polyline(ctx, Array.from({ length: POINTS + 1 }, (_, i) => {
            const t = i / POINTS, angle = t * TAU * TURNS + wave, radius = t * 6;
            return [Math.cos(angle) * radius, Math.sin(angle) * radius * 0.86];
          })));
        });

        // cizí oči rozházené po hmotě; zavřené je každé páté a v dalším snímku se to o jedno posune
        const EYES = [
          [-7.6, -26, 2.5], [-9, -13.6, 1.8], [8.2, -29.4, 1.6], [-3.4, -6.8, 1.9], [11.6, -10, 1.5], [0.6, -32.4, 1.4],
        ];
        const frame = Math.round(phase * PS.Figures.WALK.length);
        EYES.forEach(([x, y, r], i) => {
          const isShut = (frame + i) % 5 === 4;
          if (isShut) {
            pen.tube(CYAN, 0.8, () => { ctx.moveTo(x - r, y); ctx.quadraticCurveTo(x, y + r * 0.8, x + r, y); });
            return;
          }
          glow(ctx, CYAN, 9, () => dots(ctx, [[x, y, r]], '#d8fbff'));
          dots(ctx, [[x + r * 0.3, y + r * 0.1, r * 0.45]], DARK);
        });

        ink(ctx, 0.9, PINK, () => polyline(ctx, [                  // klikatá ústa
          [-1.4, -11], [0.2, -9.8], [1.8, -11.2], [3.4, -10], [5, -11.4], [6.6, -10.2], [8.2, -11.6],
        ]));
      },
    },
  };
})());
