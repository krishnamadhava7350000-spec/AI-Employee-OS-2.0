"use client";

import { useEffect, useRef, useState } from "react";

/**
 * The Workloom: an open, folded frame holding tensioned threads.
 * Each thread is a channel; threads meet at a policy gate and settle into
 * embossed receipt tiles. Drawn with plain canvas geometry so the landing
 * page carries no 3D runtime, and no text is baked into the canvas.
 */

const INK = "#111b20";
const TEAL = "#1a5757";
const COPPER = "#b46d42";
const JADE = "#80d6ac";
const NEUTRAL = "#758388";
const PORCELAIN = "#f3f1e9";

const THREAD_COUNT = 5;

type Point = readonly [number, number];

function cubic(p0: Point, p1: Point, p2: Point, p3: Point, t: number): Point {
  const u = 1 - t;
  return [
    u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
    u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1],
  ];
}

function chamfer(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, c: number) {
  ctx.beginPath();
  ctx.moveTo(x + c, y);
  ctx.lineTo(x + w - c, y);
  ctx.lineTo(x + w, y + c);
  ctx.lineTo(x + w, y + h - c);
  ctx.lineTo(x + w - c, y + h);
  ctx.lineTo(x + c, y + h);
  ctx.lineTo(x, y + h - c);
  ctx.lineTo(x, y + c);
  ctx.closePath();
}

function threadPath(ctx: CanvasRenderingContext2D, y: number, w: number, h: number, toGate: boolean) {
  if (toGate) {
    ctx.moveTo(0.07 * w, y);
    ctx.bezierCurveTo(0.2 * w, y - 0.045 * h, 0.3 * w, y + 0.045 * h, 0.4 * w, y);
  } else {
    ctx.moveTo(0.53 * w, y);
    ctx.bezierCurveTo(0.68 * w, y + 0.05 * h, 0.78 * w, y - 0.03 * h, 0.875 * w, y);
  }
}

