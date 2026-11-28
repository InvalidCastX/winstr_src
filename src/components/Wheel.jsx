import { forwardRef, useEffect, useImperativeHandle, useRef, useCallback } from "react";
export const colorFor = (pk) => `hsl(${parseInt(pk.slice(0, 6), 16) % 360} 85% 62%)`;
const TAU = Math.PI * 2;
const wheelColors = ["#7dd3fc", "#86efac", "#facc15", "#c4b5fd", "#fda4af", "#67e8f9", "#fdba74", "#d8b4fe"];

// Visual only. The winner is computed before spinTo() is called; the animation just lands on that slice.
const Wheel = forwardRef(function Wheel({ slices, highlight, onSpin, spinning }, ref) {
  const cv = useRef(), rot = useRef(0), raf = useRef();
  const total = slices.reduce((s, x) => s + x.points, 0);
  const draw = useCallback(() => {
    const c = cv.current; if (!c) return; const ctx = c.getContext("2d"), S = c.width, R = S / 2 - 8;
    ctx.clearRect(0, 0, S, S); ctx.save(); ctx.translate(S / 2, S / 2);
    ctx.beginPath(); ctx.arc(0, 0, R + 5, 0, TAU); ctx.fillStyle = "#ffffff"; ctx.fill();
    ctx.beginPath(); ctx.arc(0, 0, R + 1, 0, TAU); ctx.strokeStyle = "#94a3b8"; ctx.lineWidth = 3; ctx.stroke();
    if (!total) { ctx.fillStyle = "#1c2444"; ctx.beginPath(); ctx.arc(0, 0, R, 0, TAU); ctx.fill(); ctx.fillStyle = "#8b93b8"; ctx.font = "28px sans-serif"; ctx.textAlign = "center"; ctx.fillText("No qualified entries", 0, 8); ctx.restore(); return; }
    let a = rot.current;
    for (let index = 0; index < slices.length; index++) {
      const s = slices[index];
      const w = (s.points / total) * TAU;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, R, a, a + w); ctx.closePath();
      ctx.fillStyle = wheelColors[index % wheelColors.length]; ctx.fill();
      ctx.lineWidth = s.pubkey === highlight ? 9 : 1.5; ctx.strokeStyle = s.pubkey === highlight ? "#111827" : "#64748b"; ctx.stroke();
      const innerTextRadius = 76;
      const outerTextRadius = R - 24;
      const radialDistance = (innerTextRadius + outerTextRadius) / 2;
      const arcWidth = w * radialDistance;
      const mid = a + w / 2;
      const maxTextWidth = outerTextRadius - innerTextRadius;
      let fontSize = Math.min(42, arcWidth * 0.52);
      ctx.font = `400 ${fontSize}px "Open Sans", Arial, sans-serif`;
      const textWidth = ctx.measureText(s.label).width;
      if (textWidth > maxTextWidth) fontSize *= maxTextWidth / textWidth;
      ctx.font = `400 ${fontSize}px "Open Sans", Arial, sans-serif`;
      ctx.save();
      ctx.translate(Math.cos(mid) * radialDistance, Math.sin(mid) * radialDistance);
      ctx.rotate(mid);
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "#111827";
      ctx.fillText(s.label, 0, 0, maxTextWidth);
      ctx.restore();
      a += w;
    }
    ctx.beginPath(); ctx.arc(0, 0, 52, 0, TAU); ctx.fillStyle = "#ffffff"; ctx.fill(); ctx.strokeStyle = "#111827"; ctx.lineWidth = 5; ctx.stroke();
    ctx.fillStyle = "#111827"; ctx.font = "900 20px Inter, Arial, sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText("SPIN", 0, 1);
    ctx.restore();
  }, [slices, highlight, total]);
  useEffect(draw, [draw]);
  useEffect(() => {
    let active = true;
    document.fonts.ready.then(() => { if (active) draw(); });
    return () => { active = false; };
  }, [draw]);
  useImperativeHandle(ref, () => ({
    spinTo(pk, done, onTick) {
      let a = 0; for (const s of slices) { const w = (s.points / total) * TAU; if (s.pubkey === pk) { a += w / 2; break; } a += w; }
      const start = rot.current, delta = ((((-Math.PI / 2 - a - start) % TAU) + TAU) % TAU) + 6 * TAU, t0 = performance.now(), D = 6500;
      const tickAngle = TAU / Math.max(slices.length, 1);
      let lastTickIndex = Math.floor(start / tickAngle), lastTickAt = -Infinity;
      cancelAnimationFrame(raf.current);
      const step = (t) => {
        const k = Math.min(1, (t - t0) / D);
        rot.current = start + delta * (1 - Math.pow(1 - k, 4));
        const tickIndex = Math.floor(rot.current / tickAngle);
        if (tickIndex !== lastTickIndex) {
          if (t - lastTickAt >= 45) { onTick?.(); lastTickAt = t; }
          lastTickIndex = tickIndex;
        }
        draw();
        k < 1 ? (raf.current = requestAnimationFrame(step)) : done?.();
      };
      raf.current = requestAnimationFrame(step);
    },
  }));
  return (
    <div className="relative mx-auto w-full max-w-[560px] aspect-square">
      <div className="absolute left-1/2 -top-2 z-10 -translate-x-1/2">
        <div className="h-12 w-8 rounded-b-full bg-indigo-600 drop-shadow-[0_4px_8px_rgba(79,70,229,.28)] [clip-path:polygon(0_0,100%_0,50%_100%)]" aria-hidden />
      </div>
      <canvas
        ref={cv}
        width={900}
        height={900}
        className={"w-full h-full rounded-full shadow-[0_0_80px_#7c3aed55] " + (onSpin && !spinning ? "cursor-pointer" : "")}
        role="button"
        tabIndex={0}
        aria-label="Giveaway wheel. Tap to pick a winner."
        onClick={() => { if (!spinning) onSpin?.(); }}
        onKeyDown={(event) => {
          if (!spinning && (event.key === "Enter" || event.key === " ")) {
            event.preventDefault();
            onSpin?.();
          }
        }}
      />
    </div>
  );
});
export default Wheel;
