"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useMemo, useState } from "react";
import { ModuleIcon } from "./module-object";
import { workspaceMapDestinations } from "./nav";
import styles from "./workspace-map.module.css";

const MapScene = dynamic(() => import("./workspace-map-scene").then((module) => module.WorkspaceMapScene), {
  ssr: false,
});

export type StationPosition = { x: number; y: number };

export function WorkspaceMap({ canManage, canBill, theme }: {
  canManage: boolean;
  canBill: boolean;
  theme: "light" | "dark";
}) {
  const destinations = useMemo(() => workspaceMapDestinations(canManage, canBill), [canManage, canBill]);
  const [positions, setPositions] = useState<StationPosition[] | null>(null);

  const [hovered, setHovered] = useState<number | null>(null);
  const [focused, setFocused] = useState<number | null>(null);

  return (
    <nav className={styles.map} data-spatial={Boolean(positions)} aria-label="Workspace destinations">
      <MapScene theme={theme} count={destinations.length} selected={hovered ?? focused} onProject={setPositions} />
      <ul className={styles.stations}>
        {destinations.map(({ href, label, icon: Icon }, index) => {
          const point = positions?.[index];
          return (
            <li key={href} style={point ? { left: `${point.x}%`, top: `${point.y}%` } : undefined}>
              <Link href={href}
                onPointerEnter={() => setHovered(index)} onPointerLeave={() => setHovered(null)}
                onFocus={() => setFocused(index)} onBlur={() => setFocused(null)}>
                <ModuleIcon href={href}><Icon /></ModuleIcon>{label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
