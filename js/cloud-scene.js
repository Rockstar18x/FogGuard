(function () {
  "use strict";

  const PALETTES = {
    low: ["34, 227, 255", "46, 245, 165", "129, 140, 248"],
    moderate: ["255, 204, 51", "34, 227, 255", "167, 139, 250"],
    high: ["255, 138, 61", "255, 204, 51", "255, 85, 119"],
    "very-high": ["255, 85, 119", "255, 138, 61", "168, 85, 247"]
  };

  function initCloudScene() {
    const canvas = document.getElementById("cloud-scene");
    if (!canvas || !canvas.getContext) {
      return;
    }

    const ctx = canvas.getContext("2d");
    const prefersReducedMotion =
      window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let width = 0;
    let height = 0;
    let animationFrameId = null;

    const state = {
      riskScore: 30,
      riskLevel: "low",
      humidity: 60,
      windSpeed: 8,
      precipitation: 0,
      mouseX: 0.5,
      mouseY: 0.5
    };

    const mistPuffs = [
      { x: 0.14, y: 0.2, r: 340, baseSpeed: 0.00022, alpha: 0.15, paletteIdx: 0, parallax: 22 },
      { x: 0.78, y: 0.16, r: 390, baseSpeed: 0.00016, alpha: 0.14, paletteIdx: 1, parallax: -18 },
      { x: 0.48, y: 0.5, r: 440, baseSpeed: 0.00018, alpha: 0.12, paletteIdx: 2, parallax: 16 },
      { x: 0.86, y: 0.76, r: 360, baseSpeed: 0.00013, alpha: 0.13, paletteIdx: 0, parallax: -24 },
      { x: 0.18, y: 0.82, r: 400, baseSpeed: 0.00017, alpha: 0.12, paletteIdx: 1, parallax: 20 },
      { x: 0.56, y: 0.88, r: 320, baseSpeed: 0.00024, alpha: 0.11, paletteIdx: 2, parallax: -14 }
    ];

    const particles = Array.from({ length: 48 }, () => ({
      x: Math.random(),
      y: Math.random(),
      size: 0.9 + Math.random() * 2.1,
      driftX: 0.00018 + Math.random() * 0.00045,
      driftY: (Math.random() - 0.5) * 0.00018,
      alpha: 0.12 + Math.random() * 0.35
    }));

    function resizeCanvas() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function drawFrame() {
      ctx.clearRect(0, 0, width, height);

      const palette = PALETTES[state.riskLevel] || PALETTES.low;
      const densityBoost = 0.8 + (Math.min(100, Math.max(0, state.riskScore)) / 100) * 0.95;
      const px = (state.mouseX - 0.5) * 2;
      const py = (state.mouseY - 0.5) * 2;

      // Subtle atmospheric grid glow
      mistPuffs.forEach((puff) => {
        const cx = puff.x * width + px * puff.parallax;
        const cy = puff.y * height + py * puff.parallax;
        const radius = puff.r * (0.9 + densityBoost * 0.18);
        const rgb = palette[puff.paletteIdx % palette.length];
        const alpha = Math.min(0.28, puff.alpha * densityBoost);

        const gradient = ctx.createRadialGradient(cx, cy, radius * 0.08, cx, cy, radius);
        gradient.addColorStop(0, `rgba(${rgb}, ${alpha.toFixed(3)})`);
        gradient.addColorStop(1, `rgba(${rgb}, 0)`);

        ctx.fillStyle = gradient;
        ctx.beginPath();
        ctx.arc(cx, cy, radius, 0, Math.PI * 2);
        ctx.fill();
      });

      // Condensation droplets / mist motes
      const particleColor = palette[0];
      const humidityFactor = 0.4 + ((state.humidity || 50) / 100) * 0.9;
      const isRaining = (state.precipitation || 0) > 0.1;

      particles.forEach((p) => {
        const x = p.x * width;
        const y = p.y * height;
        const a = Math.min(0.55, p.alpha * humidityFactor);

        if (isRaining) {
          ctx.strokeStyle = `rgba(${particleColor}, ${(a * 0.9).toFixed(3)})`;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(x + 3, y + 12);
          ctx.stroke();
        } else {
          ctx.fillStyle = `rgba(${particleColor}, ${a.toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(x, y, p.size, 0, Math.PI * 2);
          ctx.fill();
        }
      });
    }

    function animate() {
      if (!document.hidden) {
        const windMultiplier = 0.55 + Math.min(3.5, (state.windSpeed || 8) / 12);
        const isRaining = (state.precipitation || 0) > 0.1;

        mistPuffs.forEach((puff) => {
          puff.x += puff.baseSpeed * windMultiplier;
          if (puff.x > 1.32) {
            puff.x = -0.32;
          }
        });

        particles.forEach((p) => {
          p.x += p.driftX * windMultiplier;
          p.y += isRaining ? 0.009 + p.size * 0.003 : p.driftY;
          if (p.x > 1.05) p.x = -0.05;
          if (p.y > 1.05) p.y = -0.05;
          if (p.y < -0.05) p.y = 1.05;
        });

        drawFrame();
      }
      animationFrameId = window.requestAnimationFrame(animate);
    }

    resizeCanvas();
    drawFrame();

    window.addEventListener("resize", () => {
      resizeCanvas();
      drawFrame();
    });

    if (!prefersReducedMotion) {
      window.addEventListener(
        "pointermove",
        (event) => {
          if (width > 0 && height > 0) {
            state.mouseX = event.clientX / width;
            state.mouseY = event.clientY / height;
          }
        },
        { passive: true }
      );
      animationFrameId = window.requestAnimationFrame(animate);
    }

    window.addEventListener("beforeunload", () => {
      if (animationFrameId !== null) {
        window.cancelAnimationFrame(animationFrameId);
      }
    });

    window.FogGuardCloudScene = {
      setConditions(next = {}) {
        if (typeof next.riskScore === "number") state.riskScore = next.riskScore;
        if (typeof next.riskLevel === "string" && PALETTES[next.riskLevel]) {
          state.riskLevel = next.riskLevel;
        }
        if (typeof next.humidity === "number") state.humidity = next.humidity;
        if (typeof next.windSpeed === "number") state.windSpeed = next.windSpeed;
        if (typeof next.precipitation === "number") state.precipitation = next.precipitation;
        drawFrame();
      }
    };
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initCloudScene);
  } else {
    initCloudScene();
  }
})();
