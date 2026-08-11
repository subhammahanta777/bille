"use client";

import * as React from "react";

import type { Globe } from "cobe";

import styles from "./landing-options.module.css";

type WorldVariant = "aura" | "rose" | "bloom" | "halo";
type Point = [name: string, value: string, latitude: number, longitude: number, bar: number];

const DATA: Record<WorldVariant, { total: string; label: string; points: Point[] }> = {
  aura: { total: "$48.9k", label: "open across 7 markets", points: [["London", "$12.4k", 51.5, -.1, 86], ["New York", "$9.8k", 40.7, -74, 68], ["Mumbai", "$7.2k", 19.1, 72.9, 52], ["Singapore", "$5.4k", 1.35, 103.8, 39]] },
  rose: { total: "18", label: "invoices moving", points: [["London", "7 paid", 51.5, -.1, 82], ["Berlin", "4 paid", 52.5, 13.4, 64], ["Toronto", "3 due", 43.7, -79.4, 45], ["Sydney", "2 due", -33.9, 151.2, 29]] },
  bloom: { total: "£28.6k", label: "settled this month", points: [["UK", "£14.2k", 54, -2, 90], ["Europe", "£8.4k", 50, 12, 62], ["US", "£4.1k", 39, -98, 43], ["APAC", "£1.9k", 8, 108, 24]] },
  halo: { total: "96%", label: "on-time collection", points: [["UK", "98%", 54, -2, 94], ["Europe", "96%", 50, 12, 74], ["APAC", "94%", 8, 108, 60], ["US", "91%", 39, -98, 36]] },
};

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

export function shortestTurn(current: number, target: number, amount: number) {
  let delta = (target - current) % (Math.PI * 2);
  if (delta > Math.PI) delta -= Math.PI * 2;
  if (delta < -Math.PI) delta += Math.PI * 2;
  return delta * amount;
}

