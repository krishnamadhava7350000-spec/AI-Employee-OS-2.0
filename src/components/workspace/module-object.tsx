"use client";

import Image from "next/image";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, type PointerEvent } from "react";
import { moduleFromPath, moduleNames, type WorkspaceModule } from "./modules";
import type { createModuleModel } from "./module-model";

export function ModuleIcon({ href, children }: { href: string; children?: React.ReactNode }) {
  return (
    <span className="module-icon" aria-hidden="true">
      <Image unoptimized width={72} height={72} src={`/art/workspace/${moduleFromPath(href)}-icon.webp`} alt="" />
      {children}
    </span>
  );
}

function Turntable({ section, shortcuts }: { section: WorkspaceModule; shortcuts: boolean }) {
  const router = useRouter();
  const face = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [mode, setMode] = useState<"poster" | "live" | "views">("poster");
  const pick = useRef<NonNullable<ReturnType<typeof createModuleModel>>["shortcutAt"] | null>(null);
  const [hoveredKey, setHoveredKey] = useState<WorkspaceModule | null>(null);
  const controls = useRef<{ turn: (degrees: number) => void; drag: (degrees: number) => void } | null>(null);
  const pointer = useRef<{
    id: number;
    x: number;
    start: number;
    moved: boolean;
    destination: WorkspaceModule | null;
  } | null>(null);
  const name = moduleNames[section];
  const asset = `/art/workspace/${section}`;

  useEffect(() => {
    const surface = face.current;
    const element = canvas.current;
    if (!surface || !element) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    let model: ReturnType<typeof createModuleModel> = null;
    let disposed = false;
    let requested = false;
    let visible = false;
    let current = 0;
    let target = 0;
    let frame = 0;
    let sheet: HTMLImageElement | undefined;

    function paint(angle: number) {
      current = angle;
      if (model) model.draw(angle);
      else {
        const index = ((Math.round(angle / 10) % 36) + 36) % 36;
        surface?.style.setProperty("--object-x", `${(index % 6) * 20}%`);
        surface?.style.setProperty("--object-y", `${Math.floor(index / 6) * 20}%`);
      }
    }
    function animate(to: number, duration: number) {
      cancelAnimationFrame(frame);
      target = to;
      if (reduced.matches || !visible || document.hidden) {
        paint(to);
        return;
      }
      const from = current;
      const start = performance.now();
      function tick(now: number) {
        const t = Math.min(1, Math.max(0, (now - start) / duration));
        paint(from + (to - from) * (1 - (1 - t) ** 3));
        if (t < 1) frame = requestAnimationFrame(tick);
      }
      frame = requestAnimationFrame(tick);
    }
    function activate(kind: "live" | "views", introduce: boolean) {
      if (disposed) return;
      setMode(kind);
      pick.current = shortcuts && model ? model.shortcutAt : null;
      controls.current = {
        turn: degrees => animate(target + degrees, 320),
        drag(degrees) {
          cancelAnimationFrame(frame);
          target = current + degrees;
          paint(target);
        },
      };
      if (introduce && !reduced.matches && visible && !document.hidden) {
        paint(-66);
        animate(0, 1500);
      } else paint(target);
    }
    function loadRenderedViews() {
      if (disposed || sheet) return;
      const firstLoad = controls.current === null;
      cancelAnimationFrame(frame);
      model?.dispose();
      model = null;
      pick.current = null;
      setHoveredKey(null);
      setMode("poster");
      sheet = new window.Image();
      sheet.onload = () => activate("views", firstLoad);
      sheet.src = `${asset}-views.webp`;
    }
    async function load() {
      try {
        const { createModuleModel } = await import("./module-model");
        if (disposed || !element) return;
        model = createModuleModel(element, section, loadRenderedViews);
        if (model) activate("live", true);
        else loadRenderedViews();
      } catch { loadRenderedViews(); }
    }
    function settle() {
      if (!visible || document.hidden || reduced.matches) {
        cancelAnimationFrame(frame);
        if (current !== target) paint(target);
      }
    }
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry?.isIntersecting ?? false;
      if (visible && !requested) {
        requested = true;
        void load();
      }
      settle();
    });
    observer.observe(surface);
    reduced.addEventListener("change", settle);
    document.addEventListener("visibilitychange", settle);
    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      observer.disconnect();
      reduced.removeEventListener("change", settle);
      document.removeEventListener("visibilitychange", settle);
      if (sheet) sheet.onload = null;
      controls.current = null;
      pick.current = null;
      model?.dispose();
      if (model && !element.isConnected) element.getContext("webgl2")?.getExtension("WEBGL_lose_context")?.loseContext();
    };
  }, [asset, section, shortcuts]);

  function keyUnder(event: PointerEvent<HTMLDivElement>) {
    if (!pick.current) return null;
    const box = event.currentTarget.getBoundingClientRect();
    return pick.current((event.clientX - box.left) / box.width, (event.clientY - box.top) / box.height);
  }
  function begin(event: PointerEvent<HTMLDivElement>) {
    if (!controls.current || event.button !== 0 || !event.isPrimary) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    pointer.current = { id: event.pointerId, x: event.clientX, start: event.clientX, moved: false, destination: keyUnder(event) };
  }
  function move(event: PointerEvent<HTMLDivElement>) {
    const touch = pointer.current;
    if (touch?.id !== event.pointerId) {
      if (shortcuts) setHoveredKey(keyUnder(event));
      return;
    }
    if (!touch.moved && Math.abs(event.clientX - touch.start) < 4) return;
    touch.moved = true;
    setHoveredKey(null);
    controls.current?.drag((event.clientX - touch.x) * 0.8);
    touch.x = event.clientX;
  }
  function end(event: PointerEvent<HTMLDivElement>) {
    const touch = pointer.current;
    if (touch?.id !== event.pointerId) return;
    pointer.current = null;
    if (touch.moved) return;
    const destination = keyUnder(event);
    if (destination && destination === touch.destination) router.push(`/${destination}`);
  }

  return (
    <div className="module-display" data-module={section}>
      <div ref={face} className="module-face" data-mode={mode} role="img" aria-label={`${name} 3D model`}
        data-shortcut={Boolean(hoveredKey)} onPointerDown={begin} onPointerMove={move} onPointerUp={end}
        onPointerLeave={() => setHoveredKey(null)} onLostPointerCapture={() => { pointer.current = null; }}>
        <Image className="module-poster" unoptimized width={384} height={384} src={`${asset}.webp`} alt="" draggable={false} />
        {mode === "views" && <span className="module-views" style={{ backgroundImage: `url(${asset}-views.webp)` }} />}
        <canvas ref={canvas} aria-hidden="true" />
      </div>
      {shortcuts && mode === "live" && (
        <span className="desk-key-hint" aria-hidden="true">{hoveredKey ? `Open ${moduleNames[hoveredKey]} ↗` : "Select a key to open a section"}</span>
      )}
      {mode !== "poster" && (
        <div className="module-turn" role="group" aria-label={`Rotate ${name} model`}>
          <button type="button" aria-label={`Rotate ${name} left`} onClick={() => controls.current?.turn(-40)}>‹</button>
          <span aria-hidden="true">Rotate</span>
          <button type="button" aria-label={`Rotate ${name} right`} onClick={() => controls.current?.turn(40)}>›</button>
        </div>
      )}
    </div>
  );
}

export function WorkspaceObject({ shortcuts = false }: { shortcuts?: boolean }) {
  const section = moduleFromPath(usePathname());
  return <Turntable key={section} section={section} shortcuts={shortcuts} />;
}
