const socket = io();
const others = {};
let me;
let cursors;
let jumpKey;
let itId = null;
let immuneEnd = 0;
let gameState = { phase: 'waiting', timeLeft: 0 };
let results = null;

const FRAMES_PER_SKIN = 6;   // idle, run x4, jump
const CHAR_SCALE = 0.45;     // size of the character on screen
const GAME_W = 800;          // the play area is always 800 x 600
const GAME_H = 600;

// ----- Scenes (set once when chosen, no per-frame work) -----
const SCENES = {
  afternoon: {
    top: '#2f86e6', bot: '#b4e4ff',
    overlay: 0xffffff, overlayAlpha: 0,
    stars: 0, cloud: 0.95,
    sun: { x: 610, y: 110, tint: 0xffffff }, moon: null,
  },
  sunset: {
    top: '#4b3a8c', bot: '#ff8f55',
    overlay: 0xff7a3c, overlayAlpha: 0.16,
    stars: 0.1, cloud: 0.6,
    sun: { x: 620, y: 400, tint: 0xff8a3c }, moon: null,
  },
  night: {
    top: '#050a22', bot: '#24357a',
    overlay: 0x0a1850, overlayAlpha: 0.30,
    stars: 1, cloud: 0.18,
    sun: null, moon: { x: 650, y: 100 },
  },
};

function makeSceneryTextures(scene) {
  // Stars (shown only at night)
  let g = scene.make.graphics({ x: 0, y: 0, add: false });
  for (let i = 0; i < 150; i++) {
    g.fillStyle(0xffffff, 0.35 + Math.random() * 0.65);
    const s = Math.random() < 0.15 ? 2 : 1;
    g.fillRect(Math.random() * 1200, Math.random() * 700, s, s);
  }
  g.generateTexture('stars', 1200, 700);
  g.destroy();

  // Sun
  g = scene.make.graphics({ x: 0, y: 0, add: false });
  g.fillStyle(0xffe27a, 0.10); g.fillCircle(70, 70, 70);
  g.fillStyle(0xffe27a, 0.14); g.fillCircle(70, 70, 52);
  g.fillStyle(0xffe27a, 0.22); g.fillCircle(70, 70, 38);
  g.fillStyle(0xfff0a0, 1);    g.fillCircle(70, 70, 26);
  g.fillStyle(0xffffff, 0.8);  g.fillCircle(70, 70, 16);
  g.generateTexture('sun', 140, 140);
  g.destroy();

  // Moon
  g = scene.make.graphics({ x: 0, y: 0, add: false });
  g.fillStyle(0xfff3c4, 0.12); g.fillCircle(40, 40, 40);
  g.fillStyle(0xfff3c4, 1);    g.fillCircle(40, 40, 28);
  g.fillStyle(0xc9bf94, 0.5);
  g.fillCircle(32, 32, 6);
  g.fillCircle(50, 46, 5);
  g.fillCircle(36, 50, 3);
  g.generateTexture('moon', 80, 80);
  g.destroy();

  // Cloud
  g = scene.make.graphics({ x: 0, y: 0, add: false });
  g.fillStyle(0xffffff, 1);
  g.fillCircle(35, 32, 18);
  g.fillCircle(62, 24, 22);
  g.fillCircle(90, 32, 17);
  g.fillRoundedRect(20, 30, 85, 20, 10);
  g.generateTexture('cloud', 125, 50);
  g.destroy();

  // Platform tile: grass on top, dirt below
  g = scene.make.graphics({ x: 0, y: 0, add: false });
  g.fillStyle(0x6b4a34, 1);
  g.fillRect(0, 0, 32, 20);
  g.fillStyle(0x553a28, 1);
  g.fillRect(6, 11, 3, 3);
  g.fillRect(19, 14, 3, 3);
  g.fillRect(26, 9, 2, 2);
  g.fillStyle(0x3f9a55, 1);
  g.fillRect(0, 0, 32, 7);
  g.fillStyle(0x6fd17f, 1);
  g.fillRect(0, 0, 32, 3);
  g.fillStyle(0x3f9a55, 1);
  g.fillTriangle(4, 7, 8, 11, 12, 7);
  g.fillTriangle(18, 7, 22, 11, 26, 7);
  g.generateTexture('tile', 32, 20);
  g.destroy();

  // Sword (hilt at the top, blade pointing down). 24 x 64.
  g = scene.make.graphics({ x: 0, y: 0, add: false });
  g.fillStyle(0x3a2a14, 1);
  g.fillCircle(12, 3, 3.5);
  g.fillStyle(0xd9a93a, 1);
  g.fillCircle(12, 3, 2.2);
  g.fillStyle(0x2a1a2e, 1);
  g.fillRect(9, 5, 6, 11);
  g.fillStyle(0x7a2c3c, 1);
  g.fillRect(10, 6, 4, 2);
  g.fillRect(10, 10, 4, 2);
  g.fillRect(10, 14, 4, 1);
  g.fillStyle(0x3a2a14, 1);
  g.fillRoundedRect(1, 15, 22, 6, 3);
  g.fillStyle(0xe8bb48, 1);
  g.fillRoundedRect(2, 16, 20, 4, 2);
  g.fillStyle(0x4a5368, 1);
  g.fillTriangle(7, 21, 17, 21, 12, 64);
  g.fillRect(7, 21, 10, 30);
  g.fillStyle(0xdfe6f5, 1);
  g.fillTriangle(8, 21, 16, 21, 12, 62);
  g.fillRect(8, 21, 8, 29);
  g.fillStyle(0xffffff, 1);
  g.fillRect(9, 22, 2, 28);
  g.fillStyle(0xaab4cc, 1);
  g.fillRect(13, 22, 3, 28);
  g.fillTriangle(13, 50, 16, 50, 12, 61);
  g.generateTexture('sword', 24, 64);
  g.destroy();
}