export function InteractiveWorld({ variant }: { variant: WorldVariant }) {
  const canvasRef = React.useRef<HTMLCanvasElement>(null);
  const frameRef = React.useRef<HTMLDivElement>(null);
  const phi = React.useRef(0);
  const theta = React.useRef(.2);
  const dragging = React.useRef(false);
  const pointer = React.useRef<[number, number] | null>(null);
  const focus = React.useRef<[number, number] | null>(null);
  const data = DATA[variant];

  React.useEffect(() => {
    const canvas = canvasRef.current;
    const frame = frameRef.current;
    if (!canvas || !frame) return;

    let disposed = false;
    let visible = false;
    let globe: Globe | null = null;
    let animationFrame = 0;
    let size = 400;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const draw = () => {
      if (disposed || !visible || !globe) {
        animationFrame = 0;
        return;
      }

      if (!dragging.current && focus.current) {
        const [latitude, longitude] = focus.current;
        const targetPhi = Math.PI * 1.5 - longitude * Math.PI / 180;
        const targetTheta = clamp(latitude * Math.PI / 180, -.9, .9);
        if (reducedMotion) {
          phi.current = targetPhi;
          theta.current = targetTheta;
        } else {
          phi.current += shortestTurn(phi.current, targetPhi, .09);
          theta.current += (targetTheta - theta.current) * .09;
        }
      } else if (!dragging.current && !reducedMotion) {
        phi.current += .0045;
        theta.current += (.2 - theta.current) * .04;
      }

      const pixelRatio = Math.min(window.devicePixelRatio || 1, 1.5);
      globe.update({ phi: phi.current, theta: theta.current, width: size * pixelRatio, height: size * pixelRatio });
      animationFrame = requestAnimationFrame(draw);
    };

    const startDrawing = () => {
      if (!animationFrame && globe && visible) animationFrame = requestAnimationFrame(draw);
    };

    const setup = async () => {
      const { default: createGlobe } = await import("cobe");
      if (disposed) return;
      const pixelRatio = Math.min(window.devicePixelRatio || 1, 1.5);
      size = Math.max(240, Math.floor(frame.clientWidth));
      globe = createGlobe(canvas, {
        width: size * pixelRatio,
        height: size * pixelRatio,
        phi: phi.current,
        theta: theta.current,
        devicePixelRatio: pixelRatio,
        dark: 0,
        diffuse: 1.15,
        mapSamples: 12000,
        mapBrightness: 2.4,
        mapBaseBrightness: .08,
        baseColor: [.96, .96, .97],
        markerColor: [0, .4, .8],
        glowColor: [.82, .88, .98],
        arcColor: [0, .4, .8],
        arcWidth: .65,
        arcHeight: .12,
        markerElevation: .035,
        markers: data.points.map(([, , latitude, longitude], index) => ({ id: `point-${index}`, location: [latitude, longitude], size: .06 })),
        arcs: data.points.slice(1).map(([, , latitude, longitude], index) => ({ id: `arc-${index}`, from: [data.points[0][2], data.points[0][3]], to: [latitude, longitude] })),
      });
      startDrawing();
    };

    const intersection = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible) startDrawing();
    }, { rootMargin: "500px", threshold: .01 });
    intersection.observe(frame);

    const resize = new ResizeObserver(() => {
      size = Math.max(240, Math.floor(frame.clientWidth));
    });
    resize.observe(frame);
    void setup();

    return () => {
      disposed = true;
      intersection.disconnect();
      resize.disconnect();
      cancelAnimationFrame(animationFrame);
      globe?.destroy();
    };
  }, [data.points]);

  return (
    <figure className={`${styles.world} ${styles[`world-${variant}`]}`}>
      <figcaption><span>Open receivables</span><strong>{data.total}</strong><small>{data.label}</small></figcaption>
      <div className={styles.worldBody}>
        <div ref={frameRef} className={styles.globeFrame}>
          <canvas
            ref={canvasRef}
            className={styles.globeCanvas}
            onPointerDown={(event) => {
              dragging.current = true;
              pointer.current = [event.clientX, event.clientY];
              event.currentTarget.dataset.dragging = "true";
              event.currentTarget.setPointerCapture(event.pointerId);
            }}
            onPointerMove={(event) => {
              if (!dragging.current || !pointer.current) return;
              phi.current += (event.clientX - pointer.current[0]) * .006;
              theta.current = clamp(theta.current + (event.clientY - pointer.current[1]) * .006, -.9, .9);
              pointer.current = [event.clientX, event.clientY];
            }}
            onPointerUp={(event) => {
              dragging.current = false;
              pointer.current = null;
              delete event.currentTarget.dataset.dragging;
              event.currentTarget.releasePointerCapture(event.pointerId);
            }}
            onPointerCancel={(event) => {
              dragging.current = false;
              pointer.current = null;
              delete event.currentTarget.dataset.dragging;
            }}
            onKeyDown={(event) => {
              if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return;
              event.preventDefault();
              focus.current = null;
              if (event.key === "ArrowLeft") phi.current -= .18;
              if (event.key === "ArrowRight") phi.current += .18;
              if (event.key === "ArrowUp") theta.current = clamp(theta.current + .12, -.9, .9);
              if (event.key === "ArrowDown") theta.current = clamp(theta.current - .12, -.9, .9);
            }}
            tabIndex={0}
            aria-label="Interactive receivables globe. Drag it or use the arrow keys to rotate."
          />
        </div>
        <ol className={styles.worldBars}>
          {data.points.map(([name, value, latitude, longitude, bar]) => (
            <li key={name} onPointerEnter={() => { focus.current = [latitude, longitude]; }} onPointerLeave={() => { focus.current = null; }}>
              <button onFocus={() => { focus.current = [latitude, longitude]; }} onBlur={() => { focus.current = null; }}><span>{name}</span><b>{value}</b></button>
              <i style={{ width: `${bar}%` }} />
            </li>
          ))}
        </ol>
      </div>
    </figure>
  );
}
