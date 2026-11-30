import {
  BoxGeometry, CatmullRomCurve3, DataTexture, EquirectangularReflectionMapping, FloatType,
  ExtrudeGeometry, Group, InstancedMesh, LatheGeometry, Mesh, MeshStandardMaterial, Object3D, RGBAFormat, Shape,
  SphereGeometry, TubeGeometry, Vector2, Vector3,
} from "three";
import { createViewport } from "@/components/spatial/viewport";

const TAU = Math.PI * 2;

export type InstrumentPose = {
  angle: number;
  separation: number;
  activeThread: number;
  progress: number;
  outcome: "verified" | "uncertain" | null;
};

// Rectangular studio lights reflected in the enamel and turned metal.
function studioLight() {
  const width = 256;
  const height = 128;
  const data = new Float32Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const u = x / width;
      const v = y / height;
      const strip = (left: number, right: number, bottom: number, top: number) =>
        u > left && u < right && v > bottom && v < top;
      let rgb = [0.14, 0.19, 0.21];
      if (strip(0.10, 0.43, 0.63, 0.84)) rgb = [4.9, 4.6, 4.2];
      if (strip(0.54, 0.61, 0.28, 0.88)) rgb = [3.1, 3.8, 4.0];
      if (strip(0.70, 0.94, 0.34, 0.48)) rgb = [2.7, 1.45, 0.78];
      if (strip(0.04, 0.42, 0.16, 0.26)) rgb = [0.32, 0.76, 0.72];
      data.set([...rgb, 1], (width * y + x) * 4);
    }
  }
  const texture = new DataTexture(data, width, height, RGBAFormat, FloatType);
  texture.mapping = EquirectangularReflectionMapping;
  texture.needsUpdate = true;
  return texture;
}

function finish(color: number, metalness: number, roughness: number) {
  return new MeshStandardMaterial({ color, metalness, roughness });
}

// A revolved, beveled profile with its spindle along local Z.
function collar(parent: Group, outer: number, inner: number, depth: number, z: number,
  surface: MeshStandardMaterial, start = 0, sweep = TAU) {
  const bevel = Math.min(0.042, depth * 0.25, (outer - inner) * 0.35);
  const h = depth / 2;
  const outline = [
    [inner + bevel, -h], [outer - bevel, -h], [outer, -h + bevel],
    [outer, h - bevel], [outer - bevel, h], [inner + bevel, h],
    [inner, h - bevel], [inner, -h + bevel], [inner + bevel, -h],
  ];
  const geometry = new LatheGeometry(outline.map(([r, a]) => new Vector2(r, a)),
    Math.ceil(100 * sweep / TAU), start, sweep);
  const shell = new Mesh(geometry, surface);
  shell.rotation.x = Math.PI / 2;
  shell.position.z = z;
  parent.add(shell);
}

function radialMarks(parent: Group, count: number, radius: number, z: number,
  dimensions: [number, number, number], surface: MeshStandardMaterial) {
  const marks = new InstancedMesh(new BoxGeometry(...dimensions), surface, count);
  const stamp = new Object3D();
  for (let i = 0; i < count; i++) {
    const angle = TAU * i / count;
    stamp.position.set(-Math.sin(angle) * radius, Math.cos(angle) * radius, z);
    stamp.rotation.z = angle;
    stamp.updateMatrix();
    marks.setMatrixAt(i, stamp.matrix);
  }
  parent.add(marks);
}

