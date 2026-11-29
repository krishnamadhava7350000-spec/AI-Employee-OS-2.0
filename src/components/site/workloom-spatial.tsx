"use client";

import { useEffect, useRef } from "react";
import {
  BoxGeometry, CatmullRomCurve3, GridHelper, Mesh, SphereGeometry, TubeGeometry, Vector3,
} from "three";
import { createViewport } from "@/components/spatial/viewport";
import { material, tile } from "@/components/spatial/materials";

type Outcome = "verified" | "uncertain" | null;

function buildWorkloom(canvas: HTMLCanvasElement, onUnavailable: () => void) {
  const viewport = createViewport(canvas, "#101e24", onUnavailable);
  if (!viewport) return null;

  const { scene, camera, render, dispose } = viewport;
  camera.zoom = 1.14;
  camera.updateProjectionMatrix();
  const porcelain = material(0xece5d0);
  const graphite = material(0x27393d, 0.42);
  const copper = material(0xb66a3e, 0.68);
  const teal = material(0x416b69, 0.36);
  const active = material(0x25b6b6, 0.44);
  active.emissive.setHex(0x186363);

  const bench = new Mesh(tile(9.6, 5.3, 0.21), graphite);
  bench.rotation.x = -Math.PI / 2;
  bench.position.y = -0.25;
  scene.add(bench);

  const grid = new GridHelper(36, 36, 0x355258, 0x263a40);
  grid.position.y = -0.4;
  scene.add(grid);

  const column = new BoxGeometry(0.34, 1.8, 0.38);
  const beam = new BoxGeometry(0.45, 0.38, 4.65);
  for (const gateX of [-1.35, 0.65]) {
    for (const z of [-2.05, 2.05]) {
      const upright = new Mesh(column, porcelain);
      upright.position.set(gateX, 0.75, z);
      scene.add(upright);
    }
    const top = new Mesh(beam, porcelain);
    top.position.set(gateX, 1.69, 0);
    scene.add(top);
    const seam = new Mesh(new BoxGeometry(0.47, 0.085, 4.67), copper);
    seam.position.set(gateX, 1.76, 0);
    scene.add(seam);
  }

  const inputShape = tile(0.84, 0.56, 0.19);
  const receiptShape = tile(1.02, 0.51, 0.18);
  const paths = Array.from({ length: 5 }, (_, index) => {
    const z = (index - 2) * 0.72;
    const curve = new CatmullRomCurve3([
      new Vector3(-4.05, 0.13, z),
      new Vector3(-2.6, 0.3, z),
      new Vector3(-1.35, 0.91, z * 0.87),
      new Vector3(0.65, 1.17, z * 0.87),
      new Vector3(2.3, 0.61, z * 1.08),
      new Vector3(3.8, 0.23, z * 1.08),
    ]);
    const thread = new Mesh(new TubeGeometry(curve, 42, 0.035, 6), teal);
    const input = new Mesh(inputShape, porcelain);
    input.rotation.x = -Math.PI / 2;
    input.position.set(-4.04, 0.06, z);
    const receipt = new Mesh(receiptShape, graphite);
    receipt.rotation.x = -Math.PI / 2;
    receipt.position.set(3.8, 0.1, z * 1.08);
    scene.add(thread, input, receipt);
    return { curve, thread, receipt };
  });

  const verified = material(0x80d6ac, 0.36);
  const uncertain = material(0xd28a51, 0.4);
  const pulse = new Mesh(new SphereGeometry(0.14, 16, 12), active);
  scene.add(pulse);

  function update(index: number, progress: number, outcome: Outcome, angle: number) {
    const selected = paths[index] ?? paths[0];
    if (!selected) return;
    for (const path of paths) {
      const focused = path === selected;
      path.thread.material = focused ? active : teal;
      path.receipt.material = graphite;
      if (focused && outcome) path.receipt.material = outcome === "verified" ? verified : uncertain;
    }
    pulse.visible = !outcome;
    selected.curve.getPoint(Math.min(1, Math.max(0, progress)), pulse.position);
    camera.position.set(12 * Math.sin(angle), 8.5, 12 * Math.cos(angle));
    camera.lookAt(0, 0.36, 0);
    render();
  }

  return {
    update,
    dispose() {
      // These materials are swapped dynamically and may be detached from the scene.
      active.dispose();
      teal.dispose();
      verified.dispose();
      uncertain.dispose();
      dispose();
    },
  };
}

export function WorkloomSpatial({
  activeThread, progress, outcome, angle, onReady,
}: {
  activeThread: number;
  progress: number;
  outcome: Outcome;
  angle: number;
  onReady: (ready: boolean) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const workloom = useRef<ReturnType<typeof buildWorkloom>>(null);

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

  return <canvas ref={canvas} className="workloom-webgl" aria-hidden="true" />;
}
