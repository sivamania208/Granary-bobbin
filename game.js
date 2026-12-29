(() => {
  "use strict";

  // Logical game dimensions (independent of display DPR/CSS scaling)
  const GAME_WIDTH = 800;
  const GAME_HEIGHT = 600;
  const MAX_DELTA_TIME = 0.05; // Clamp dt (seconds) to keep physics stable

  const GameState = Object.freeze({
    MENU: "MENU",
    PLAYING: "PLAYING",
    PAUSED: "PAUSED",
    GAME_OVER: "GAME_OVER",
  });

  class InputManager {
    constructor() {
      this.keys = new Set();
      this.justPressed = new Set();
      this.mouse = {
        x: GAME_WIDTH / 2,
        y: GAME_HEIGHT / 2,
        down: false,
        inside: false,
      };

      window.addEventListener("keydown", (e) => {
        const key = e.code;
        if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space", "Tab"].includes(key)) {
          e.preventDefault();
        }
        if (!this.keys.has(key)) {
          this.justPressed.add(key);
        }
        this.keys.add(key);
      });

      window.addEventListener("keyup", (e) => {
        this.keys.delete(e.code);
      });

      window.addEventListener("blur", () => {
        this.keys.clear();
        this.justPressed.clear();
        this.mouse.down = false;
      });
    }

    attachCanvas(canvas) {
      const toGameCoords = (e) => {
        const rect = canvas.getBoundingClientRect();
        return {
          x: ((e.clientX - rect.left) / rect.width) * GAME_WIDTH,
          y: ((e.clientY - rect.top) / rect.height) * GAME_HEIGHT,
        };
      };

      canvas.addEventListener("mousemove", (e) => {
        const pt = toGameCoords(e);
        this.mouse.x = Math.max(0, Math.min(GAME_WIDTH, pt.x));
        this.mouse.y = Math.max(0, Math.min(GAME_HEIGHT, pt.y));
        this.mouse.inside = true;
      });

      canvas.addEventListener("mousedown", (e) => {
        if (e.button === 0) {
          const pt = toGameCoords(e);
          this.mouse.x = Math.max(0, Math.min(GAME_WIDTH, pt.x));
          this.mouse.y = Math.max(0, Math.min(GAME_HEIGHT, pt.y));
          this.mouse.down = true;
          this.mouse.inside = true;
        }
      });

      window.addEventListener("mouseup", (e) => {
        if (e.button === 0) {
          this.mouse.down = false;
        }
      });

      canvas.addEventListener("mouseleave", () => {
        this.mouse.inside = false;
      });
    }

    isDown(...codes) {
      return codes.some((code) => this.keys.has(code));
    }

    wasPressed(...codes) {
      return codes.some((code) => this.justPressed.has(code));
    }

    endFrame() {
      this.justPressed.clear();
    }
  }

  class Game {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext("2d");
      this.input = new InputManager();

      this.scoreEl = document.getElementById("score");
      this.bestScoreEl = document.getElementById("best-score");
      this.stateBadgeEl = document.getElementById("state-badge");

      this.menuOverlay = document.getElementById("menu-overlay");
      this.instructionsOverlay = document.getElementById("instructions-overlay");
      this.exitOverlay = document.getElementById("exit-overlay");

      this.btnPlay = document.getElementById("btn-play");
      this.btnInstructions = document.getElementById("btn-instructions");
      this.btnExit = document.getElementById("btn-exit");
      this.btnInstructionsBack = document.getElementById("btn-instructions-back");
      this.btnExitReturn = document.getElementById("btn-exit-return");

      this.state = GameState.MENU;
      this.score = 0;
      this.bestScore = Number(localStorage.getItem("canvas_starter_best") || 0);
      this.time = 0;
      this.lastTimestamp = 0;
      this.rafId = null;

      // Multiple bobbins positioned across the grain elevator terraces,
      // each with its own distinct pulley anchor point
      this.bobbins = [
        {
          id: 1,
          label: "West",
          x: 115,
          y: 196,
          startX: 115,
          startY: 196,
          radius: 20,
          speed: 280,
          spoolAngle: 0,
          windLevel: 0.35,
          isWinding: false,
          color: "#fbbf24",
          anchor: { x: 103, y: 122 },
        },
        {
          id: 2,
          label: "Headhouse",
          x: 400,
          y: 295,
          startX: 400,
          startY: 295,
          radius: 22,
          speed: 280,
          spoolAngle: 0,
          windLevel: 0.25,
          isWinding: false,
          color: "#38bdf8",
          anchor: { x: 400, y: 122 },
        },
        {
          id: 3,
          label: "East",
          x: 685,
          y: 196,
          startX: 685,
          startY: 196,
          radius: 20,
          speed: 280,
          spoolAngle: 0,
          windLevel: 0.35,
          isWinding: false,
          color: "#34d399",
          anchor: { x: 697, y: 122 },
        },
        {
          id: 4,
          label: "Lower",
          x: 400,
          y: 470,
          startX: 400,
          startY: 470,
          radius: 20,
          speed: 280,
          spoolAngle: 0,
          windLevel: 0.4,
          isWinding: false,
          color: "#f472b6",
          anchor: { x: 400, y: 333 },
        },
      ];
      this.activeBobbinIndex = 1; // Headhouse center bobbin selected by default

      // Thread routing & designated winding sequence
      this.threadPath = [1]; // Ordered bobbin indices currently connected by thread
      this.designatedOrder = [0, 1, 2, 3]; // Target bobbin order to wind
      this.designatedStep = 0;
      this.threadMessage = "";
      this.threadMessageTimer = 0;

      // Spool system with limited thread capacity
      this.threadMax = 100;
      this.threadRemaining = 100;

      this.target = {
        x: 200,
        y: 180,
        radius: 12,
      };

      this.configureCanvas();
      this.input.attachCanvas(this.canvas);
      this.bindMenuButtons();
      this.syncHud();
      this.syncOverlays();
      this.spawnTarget();

      window.addEventListener("resize", () => this.configureCanvas());
    }

    bindMenuButtons() {
      this.btnPlay.addEventListener("click", () => this.reset());
      this.btnInstructions.addEventListener("click", () => {
        this.menuOverlay.classList.add("hidden");
        this.exitOverlay.classList.add("hidden");
        this.instructionsOverlay.classList.remove("hidden");
      });
      this.btnInstructionsBack.addEventListener("click", () => {
        this.instructionsOverlay.classList.add("hidden");
        this.menuOverlay.classList.remove("hidden");
      });
      this.btnExit.addEventListener("click", () => {
        this.menuOverlay.classList.add("hidden");
        this.instructionsOverlay.classList.add("hidden");
        this.exitOverlay.classList.remove("hidden");
      });
      this.btnExitReturn.addEventListener("click", () => {
        this.exitOverlay.classList.add("hidden");
        this.menuOverlay.classList.remove("hidden");
      });
    }

    syncOverlays() {
      const showMenu = this.state === GameState.MENU;
      this.menuOverlay.classList.toggle("hidden", !showMenu);
      if (!showMenu) {
        this.instructionsOverlay.classList.add("hidden");
        this.exitOverlay.classList.add("hidden");
      }
    }

    configureCanvas() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.canvas.width = GAME_WIDTH * dpr;
      this.canvas.height = GAME_HEIGHT * dpr;
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    start() {
      if (this.rafId !== null) return;
      this.lastTimestamp = performance.now();
      this.rafId = requestAnimationFrame((ts) => this.loop(ts));
    }

    loop(timestamp) {
      const rawDt = (timestamp - this.lastTimestamp) / 1000;
      this.lastTimestamp = timestamp;
      const dt = Math.min(Math.max(rawDt, 0), MAX_DELTA_TIME);

      this.update(dt);
      this.render(this.ctx);
      this.input.endFrame();

      this.rafId = requestAnimationFrame((ts) => this.loop(ts));
    }

    setState(newState) {
      this.state = newState;
      this.syncHud();
      this.syncOverlays();
    }

    get player() {
      return this.bobbins[this.activeBobbinIndex];
    }

    reset() {
      this.score = 0;
      for (const b of this.bobbins) {
        b.x = b.startX;
        b.y = b.startY;
        b.spoolAngle = 0;
        b.windLevel = b.id === 2 ? 0.25 : 0.35;
        b.isWinding = false;
      }
      this.activeBobbinIndex = 1;
      this.threadPath = [1];
      this.designatedOrder = [0, 1, 2, 3];
      this.designatedStep = 0;
      this.threadRemaining = this.threadMax;
      this.threadMessage = "Wind thread to [1] West";
      this.threadMessageTimer = 3;
      this.spawnTarget();
      this.syncHud();
      this.setState(GameState.PLAYING);
    }

    spawnTarget() {
      const margin = 48;
      this.target.x = margin + Math.random() * (GAME_WIDTH - margin * 2);
      this.target.y = margin + Math.random() * (GAME_HEIGHT - margin * 2);
    }

    syncHud() {
      this.scoreEl.textContent = String(this.score);
      this.bestScoreEl.textContent = String(this.bestScore);
      this.stateBadgeEl.textContent = this.state;
    }

    update(dt) {
      this.time += dt;

      if (this.state === GameState.MENU || this.state === GameState.GAME_OVER) {
        if (this.input.wasPressed("Enter", "Space")) {
          this.reset();
        }
        return;
      }

      if (this.input.wasPressed("KeyP", "Escape")) {
        this.setState(
          this.state === GameState.PLAYING ? GameState.PAUSED : GameState.PLAYING
        );
        return;
      }

      if (this.state !== GameState.PLAYING) {
        return;
      }

      // Update feedback message timer
      if (this.threadMessageTimer > 0) {
        this.threadMessageTimer = Math.max(0, this.threadMessageTimer - dt);
      }

      // Reset thread routing with R (rewinds spool back to full capacity)
      if (this.input.wasPressed("KeyR")) {
        this.threadPath = [this.activeBobbinIndex];
        this.designatedStep = 0;
        this.threadRemaining = this.threadMax;
        this.showThreadMessage(`Spool rewound at [${this.player.id}] ${this.player.label}`);
      }

      // Link/wind thread from current bobbin to another when switching with C or clicking nearby
      if (this.input.wasPressed("KeyC")) {
        const nextIdx = (this.activeBobbinIndex + 1) % this.bobbins.length;
        this.connectThreadTo(nextIdx);
      }

      // Switch active bobbin with Tab or 1-4 keys (and wind thread if newly selected)
      if (this.input.wasPressed("Tab")) {
        this.activeBobbinIndex = (this.activeBobbinIndex + 1) % this.bobbins.length;
      }
      for (let i = 0; i < this.bobbins.length; i++) {
        if (this.input.wasPressed(`Digit${i + 1}`)) {
          this.activeBobbinIndex = i;
        }
      }

      // Clicking directly on another bobbin selects it and routes thread to it
      if (this.input.mouse.down) {
        for (let i = 0; i < this.bobbins.length; i++) {
          if (i === this.activeBobbinIndex) continue;
          const b = this.bobbins[i];
          const d = Math.hypot(this.input.mouse.x - b.x, this.input.mouse.y - b.y);
          if (d <= b.radius + 8) {
            this.connectThreadTo(i);
            break;
          }
        }
      }

      // Auto-link when moving the active bobbin close to another bobbin and pressing Space/F
      if (this.input.wasPressed("KeyF")) {
        for (let i = 0; i < this.bobbins.length; i++) {
          if (i === this.activeBobbinIndex) continue;
          const b = this.bobbins[i];
          const d = Math.hypot(this.player.x - b.x, this.player.y - b.y);
          if (d <= this.player.radius + b.radius + 36) {
            this.connectThreadTo(i);
            break;
          }
        }
      }

      // Precision alignment modifier (Shift slows movement for exact positioning)
      const precision = this.input.isDown("ShiftLeft", "ShiftRight");
      const moveSpeed = precision ? this.player.speed * 0.35 : this.player.speed;

      // Keyboard movement vector
      let dx = 0;
      let dy = 0;
      if (this.input.isDown("ArrowLeft", "KeyA")) dx -= 1;
      if (this.input.isDown("ArrowRight", "KeyD")) dx += 1;
      if (this.input.isDown("ArrowUp", "KeyW")) dy -= 1;
      if (this.input.isDown("ArrowDown", "KeyS")) dy += 1;

      if (dx !== 0 && dy !== 0) {
        const invLen = 1 / Math.SQRT2;
        dx *= invLen;
        dy *= invLen;
      }

      const usingKeyboard = dx !== 0 || dy !== 0;
      if (usingKeyboard) {
        this.player.x += dx * moveSpeed * dt;
        this.player.y += dy * moveSpeed * dt;
      }

      // Mouse drag/click movement for accurate alignment
      let usingMouse = false;
      if (this.input.mouse.down && !usingKeyboard) {
        const toX = this.input.mouse.x - this.player.x;
        const toY = this.input.mouse.y - this.player.y;
        const dist = Math.hypot(toX, toY);
        if (dist > 1) {
          usingMouse = true;
          const step = Math.min(dist, moveSpeed * 1.15 * dt);
          this.player.x += (toX / dist) * step;
          this.player.y += (toY / dist) * step;
        }
      }

      // Manual spool alignment rotation (Q / E)
      if (this.input.isDown("KeyQ")) {
        this.player.spoolAngle -= dt * (precision ? 2.2 : 5.5);
      }
      if (this.input.isDown("KeyE")) {
        this.player.spoolAngle += dt * (precision ? 2.2 : 5.5);
      }

      // Clamp player within canvas bounds
      const r = this.player.radius;
      this.player.x = Math.max(r, Math.min(GAME_WIDTH - r, this.player.x));
      this.player.y = Math.max(r, Math.min(GAME_HEIGHT - r, this.player.y));

      // Bobbin spool rotation & winding state
      const moving = usingKeyboard || usingMouse;
      const manualWind = this.input.isDown("Space");
      this.player.isWinding = moving || manualWind;

      if (manualWind) {
        this.player.spoolAngle += dt * 11;
        this.player.windLevel = Math.min(1, this.player.windLevel + dt * 0.22);
      } else if (moving) {
        this.player.spoolAngle += dt * (dx !== 0 ? Math.sign(dx) * 6.5 : 5);
        this.player.windLevel = Math.max(0.1, this.player.windLevel - dt * 0.03);
      } else if (!this.input.isDown("KeyQ", "KeyE")) {
        this.player.spoolAngle += dt * 0.6;
      }

      // Idle gentle spin for inactive bobbins
      for (let i = 0; i < this.bobbins.length; i++) {
        if (i !== this.activeBobbinIndex) {
          this.bobbins[i].isWinding = false;
          this.bobbins[i].spoolAngle += dt * 0.35;
        }
      }

      // Simple circle-circle collision with collectible target
      const distX = this.player.x - this.target.x;
      const distY = this.player.y - this.target.y;
      const hitDist = this.player.radius + this.target.radius;

      if (distX * distX + distY * distY <= hitDist * hitDist) {
        this.score += 1;
        this.player.windLevel = Math.min(1, this.player.windLevel + 0.15);
        this.threadRemaining = Math.min(this.threadMax, this.threadRemaining + 15);
        if (this.score > this.bestScore) {
          this.bestScore = this.score;
          localStorage.setItem("canvas_starter_best", String(this.bestScore));
        }
        this.syncHud();
        this.spawnTarget();
      }
    }

    showThreadMessage(text, duration = 2.4) {
      this.threadMessage = text;
      this.threadMessageTimer = duration;
    }

    connectThreadTo(bobbinIndex) {
      const target = this.bobbins[bobbinIndex];
      const lastIdx = this.threadPath[this.threadPath.length - 1];

      if (lastIdx !== bobbinIndex) {
        const fromBobbin = this.bobbins[lastIdx];
        const dist = Math.hypot(target.x - fromBobbin.x, target.y - fromBobbin.y);
        const cost = Math.max(8, Math.round(dist * 0.06));

        if (this.threadRemaining < cost) {
          this.showThreadMessage(`Low thread (${Math.round(this.threadRemaining)}/${this.threadMax}) — Press R to rewind`);
          return;
        }

        this.threadRemaining = Math.max(0, this.threadRemaining - cost);
        this.threadPath.push(bobbinIndex);
        if (this.threadPath.length > 10) {
          this.threadPath.shift();
        }
      }

      this.activeBobbinIndex = bobbinIndex;
      target.windLevel = Math.min(1, target.windLevel + 0.2);
      target.spoolAngle += 1.4;

      const expectedIdx = this.designatedOrder[this.designatedStep];
      if (bobbinIndex === expectedIdx) {
        this.designatedStep += 1;
        this.score += 1;
        if (this.designatedStep >= this.designatedOrder.length) {
          this.score += 5;
          this.designatedStep = 0;
          // Rotate next target order
          this.designatedOrder.push(this.designatedOrder.shift());
          this.showThreadMessage("Pattern wound! +5 bonus");
        } else {
          const next = this.bobbins[this.designatedOrder[this.designatedStep]];
          this.showThreadMessage(`Wound [${target.id}]! Next: [${next.id}] ${next.label}`);
        }
      } else {
        const expected = this.bobbins[expectedIdx];
        this.showThreadMessage(`Linked to [${target.id}] — target is [${expected.id}] ${expected.label}`);
      }

      if (this.score > this.bestScore) {
        this.bestScore = this.score;
        localStorage.setItem("canvas_starter_best", String(this.bestScore));
      }
      this.syncHud();
    }

    render(ctx) {
      this.renderEnvironment(ctx);
      this.renderThreadConnections(ctx);
      this.renderAlignmentGuide(ctx);
      this.renderTarget(ctx);
      this.renderPlayer(ctx);
      this.renderSpoolMeter(ctx);
      this.renderThreadBanner(ctx);

      if (this.state === GameState.PAUSED) {
        this.renderOverlay(ctx, "PAUSED", "Press P or Escape to resume");
      } else if (this.state === GameState.GAME_OVER) {
        this.renderOverlay(ctx, "GAME OVER", "Press Enter or Space to restart");
      }
    }

    renderSpoolMeter(ctx) {
      const ratio = Math.max(0, Math.min(1, this.threadRemaining / this.threadMax));
      const x = 18;
      const y = GAME_HEIGHT - 54;
      const w = 188;
      const h = 38;

      ctx.save();
      // Meter backing panel
      ctx.fillStyle = "rgba(24, 16, 10, 0.86)";
      ctx.strokeStyle = ratio <= 0.2 ? "rgba(239, 68, 68, 0.8)" : "rgba(245, 185, 66, 0.48)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, 10);
      ctx.fill();
      ctx.stroke();

      // Mini spool icon on the left
      const sx = x + 22;
      const sy = y + h / 2;
      ctx.fillStyle = "#5c3b1c";
      ctx.strokeStyle = "#fde68a";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(sx, sy, 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      const fillColor =
        ratio <= 0.2 ? "#ef4444" : ratio <= 0.45 ? "#f59e0b" : "#fbbf24";
      ctx.fillStyle = fillColor;
      ctx.beginPath();
      ctx.arc(sx, sy, 3 + ratio * 6, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "#1c1207";
      ctx.beginPath();
      ctx.arc(sx, sy, 2.5, 0, Math.PI * 2);
      ctx.fill();

      // Label & numeric readout
      const barX = x + 42;
      const barW = w - 56;
      ctx.font = "700 10px ui-monospace, SFMono-Regular, Menlo, monospace";
      ctx.fillStyle = "#d6c3a5";
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillText("SPOOL", barX, y + 6);

      ctx.fillStyle = ratio <= 0.2 ? "#fca5a5" : "#fef3c7";
      ctx.textAlign = "right";
      ctx.fillText(`${Math.round(this.threadRemaining)}/${this.threadMax}`, barX + barW, y + 6);

      // Horizontal thread bar
      const barY = y + 22;
      ctx.fillStyle = "rgba(255, 255, 255, 0.14)";
      ctx.beginPath();
      ctx.roundRect(barX, barY, barW, 8, 999);
      ctx.fill();

      if (ratio > 0) {
        ctx.fillStyle = fillColor;
        ctx.beginPath();
        ctx.roundRect(barX, barY, Math.max(6, barW * ratio), 8, 999);
        ctx.fill();
      }
      ctx.restore();
    }

    renderThreadConnections(ctx) {
      if (this.threadPath.length < 2) return;

      const flow = (this.time * 55) % 28;
      ctx.save();
      for (let i = 0; i < this.threadPath.length - 1; i++) {
        const a = this.bobbins[this.threadPath[i]];
        const b = this.bobbins[this.threadPath[i + 1]];

        // Base taut-curved thread between bobbins
        const midX = (a.x + b.x) * 0.5;
        const midY = (a.y + b.y) * 0.5 + 16;

        ctx.strokeStyle = "rgba(253, 230, 138, 0.72)";
        ctx.lineWidth = 3;
        ctx.shadowColor = "rgba(251, 191, 36, 0.55)";
        ctx.shadowBlur = 8;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.quadraticCurveTo(midX, midY, b.x, b.y);
        ctx.stroke();

        // Moving golden highlight dashes showing thread movement direction
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 1.6;
        ctx.setLineDash([7, 21]);
        ctx.lineDashOffset = -flow;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.quadraticCurveTo(midX, midY, b.x, b.y);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.restore();
    }

    renderThreadBanner(ctx) {
      if (this.state !== GameState.PLAYING) return;
      const expectedIdx = this.designatedOrder[this.designatedStep];
      const expected = this.bobbins[expectedIdx];

      // Subtle pulsing target ring around the next designated bobbin
      ctx.save();
      const pulse = 1 + Math.sin(this.time * 5.5) * 0.14;
      ctx.strokeStyle = "#fde68a";
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.arc(expected.x, expected.y, (expected.radius + 17) * pulse, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();

      // Status pill at top center of the canvas
      if (this.threadMessageTimer > 0 && this.threadMessage) {
        ctx.save();
        ctx.font = "600 13px system-ui, -apple-system, sans-serif";
        const textW = ctx.measureText(this.threadMessage).width;
        const padX = 16;
        const boxW = textW + padX * 2;
        const x = (GAME_WIDTH - boxW) / 2;
        const y = 18;

        ctx.fillStyle = "rgba(28, 18, 10, 0.82)";
        ctx.strokeStyle = "rgba(251, 191, 36, 0.55)";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.roundRect(x, y, boxW, 28, 999);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = "#fef3c7";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(this.threadMessage, GAME_WIDTH / 2, y + 14);
        ctx.restore();
      }
    }

    renderAlignmentGuide(ctx) {
      if (this.state !== GameState.PLAYING || !this.input.mouse.inside) return;

      const mx = this.input.mouse.x;
      const my = this.input.mouse.y;

      ctx.save();
      // Dashed alignment guide line from bobbin to cursor
      ctx.strokeStyle = this.input.mouse.down
        ? "rgba(253, 230, 138, 0.55)"
        : "rgba(251, 191, 36, 0.28)";
      ctx.lineWidth = 1.5;
      ctx.setLineDash([5, 5]);
      ctx.beginPath();
      ctx.moveTo(this.player.x, this.player.y);
      ctx.lineTo(mx, my);
      ctx.stroke();
      ctx.setLineDash([]);

      // Subtle crosshair at mouse position
      ctx.strokeStyle = this.input.mouse.down ? "#fde68a" : "rgba(251, 191, 36, 0.65)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(mx, my, 9, 0, Math.PI * 2);
      ctx.moveTo(mx - 14, my);
      ctx.lineTo(mx - 5, my);
      ctx.moveTo(mx + 5, my);
      ctx.lineTo(mx + 14, my);
      ctx.moveTo(mx, my - 14);
      ctx.lineTo(mx, my - 5);
      ctx.moveTo(mx, my + 5);
      ctx.lineTo(mx, my + 14);
      ctx.stroke();
      ctx.restore();
    }

    renderEnvironment(ctx) {
      // 1. Warm dusk harvest sky gradient
      const sky = ctx.createLinearGradient(0, 0, 0, GAME_HEIGHT);
      sky.addColorStop(0, "#1c1510");
      sky.addColorStop(0.55, "#2b1f14");
      sky.addColorStop(1, "#16100a");
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, GAME_WIDTH, GAME_HEIGHT);

      // Subtle warm horizon glow
      const glow = ctx.createRadialGradient(
        GAME_WIDTH * 0.5,
        GAME_HEIGHT * 0.48,
        40,
        GAME_WIDTH * 0.5,
        GAME_HEIGHT * 0.48,
        420
      );
      glow.addColorStop(0, "rgba(217, 119, 6, 0.14)");
      glow.addColorStop(1, "rgba(217, 119, 6, 0)");
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, GAME_WIDTH, GAME_HEIGHT);

      // 2. Background silos & headhouse
      this.renderSilos(ctx);

      // 3. Chute pathways connecting silos to terraces
      this.renderChutes(ctx);

      // 4. Industrial gears & pipes
      this.renderIndustrialDecor(ctx);

      // 5. Terraced wooden platforms
      this.renderTerraces(ctx);

      // 6. Hanging warm lantern lights
      this.renderLanterns(ctx);
    }

    renderSilos(ctx) {
      // Elevated conveyor bridge connecting silos
      ctx.fillStyle = "#3a2e25";
      ctx.fillRect(60, 108, 680, 26);
      ctx.strokeStyle = "#5c493a";
      ctx.lineWidth = 2;
      ctx.strokeRect(60, 108, 680, 26);

      // Tall central headhouse
      const hx = 345;
      ctx.fillStyle = "#2f241c";
      ctx.fillRect(hx, 44, 110, 420);
      ctx.strokeStyle = "#4d3c2e";
      ctx.strokeRect(hx, 44, 110, 420);

      // Headhouse roof cap
      ctx.fillStyle = "#4a3828";
      ctx.beginPath();
      ctx.moveTo(hx - 10, 44);
      ctx.lineTo(hx + 55, 16);
      ctx.lineTo(hx + 120, 44);
      ctx.closePath();
      ctx.fill();

      // Headhouse arched window
      ctx.fillStyle = "rgba(251, 191, 36, 0.25)";
      ctx.fillRect(hx + 34, 62, 42, 26);
      ctx.strokeStyle = "#785c3a";
      ctx.strokeRect(hx + 34, 62, 42, 26);

      // Cylindrical grain silos (left and right pairs)
      const silos = [
        { x: 55, y: 120, w: 96, h: 480 },
        { x: 162, y: 145, w: 108, h: 455 },
        { x: 530, y: 145, w: 108, h: 455 },
        { x: 649, y: 120, w: 96, h: 480 },
      ];

      for (const s of silos) {
        const bodyGrad = ctx.createLinearGradient(s.x, 0, s.x + s.w, 0);
        bodyGrad.addColorStop(0, "#2d231c");
        bodyGrad.addColorStop(0.32, "#544335");
        bodyGrad.addColorStop(0.62, "#3f3227");
        bodyGrad.addColorStop(1, "#221a14");
        ctx.fillStyle = bodyGrad;
        ctx.fillRect(s.x, s.y, s.w, s.h);

        // Domed silo roof
        ctx.beginPath();
        ctx.ellipse(s.x + s.w / 2, s.y, s.w / 2, 22, 0, Math.PI, 0);
        ctx.fillStyle = "#5c4a3b";
        ctx.fill();
        ctx.strokeStyle = "#261d17";
        ctx.lineWidth = 2;
        ctx.stroke();

        // Horizontal metal seam bands
        ctx.strokeStyle = "rgba(20, 14, 10, 0.45)";
        ctx.lineWidth = 2;
        for (let y = s.y + 44; y < GAME_HEIGHT; y += 56) {
          ctx.beginPath();
          ctx.moveTo(s.x, y);
          ctx.lineTo(s.x + s.w, y);
          ctx.stroke();
        }
      }
    }

    renderChutes(ctx) {
      const chutes = [
        { x1: 150, y1: 185, x2: 330, y2: 295 },
        { x1: 650, y1: 185, x2: 470, y2: 295 },
        { x1: 270, y1: 315, x2: 120, y2: 435 },
        { x1: 530, y1: 315, x2: 680, y2: 435 },
      ];

      const flowOffset = (this.time * 48) % 24;

      for (const c of chutes) {
        // Outer steel chute body
        ctx.save();
        ctx.strokeStyle = "#3b2f26";
        ctx.lineWidth = 22;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(c.x1, c.y1);
        ctx.lineTo(c.x2, c.y2);
        ctx.stroke();

        // Inner chute trough
        ctx.strokeStyle = "#5c493a";
        ctx.lineWidth = 14;
        ctx.beginPath();
        ctx.moveTo(c.x1, c.y1);
        ctx.lineTo(c.x2, c.y2);
        ctx.stroke();

        // Animated golden grain streaks sliding down the chute
        ctx.strokeStyle = "rgba(251, 191, 36, 0.42)";
        ctx.lineWidth = 4;
        ctx.setLineDash([8, 16]);
        ctx.lineDashOffset = -flowOffset;
        ctx.beginPath();
        ctx.moveTo(c.x1, c.y1);
        ctx.lineTo(c.x2, c.y2);
        ctx.stroke();
        ctx.restore();
      }
    }

    renderIndustrialDecor(ctx) {
      // Rotating iron gears tucked near the headhouse and side silos
      this.drawGear(ctx, 320, 180, 26, 8, this.time * 0.45);
      this.drawGear(ctx, 480, 180, 26, 8, -this.time * 0.45);
      this.drawGear(ctx, 400, 390, 34, 10, this.time * 0.3);

      // Vertical iron ladder on left silo
      ctx.strokeStyle = "rgba(180, 150, 120, 0.28)";
      ctx.lineWidth = 2;
      const lx = 112;
      ctx.beginPath();
      ctx.moveTo(lx, 128);
      ctx.lineTo(lx, 540);
      ctx.moveTo(lx + 16, 128);
      ctx.lineTo(lx + 16, 540);
      for (let y = 142; y < 540; y += 20) {
        ctx.moveTo(lx, y);
        ctx.lineTo(lx + 16, y);
      }
      ctx.stroke();

      // Subtle vertical pipes on right silo
      ctx.strokeStyle = "#4b3c31";
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.moveTo(690, 128);
      ctx.lineTo(690, 560);
      ctx.stroke();
      ctx.fillStyle = "#6b5544";
      for (let y = 190; y < 550; y += 110) {
        ctx.fillRect(682, y, 16, 6);
      }
    }

    drawGear(ctx, x, y, radius, teeth, angle) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(angle);
      ctx.fillStyle = "#423429";
      ctx.strokeStyle = "#221912";
      ctx.lineWidth = 2;

      ctx.beginPath();
      const outer = radius + 6;
      const inner = radius - 3;
      const step = (Math.PI * 2) / teeth;
      for (let i = 0; i < teeth; i++) {
        const a0 = i * step;
        const a1 = a0 + step * 0.25;
        const a2 = a0 + step * 0.5;
        const a3 = a0 + step * 0.75;
        if (i === 0) ctx.moveTo(Math.cos(a0) * inner, Math.sin(a0) * inner);
        else ctx.lineTo(Math.cos(a0) * inner, Math.sin(a0) * inner);
        ctx.lineTo(Math.cos(a1) * outer, Math.sin(a1) * outer);
        ctx.lineTo(Math.cos(a2) * outer, Math.sin(a2) * outer);
        ctx.lineTo(Math.cos(a3) * inner, Math.sin(a3) * inner);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Hub
      ctx.fillStyle = "#221912";
      ctx.beginPath();
      ctx.arc(0, 0, radius * 0.35, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    renderTerraces(ctx) {
      const terraces = [
        { x: 20, y: 210, w: 190, h: 18 },
        { x: 590, y: 210, w: 190, h: 18 },
        { x: 250, y: 315, w: 300, h: 18 },
        { x: 40, y: 445, w: 230, h: 20 },
        { x: 530, y: 445, w: 230, h: 20 },
        { x: 0, y: 562, w: GAME_WIDTH, h: 38 },
      ];

      for (const t of terraces) {
        // Diagonal timber support trusses beneath non-ground terraces
        if (t.y < 550) {
          ctx.strokeStyle = "#3a2515";
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.moveTo(t.x + 14, t.y + t.h);
          ctx.lineTo(t.x + 14, t.y + t.h + 36);
          ctx.lineTo(t.x + 48, t.y + t.h);
          ctx.moveTo(t.x + t.w - 14, t.y + t.h);
          ctx.lineTo(t.x + t.w - 14, t.y + t.h + 36);
          ctx.lineTo(t.x + t.w - 48, t.y + t.h);
          ctx.stroke();
        }

        // Main wooden deck beam
        const woodGrad = ctx.createLinearGradient(0, t.y, 0, t.y + t.h);
        woodGrad.addColorStop(0, "#7c5228");
        woodGrad.addColorStop(0.5, "#5c3b1c");
        woodGrad.addColorStop(1, "#3d2611");
        ctx.fillStyle = woodGrad;
        ctx.fillRect(t.x, t.y, t.w, t.h);

        ctx.strokeStyle = "#2b1a0c";
        ctx.lineWidth = 2;
        ctx.strokeRect(t.x, t.y, t.w, t.h);

        // Vertical plank dividers
        ctx.strokeStyle = "rgba(32, 18, 8, 0.55)";
        ctx.lineWidth = 1.5;
        for (let px = t.x + 24; px < t.x + t.w; px += 24) {
          ctx.beginPath();
          ctx.moveTo(px, t.y);
          ctx.lineTo(px, t.y + t.h);
          ctx.stroke();
        }

        // Guardrail posts & rail on upper decks
        if (t.y < 550) {
          ctx.strokeStyle = "rgba(180, 130, 75, 0.4)";
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(t.x, t.y - 16);
          ctx.lineTo(t.x + t.w, t.y - 16);
          for (let rx = t.x + 8; rx < t.x + t.w; rx += 42) {
            ctx.moveTo(rx, t.y - 16);
            ctx.lineTo(rx, t.y);
          }
          ctx.stroke();
        }
      }

      // Grain sacks resting on the bottom terrace
      const sacks = [
        { x: 58, y: 550, w: 28, h: 16 },
        { x: 84, y: 552, w: 26, h: 14 },
        { x: 710, y: 550, w: 30, h: 16 },
        { x: 738, y: 546, w: 24, h: 20 },
      ];
      for (const s of sacks) {
        ctx.fillStyle = "#8a6d4b";
        ctx.strokeStyle = "#4a3824";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.roundRect(s.x, s.y, s.w, s.h, 6);
        ctx.fill();
        ctx.stroke();
      }
    }

    renderLanterns(ctx) {
      const lanterns = [
        { x: 115, y: 134 },
        { x: 400, y: 134 },
        { x: 685, y: 134 },
      ];
      const flicker = 0.88 + Math.sin(this.time * 6.5) * 0.12;

      for (const l of lanterns) {
        ctx.save();
        // Warm glow halo
        const halo = ctx.createRadialGradient(l.x, l.y + 8, 2, l.x, l.y + 8, 42);
        halo.addColorStop(0, `rgba(251, 191, 36, ${0.38 * flicker})`);
        halo.addColorStop(1, "rgba(251, 191, 36, 0)");
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(l.x, l.y + 8, 42, 0, Math.PI * 2);
        ctx.fill();

        // Bulb
        ctx.fillStyle = "#fde68a";
        ctx.beginPath();
        ctx.arc(l.x, l.y + 8, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    renderTarget(ctx) {
      const pulse = 1 + Math.sin(this.time * 5) * 0.12;
      const r = this.target.radius * pulse;

      ctx.save();
      ctx.fillStyle = "#f59e0b";
      ctx.shadowColor = "rgba(245, 158, 11, 0.65)";
      ctx.shadowBlur = 14;
      ctx.beginPath();
      ctx.arc(this.target.x, this.target.y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    renderPlayer(ctx) {
      for (let i = 0; i < this.bobbins.length; i++) {
        if (i === this.activeBobbinIndex) continue;
        this.renderBobbin(ctx, this.bobbins[i], false);
      }
      // Draw the active bobbin last so it sits cleanly on top
      this.renderBobbin(ctx, this.player, true);
    }

    renderBobbin(ctx, p, isActive) {
      // 1. Visible thread connecting this bobbin's distinct anchor to the spool
      ctx.save();
      const midX = (p.anchor.x + p.x) * 0.5;
      const midY = (p.anchor.y + p.y) * 0.5 + (p.isWinding ? 0 : 10);

      // Anchor pulley wheel
      ctx.fillStyle = "#3a2e25";
      ctx.strokeStyle = p.color;
      ctx.lineWidth = isActive ? 2.5 : 1.75;
      ctx.beginPath();
      ctx.arc(p.anchor.x, p.anchor.y, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Thread line
      ctx.strokeStyle = p.color;
      ctx.globalAlpha = isActive ? 1 : 0.62;
      ctx.lineWidth = isActive ? 2.6 : 1.8;
      ctx.shadowColor = p.color;
      ctx.shadowBlur = p.isWinding ? 12 : isActive ? 6 : 2;
      ctx.beginPath();
      ctx.moveTo(p.anchor.x, p.anchor.y);
      ctx.quadraticCurveTo(midX, midY, p.x, p.y - 6);
      ctx.stroke();
      ctx.restore();

      // 2. Winding gauge ring around the bobbin
      ctx.save();
      const gaugeRadius = p.radius + 9;
      ctx.strokeStyle = isActive
        ? "rgba(255, 255, 255, 0.22)"
        : "rgba(255, 255, 255, 0.1)";
      ctx.lineWidth = isActive ? 4 : 3;
      ctx.beginPath();
      ctx.arc(p.x, p.y, gaugeRadius, 0, Math.PI * 2);
      ctx.stroke();

      const startAngle = -Math.PI / 2;
      const endAngle = startAngle + Math.PI * 2 * p.windLevel;
      ctx.strokeStyle = p.windLevel >= 0.9 ? "#34d399" : p.color;
      ctx.lineWidth = isActive ? 4 : 3;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.arc(p.x, p.y, gaugeRadius, startAngle, endAngle);
      ctx.stroke();
      ctx.restore();

      // 3. Rotating bobbin spool body
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.spoolAngle);

      const flangeGrad = ctx.createRadialGradient(-4, -4, 3, 0, 0, p.radius);
      flangeGrad.addColorStop(0, "#b45309");
      flangeGrad.addColorStop(0.7, "#78350f");
      flangeGrad.addColorStop(1, "#451a03");
      ctx.fillStyle = flangeGrad;
      ctx.beginPath();
      ctx.arc(0, 0, p.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = isActive ? 2.5 : 1.5;
      ctx.strokeStyle = isActive ? "#fef3c7" : "rgba(253, 230, 138, 0.65)";
      ctx.stroke();

      // Wound thread thickness scales with windLevel
      const threadRadius = 7 + p.windLevel * (p.radius - 9);
      ctx.fillStyle = p.color;
      ctx.globalAlpha = 0.85;
      ctx.beginPath();
      ctx.arc(0, 0, threadRadius, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;

      // Winding spoke markers so rotation is clearly visible
      ctx.strokeStyle = "#fef3c7";
      ctx.lineWidth = 2;
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * 6, Math.sin(a) * 6);
        ctx.lineTo(Math.cos(a) * (p.radius - 2), Math.sin(a) * (p.radius - 2));
        ctx.stroke();
      }

      // Center brass spindle hole
      ctx.fillStyle = "#1c1207";
      ctx.beginPath();
      ctx.arc(0, 0, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = p.color;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.restore();

      // 4. Compact label & winding % indicator beneath the bobbin
      ctx.save();
      const pct = Math.round(p.windLevel * 100);
      ctx.font = "700 11px ui-monospace, SFMono-Regular, Menlo, monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      ctx.fillStyle = isActive ? "#fef3c7" : "rgba(214, 195, 165, 0.72)";
      ctx.fillText(
        isActive
          ? `[${p.id}] ${p.isWinding ? "WINDING" : p.label.toUpperCase()} ${pct}%`
          : `[${p.id}] ${pct}%`,
        p.x,
        p.y + gaugeRadius + 6
      );
      ctx.restore();
    }

    renderOverlay(ctx, title, subtitle) {
      ctx.save();
      ctx.fillStyle = "rgba(2, 6, 23, 0.68)";
      ctx.fillRect(0, 0, GAME_WIDTH, GAME_HEIGHT);

      ctx.textAlign = "center";
      ctx.textBaseline = "middle";

      ctx.fillStyle = "#f8fafc";
      ctx.font = "700 44px system-ui, -apple-system, sans-serif";
      ctx.fillText(title, GAME_WIDTH / 2, GAME_HEIGHT / 2 - 22);

      ctx.fillStyle = "#94a3b8";
      ctx.font = "500 20px system-ui, -apple-system, sans-serif";
      ctx.fillText(subtitle, GAME_WIDTH / 2, GAME_HEIGHT / 2 + 28);
      ctx.restore();
    }
  }

  const canvas = document.getElementById("gameCanvas");
  const game = new Game(canvas);
  game.start();
})();
