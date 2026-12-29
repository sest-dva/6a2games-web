// ============================================================
// BootScene — procedurální generování textur (žádné externí soubory)
// Styl: temná klubová atmosféra. Postavy jsou neonová kresba z PS.Figures.
// Vše se generuje JEDNOU při bootu → za běhu nulová zátěž.
// ============================================================
window.BootScene = class BootScene extends Phaser.Scene {
  constructor() { super('Boot'); }

  create() {
    this.makePixel();
    this.makeGlow();
    this.makeSmoke();
    this.makeVignette();
    this.makeFigureTextures();
    this.makeFloor();
    this.makeGem();
    this.makeKey();
    this.makeRunda();
    this.makeArrow();
    this.makeProjectiles();
    this.scene.start('Menu');
  }

  // ============ canvas helpery ============
  canvasTex(key, w, h, draw) {
    const ct = this.textures.createCanvas(key, w, h);
    if (!ct) return;
    draw(ct.getContext(), w, h);
    ct.refresh();
  }

  // cesta zaobleného obdélníku (bez fill/stroke)
  rr(ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  // 4×4 bílý čtvereček — konfety, particles (tintuje se za běhu)
  makePixel() {
    const g = this.add.graphics();
    g.fillStyle(0xffffff, 1);
    g.fillRect(0, 0, 4, 4);
    g.generateTexture('px', 4, 4);
    g.destroy();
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
    if (PS.Figures.hasLettering(id)) views.push({ side: '-left', isMirrored: true });
    const sheet = this.textures.createCanvas(key, framesPerRow * (width + FRAME_GAP), views.length * (height + FRAME_GAP));

    views.forEach(({ side, isMirrored }, row) => {
      // nakreslí snímky pohybu do řady od sloupce firstColumn a založí z nich animaci
      const drawAnimation = (name, moves, frameRate, firstColumn) => {
        const y = row * (height + FRAME_GAP);
        const frames = moves.map((_move, i) => {
          const column = firstColumn + i, frame = row * framesPerRow + column;
          const x = column * (width + FRAME_GAP);
          this.drawFigureFrame(sheet.getContext(), { x, y, id, moves, i, isMirrored });
          sheet.add(frame, 0, x, y, width, height);
          return { key, frame };
        });
        this.anims.create({ key: name + side + '-' + key, frames, frameRate, repeat: -1 });
      };
      drawAnimation('stand', STAND, PS.FIGURE_FPS.stand, 0);
      drawAnimation('walk', WALK, walkFps, STAND.length);
    });
    sheet.refresh();
  }

  // Snímek i pohybu moves na místo x, y v archu; ořízne ho, ať záře nepřeteče do sousedního.
  drawFigureFrame(ctx, { x, y, id, moves, i, isMirrored }) {
    const { width, height } = PS.Figures.sizeOf(id);
    ctx.save();
    ctx.beginPath(); ctx.rect(x, y, width, height); ctx.clip();
    ctx.translate(x, y);
    PS.Figures.draw(ctx, id, moves, i, isMirrored);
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
      // dvě svítící dlaždice (rozsvícený parket) — měkké barevné fleky
      [[32, 32, '#ff2bd6'], [96, 96, '#00ffff']].forEach(([x, y, col]) => {
        const g = ctx.createRadialGradient(x, y, 2, x, y, 30);
        g.addColorStop(0, col + ''); ctx.globalAlpha = 0.10; ctx.fillStyle = g;
        ctx.fillRect(x - 30, y - 30, 60, 60); ctx.globalAlpha = 1;
      });
      // pár třpytek
      [[18, 70, '#ffe600'], [110, 22, '#39ff14'], [76, 50, '#b44cff']].forEach(([x, y, col]) => {
        ctx.globalAlpha = 0.5; ctx.fillStyle = col; ctx.fillRect(x, y, 2, 2); ctx.globalAlpha = 1;
      });
    });
  }

  // XP gem — zářivý krystal s přechodem a leskem
  makeGem() {
    this.canvasTex('gem', 16, 16, (ctx) => {
      ctx.beginPath(); ctx.moveTo(8, 0); ctx.lineTo(16, 8); ctx.lineTo(8, 16); ctx.lineTo(0, 8); ctx.closePath();
      const g = ctx.createLinearGradient(2, 2, 14, 14);
      g.addColorStop(0, '#9bffd2'); g.addColorStop(0.5, '#00ff88'); g.addColorStop(1, '#00b865');
      ctx.fillStyle = g; ctx.fill();
      ctx.strokeStyle = 'rgba(190,255,225,0.9)'; ctx.lineWidth = 1; ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.9)'; ctx.beginPath(); ctx.moveTo(8, 3); ctx.lineTo(11, 6); ctx.lineTo(8, 8); ctx.lineTo(5, 6); ctx.closePath(); ctx.fill();
    });
  }

  // Klíček — lesklý (tintuje se barvou efektu)
  makeKey() {
    this.canvasTex('key', 30, 18, (ctx) => {
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(9, 9, 8, 0, 7); ctx.fill();
      ctx.fillRect(15, 7, 13, 4); ctx.fillRect(22, 11, 3, 5); ctx.fillRect(26, 11, 3, 4);
      ctx.fillStyle = 'rgba(40,40,70,0.85)'; ctx.beginPath(); ctx.arc(9, 9, 3.2, 0, 7); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.95)'; ctx.beginPath(); ctx.arc(6, 6, 2, 0, 7); ctx.fill(); // lesk
      ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(9, 9, 8, 0, 7); ctx.stroke();
    });
  }

  // Runda panclů — čtyři panáky na tácku
  makeRunda() {
    this.canvasTex('runda', 56, 32, (ctx) => {
      ctx.fillStyle = '#7a5e30'; this.rr(ctx, 0, 23, 56, 7, 3); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.15)'; ctx.fillRect(2, 24, 52, 1.5);
      [3, 16, 29, 42].forEach((x, i) => {
        ctx.beginPath(); ctx.moveTo(x, 4); ctx.lineTo(x + 11, 4); ctx.lineTo(x + 8.5, 24); ctx.lineTo(x + 2.5, 24); ctx.closePath();
        ctx.fillStyle = 'rgba(225,238,255,0.35)'; ctx.fill();
        const g = ctx.createLinearGradient(x, 9, x, 24); g.addColorStop(0, '#ffe27a'); g.addColorStop(1, '#e0902a');
        ctx.fillStyle = g; ctx.fillRect(x + 3, 9 + (i % 2) * 2, 6, 14 - (i % 2) * 2);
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

  // ============ projektily + zóny + efektové textury ============
  makeProjectiles() {
    // zub — projektil Kata (lesklý)
    this.canvasTex('tooth', 12, 9, (ctx) => {
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(12, 4.5); ctx.lineTo(0, 9); ctx.closePath();
      const g = ctx.createLinearGradient(0, 0, 12, 0);
      g.addColorStop(0, '#ffffff'); g.addColorStop(1, '#cfcfc0'); ctx.fillStyle = g; ctx.fill();
    });

    // vajgl — nedopalek se žhavým koncem
    this.canvasTex('proj-vajgl', 18, 9, (ctx) => {
      const g = ctx.createLinearGradient(0, 0, 0, 9); g.addColorStop(0, '#cdd98a'); g.addColorStop(1, '#9aa84a');
      ctx.fillStyle = g; this.rr(ctx, 0, 1.5, 13, 6, 3); ctx.fill();
      ctx.fillStyle = '#e8e0c0'; ctx.fillRect(0, 1.5, 4, 6); // filtr
      const e = ctx.createRadialGradient(15, 4.5, 0, 15, 4.5, 4);
      e.addColorStop(0, '#fff3b0'); e.addColorStop(0.5, '#ff7a00'); e.addColorStop(1, 'rgba(255,60,0,0)');
      ctx.fillStyle = e; ctx.fillRect(11, 0, 7, 9);
    });

    // lahváč — pivní láhev s leskem
    this.canvasTex('proj-lahvac', 20, 11, (ctx) => {
      const g = ctx.createLinearGradient(0, 1, 0, 10); g.addColorStop(0, '#9c6a30'); g.addColorStop(1, '#4f3416');
      ctx.fillStyle = g; this.rr(ctx, 0, 1.5, 14, 8, 3); ctx.fill();
      ctx.fillStyle = '#3c2810'; this.rr(ctx, 13, 3.5, 6, 4, 1.5); ctx.fill();
      ctx.fillStyle = '#ffe27a'; ctx.fillRect(3, 3, 6, 5); // etiketa
      ctx.fillStyle = 'rgba(255,255,255,0.55)'; ctx.fillRect(2, 2, 1.4, 7); // lesk
    });

    // panák — štamprle s chlastem
    this.canvasTex('panak', 12, 12, (ctx) => {
      ctx.beginPath(); ctx.moveTo(1, 0); ctx.lineTo(11, 0); ctx.lineTo(8.5, 11); ctx.lineTo(3.5, 11); ctx.closePath();
      ctx.fillStyle = 'rgba(225,238,255,0.45)'; ctx.fill();
      const g = ctx.createLinearGradient(0, 4, 0, 11); g.addColorStop(0, '#ffe9a0'); g.addColorStop(1, '#e0a020');
      ctx.fillStyle = g; ctx.fillRect(3.5, 5, 5, 6);
      ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(2, 1); ctx.lineTo(4, 10); ctx.stroke();
    });

    // marihuanový list — 7 cípů (jasně rozpoznatelný), s žilkami
    this.canvasTex('leaf', 48, 48, (ctx) => this.drawLeaf(ctx));

    // splat — měkká kaňka (kaluže/tagy/střepy; tintuje se)
    this.canvasTex('splat', 64, 64, (ctx) => {
      const blob = () => {
        ctx.beginPath();
        [[32, 34, 20], [16, 26, 10], [48, 28, 9], [24, 50, 9], [44, 46, 10], [34, 14, 7], [50, 44, 7]]
          .forEach(([x, y, r]) => { ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, 7); });
        ctx.closePath();
      };
      const g = ctx.createRadialGradient(30, 30, 4, 32, 34, 30);
      g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(1, 'rgba(255,255,255,0.55)');
      ctx.fillStyle = g; blob(); ctx.fill();
    });
  }

  drawLeaf(ctx) {
    const cx = 24, by = 44; // základna stonku
    ctx.fillStyle = '#1f8c2c';
    ctx.strokeStyle = '#125a1d'; ctx.lineWidth = 1; ctx.lineJoin = 'round';
    // 7 lístků (úhel od svislice, délka)
    const leaflets = [[0, 22], [28, 19], [-28, 19], [55, 14], [-55, 14], [82, 9], [-82, 9]];
    leaflets.forEach(([deg, len]) => {
      const a = Phaser.Math.DegToRad(deg - 90); // -90 = nahoru
      const tipX = cx + Math.cos(a) * len, tipY = by + Math.sin(a) * len;
      const px = Math.cos(a + Math.PI / 2), py = Math.sin(a + Math.PI / 2);
      const midX = cx + Math.cos(a) * len * 0.42, midY = by + Math.sin(a) * len * 0.42;
      const wdt = len * 0.22;
      ctx.beginPath();
      ctx.moveTo(cx, by);
      ctx.quadraticCurveTo(midX + px * wdt, midY + py * wdt, tipX, tipY);
      ctx.quadraticCurveTo(midX - px * wdt, midY - py * wdt, cx, by);
      const g = ctx.createLinearGradient(cx, by, tipX, tipY);
      g.addColorStop(0, '#155f20'); g.addColorStop(0.5, '#2ecc40'); g.addColorStop(1, '#7be26a');
      ctx.fillStyle = g; ctx.fill(); ctx.stroke();
      // žilka
      ctx.strokeStyle = 'rgba(190,255,170,0.7)'; ctx.lineWidth = 0.8;
      ctx.beginPath(); ctx.moveTo(cx, by); ctx.lineTo(tipX, tipY); ctx.stroke();
      ctx.strokeStyle = '#125a1d'; ctx.lineWidth = 1;
    });
    // stonek
    ctx.strokeStyle = '#1f8c2c'; ctx.lineWidth = 2.4; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(cx, by); ctx.lineTo(cx, 47); ctx.stroke();
  }

  // ============ efektové textury (glow, kouř, vinětace, kapka) ============
  makeGlow() {
    this.canvasTex('glow', 128, 128, (ctx, s) => {
      const grad = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
      grad.addColorStop(0, 'rgba(255,255,255,1)');
      grad.addColorStop(0.4, 'rgba(255,255,255,0.45)');
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = grad; ctx.fillRect(0, 0, s, s);
    });
  }

  // kouř — měkký chuchvalcovitý oblak (dým, particles)
  makeSmoke() {
    this.canvasTex('smoke', 64, 64, (ctx) => {
      [[32, 34, 20], [20, 26, 13], [44, 24, 13], [24, 46, 12], [42, 44, 13], [32, 20, 12]]
        .forEach(([x, y, r]) => {
          const g = ctx.createRadialGradient(x, y, 0, x, y, r);
          g.addColorStop(0, 'rgba(220,225,235,0.55)'); g.addColorStop(1, 'rgba(220,225,235,0)');
          ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
        });
    });
  }

  // vinětace — ztmavení okrajů obrazovky (klubová atmosféra)
  makeVignette() {
    this.canvasTex('vignette', 256, 256, (ctx, s) => {
      const g = ctx.createRadialGradient(s / 2, s / 2, s * 0.32, s / 2, s / 2, s * 0.72);
      g.addColorStop(0, 'rgba(3,0,8,0)'); g.addColorStop(1, 'rgba(3,0,8,0.92)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, s, s);
    });
  }

};
PS.scenes.push(window.BootScene);
