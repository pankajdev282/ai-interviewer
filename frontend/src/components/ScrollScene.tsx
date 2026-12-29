import { useEffect, useRef } from "react";

interface Particle {
  theta: number;
  phi: number;
  radius: number;
  speed: number;
  size: number;
  hue: number;
  layer: number;
}

/**
 * Full-viewport fixed 3D-projected Canvas motion scene driven by scroll progress
 * and pointer position. Morphs continuously from:
 *  - Hero (0–0.30): Rotating geodesic sound-orb + orbiting rings
 *  - How it works (0.30–0.65): Flowing 3D double-helix waveform ribbon
 *  - Benefits / CTA (0.65–1.0): Deep fly-through starfield + horizon ring
 */
export function ScrollScene() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const prefersReducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;

    let width = (canvas.width = window.innerWidth);
    let height = (canvas.height = window.innerHeight);
    let rafId = 0;
    let targetScroll = 0;
    let smoothScroll = 0;
    let targetMouseX = 0;
    let targetMouseY = 0;
    let smoothMouseX = 0;
    let smoothMouseY = 0;
    let time = 0;

    // Generate deterministic 3D particles for the orb / helix / tunnel
    const COUNT = 260;
    const particles: Particle[] = [];
    for (let i = 0; i < COUNT; i++) {
      const goldenAngle = Math.PI * (3 - Math.sqrt(5));
      const y = 1 - (i / (COUNT - 1)) * 2;
      const phi = Math.acos(Math.max(-1, Math.min(1, y)));
      const theta = goldenAngle * i;
      particles.push({
        theta,
        phi,
        radius: 0.9 + (i % 7) * 0.03,
        speed: 0.4 + (i % 11) * 0.05,
        size: 1.2 + (i % 5) * 0.45,
        hue: i % 3 === 0 ? 204 : i % 3 === 1 ? 195 : 216, // cool ice-blue, sky-cyan, silver-blue
        layer: i % 3,
      });
    }

    const onResize = () => {
      width = canvas.width = window.innerWidth;
      height = canvas.height = window.innerHeight;
    };

    const onScroll = () => {
      const maxScroll = Math.max(
        1,
        document.documentElement.scrollHeight - window.innerHeight
      );
      targetScroll = Math.max(0, Math.min(1, window.scrollY / maxScroll));
    };

    const onPointerMove = (e: PointerEvent) => {
      targetMouseX = (e.clientX / window.innerWidth - 0.5) * 2;
      targetMouseY = (e.clientY / window.innerHeight - 0.5) * 2;
    };

    window.addEventListener("resize", onResize);
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    onScroll();

    const project = (x: number, y: number, z: number, fov: number) => {
      const viewerDist = 640;
      const scale = fov / (viewerDist + z);
      return {
        sx: width * 0.5 + x * scale,
        sy: height * 0.5 + y * scale,
        scale,
        z,
      };
    };

    const render = () => {
      if (!prefersReducedMotion) {
        time += 0.012;
      }
      smoothScroll += (targetScroll - smoothScroll) * 0.06;
      smoothMouseX += (targetMouseX - smoothMouseX) * 0.05;
      smoothMouseY += (targetMouseY - smoothMouseY) * 0.05;

      // Clear with deep cool black canvas
      ctx.fillStyle = "#070a0f";
      ctx.fillRect(0, 0, width, height);

      // Subtle cool light-blue atmospheric washes that shift with scroll
      const glowX = width * (0.68 - smoothScroll * 0.35 + smoothMouseX * 0.04);
      const glowY = height * (0.42 + Math.sin(smoothScroll * Math.PI) * 0.12);
      const grad1 = ctx.createRadialGradient(
        glowX,
        glowY,
        20,
        glowX,
        glowY,
        Math.max(width, height) * 0.55
      );
      grad1.addColorStop(0, "rgba(125, 211, 252, 0.22)");
      grad1.addColorStop(0.45, "rgba(56, 189, 248, 0.09)");
      grad1.addColorStop(1, "rgba(7, 10, 15, 0)");
      ctx.fillStyle = grad1;
      ctx.fillRect(0, 0, width, height);

      const grad2 = ctx.createRadialGradient(
        width * (0.2 + smoothScroll * 0.5),
        height * 0.78,
        10,
        width * (0.2 + smoothScroll * 0.5),
        height * 0.78,
        Math.max(width, height) * 0.45
      );
      grad2.addColorStop(0, "rgba(186, 230, 253, 0.11)");
      grad2.addColorStop(1, "rgba(7, 10, 15, 0)");
      ctx.fillStyle = grad2;
      ctx.fillRect(0, 0, width, height);

      // Morph weights across scroll
      const tHelix = Math.max(0, Math.min(1, (smoothScroll - 0.15) / 0.35));
      const tTunnel = Math.max(0, Math.min(1, (smoothScroll - 0.55) / 0.35));

      const baseRadius = Math.min(width, height) * 0.29;
      const fov = 560;
      const orbOffsetX = width < 900 ? 0 : (1 - tHelix) * Math.min(width * 0.19, 250);

      const rotY = time * 0.45 + smoothScroll * Math.PI * 2.2 + smoothMouseX * 0.55;
      const rotX = 0.25 + smoothMouseY * 0.35 + Math.sin(time * 0.4) * 0.12;
      const cosY = Math.cos(rotY);
      const sinY = Math.sin(rotY);
      const cosX = Math.cos(rotX);
      const sinX = Math.sin(rotX);

      // Draw orbiting wireframe 3D rings around hero orb
      const ringAlpha = Math.max(0, 1 - tHelix * 1.15);
      if (ringAlpha > 0.02) {
        for (let r = 0; r < 3; r++) {
          ctx.beginPath();
          const rad = baseRadius * (1.16 + r * 0.2);
          const tilt = (r - 1) * 0.55 + time * (r % 2 === 0 ? 0.18 : -0.14);
          for (let a = 0; a <= 90; a++) {
            const ang = (a / 90) * Math.PI * 2;
            const px = Math.cos(ang) * rad;
            const py = Math.sin(ang) * rad * Math.cos(tilt);
            const pz = Math.sin(ang) * rad * Math.sin(tilt);
            const rx = px * cosY - pz * sinY;
            const rz = px * sinY + pz * cosY;
            const ry = py * cosX - rz * sinX;
            const rz2 = py * sinX + rz * cosX;
            const p = project(rx + orbOffsetX, ry, rz2, fov);
            if (a === 0) ctx.moveTo(p.sx, p.sy);
            else ctx.lineTo(p.sx, p.sy);
          }
          ctx.strokeStyle =
            r === 1
              ? `rgba(186, 230, 253, ${0.26 * ringAlpha})`
              : `rgba(125, 211, 252, ${0.24 * ringAlpha})`;
          ctx.lineWidth = 1.1;
          ctx.stroke();
        }
      }

      // Compute morphed 3D positions for all particles
      const projected: Array<{
        sx: number;
        sy: number;
        scale: number;
        z: number;
        size: number;
        hue: number;
      }> = [];

      for (let i = 0; i < COUNT; i++) {
        const pt = particles[i];
        const norm = i / COUNT;

        // 1) Geodesic Orb position
        const pulse = 1 + Math.sin(time * 2 + pt.phi * 4) * 0.03;
        const ox = baseRadius * pt.radius * pulse * Math.sin(pt.phi) * Math.cos(pt.theta);
        const oy = baseRadius * pt.radius * pulse * Math.cos(pt.phi);
        const oz = baseRadius * pt.radius * pulse * Math.sin(pt.phi) * Math.sin(pt.theta);

        // 2) Flowing 3D Double-Helix / Soundwave Ribbon
        const strand = i % 2 === 0 ? 0 : Math.PI;
        const hAngle = norm * Math.PI * 6 + time * 1.1 + strand;
        const hx = (norm - 0.5) * width * 1.05;
        const hy = Math.sin(hAngle) * Math.min(height * 0.24, 180) + Math.cos(norm * 10 + time) * 18;
        const hz = Math.cos(hAngle) * 190;

        // 3) Deep Fly-Through Tunnel Ring
        const tAngle = norm * Math.PI * 2 + time * 0.25 + pt.layer * 0.7;
        const tRad = Math.min(width, height) * (0.28 + pt.layer * 0.19);
        const tx = Math.cos(tAngle) * tRad;
        const ty = Math.sin(tAngle) * tRad;
        const tz = (((norm * 600 + smoothScroll * 900 + time * 80) % 700) - 350);

        // Smoothly interpolate Orb -> Helix -> Tunnel
        let x = ox + (hx - ox) * tHelix;
        let y = oy + (hy - oy) * tHelix;
        let z = oz + (hz - oz) * tHelix;

        x = x + (tx - x) * tTunnel;
        y = y + (ty - y) * tTunnel;
        z = z + (tz - z) * tTunnel;

        // Apply 3D rotation
        const rx = x * cosY * (1 - tHelix * 0.75) - z * sinY * (1 - tHelix * 0.75) + x * (tHelix * 0.75);
        const rz = x * sinY * (1 - tHelix * 0.75) + z * cosY * (1 - tHelix * 0.75) + z * (tHelix * 0.75);
        const ry = y * cosX - rz * sinX * 0.35;
        const rz2 = y * sinX * 0.35 + rz * cosX;

        const p = project(rx + orbOffsetX * (1 - tTunnel), ry, rz2, fov);
        projected.push({
          ...p,
          size: pt.size,
          hue: pt.hue,
        });
      }

      // Connect nearby particles with subtle constellation lines
      ctx.lineWidth = 0.7;
      for (let i = 0; i < projected.length; i++) {
        const a = projected[i];
        const next = projected[(i + 1) % projected.length];
        const dx = a.sx - next.sx;
        const dy = a.sy - next.sy;
        const dist = Math.hypot(dx, dy);
        if (dist < 110) {
          const alpha = (1 - dist / 110) * 0.28;
          ctx.strokeStyle = `hsla(${a.hue}, 82%, 78%, ${alpha})`;
          ctx.beginPath();
          ctx.moveTo(a.sx, a.sy);
          ctx.lineTo(next.sx, next.sy);
          ctx.stroke();
        }
      }

      // Sort back-to-front and render luminous cool-light particles
      projected.sort((a, b) => b.z - a.z);
      for (const p of projected) {
        const depthAlpha = Math.max(0.18, Math.min(0.95, 0.58 - p.z / 760));
        const rad = Math.max(0.9, p.size * p.scale * 1.45);
        ctx.beginPath();
        ctx.arc(p.sx, p.sy, rad, 0, Math.PI * 2);
        ctx.fillStyle = `hsla(${p.hue}, 88%, 76%, ${depthAlpha})`;
        ctx.fill();
      }

      // Subtle horizon progress ring at bottom during final section
      if (tTunnel > 0.05) {
        ctx.beginPath();
        ctx.ellipse(
          width * 0.5,
          height * 0.88,
          width * 0.42,
          height * 0.09,
          0,
          0,
          Math.PI * 2
        );
        ctx.strokeStyle = `rgba(125, 211, 252, ${0.26 * tTunnel})`;
        ctx.lineWidth = 1.25;
        ctx.stroke();
      }

      rafId = window.requestAnimationFrame(render);
    };

    rafId = window.requestAnimationFrame(render);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("pointermove", onPointerMove);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 h-full w-full"
    />
  );
}
