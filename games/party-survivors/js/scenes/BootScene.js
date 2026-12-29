// ============================================================
// BootScene — nakreslí všechny textury (žádné externí soubory), založí animace postav a pustí menu
// Styl: temná klubová atmosféra. Postavy jsou neonová kresba z PS.Figures.
// Vše se generuje JEDNOU při bootu → za běhu nulová zátěž.
// ============================================================
window.BootScene = class BootScene extends Phaser.Scene {
  constructor() { super('Boot'); }

  create() {
    this.makePixel();
    this.makeGlow();
    this.makeVignette();
    this.makeFigureTextures();
    this.makeFloor();
    this.makeGem();
    this.makeKey();
    this.makeRunda();
    this.makeArrow();
    this.makeSmoke();
    this.makeAttackTextures();
    this.scene.start('Menu');
  }

  // ============ pomocné funkce kresby ============
  canvasTex(key, w, h, draw) {
    const texture = this.textures.createCanvas(key, w, h);
    draw(texture.getContext(), w, h);
    texture.refresh();
  }

  fillRoundRect(ctx, x, y, w, h, radius) {
    ctx.beginPath(); PS.Figures.tools.roundRect(ctx, x, y, w, h, radius); ctx.fill();
  }

  // ============ EFEKTY pro hru i menu — částice, záře, ztmavení okrajů ============
  // 4×4 bílý čtvereček — konfety a jiné částice (tintuje se za běhu)
  makePixel() {
    const graphics = this.add.graphics();
    graphics.fillStyle(0xffffff, 1);
    graphics.fillRect(0, 0, 4, 4);
    graphics.generateTexture('px', 4, 4);
    graphics.destroy();
  }

  // záře — barevná světla v klubu, záře pod Rundou (tintuje se)
  makeGlow() {
    this.canvasTex('glow', 128, 128, (ctx, s) => {
      const gradient = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
      gradient.addColorStop(0, 'rgba(255,255,255,1)');
      gradient.addColorStop(0.4, 'rgba(255,255,255,0.45)');
      gradient.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = gradient; ctx.fillRect(0, 0, s, s);
    });
  }

  // vinětace — ztmavení okrajů obrazovky (klubová atmosféra)
  makeVignette() {
    this.canvasTex('vignette', 256, 256, (ctx, s) => {
      const gradient = ctx.createRadialGradient(s / 2, s / 2, s * 0.32, s / 2, s / 2, s * 0.72);
      gradient.addColorStop(0, 'rgba(3,0,8,0)'); gradient.addColorStop(1, 'rgba(3,0,8,0.92)');
      ctx.fillStyle = gradient; ctx.fillRect(0, 0, s, s);
    });
  }

  // ============ POSTAVY — 'hero-<id>', 'enemy-<id>', 'boss-<id>' ============
  // Kresbu má PS.Figures. Obrázek postavy je arch snímků: nejdřív stání, potom krok. Textura se
  // sama ukazuje prvním snímkem (stojící postava), animace 'stand-<obrázek>' a 'walk-<obrázek>'
  // pouští GameScene.animateFigure. Postava s nápisem má ve druhé řadě archu snímky pro pohled
  // doleva a k nim animace 'stand-left-<obrázek>' a 'walk-left-<obrázek>'.
  makeFigureTextures() {
    const { walk, bossWalk } = PS.FIGURE_FPS;
    PS.HEROES.forEach(({ id }) => this.makeFigureSheet('hero-' + id, id, walk));
    PS.ENEMIES.forEach(({ id }) => this.makeFigureSheet('enemy-' + id, id, walk));
    PS.BOSSES.forEach(({ id }) => this.makeFigureSheet('boss-' + id, id, bossWalk));
  }

  makeFigureSheet(key, id, walkFps) {
    const FRAME_GAP = 2; // px mezi snímky, ať se při zvětšení nepřimíchá kraj sousedního
    const { STAND, WALK } = PS.Figures;
    const { width, height } = PS.Figures.sizeOf(id);
    const framesPerRow = STAND.length + WALK.length;
    const views = [{ side: '', isMirrored: false }];                // každý pohled má v archu svou řadu
    // postavu překlopí až hra; tady se jen nápis nakreslí pozpátku, ať jde po překlopení přečíst
    if (PS.Figures.hasLettering(id)) views.push({ side: '-left', isMirrored: true });
    const sheet = this.textures.createCanvas(key, framesPerRow * (width + FRAME_GAP), views.length * (height + FRAME_GAP));

    views.forEach(({ side, isMirrored }, row) => {
      // nakreslí snímky pohybu do řady od sloupce firstColumn a založí z nich animaci
      const addAnimation = (name, moves, frameRate, firstColumn) => {
        const y = row * (height + FRAME_GAP);
        const frames = moves.map((_move, index) => {
          const column = firstColumn + index, frame = row * framesPerRow + column;
          const x = column * (width + FRAME_GAP);
          this.drawFigureFrame(sheet.getContext(), { x, y, id, moves, index, isMirrored });
          sheet.add(frame, 0, x, y, width, height);
          return { key, frame };
        });
        this.anims.create({ key: name + side + '-' + key, frames, frameRate, repeat: -1 });
      };
      addAnimation('stand', STAND, PS.FIGURE_FPS.stand, 0);
      addAnimation('walk', WALK, walkFps, STAND.length);
    });
    sheet.refresh();
  }

  // Nakreslí snímek číslo index z pohybu moves na místo x, y v archu; ořízne ho, ať záře nepřeteče do sousedního.
  drawFigureFrame(ctx, { x, y, id, moves, index, isMirrored }) {
    const { width, height } = PS.Figures.sizeOf(id);
    ctx.save();
    ctx.beginPath(); ctx.rect(x, y, width, height); ctx.clip();
    ctx.translate(x, y);
    PS.Figures.draw(ctx, id, moves, index, isMirrored);
    ctx.restore();
  }

  // ============ PODLAHA — temný klubový parket (tile 128) ============
  makeFloor() {
    this.canvasTex('floor', 128, 128, (ctx, s) => {
      ctx.fillStyle = '#070310'; ctx.fillRect(0, 0, s, s);
      // jemná mřížka dlaždic
      ctx.strokeStyle = 'rgba(120,90,200,0.10)'; ctx.lineWidth = 1;
      ctx.strokeRect(0.5, 0.5, s - 1, s - 1);
      ctx.beginPath(); ctx.moveTo(64, 0); ctx.lineTo(64, s); ctx.moveTo(0, 64); ctx.lineTo(s, 64); ctx.stroke();
      // dvě svítící dlaždice (rozsvícený parket)
      [[32, 32, '#ff2bd6'], [96, 96, '#00ffff']].forEach(([x, y, col]) => {
        ctx.globalAlpha = 0.10; ctx.fillStyle = col;
        ctx.fillRect(x - 30, y - 30, 60, 60); ctx.globalAlpha = 1;
      });
      // pár třpytek
      [[18, 70, '#ffe600'], [110, 22, '#39ff14'], [76, 50, '#b44cff']].forEach(([x, y, col]) => {
        ctx.globalAlpha = 0.5; ctx.fillStyle = col; ctx.fillRect(x, y, 2, 2); ctx.globalAlpha = 1;
      });
    });
  }

  // ============ PŘEDMĚTY NA ZEMI a šipka k Rundě ============
  // XP gem — zářivý krystal s přechodem a leskem
  makeGem() {
    this.canvasTex('gem', 16, 16, (ctx) => {
      ctx.beginPath(); ctx.moveTo(8, 0); ctx.lineTo(16, 8); ctx.lineTo(8, 16); ctx.lineTo(0, 8); ctx.closePath();
      const gradient = ctx.createLinearGradient(2, 2, 14, 14);
      gradient.addColorStop(0, '#9bffd2'); gradient.addColorStop(0.5, '#00ff88'); gradient.addColorStop(1, '#00b865');
      ctx.fillStyle = gradient; ctx.fill();
      ctx.strokeStyle = 'rgba(190,255,225,0.9)'; ctx.lineWidth = 1; ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.9)'; ctx.beginPath(); ctx.moveTo(8, 3); ctx.lineTo(11, 6); ctx.lineTo(8, 8); ctx.lineTo(5, 6); ctx.closePath(); ctx.fill();
    });
  }

  // Klíček — lesklý (tintuje se barvou efektu)
  makeKey() {
    const { TAU, dots, ink } = PS.Figures.tools;
    this.canvasTex('key', 30, 18, (ctx) => {
      dots(ctx, [[9, 9, 8]], '#ffffff'); // hlava
      ctx.fillStyle = '#ffffff'; ctx.fillRect(15, 7, 13, 4); ctx.fillRect(22, 11, 3, 5); ctx.fillRect(26, 11, 3, 4); // dřík a zuby
      dots(ctx, [[9, 9, 3.2]], 'rgba(40,40,70,0.85)'); // díra
      dots(ctx, [[6, 6, 2]], 'rgba(255,255,255,0.95)'); // lesk
      ink(ctx, 1, 'rgba(255,255,255,0.5)', () => ctx.arc(9, 9, 8, 0, TAU));
    });
  }

  // Runda panclů — čtyři panáky na tácku
  makeRunda() {
    this.canvasTex('runda', 56, 32, (ctx) => {
      ctx.fillStyle = '#7a5e30'; this.fillRoundRect(ctx, 0, 23, 56, 7, 3);
      ctx.fillStyle = 'rgba(255,255,255,0.15)'; ctx.fillRect(2, 24, 52, 1.5);
      [3, 16, 29, 42].forEach((x, i) => {
        ctx.beginPath(); ctx.moveTo(x, 4); ctx.lineTo(x + 11, 4); ctx.lineTo(x + 8.5, 24); ctx.lineTo(x + 2.5, 24); ctx.closePath();
        ctx.fillStyle = 'rgba(225,238,255,0.35)'; ctx.fill();
        const gradient = ctx.createLinearGradient(x, 9, x, 24); gradient.addColorStop(0, '#ffe27a'); gradient.addColorStop(1, '#e0902a');
        ctx.fillStyle = gradient; ctx.fillRect(x + 3, 9 + (i % 2) * 2, 6, 14 - (i % 2) * 2);
        ctx.strokeStyle = 'rgba(255,255,255,0.6)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x + 1, 5); ctx.lineTo(x + 3.5, 23); ctx.stroke();
      });
    });
  }

  // Směrová šipka k Rundě (tintuje se zlatou)
  makeArrow() {
    this.canvasTex('arrow', 26, 20, (ctx) => {
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.moveTo(0, 1); ctx.lineTo(25, 10); ctx.lineTo(0, 19); ctx.lineTo(8, 10); ctx.closePath(); ctx.fill();
    });
  }

  // ============ ÚTOKY — projektily, panák, list a zóny ============
  // kouř — měkký chuchvalcovitý oblak, projektil dýmu
  makeSmoke() {
    this.canvasTex('smoke', 64, 64, (ctx) => {
      [[32, 34, 20], [20, 26, 13], [44, 24, 13], [24, 46, 12], [42, 44, 13], [32, 20, 12]]
        .forEach(([x, y, r]) => {
          const gradient = ctx.createRadialGradient(x, y, 0, x, y, r);
          gradient.addColorStop(0, 'rgba(220,225,235,0.55)'); gradient.addColorStop(1, 'rgba(220,225,235,0)');
          PS.Figures.tools.dots(ctx, [[x, y, r]], gradient);
        });
    });
  }

  makeAttackTextures() {
    // zub — projektil Kata (lesklý)
    this.canvasTex('tooth', 12, 9, (ctx) => {
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(12, 4.5); ctx.lineTo(0, 9); ctx.closePath();
      const gradient = ctx.createLinearGradient(0, 0, 12, 0);
      gradient.addColorStop(0, '#ffffff'); gradient.addColorStop(1, '#cfcfc0'); ctx.fillStyle = gradient; ctx.fill();
    });

    // vajgl — nedopalek se žhavým koncem
    this.canvasTex('proj-vajgl', 18, 9, (ctx) => {
      const gradient = ctx.createLinearGradient(0, 0, 0, 9); gradient.addColorStop(0, '#cdd98a'); gradient.addColorStop(1, '#9aa84a');
      ctx.fillStyle = gradient; this.fillRoundRect(ctx, 0, 1.5, 13, 6, 3);
      ctx.fillStyle = '#e8e0c0'; ctx.fillRect(0, 1.5, 4, 6); // filtr
      const emberGradient = ctx.createRadialGradient(15, 4.5, 0, 15, 4.5, 4);
      emberGradient.addColorStop(0, '#fff3b0'); emberGradient.addColorStop(0.5, '#ff7a00'); emberGradient.addColorStop(1, 'rgba(255,60,0,0)');
      ctx.fillStyle = emberGradient; ctx.fillRect(11, 0, 7, 9);
    });

    // lahváč — pivní láhev s leskem
    this.canvasTex('proj-lahvac', 20, 11, (ctx) => {
      const gradient = ctx.createLinearGradient(0, 1, 0, 10); gradient.addColorStop(0, '#9c6a30'); gradient.addColorStop(1, '#4f3416');
      ctx.fillStyle = gradient; this.fillRoundRect(ctx, 0, 1.5, 14, 8, 3);
      ctx.fillStyle = '#3c2810'; this.fillRoundRect(ctx, 13, 3.5, 6, 4, 1.5);
      ctx.fillStyle = '#ffe27a'; ctx.fillRect(3, 3, 6, 5); // etiketa
      ctx.fillStyle = 'rgba(255,255,255,0.55)'; ctx.fillRect(2, 2, 1.4, 7); // lesk
    });

    // panák — štamprle s chlastem
    this.canvasTex('panak', 12, 12, (ctx) => {
      ctx.beginPath(); ctx.moveTo(1, 0); ctx.lineTo(11, 0); ctx.lineTo(8.5, 11); ctx.lineTo(3.5, 11); ctx.closePath();
      ctx.fillStyle = 'rgba(225,238,255,0.45)'; ctx.fill();
      const gradient = ctx.createLinearGradient(0, 4, 0, 11); gradient.addColorStop(0, '#ffe9a0'); gradient.addColorStop(1, '#e0a020');
      ctx.fillStyle = gradient; ctx.fillRect(3.5, 5, 5, 6);
      ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(2, 1); ctx.lineTo(4, 10); ctx.stroke();
    });

    // marihuanový list — 7 cípů (jasně rozpoznatelný), s žilkami
    this.canvasTex('leaf', 48, 48, (ctx) => this.drawLeaf(ctx));

    // splat — měkká kaňka pro všechny zóny na zemi (kaluže, tagy, střepy, clona za dýmem; tintuje se)
    this.canvasTex('splat', 64, 64, (ctx) => {
      const blob = () => {
        ctx.beginPath();
        [[32, 34, 20], [16, 26, 10], [48, 28, 9], [24, 50, 9], [44, 46, 10], [34, 14, 7], [50, 44, 7]]
          .forEach(([x, y, r]) => { ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, PS.Figures.tools.TAU); });
        ctx.closePath();
      };
      const gradient = ctx.createRadialGradient(30, 30, 4, 32, 34, 30);
      gradient.addColorStop(0, 'rgba(255,255,255,1)'); gradient.addColorStop(1, 'rgba(255,255,255,0.55)');
      ctx.fillStyle = gradient; blob(); ctx.fill();
    });
  }

  drawLeaf(ctx) {
    const baseX = 24, baseY = 44; // odsud lístky vyrůstají
    ctx.strokeStyle = '#125a1d'; ctx.lineWidth = 1; ctx.lineJoin = 'round';
    // 7 lístků (úhel od svislice, délka)
    const leaflets = [[0, 22], [28, 19], [-28, 19], [55, 14], [-55, 14], [82, 9], [-82, 9]];
    leaflets.forEach(([deg, len]) => {
      const angle = Phaser.Math.DegToRad(deg - 90); // -90 = nahoru
      const tipX = baseX + Math.cos(angle) * len, tipY = baseY + Math.sin(angle) * len;
      // kolmo k lístku
      const sideX = Math.cos(angle + Math.PI / 2), sideY = Math.sin(angle + Math.PI / 2);
      const midX = baseX + Math.cos(angle) * len * 0.42, midY = baseY + Math.sin(angle) * len * 0.42;
      const halfWidth = len * 0.22;
      ctx.beginPath();
      ctx.moveTo(baseX, baseY);
      ctx.quadraticCurveTo(midX + sideX * halfWidth, midY + sideY * halfWidth, tipX, tipY);
      ctx.quadraticCurveTo(midX - sideX * halfWidth, midY - sideY * halfWidth, baseX, baseY);
      const gradient = ctx.createLinearGradient(baseX, baseY, tipX, tipY);
      gradient.addColorStop(0, '#155f20'); gradient.addColorStop(0.5, '#2ecc40'); gradient.addColorStop(1, '#7be26a');
      ctx.fillStyle = gradient; ctx.fill(); ctx.stroke();
      // žilka
      ctx.strokeStyle = 'rgba(190,255,170,0.7)'; ctx.lineWidth = 0.8;
      ctx.beginPath(); ctx.moveTo(baseX, baseY); ctx.lineTo(tipX, tipY); ctx.stroke();
      ctx.strokeStyle = '#125a1d'; ctx.lineWidth = 1;
    });
    // stonek
    ctx.strokeStyle = '#1f8c2c'; ctx.lineWidth = 2.4; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(baseX, baseY); ctx.lineTo(baseX, 47); ctx.stroke();
  }
};
PS.scenes.push(window.BootScene);
