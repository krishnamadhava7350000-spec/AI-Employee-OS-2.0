"use client";

import { useEffect, useRef } from "react";
import { BoxGeometry, GridHelper, Group, Mesh, Vector3 } from "three";
import { createViewport } from "@/components/spatial/viewport";
import { material, tile } from "@/components/spatial/materials";
import type { StationPosition } from "./workspace-map";
import styles from "./workspace-map.module.css";

export function WorkspaceMapScene({ count, theme, onProject }: {
  count: number;
  theme: "light" | "dark";
  onProject: (positions: StationPosition[] | null) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (!canvas.current) return;
    const query = window.matchMedia("(min-width: 65rem)");
    let dispose: (() => void) | undefined;

    function draw() {
      dispose?.();
      dispose = undefined;
      onProject(null);
      if (!query.matches || !canvas.current) return;

      const light = theme === "light";
      let view: ReturnType<typeof createViewport>;
      try {
        view = createViewport(canvas.current, light ? "#ece8dc" : "#101e24", () => onProject(null));
      } catch {
        return;
      }
      if (!view) return;
      dispose = view.dispose;
      const { scene, camera, render } = view;

      const stationGeometry = tile(2.45, 1.23, 0.22);
      const plinthGeometry = tile(2.56, 1.35, 0.15);
      const ceramic = material(light ? 0xe4dfca : 0x8ca39d);
      const base = material(light ? 0x507974 : 0x314e51, 0.34);
      const rail = material(0xb4724b, 0.72);
      const deck = new Group();
      const anchors: Vector3[] = [];
      const columns = 4;
      const rows = Math.ceil(count / columns);
      const railGeometry = new BoxGeometry(11.2, 0.05, 0.09);
      const grid = new GridHelper(38, 38, light ? 0xb9b6a8 : 0x385257, light ? 0xd4d1c4 : 0x283e43);
      grid.position.y = -0.64;
      scene.add(grid, deck);

      for (let row = 0; row < rows; row++) {
        const track = new Mesh(railGeometry, rail);
        track.position.set(0, -0.21, (row - (rows - 1) / 2) * 2.14);
        deck.add(track);
      }

      for (let index = 0; index < count; index++) {
        const x = (index % columns - 1.5) * 2.77;
        const z = (Math.floor(index / columns) - (rows - 1) / 2) * 2.14;
        const platform = new Mesh(plinthGeometry, base);
        platform.rotation.x = -Math.PI / 2;
        platform.position.set(x, -0.09, z);
        const station = new Mesh(stationGeometry, ceramic);
        station.rotation.x = -Math.PI / 2;
        station.position.set(x, 0.14, z);
        deck.add(platform, station);
        anchors.push(new Vector3(x, 0.29, z));
      }

      camera.position.set(0.5, 11.8, 10.2);
      camera.lookAt(0, 0, 0);
      camera.zoom = 1.19;
      camera.updateProjectionMatrix();
      scene.onAfterRender = () => {
        onProject(anchors.map((anchor) => {
          const point = anchor.clone().project(camera);
          return { x: (point.x + 1) * 50, y: (1 - point.y) * 50 };
        }));
      };
      render();
    }

    draw();
    query.addEventListener("change", draw);
    return () => {
      query.removeEventListener("change", draw);
      dispose?.();
    };
  }, [count, onProject, theme]);

  return <canvas ref={canvas} className={styles.canvas} aria-hidden="true" />;
}
