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

      window.addEventListener("keydown", (e) => {
        const key = e.code;
        if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(key)) {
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

      this.player = {
        x: GAME_WIDTH / 2,
        y: GAME_HEIGHT / 2,
        radius: 18,
        speed: 280,
      };

      this.target = {
        x: 200,
        y: 180,
        radius: 12,
      };

      this.configureCanvas();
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

    reset() {
      this.score = 0;
      this.player.x = GAME_WIDTH / 2;
      this.player.y = GAME_HEIGHT / 2;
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

      // Player movement vector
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

      this.player.x += dx * this.player.speed * dt;
      this.player.y += dy * this.player.speed * dt;

      // Clamp player within canvas bounds
      const r = this.player.radius;
      this.player.x = Math.max(r, Math.min(GAME_WIDTH - r, this.player.x));
      this.player.y = Math.max(r, Math.min(GAME_HEIGHT - r, this.player.y));

      // Simple circle-circle collision with collectible target
      const distX = this.player.x - this.target.x;
      const distY = this.player.y - this.target.y;
      const hitDist = this.player.radius + this.target.radius;

      if (distX * distX + distY * distY <= hitDist * hitDist) {
        this.score += 1;
        if (this.score > this.bestScore) {
          this.bestScore = this.score;
          localStorage.setItem("canvas_starter_best", String(this.bestScore));
        }
        this.syncHud();
        this.spawnTarget();
      }
    }

    render(ctx) {
      // Background
      ctx.fillStyle = "#0b1120";
      ctx.fillRect(0, 0, GAME_WIDTH, GAME_HEIGHT);

      this.renderGrid(ctx);
      this.renderTarget(ctx);
      this.renderPlayer(ctx);

      if (this.state === GameState.PAUSED) {
        this.renderOverlay(ctx, "PAUSED", "Press P or Escape to resume");
      } else if (this.state === GameState.GAME_OVER) {
        this.renderOverlay(ctx, "GAME OVER", "Press Enter or Space to restart");
      }
    }

    renderGrid(ctx) {
      const step = 40;
      ctx.strokeStyle = "rgba(148, 163, 184, 0.08)";
      ctx.lineWidth = 1;

      ctx.beginPath();
      for (let x = step; x < GAME_WIDTH; x += step) {
        ctx.moveTo(x, 0);
        ctx.lineTo(x, GAME_HEIGHT);
      }
      for (let y = step; y < GAME_HEIGHT; y += step) {
        ctx.moveTo(0, y);
        ctx.lineTo(GAME_WIDTH, y);
      }
      ctx.stroke();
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
      ctx.save();
      ctx.fillStyle = "#38bdf8";
      ctx.shadowColor = "rgba(56, 189, 248, 0.6)";
      ctx.shadowBlur = 16;
      ctx.beginPath();
      ctx.arc(this.player.x, this.player.y, this.player.radius, 0, Math.PI * 2);
      ctx.fill();

      ctx.lineWidth = 3;
      ctx.strokeStyle = "#e0f2fe";
      ctx.stroke();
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