class MainScene extends Phaser.Scene {
  preload() {
    this.load.spritesheet('ninja', 'ninja.png', { frameWidth: 128, frameHeight: 128 });
  }

  create() {
    cursors = this.input.keyboard.createCursorKeys();
    jumpKey = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.SPACE);
    this.nameTags = {};
    this.prevVy = 0;
    this.wasOnGround = false;
    this.lastSecs = null;

    makeSceneryTextures(this);

    // ----- Sky (drawn once per scene choice) -----
    this.skyTex = this.textures.createCanvas('sky', 4, 2000);
    this.sky = this.add.image(400, -700, 'sky')
      .setOrigin(0.5, 0).setDisplaySize(4000, 2000).setDepth(-20);

    this.stars = this.add.image(400, 250, 'stars').setDepth(-15).setAlpha(0);
    this.sun = this.add.image(0, 0, 'sun').setDepth(-12);
    this.moon = this.add.image(0, 0, 'moon').setDepth(-12);

    this.clouds = [];
    [[100, 90, 14], [420, 150, 9], [700, 60, 18], [-300, 120, 12], [1100, 80, 16]].forEach(([x, y, speed]) => {
      const c = this.add.image(x, y, 'cloud').setDepth(-5);
      c.speed = speed;
      this.clouds.push(c);
    });

    // Color tint over the scene, below the HUD
    this.overlay = this.add.rectangle(400, 300, 3000, 2000, 0x000000, 0)
      .setDepth(15).setVisible(false);

    // ----- Level -----
    // Decorative ground that continues past the play area on wide windows
    this.add.rectangle(400, 1000, 3000, 800, 0x553a28).setDepth(-1);
    this.add.tileSprite(400, 590, 3000, 20, 'tile').setDepth(-1);

    this.platforms = this.add.group();
    const addPlatform = (x, y, w, h) => {
      const p = this.add.tileSprite(x, y, w, h, 'tile').setDepth(0);
      this.physics.add.existing(p, true);
      this.platforms.add(p);
    };

    addPlatform(400, 590, 800, 20);  // ground
    addPlatform(150, 490, 200, 16);
    addPlatform(650, 490, 200, 16);
    addPlatform(400, 390, 220, 16);
    addPlatform(120, 290, 180, 16);
    addPlatform(680, 290, 180, 16);
    addPlatform(400, 190, 200, 16);

    // ----- Apply the chosen scene (now, and whenever the dropdown changes) -----
    const select = document.getElementById('sceneSelect');
    const applyScene = () => {
      const sc = SCENES[select ? select.value : 'afternoon'] || SCENES.afternoon;

      const ctx = this.skyTex.getContext();
      const grad = ctx.createLinearGradient(0, 0, 0, 2000);
      grad.addColorStop(0, sc.top);
      grad.addColorStop(700 / 2000, sc.top);
      grad.addColorStop(1300 / 2000, sc.bot);
      grad.addColorStop(1, sc.bot);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 4, 2000);
      this.skyTex.refresh();

      if (sc.overlayAlpha > 0) {
        this.overlay.setFillStyle(sc.overlay, sc.overlayAlpha).setVisible(true);
      } else {
        this.overlay.setVisible(false);
      }

      this.stars.setAlpha(sc.stars);
      for (const c of this.clouds) c.setAlpha(sc.cloud);