export function WorkloomScene({
  activeThread = 2,
  progress = 0,
  outcome = null,
  className,
}: {
  activeThread?: number;
  progress?: number;
  outcome?: "verified" | "uncertain" | null;
  className?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [size, setSize] = useState({ width: 0, height: 0, ratio: 1 });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const measure = () => {
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      setSize((previous) =>
        previous.width === width && previous.height === height && previous.ratio === ratio
          ? previous
          : { width, height, ratio },
      );
    };
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(canvas);
    window.addEventListener("resize", measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    const { width, height, ratio } = size;
    if (!canvas || !width || !height) return;
    const pixelWidth = Math.round(width * ratio);
    const pixelHeight = Math.round(height * ratio);
    if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
    if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    if (!canvas.dataset.rendered) canvas.dataset.rendered = "true";
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const w = width;
    const h = height;
    const rows = Array.from({ length: THREAD_COUNT }, (_, index) => 0.22 * h + index * (0.14 * h));
    const firstY = rows[0] ?? 0.22 * h;
    const lastY = rows[rows.length - 1] ?? firstY;

    // Folded frame — an asymmetric ribbon that holds the threads.
    ctx.lineCap = "round";
    for (const [offset, alpha, weight] of [[7, 0.28, 1.4], [0, 0.9, 2.6]] as const) {
      ctx.beginPath();
      ctx.moveTo(0.035 * w, 0.135 * h + offset * 0.4);
      ctx.quadraticCurveTo(0.46 * w, 0.035 * h + offset, 0.965 * w, 0.115 * h + offset * 0.4);
      ctx.lineTo(0.965 * w, 0.9 * h + offset * 0.2);
      ctx.strokeStyle = COPPER;
      ctx.globalAlpha = alpha;
      ctx.lineWidth = weight;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // Etched route marks along the base ribbon.
    ctx.strokeStyle = NEUTRAL;
    ctx.globalAlpha = 0.35;
    ctx.lineWidth = 1;
    for (let i = 0; i < 12; i += 1) {
      const x = 0.06 * w + i * 0.075 * w;
      ctx.beginPath();
      ctx.moveTo(x, 0.955 * h);
      ctx.lineTo(x, 0.93 * h);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // Policy gate.
    const gateW = 0.115 * w;
    const gateX = 0.445 * w;
    const gateY = firstY - 0.075 * h;
    const gateH = lastY - firstY + 0.15 * h;
    chamfer(ctx, gateX, gateY, gateW, gateH, 10);
    ctx.fillStyle = "rgba(26, 87, 87, 0.07)";
    ctx.fill();
    ctx.strokeStyle = TEAL;
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(gateX + 0.022 * w, gateY + gateH / 2);
    ctx.lineTo(gateX + gateW - 0.022 * w, gateY + gateH / 2);
    ctx.strokeStyle = NEUTRAL;
    ctx.globalAlpha = 0.5;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.globalAlpha = 1;

    const outcomeColor = outcome === "verified" ? JADE : COPPER;
    rows.forEach((y, index) => {
      const isActive = index === activeThread;
      const hasOutcome = isActive && outcome !== null;

      // Thread into the gate.
      ctx.beginPath();
      threadPath(ctx, y, w, h, true);
      ctx.strokeStyle = isActive ? TEAL : NEUTRAL;
      ctx.globalAlpha = isActive ? 0.85 : 0.32;
      ctx.lineWidth = isActive ? 1.8 : 1;
      ctx.stroke();

      // Thread out of the gate.
      ctx.beginPath();
      threadPath(ctx, y, w, h, false);
      ctx.strokeStyle = hasOutcome ? outcomeColor : isActive ? TEAL : NEUTRAL;
      ctx.globalAlpha = isActive ? 0.85 : 0.32;
      ctx.lineWidth = isActive ? 1.8 : 1;
      ctx.stroke();
      ctx.globalAlpha = 1;

      // Receipt tile.
      const tileW = 0.075 * w;
      const tileH = 0.058 * h;
      const tileX = 0.885 * w;
      const tileY = y - tileH / 2;
      chamfer(ctx, tileX, tileY, tileW, tileH, 5);
      ctx.fillStyle = hasOutcome ? outcomeColor : PORCELAIN;
      ctx.globalAlpha = isActive ? 1 : 0.72;
      ctx.fill();
      ctx.strokeStyle = hasOutcome && outcome === "verified" ? TEAL : INK;
      ctx.lineWidth = isActive ? 1.2 : 0.8;
      ctx.globalAlpha = isActive ? 1 : 0.45;
      ctx.stroke();
      ctx.globalAlpha = 1;

      if (isActive && outcome === "verified") {
        // Embossed tick — a shape, not a glyph.
        ctx.beginPath();
        ctx.moveTo(tileX + tileW * 0.28, tileY + tileH * 0.52);
        ctx.lineTo(tileX + tileW * 0.45, tileY + tileH * 0.7);
        ctx.lineTo(tileX + tileW * 0.74, tileY + tileH * 0.3);
        ctx.strokeStyle = INK;
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }
    });

    // Travelling pulse.
    if (progress > 0 && progress < 1) {
      const y = rows[Math.min(activeThread, THREAD_COUNT - 1)] ?? firstY;
      let point: Point;
      if (progress <= 0.5) {
        point = cubic(
          [0.07 * w, y],
          [0.2 * w, y - 0.045 * h],
          [0.3 * w, y + 0.045 * h],
          [0.4 * w, y],
          progress / 0.5,
        );
      } else if (progress <= 0.95) {
        point = cubic(
          [0.53 * w, y],
          [0.68 * w, y + 0.05 * h],
          [0.78 * w, y - 0.03 * h],
          [0.875 * w, y],
          (progress - 0.5) / 0.45,
        );
      } else {
        point = [0.885 * w + 0.0375 * w, y];
      }

      ctx.save();
      ctx.shadowColor = "rgba(26, 87, 87, 0.45)";
      ctx.shadowBlur = 14;
      ctx.beginPath();
      ctx.arc(point[0], point[1], 4.5, 0, Math.PI * 2);
      ctx.fillStyle = TEAL;
      ctx.fill();
      ctx.restore();
    }
  }, [activeThread, outcome, progress, size]);

  return <canvas ref={canvasRef} className={className} aria-hidden="true" role="presentation" />;
}
