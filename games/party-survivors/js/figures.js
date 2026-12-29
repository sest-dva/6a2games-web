// ============================================================
// PS.Figures — neonová kresba hrdinů, nepřátel a bossů
// ------------------------------------------------------------
// Všechny postavy sdílí jednu kostru a jeden krok; čím se liší (barvy, proporce, hlava, oblečení,
// co drží), říká tabulka PS.Figures.LOOKS: hrdinové a nepřátelé ve figure-looks.js, bossové
// v boss-looks.js. Snímky z kresby skládá BootScene.
// Pohyb je záměrně skokový jako ve starých hrách: snímky se neprolínají.
// Postava kouká doprava (doleva ji otáčí hra) a její střed leží ve středu obrázku — od něj hra
// počítá zásahovou plochu.
// ============================================================
window.PS = window.PS || {};

PS.Figures = (() => {
  'use strict';
  const TAU = Math.PI * 2;
  const DARK = '#0b0614';             // výplň neonových částí
  const STRIDE = 4.2;                 // o kolik jde chodidlo dopředu a dozadu
  const BOSS_DENSITY = 2;             // obrázek bosse má tolikrát víc bodů než na obrazovce, ať je ostrý

  // ---------- snímky pohybu ----------
  // stride: 1 = přední noha vpředu, −1 = vzadu, 0 = nohy u sebe · lift: o kolik je tělo výš
  // raised: která noha je zvednutá · armSwing: zadní paže dopředu (1) / dozadu (−1)
  const STILL = { stride: 0, lift: 0, raised: null, armSwing: 0 };
  const STAND = [STILL, { ...STILL, lift: 1 }];
  const WALK = [
    { ...STILL, stride: 1, armSwing: 1 },
    { ...STILL, lift: 1, raised: 'back' },
    { ...STILL, stride: -1, armSwing: -1 },
    { ...STILL, lift: 1, raised: 'front' },
  ];

  // ---------- barvy ----------
  const rgbOf = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  /** Smíchá dvě barvy '#rrggbb': t = 0 dá a, t = 1 dá b. */
  function mix(a, b, t) {
    const [from, to] = [rgbOf(a), rgbOf(b)];
    return '#' + from.map((v, i) => Math.round(v + (to[i] - v) * t).toString(16).padStart(2, '0')).join('');
  }

  // ---------- kostra: kde je která část těla; chodidla jsou v bodě (0, 0) ----------
  const LEG_LENGTH = 13, TORSO_LENGTH = 11.5, ARM_SEGMENT = 5.5;   // ARM_SEGMENT = paže i předloktí
  const HEAD_RADIUS = 7, NECK = 9;                                 // NECK = od ramen ke středu hlavy
  // Proporce proti průměrné postavě. legs: délka nohou i kroku · torso: délka trupu i paží
  // width: šířka trička a rozestup rukou a nohou (vlastní torsoShape si šířku určuje sám)
  // armWidth: tloušťka paží · lean: o kolik jsou ramena před boky
  // headDrop: o kolik je hlava níž (shrbená postava)
  const AVERAGE_BUILD = { legs: 1, torso: 1, width: 1, armWidth: 1, lean: 0, headDrop: 0 };

  /**
   * Klouby postavy s danou tabulkou vzhledu v daném snímku pohybu. Nese i to, co ke kresbě
   * potřebují funkce z tabulky: width, armWidth a isMirrored (viz draw).
   */
  function jointsOf(look, move, isMirrored) {
    const build = { ...AVERAGE_BUILD, ...look.build };
    const hip = { x: 0, y: -LEG_LENGTH * build.legs - move.lift };
    const shoulder = { x: build.lean, y: hip.y - TORSO_LENGTH * build.torso };
    const head = { x: shoulder.x * 1.6 + 1.5, y: shoulder.y - NECK + build.headDrop, r: HEAD_RADIUS };

    const leg = (side, name) => {                                  // side: 1 = přední noha, −1 = zadní
      const top = { x: hip.x + side * 1.7 * build.width, y: hip.y };
      const foot = {
        x: hip.x + side * (1 + STRIDE * build.legs * move.stride),
        y: -1 - (move.raised === name ? 2 : 0),
      };
      const knee = { x: (top.x + foot.x) / 2 + 0.8, y: (top.y + foot.y) / 2 };
      return { top, knee, foot };
    };

    const halfArm = ARM_SEGMENT * build.torso;
    const arm = (dx, angle, bend = 0.35) => {                      // úhel od svislice, bend = ohnutí v lokti
      const top = { x: shoulder.x + dx * build.width, y: shoulder.y + 2 };
      const elbow = { x: top.x + Math.sin(angle) * halfArm, y: top.y + Math.cos(angle) * halfArm };
      const hand = { x: elbow.x + Math.sin(angle + bend) * halfArm, y: elbow.y + Math.cos(angle + bend) * halfArm };
      return { top, elbow, hand };
    };
    const swing = 0.45 * move.armSwing;
    const { angle, bend, swings } = look.frontArm;

    return {
      hip, shoulder, head, width: build.width, armWidth: build.armWidth, isMirrored,
      backLeg: leg(-1, 'back'), frontLeg: leg(1, 'front'),
      backArm: arm(-6.2, -0.05 + swing),
      // přední ruka se houpe proti zadní; kdo v ní něco drží před sebou, ten s ní nehýbe
      frontArm: arm(6.4, angle - (swings ? swing : 0), bend),
    };
  }

  // ---------- tvary: jen cesta (bez barvy) ----------
  function capsule(ctx, a, b, r) {                                 // přidá se do rozdělané cesty
    const angle = Math.atan2(b.y - a.y, b.x - a.x), quarter = Math.PI / 2;
    ctx.moveTo(a.x + Math.cos(angle + quarter) * r, a.y + Math.sin(angle + quarter) * r);
    ctx.arc(a.x, a.y, r, angle + quarter, angle - quarter);
    ctx.arc(b.x, b.y, r, angle - quarter, angle + quarter);
    ctx.closePath();
  }
  /**
   * Obdélník se zaoblenými rohy přidaný do rozdělané cesty; radius = číslo, nebo [levý horní,
   * pravý horní, pravý dolní, levý dolní]. Vestavěné ctx.roundRect starší telefony (iOS 15) neumí.
   */
  function roundRect(ctx, x, y, width, height, radius) {
    const [leftTop, rightTop, rightBottom, leftBottom] = Array.isArray(radius) ? radius : Array(4).fill(radius);
    const right = x + width, bottom = y + height;
    ctx.moveTo(x + leftTop, y);
    ctx.arcTo(right, y, right, bottom, rightTop);
    ctx.arcTo(right, bottom, x, bottom, rightBottom);
    ctx.arcTo(x, bottom, x, y, leftBottom);
    ctx.arcTo(x, y, right, y, leftTop);
    ctx.closePath();
  }
  function limbPath(ctx, top, middle, end, topR, endR) {
    ctx.beginPath();
    capsule(ctx, top, middle, topR);
    capsule(ctx, middle, end, endR);
  }
  function shirtPath(ctx, { shoulder: s, hip: h, width: w }) {
    ctx.beginPath();
    ctx.moveTo(s.x - 8 * w, s.y + 1);
    ctx.quadraticCurveTo(s.x - 9.5 * w, s.y + 6, h.x - 7.6 * w, h.y + 1);
    ctx.lineTo(h.x + 7.6 * w, h.y + 1);
    ctx.quadraticCurveTo(s.x + 9.8 * w, s.y + 6, s.x + 8.2 * w, s.y + 1);
    ctx.quadraticCurveTo(s.x, s.y - 2.4, s.x - 8 * w, s.y + 1);
    ctx.closePath();
  }
  function headPath(ctx, { head }) {
    ctx.beginPath();
    ctx.ellipse(head.x, head.y, head.r * 0.92, head.r, 0, 0, TAU);
  }
  function shoePath(ctx, foot) {
    ctx.beginPath();
    ctx.moveTo(foot.x - 3.6, foot.y - 1.6);
    ctx.quadraticCurveTo(foot.x - 3.8, foot.y + 1.6, foot.x - 2.6, foot.y + 1.6);
    ctx.lineTo(foot.x + 4.8, foot.y + 1.6);
    ctx.quadraticCurveTo(foot.x + 5.6, foot.y - 0.6, foot.x + 2.6, foot.y - 2.2);
    ctx.closePath();
  }

  // ---------- pero: jak se části obarví ----------
  function glow(ctx, color, blur, draw) {
    ctx.save(); ctx.shadowColor = color; ctx.shadowBlur = blur; draw(); ctx.restore();
  }
  /** Obyčejná čára bez záře. draw přidá jen tahy, cestu začíná ink. */
  function ink(ctx, width, color, draw) {
    ctx.strokeStyle = color; ctx.lineWidth = width; ctx.beginPath(); draw(); ctx.stroke();
  }
  function dots(ctx, points, color) {                              // points = [x, y, poloměr]
    ctx.fillStyle = color;
    points.forEach(([x, y, r]) => { ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill(); });
  }

  // Hrdinové a bossové svítí naplno, nepřátelé tlumeně, ať hrdina v davu nezapadne.
  // dim: ztlumení barev obrysů (0 = jak jsou) · width: násobek tloušťky obrysu
  // blur: dosah záře v bodech obrázku (zvětšení kostry na něj nepůsobí)
  // fillDim: ztlumení ploch bez záře · groundShadow: barva stínu na podlaze 'r,g,b'
  const HERO_PEN = { dim: 0, width: 1, blur: 5, fillDim: 0, groundShadow: '255,43,214' };
  const ENEMY_PEN = { dim: 0.2, width: 0.62, blur: 2.2, fillDim: 0.22, groundShadow: '0,0,0' };
  const BOSS_PEN = { dim: 0, width: 0.62, blur: 13, fillDim: 0.08, groundShadow: '255,40,60' };

  const penStyleOf = look => {
    if (look.boss) return BOSS_PEN;
    return look.enemy ? ENEMY_PEN : HERO_PEN;
  };

  function makePen(ctx, { dim, width, blur, fillDim, groundShadow }) {
    const lineColor = color => mix(color, DARK, dim);
    return {
      groundShadow,
      /** Barva plochy, která nesvítí (kůže, nášivka, odznak); tmavé obočí a knír ji nepotřebují. */
      dimmed: color => mix(color, DARK, fillDim),
      /**
       * Část těla: svítící obrys a výplň; výplň zakryje vnitřní polovinu čáry, zůstane jen vnější.
       * path se volá dvakrát, proto musí být celá cesta i s beginPath.
       */
      part(path, color, lineWidth = 2.6, fill = DARK) {
        const line = lineColor(color);
        glow(ctx, line, blur, () => {
          ctx.strokeStyle = line; ctx.lineWidth = lineWidth * width; path(); ctx.stroke();
        });
        ctx.fillStyle = fill; path(); ctx.fill();
      },
      /** Samostatná svítící čára (detail oblečení, vlasů…). draw přidá jen tahy jako u ink. */
      tube(color, lineWidth, draw) {
        const line = lineColor(color);
        glow(ctx, line, blur * 0.8, () => ink(ctx, lineWidth, line, draw));
      },
    };
  }

  // ---------- kreslení postavy ----------
  function drawGroundShadow(ctx, pen) {
    const gradient = ctx.createRadialGradient(0, 0, 0, 0, 0, 13);
    gradient.addColorStop(0, `rgba(${pen.groundShadow},0.38)`);
    gradient.addColorStop(1, `rgba(${pen.groundShadow},0)`);
    ctx.fillStyle = gradient;
    ctx.beginPath(); ctx.ellipse(0, 0, 13, 3.6, 0, 0, TAU); ctx.fill();
  }

  // Hlava v barvě pleti se stínem vzadu, světlem na líci vpředu a nosem.
  function drawHead(ctx, joints, look, pen) {
    const { x: hx, y: hy } = joints.head;
    const [skin, shade] = look.skin.map(pen.dimmed);
    pen.part(() => headPath(ctx, joints), look.colors.head, 1.5, skin);
    ctx.save(); headPath(ctx, joints); ctx.clip();
    ctx.fillStyle = shade;
    ctx.beginPath(); ctx.ellipse(hx - 6.6, hy + 1, 3.8, 9, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = 'rgba(255,220,190,0.3)';
    ctx.beginPath(); ctx.ellipse(hx + 5.4, hy + 2.6, 1.6, 2.6, 0, 0, TAU); ctx.fill();
    ctx.restore();
    ink(ctx, 0.6, shade, () => {
      ctx.moveTo(hx + 3, hy + 1.2); ctx.quadraticCurveTo(hx + 3.8, hy + 2.3, hx + 3, hy + 2.6);
    });
  }

  // Od nejvzdálenější části k nejbližší. Kresba navíc (detail) je v tabulce vzhledu nepovinná.
  function drawFigure(ctx, joints, look, pen) {
    const { colors } = look, { armWidth } = joints;
    const armFill = look.armFill && pen.dimmed(look.armFill);      // bez armFill tmavá jako ostatní části
    const leg = ({ top, knee, foot }, color) => {
      pen.part(() => limbPath(ctx, top, knee, foot, 2.7, 2.4), color);
      pen.part(() => shoePath(ctx, foot), colors.shoes, 2.2);
    };
    const arm = ({ top, elbow, hand }, color) =>
      pen.part(() => limbPath(ctx, top, elbow, hand, 2.5 * armWidth, 2.1 * armWidth), color, 2.4, armFill);
    const detail = name => { if (look[name]) look[name](ctx, joints, pen); };

    drawGroundShadow(ctx, pen);
    detail('behindBody');
    leg(joints.backLeg, colors.backLeg);
    arm(joints.backArm, colors.backArm);
    leg(joints.frontLeg, colors.frontLeg);
    pen.part(() => (look.torsoShape || shirtPath)(ctx, joints), colors.torso, 2.8);
    detail('torsoDetails');
    detail('behindHead');
    drawHead(ctx, joints, look, pen);
    detail('headTop');
    detail('face');
    arm(joints.frontArm, colors.frontArm);
    detail('held');
  }

  return {
    LOOKS: {},                                                     // naplní figure-looks.js a boss-looks.js
    tools: { TAU, DARK, capsule, roundRect, headPath, glow, ink, dots },  // kreslicí pomůcky pro LOOKS
    STAND, WALK, BOSS_DENSITY,

    /** Rozměry jednoho snímku postavy v px. */
    sizeOf(id) {
      const { width, height } = PS.Figures.LOOKS[id].layout;
      return { width, height };
    },

    /** Má postava čitelný nápis, a tedy i vlastní snímky pro pohled doleva? */
    hasLettering: id => !!PS.Figures.LOOKS[id].hasLettering,

    /**
     * Nakreslí postavu (id hrdiny, nepřítele nebo bosse) do levého horního rohu ctx.
     * moves = snímky jednoho pohybu (STAND, nebo WALK), index = který z nich.
     * isMirrored = snímek hra ukáže zrcadlově; nápisy se kreslí pozpátku, ať pak jdou přečíst.
     */
    draw(ctx, id, moves, index, isMirrored = false) {
      const look = PS.Figures.LOOKS[id];
      const { footX, footY, scale } = look.layout;
      const pen = makePen(ctx, penStyleOf(look));
      const members = look.members || [{ look, x: 0, frameShift: 0 }];
      ctx.save();
      ctx.translate(footX, footY); ctx.scale(scale, scale);
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      members.forEach(({ look: memberLook, x, frameShift }) => {
        const move = moves[(index + frameShift) % moves.length];
        ctx.save(); ctx.translate(x, 0);
        if (memberLook.drawWhole) memberLook.drawWhole(ctx, index / moves.length, pen);
        else drawFigure(ctx, jointsOf(memberLook, move, isMirrored), memberLook, pen);
        ctx.restore();
      });
      ctx.restore();
    },
  };
})();