export function createInstrument(canvas: HTMLCanvasElement, onUnavailable: () => void) {
  const view = createViewport(canvas, null, onUnavailable);
  if (!view) return null;
  const { scene, camera, render } = view;
  const reflection = studioLight();
  scene.environment = reflection;
  scene.environmentIntensity = 0.85;

  const ivory = finish(0xeae6d6, 0.52, 0.24);
  const bronze = finish(0xc27c4e, 0.91, 0.24);
  const titanium = finish(0x899a99, 0.95, 0.21);
  const carbon = finish(0x18282d, 0.83, 0.31);
  const enamel = finish(0x205655, 0.56, 0.19);
  const filament = finish(0x85ffce, 0.38, 0.23);
  filament.emissive.setHex(0x268765);
  const accent = filament.clone();

  const instrument = new Group();
  scene.add(instrument);
  const gates = [-1, 0, 1].map((side) => {
    const gate = new Group();
    instrument.add(gate);
    const radius = side === 0 ? 1.67 : side < 0 ? 1.42 : 1.51;
    collar(gate, radius, radius - 0.23, 0.42, 0, carbon);
    collar(gate, radius + 0.025, radius - 0.12, 0.075, -0.2, titanium);
    collar(gate, radius - 0.035, radius - 0.26, 0.1, 0.22, bronze);
    collar(gate, radius - 0.18, radius - 0.29, 0.34, 0, enamel);
    const rotor = new Group();
    gate.add(rotor);
    for (let i = 0; i < 3; i++) {
      const a = TAU * i / 3;
      collar(rotor, radius + 0.1, radius - 0.15, 0.32, 0.02,
        side === 0 ? bronze : ivory, a, TAU / 3 - 0.24);
      collar(rotor, radius + 0.105, radius + 0.075, 0.034, 0.1, carbon, a + 0.15, 0.61);
      collar(rotor, radius + 0.06, radius - 0.02, 0.06, 0.18, filament, a + 1.85, 0.16);
    }
    radialMarks(gate, 64, radius - 0.12, 0.278, [0.026, 0.095, 0.012], titanium);
    return { gate, rotor, side };
  });

  const spindle = new Group();
  instrument.add(spindle);
  collar(spindle, 0.32, 0.23, 3.9, 0, carbon);
  for (const z of [-1.72, -1.61, 1.61, 1.72]) collar(spindle, 0.48, 0.3, 0.055, z, bronze);

  // Five individual signal paths wind through the open policy gates.
  const paths = Array.from({ length: 5 }, (_, i) => {
    const points = Array.from({ length: 41 }, (_, j) => {
      const u = j / 40;
      const angle = TAU * (i / 5 + u * 0.82);
      const r = 0.33 + 0.67 * Math.sin(Math.PI * u);
      return new Vector3(r * Math.cos(angle), r * Math.sin(angle), (u - 0.5) * 4.8);
    });
    const curve = new CatmullRomCurve3(points);
    const thread = new Mesh(new TubeGeometry(curve, 72, 0.058, 8, false), bronze);
    spindle.add(thread);
    return { thread, curve };
  });

  const signal = new Mesh(new SphereGeometry(0.132, 20, 12), filament);
  spindle.add(signal);

  // The output end is a separate lens with an inset, luminous status aperture.
  const receiver = new Group();
  instrument.add(receiver);
  collar(receiver, 1.04, 0.24, 0.33, 0, carbon);
  collar(receiver, 1.08, 0.92, 0.10, -0.14, titanium);
  collar(receiver, 1.045, 0.82, 0.09, 0.16, ivory);
  collar(receiver, 0.82, 0.49, 0.085, 0.15, enamel);
  collar(receiver, 0.54, 0.39, 0.1, 0.18, bronze);
  radialMarks(receiver, 48, 0.97, 0.21, [0.016, 0.076, 0.012], carbon);
  // Overlapping leaves frame the status lens. The iris opens during read-back.
  const blade = new Shape();
  blade.moveTo(-0.05, 0.37);
  blade.quadraticCurveTo(0.29, 0.26, 0.61, 0.39);
  blade.quadraticCurveTo(0.42, 0.69, 0.07, 0.70);
  blade.quadraticCurveTo(-0.18, 0.63, -0.05, 0.37);
  const bladeShape = new ExtrudeGeometry(blade, {
    depth: 0.024, bevelSize: 0.01, bevelThickness: 0.009, bevelSegments: 2,
  });
  const leaves = Array.from({ length: 7 }, (_, i) => {
    const pivot = new Group();
    pivot.rotation.z = TAU * i / 7;
    const leaf = new Mesh(bladeShape, i % 2 ? titanium : bronze);
    leaf.position.z = 0.235 + i * 0.002;
    pivot.add(leaf);
    receiver.add(pivot);
    return leaf;
  });
  const lens = new Mesh(new SphereGeometry(0.43, 48, 32), accent);
  lens.scale.z = 0.42;
  lens.position.z = 0.14;
  receiver.add(lens);
  const stamp = new Group();
  receiver.add(stamp);
  const mark = (width: number, angle: number, x: number, y: number) => {
    const bar = new Mesh(new BoxGeometry(width, 0.057, 0.03), carbon);
    bar.rotation.z = angle;
    bar.position.set(x, y, 0.335);
    stamp.add(bar);
    return bar;
  };
  const short = mark(0.18, -0.72, -0.09, -0.025);
  const long = mark(0.31, 0.72, 0.063, 0.018);

  const inlet = new Group();
  instrument.add(inlet);
  collar(inlet, 0.96, 0.33, 0.42, 0, enamel);
  radialMarks(inlet, 48, 0.96, 0, [0.055, 0.045, 0.3], titanium);
  collar(inlet, 0.99, 0.35, 0.09, -0.21, bronze);

  function draw(pose: InstrumentPose, phase: number) {
    const wave = Math.sin(phase);
    const open = pose.separation;
    instrument.rotation.set(0.20 + 0.15 * wave, 0.92 + pose.angle + 0.36 * wave,
      -0.44 + 0.10 * Math.cos(phase), "ZXY");
    instrument.position.y = 0.10 * wave;
    for (const { gate, rotor, side } of gates) {
      gate.position.z = side * (0.98 + 0.57 * open + 0.1 * Math.cos(phase));
      gate.rotation.y = side * (0.12 + 0.24 * open) * Math.sin(phase + 0.72);
      rotor.rotation.z = phase * (side === 0 ? -1 : 1) + side * 0.9;
    }
    spindle.rotation.z = -phase;
    spindle.scale.z = 0.74 + 0.24 * open;
    receiver.position.z = 1.86 + 0.95 * open + 0.13 * Math.cos(phase);
    for (const leaf of leaves) leaf.position.y = 0.055 * Math.sin(phase) + 0.08 * pose.progress;
    stamp.visible = Boolean(pose.outcome);
    short.visible = pose.outcome === "verified";
    long.rotation.z = pose.outcome === "verified" ? 0.72 : 0;
    long.position.x = pose.outcome === "verified" ? 0.063 : 0;
    inlet.position.z = -receiver.position.z;

    const selected = paths[pose.activeThread] ?? paths[0];
    if (!selected) return;
    for (const path of paths) path.thread.material = path === selected ? filament : bronze;
    selected.curve.getPointAt(pose.progress, signal.position);
    signal.visible = !pose.outcome;
    accent.color.setHex(pose.outcome === "uncertain" ? 0xffb16c : 0x8cebd2);
    accent.emissive.setHex(pose.outcome === "uncertain" ? 0x975024 : 0x267d75);
    camera.position.set(0, 0, 7.65 + 1.35 * open);
    camera.lookAt(0, 0, 0);
    render();
  }

  return { draw, dispose() {
    view.dispose([bronze, filament, accent]);
    reflection.dispose();
  } };
}