      if (sc.sun) {
        this.sun.setVisible(true).setPosition(sc.sun.x, sc.sun.y).setTint(sc.sun.tint);
      } else {
        this.sun.setVisible(false);
      }
      if (sc.moon) {
        this.moon.setVisible(true).setPosition(sc.moon.x, sc.moon.y);
      } else {
        this.moon.setVisible(false);
      }
    };
    applyScene();
    if (select) select.addEventListener('change', applyScene);

    // ----- HUD -----
    this.status = this.add.text(10, 10, '', { fontSize: '20px', color: '#ffffff' }).setDepth(30);
    this.timer = this.add.text(400, 8, '', {
      fontSize: '36px', color: '#ffffff', fontStyle: 'bold',
    }).setOrigin(0.5, 0).setDepth(30);
    this.center = this.add.text(400, 300, '', {
      fontSize: '32px', color: '#ffffff', align: 'center',
      backgroundColor: '#000000aa', padding: { x: 20, y: 14 },
    }).setOrigin(0.5).setDepth(31).setVisible(false);
    // The sword on the back of whoever is IT (drawn behind the character)
    this.sword = this.add.image(0, 0, 'sword')
      .setOrigin(0.5, 0.5).setDepth(4).setVisible(false);
    this.muteText = this.add.text(790, 585, 'M = mute   F = fullscreen', {
      fontSize: '13px', color: '#ffffff',
    }).setOrigin(1, 1).setDepth(30).setAlpha(0.8);

    this.input.keyboard.on('keydown-M', () => {
      const m = Sfx.toggleMute();
      this.muteText.setText(m ? 'M = unmute (muted)   F = fullscreen' : 'M = mute   F = fullscreen');
    });
    this.input.keyboard.on('keydown-F', () => {
      this.scale.toggleFullscreen();
    });

    // ----- Fit the 800x600 play area into whatever size the window is -----
    const fit = () => {
      const w = this.scale.width;
      const h = this.scale.height;
      const zoom = Math.min(w / GAME_W, h / GAME_H);
      this.cameras.main.setZoom(zoom);
      this.cameras.main.centerOn(GAME_W / 2, GAME_H / 2);
    };
    fit();
    this.scale.on('resize', fit);

    const addNameTag = (id, name) => {
      this.nameTags[id] = this.add.text(0, 0, name, {
        fontSize: '13px', color: '#ffffff',
      }).setOrigin(0.5).setDepth(20);
    };

    const makeOther = (p) => {
      const s = this.add.image(p.x, p.y, 'ninja', p.skin * FRAMES_PER_SKIN)
        .setScale(CHAR_SCALE).setDepth(5);
      s.skin = p.skin;
      s.movedAt = 0;
      s.air = false;
      return s;
    };

    // ----- Networking -----
    socket.on('currentPlayers', (players) => {
      for (const id in players) {
        const p = players[id];
        addNameTag(id, p.name);
        if (id === socket.id) {
          me = this.physics.add.sprite(p.x, p.y, 'ninja', p.skin * FRAMES_PER_SKIN)
            .setScale(CHAR_SCALE).setDepth(5);
          me.skin = p.skin;
          me.body.setSize(70, 76);
          me.body.setOffset(29, 40);
          me.body.setCollideWorldBounds(true);
          this.physics.add.collider(me, this.platforms);
        } else {
          others[id] = makeOther(p);
        }
      }
    });

    socket.on('playerJoined', (p) => {
      others[p.id] = makeOther(p);
      addNameTag(p.id, p.name);
    });

    socket.on('playerMoved', (p) => {
      const s = others[p.id];
      if (!s) return;
      if (p.x < s.x - 0.5) s.setFlipX(true);
      else if (p.x > s.x + 0.5) s.setFlipX(false);
      s.air = Math.abs(p.y - s.y) > 0.5;
      s.movedAt = this.time.now;
      s.runningX = Math.abs(p.x - s.x) > 0.5;
      s.setPosition(p.x, p.y);
    });

    socket.on('playerLeft', (id) => {
      if (others[id]) {
        others[id].destroy();
        delete others[id];
      }
      if (this.nameTags[id]) {
        this.nameTags[id].destroy();
        delete this.nameTags[id];
      }
    });

    socket.on('itChanged', (data) => {
      const prev = itId;
      itId = data.itId;
      immuneEnd = this.time.now + data.immune;
      if (prev && itId) {
        if (itId === socket.id) Sfx.gotTagged();      // you just got tagged
        else if (prev === socket.id) Sfx.tag();       // you tagged someone
        else Sfx.blip();                              // other players
      }
    });

    socket.on('state', (s) => {
      gameState = s;
      if (s.phase === 'playing') Sfx.startMusic();
      else Sfx.stopMusic();
    });

    socket.on('roundOver', (r) => {
      results = r;
      if (r.loser && r.loser.id === socket.id) Sfx.lose();
      else Sfx.win();
    });

    socket.on('respawn', (spawns) => {
      results = null;
      Sfx.roundStart();
      for (const id in spawns) {
        const s = spawns[id];
        if (id === socket.id && me) me.body.reset(s.x, s.y);
        else if (others[id]) others[id].setPosition(s.x, s.y);
      }
    });

    socket.emit('ready');
  }

  spriteFor(id) {
    return id === socket.id ? me : others[id];
  }

  update(time, delta) {
    // Drifting clouds
    for (const c of this.clouds) {
      c.x += (c.speed * delta) / 1000;
      if (c.x > 1300) c.x = -500;
    }

    if (!me) return;

    // ----- Movement -----
    if (cursors.left.isDown) { me.body.setVelocityX(-220); me.setFlipX(true); }
    else if (cursors.right.isDown) { me.body.setVelocityX(220); me.setFlipX(false); }
    else me.body.setVelocityX(0);

    const onGround = me.body.blocked.down || me.body.touching.down;
    if ((cursors.up.isDown || jumpKey.isDown) && onGround) {
      me.body.setVelocityY(-580);
      Sfx.jump();
    }
    if (onGround && !this.wasOnGround && this.prevVy > 250) Sfx.land();
    this.wasOnGround = onGround;
    this.prevVy = me.body.velocity.y;

    if (!this.last || this.last.x !== me.x || this.last.y !== me.y) {
      socket.emit('move', { x: me.x, y: me.y });
      this.last = { x: me.x, y: me.y };
    }

    // ----- Animation frames -----
    // frame 0 = idle, 1-4 = run, 5 = jump
    let f = 0;
    if (!onGround) f = 5;
    else if (Math.abs(me.body.velocity.x) > 10) f = 1 + (Math.floor(time / 80) % 4);
    me.setFrame(me.skin * FRAMES_PER_SKIN + f);

    for (const id in others) {
      const s = others[id];
      let of = 0;
      if (time - s.movedAt < 150) {
        if (s.air) of = 5;
        else if (s.runningX) of = 1 + (Math.floor(time / 80) % 4);
      }
      s.setFrame(s.skin * FRAMES_PER_SKIN + of);
    }

    // ----- Who is "it" -----
    for (const s of [me, ...Object.values(others)]) s.setAlpha(1);

    for (const id in this.nameTags) {
      const s = this.spriteFor(id);
      if (s) this.nameTags[id].setPosition(s.x, s.y - 38);
    }

    const itSprite = itId ? this.spriteFor(itId) : null;
    if (itSprite) {
      const flickering = time < immuneEnd && Math.floor(time / 100) % 2 === 0;
      if (flickering) itSprite.setAlpha(0.4);

      // Sword on the back: opposite to the direction the character faces
      const dir = itSprite.flipX ? -1 : 1;
      const sway = Math.sin(time / 200) * 0.04;
      this.sword
        .setVisible(true)
        .setPosition(itSprite.x - 7 * dir, itSprite.y - 1)
        .setRotation(-0.7 * dir + sway)
        .setFlipX(dir === -1)
        .setAlpha(flickering ? 0.4 : 1);
    } else {
      this.sword.setVisible(false);
    }

    // ----- HUD -----
    const phase = gameState.phase;

    if (phase === 'playing') {
      const secs = Math.ceil(gameState.timeLeft / 1000);
      this.timer.setText(secs + 's');
      this.timer.setColor(secs <= 5 ? '#ff5555' : '#ffffff');
      if (secs !== this.lastSecs && secs <= 5 && secs > 0) Sfx.tick();
      this.lastSecs = secs;
      this.status.setText(
        itId === socket.id
          ? 'You are IT! Tag someone before time runs out!'
          : 'Run away! Don\'t be IT when the timer ends!'
      );
    } else {
      this.timer.setText('');
      this.status.setText('');
      this.lastSecs = null;
    }

    if (phase === 'waiting') {
      this.center.setText('Waiting for another player...\nOpen the game in a second tab!');
      this.center.setVisible(true);
    } else if (phase === 'results' && results) {
      const text = ['ROUND OVER', ''];
      if (results.loser) {
        if (results.loser.id === socket.id) {
          text.push('You were IT. You lose!');
        } else {
          text.push('You win!');
          text.push(results.loser.name + ' was IT and loses.');
        }
      } else {
        text.push('No loser this round.');
      }
      text.push('', 'Next round starting soon...');
      this.center.setText(text.join('\n'));
      this.center.setVisible(true);
    } else {
      this.center.setVisible(false);
    }
  }
}

new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'game',
  backgroundColor: '#0b1030',
  scale: {
    mode: Phaser.Scale.RESIZE,
    width: window.innerWidth,
    height: window.innerHeight,
  },
  physics: {
    default: 'arcade',
    arcade: { gravity: { y: 1200 }, debug: false },
  },
  scene: MainScene,
});