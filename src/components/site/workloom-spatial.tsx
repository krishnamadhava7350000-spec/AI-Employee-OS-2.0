"use client";

import { useEffect, useRef, type PointerEvent } from "react";
import {
  BoxGeometry, CatmullRomCurve3, ExtrudeGeometry, Mesh, Path, Shape, SphereGeometry,
  TubeGeometry, Vector2, Vector3,
} from "three";
import { createViewport } from "@/components/spatial/viewport";
import { material, tile } from "@/components/spatial/materials";

type Outcome = "verified" | "uncertain" | null;

function chamferedOutline(width: number, height: number, cut: number) {
  const x = width / 2;
  const y = height / 2;
  return [
    [-x + cut, -y], [x - cut, -y], [x, -y + cut], [x, y - cut],
    [x - cut, y], [-x + cut, y], [-x, y - cut], [-x, -y + cut],
  ].map(([u, v]) => new Vector2(u, v));
}

function gateGeometry(width: number, height: number, depth: number) {
  const outline = new Shape(chamferedOutline(width, height, 0.57));
  outline.holes.push(new Path(chamferedOutline(width - 0.64, height - 0.64, 0.42).reverse()));
  const shape = new ExtrudeGeometry(outline, {
    depth, bevelEnabled: true, bevelThickness: 0.036, bevelSize: 0.036, bevelSegments: 2,
  });
  shape.center();
  return shape;
}

function buildWorkloom(canvas: HTMLCanvasElement, onUnavailable: () => void) {
  const viewport = createViewport(canvas, "#101e24", onUnavailable);
  if (!viewport) return null;

  const { scene, camera, render, dispose } = viewport;
  camera.zoom = 1.14;
  camera.updateProjectionMatrix();
  const porcelain = material(0xe9dec2);
  const graphite = material(0x254248, 0.42);
  const deep = material(0x172e34, 0.23);
  const copper = material(0xcb8b57, 0.56);
  const teal = material(0x4c8987, 0.43);
  const active = material(0x6adecf, 0.27);
  active.emissive.setHex(0x166d64);

  const base = new Mesh(tile(11.3, 5.85, 0.35), deep);
  base.rotation.x = -Math.PI / 2;
  base.position.y = -0.45;
  scene.add(base);

  const deck = new Mesh(tile(10.75, 5.3, 0.2), graphite);
  deck.rotation.x = -Math.PI / 2;
  deck.position.y = -0.18;
  scene.add(deck);

  const foot = new BoxGeometry(0.92, 0.42, 0.55);
  for (const [x, y, width, height, tilt] of [
    [-1.6, 1.77, 4.82, 3.65, -0.1], [0.98, 1.7, 4.38, 3.38, 0.12],
  ] as const) {
    const face = new Mesh(gateGeometry(width, height, 0.33), porcelain);
    face.rotation.y = Math.PI / 2;
    face.rotateX(tilt);
    face.position.set(x, y, 0);
    const trim = new Mesh(gateGeometry(width + 0.05, height + 0.05, 0.14), copper);
    trim.rotation.copy(face.rotation);
    trim.position.set(x + 0.22, y, 0);
    scene.add(face, trim);
    for (const z of [-width / 2 + 0.43, width / 2 - 0.43]) {
      const mount = new Mesh(foot, deep);
      mount.position.set(x, 0.14, z);
      scene.add(mount);
    }
  }

  const inputShape = tile(1.06, 0.57, 0.18);
  const receiptShape = tile(1.13, 0.6, 0.16);
  const cordSupport = new BoxGeometry(0.1, 0.07, 4.12);
  for (const x of [-3.76, 3.6]) {
    const support = new Mesh(cordSupport, copper);
    support.position.set(x, 0.13, 0);
    scene.add(support);
  }

  const paths = Array.from({ length: 5 }, (_, index) => {
    const z = (index - 2) * 0.83;
    const curve = new CatmullRomCurve3([
      new Vector3(-4.45, 0.27, z),
      new Vector3(-3.48, 0.47, z),
      new Vector3(-1.6, 1.42 - index * 0.05, z * 0.94),
      new Vector3(-0.12, 2.4 - index * 0.15, z * 0.82),
      new Vector3(0.98, 2.06 - index * 0.14, z * 0.9),
      new Vector3(2.8, 0.74, z),
      new Vector3(4.48, 0.38, z),
    ]);
    const thread = new Mesh(new TubeGeometry(curve, 55, 0.046, 8), teal);
    const input = new Mesh(inputShape, porcelain);
    input.rotation.x = -Math.PI / 2;
    input.position.set(-4.48, 0.13, z);
    const receipt = new Mesh(receiptShape, deep);
    receipt.rotation.y = 0.27;
    receipt.rotateX(-0.95);
    receipt.position.set(4.48, 0.29, z);
    scene.add(thread, input, receipt);
    return { curve, thread, receipt };
  });

  const verified = material(0x80d6ac, 0.29);
  const uncertain = material(0xe89c65, 0.28);
  const pulse = new Mesh(new SphereGeometry(0.14, 16, 12), active);
  scene.add(pulse);

  function update(index: number, progress: number, outcome: Outcome, angle: number) {
    const selected = paths[index] ?? paths[0];
    if (!selected) return;
    for (const path of paths) {
      const focused = path === selected;
      path.thread.material = focused ? active : teal;
      path.receipt.material = deep;
      if (focused && outcome) path.receipt.material = outcome === "verified" ? verified : uncertain;
    }
    pulse.visible = !outcome;
    selected.curve.getPointAt(Math.min(1, Math.max(0, progress)), pulse.position);
    camera.position.set(13 * Math.sin(angle), 7.3, 13 * Math.cos(angle));
    camera.lookAt(0, 0.97, 0);
    render();
  }

  return { update, dispose: () => dispose([active, teal, verified, uncertain]) };
}

export function WorkloomSpatial({
  activeThread, progress, outcome, angle, onAngle, onReady,
}: {
  activeThread: number;
  progress: number;
  outcome: Outcome;
  angle: number;
  onAngle: (angle: number) => void;
  onReady: (ready: boolean) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const workloom = useRef<ReturnType<typeof buildWorkloom>>(null);
  const drag = useRef<{ id: number; x: number; angle: number } | null>(null);

  useEffect(() => {
    if (!canvas.current) return;
    let viewport: ReturnType<typeof buildWorkloom> = null;
    try {
      viewport = buildWorkloom(canvas.current, () => onReady(false));
    } catch {
      onReady(false);
      return;
    }
    if (!viewport) return;
    workloom.current = viewport;
    onReady(true);
    return () => {
      workloom.current = null;
      viewport.dispose();
    };
  }, [onReady]);

  useEffect(() => {
    workloom.current?.update(activeThread, progress, outcome, angle);
  }, [activeThread, progress, outcome, angle]);

  function startDrag(event: PointerEvent<HTMLCanvasElement>) {
    if (!event.isPrimary || event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { id: event.pointerId, x: event.clientX, angle };
  }

  function rotate(event: PointerEvent<HTMLCanvasElement>) {
    const start = drag.current;
    if (!start || event.pointerId !== start.id) return;
    onAngle(Math.max(-0.8, Math.min(0.8, start.angle + (event.clientX - start.x) / 210)));
  }

  return (
    <canvas
      ref={canvas}
      className="workloom-webgl"
      aria-hidden="true"
      onPointerDown={startDrag}
      onPointerMove={rotate}
      onLostPointerCapture={() => { drag.current = null; }}
    />
  );
}
