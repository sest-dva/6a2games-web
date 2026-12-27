// ============================================================
// RundaScene — overlay: postupné odhalení odměn z Rundy panclů
// (klíče a stálé upgrady z GameScene.rollRundaRewards; aplikují se až po potvrzení)
// ============================================================
window.RundaScene = class RundaScene extends Phaser.Scene {
  constructor() { super('Runda'); }

  init(data) {
    this.rewards = (data && data.rewards) || [];
  }

  create() {
    this.gameScene = this.scene.get('Game');
    const { width: W, height: H } = this.scale;
    const REVEAL_FIRST_MS = 350; // první odměna se ukáže po…
    const REVEAL_STEP_MS = 380;  // …a každá další o tolik později

    this.add.rectangle(W / 2, H / 2, W, H, 0x050010, 0.78);
    PS.UI.title(this, W / 2, 92, 'RUNDA PANCLŮ!', 36, PS.COLORS.yellow);
    const tray = this.add.image(W / 2, 156, 'runda').setScale(2.4);
    this.tweens.add({
      targets: tray, scale: { from: 2.4, to: 2.7 }, duration: 480, yoyo: true, repeat: -1,
    });
    PS.UI.text(this, W / 2, 198, 'NA EX!', 12, '#ccccdd');

    // odměny — řádky se odhalují postupně
    const startY = 244, rowH = 50;
    this.rewards.forEach((reward, i) => {
      const colorStr = PS.UI.hex(reward.color);
      const kindLabel = reward.kind === 'key' ? '[KLÍČ]' : '[STÁLÝ UPGRADE]';
      const y = startY + i * rowH;
      const row = this.add.container(W / 2, y).setAlpha(0);
      row.add([
        this.add.text(0, 0, `${kindLabel} ${reward.name.toUpperCase()}`, {
          fontFamily: PS.UI.FONT, fontSize: '13px', color: colorStr, align: 'center',
        }).setOrigin(0.5, 0.5),
        this.add.text(0, 16, reward.desc, {
          fontFamily: PS.UI.FONT, fontSize: '9px', color: '#ccccdd', align: 'center',
          wordWrap: { width: 780 },
        }).setOrigin(0.5, 0),
      ]);
      this.tweens.add({
        targets: row, alpha: 1, y: { from: y + 14, to: y },
        delay: REVEAL_FIRST_MS + i * REVEAL_STEP_MS, duration: 260,
        onStart: () => PS.Audio.gem(),
      });
    });

    // potvrzení až po odhalení všech odměn
    this.canClose = false;
    this.closed = false;
    this.time.delayedCall(REVEAL_FIRST_MS + this.rewards.length * REVEAL_STEP_MS + 250, () => {
      this.canClose = true;
      const hint = PS.UI.text(this, W / 2, H - 52, 'ENTER / KLIK — DO TOHO!', 12, PS.UI.hex(PS.COLORS.green));
      this.tweens.add({ targets: hint, alpha: { from: 1, to: 0.35 }, duration: 500, yoyo: true, repeat: -1 });
    });

    const closeWhenRevealed = () => { if (this.canClose) this.close(); };
    this.input.keyboard.on('keydown-ENTER', (e) => { if (!e.repeat) closeWhenRevealed(); });
    this.input.keyboard.on('keydown-SPACE', (e) => { if (!e.repeat) closeWhenRevealed(); });
    this.input.on('pointerdown', closeWhenRevealed);
  }

  close() {
    // Enter a mezerník v jednom snímku by odměny připsaly dvakrát
    if (this.closed) return;
    this.closed = true;
    const g = this.gameScene;
    g.applyRundaRewards(this.rewards);
    PS.Audio.select();
    this.scene.stop();
    this.scene.resume('Game');
    g.cameras.main.flash(150, 255, 210, 60);
    g.burstConfetti(g.player.x, g.player.y);
  }
};
PS.scenes.push(window.RundaScene);
