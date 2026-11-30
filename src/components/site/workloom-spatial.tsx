"use client";

import { useEffect, useRef, type PointerEvent } from "react";
import { createInstrument, type InstrumentPose } from "./workloom-instrument";

type Props = Omit<InstrumentPose, "separation"> & {
  exploded: boolean;
  moving: boolean;
  onAngle: (angle: number) => void;
  onReady: (ready: boolean) => void;
};

export function WorkloomSpatial({ activeThread, progress, outcome, angle, exploded, moving, onAngle, onReady }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const pose = useRef({ activeThread, progress, outcome, angle, exploded, moving });
  const refresh = useRef<(() => void) | null>(null);
  const drag = useRef<{ id: number; x: number; angle: number } | null>(null);

  useEffect(() => {
    pose.current = { activeThread, progress, outcome, angle, exploded, moving };
    refresh.current?.();
  }, [activeThread, progress, outcome, angle, exploded, moving]);

  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    let frame = 0;
    let visible = false;
    let lost = false;
    let instrument: ReturnType<typeof createInstrument> = null;
    function unavailable() {
      lost = true;
      cancelAnimationFrame(frame);
      onReady(false);
    }
    try {
      instrument = createInstrument(element, unavailable);
    } catch {
      unavailable();
      return;
    }
    if (!instrument) {
      unavailable();
      return;
    }
    let phase = 0;
    let separation = pose.current.exploded ? 1 : 0;
    let last = 0;
    let angle = pose.current.angle;

    function draw() {
      const { activeThread, progress, outcome } = pose.current;
      instrument?.draw({ angle, activeThread, progress, outcome, separation }, phase);
    }

    function tick(now: number) {
      const delta = last ? Math.min((now - last) / 1000, 0.1) : 0;
      last = now;
      const target = pose.current.exploded ? 1 : 0;
      separation += (target - separation) * (1 - Math.exp(-6.5 * delta));
      angle += (pose.current.angle - angle) * (1 - Math.exp(-14 * delta));
      phase = (phase + delta * Math.PI / 6) % (Math.PI * 2);
      draw();
      frame = requestAnimationFrame(tick);
    }

    function sync() {
      if (lost) return;
      const animate = pose.current.moving && visible && !document.hidden;
      if (!animate) {
        cancelAnimationFrame(frame);
        frame = 0;
        last = 0;
        separation = pose.current.exploded ? 1 : 0;
        angle = pose.current.angle;
      }
      if (visible && !document.hidden && !animate) draw();
      if (animate && !frame) frame = requestAnimationFrame(tick);
    }

    const observer = new IntersectionObserver(([entry]) => {
      visible = entry?.isIntersecting ?? false;
      sync();
    });
    observer.observe(element);
    document.addEventListener("visibilitychange", sync);
    refresh.current = sync;
    draw();
    onReady(true);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", sync);
      cancelAnimationFrame(frame);
      refresh.current = null;
      instrument.dispose();
    };
  }, [onReady]);

  function startDrag(event: PointerEvent<HTMLCanvasElement>) {
    if (!event.isPrimary || event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { id: event.pointerId, x: event.clientX, angle };
  }

  function rotate(event: PointerEvent<HTMLCanvasElement>) {
    const start = drag.current;
    if (start && event.pointerId === start.id) onAngle(start.angle + (event.clientX - start.x) / 165);
  }

  return (
    <canvas ref={canvas} className="workloom-webgl" aria-hidden="true"
      onPointerDown={startDrag} onPointerMove={rotate}
      onLostPointerCapture={() => { drag.current = null; }} />
  );
}
