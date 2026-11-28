"use client";

import Image from "next/image";
import type { PointerEvent } from "react";

function resetTilt(event: PointerEvent<HTMLElement>) {
  event.currentTarget.style.removeProperty("--scene-tilt-x");
  event.currentTarget.style.removeProperty("--scene-tilt-y");
}

function tilt(event: PointerEvent<HTMLElement>) {
  if (event.pointerType === "touch" ||
      !window.matchMedia("(prefers-reduced-motion: no-preference)").matches) return;

  const bounds = event.currentTarget.getBoundingClientRect();
  const across = (event.clientX - bounds.left) / bounds.width - 0.5;
  const down = (event.clientY - bounds.top) / bounds.height - 0.5;
  event.currentTarget.style.setProperty("--scene-tilt-x", `${down * -9}deg`);
  event.currentTarget.style.setProperty("--scene-tilt-y", `${across * 12}deg`);
}

export function SwitchboardScene() {
  return (
    <figure className="switchboard" aria-labelledby="scene-example" onPointerMove={tilt} onPointerLeave={resetTilt} onPointerCancel={resetTilt}>
      <div className="switchboard-space">
        <div className="switchboard-image">
          <Image src="/art/employee-switchboard.webp" alt="" fill priority unoptimized />
          <span className="switchboard-bloom" aria-hidden="true" />
        </div>
        <span className="switchboard-cursor-light" aria-hidden="true" />
        <div className="switchboard-caption">
          <p id="scene-example">Example conversation</p>
          <p>“How long do I have to return an order?”</p>
          <p><span aria-hidden="true" /> Answered from approved knowledge</p>
        </div>
      </div>
    </figure>
  );
}
