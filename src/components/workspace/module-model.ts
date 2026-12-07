import {
  Box3, CatmullRomCurve3, CylinderGeometry, ExtrudeGeometry, Group, LatheGeometry, Light, Mesh,
  MeshStandardMaterial, Path, Raycaster, Shape, SphereGeometry, TorusGeometry, TubeGeometry, Vector2, Vector3,
  type BufferGeometry,
} from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { createViewport } from "@/components/spatial/viewport";
import { studioLight } from "@/components/spatial/studio-light";
import { dashboardKeys, type WorkspaceModule } from "./modules";

type Position = [
  number,
  number,
  number
];
function makeObject(section: WorkspaceModule) {
  const root = new Group();
  const finish = (color: number, metalness = 0.24, roughness = 0.34) => new MeshStandardMaterial({ color, metalness, roughness });
  const porcelain = finish(0xf0e7cc);
  const graphite = finish(0x20363c, 0.58);
  const jade = finish(0x388d80);
  const copper = finish(0xc88355, 0.85, 0.25);
  const nickel = finish(0x9aaead, 0.90, 0.22);
  const mint = finish(0x9fe8c1);
  const apricot = finish(0xe9a56b);
  const ink = finish(0x22354b);
  const lilac = finish(0x9992bd);
  const finishes = [porcelain, graphite, jade, copper, nickel, mint, apricot, ink, lilac];

  function mesh(shape: BufferGeometry, surface: MeshStandardMaterial, at: Position, parent = root) {
    const part = new Mesh(shape, surface);
    part.position.set(...at);
    parent.add(part);
    return part;
  }

  function block(size: Position, at: Position, surface: MeshStandardMaterial, radius = 0.08, parent = root) {
    return mesh(new RoundedBoxGeometry(...size, 3, Math.min(radius, ...size.map(v => v / 2))), surface, at, parent);
  }

  function drum(radius: number, height: number, at: Position, surface: MeshStandardMaterial, parent = root) {
    return mesh(new CylinderGeometry(radius, radius, height, 48), surface, at, parent);
  }

  function oval(size: Position, at: Position, surface: MeshStandardMaterial, parent = root) {
    const part = mesh(new SphereGeometry(1, 32, 20), surface, at, parent);
    part.scale.set(...size);
    return part;
  }

  function band(radius: number, wire: number, at: Position, surface: MeshStandardMaterial, parent = root) {
    return mesh(new TorusGeometry(radius, wire, 10, 48), surface, at, parent);
  }

  function casting(shape: Shape, depth: number, bevel: number, at: Position, surface: MeshStandardMaterial, parent = root) {
    return mesh(new ExtrudeGeometry(shape, {
      depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, curveSegments: 18,
    }), surface, at, parent);
  }

  function cord(points: Position[], radius: number, surface: MeshStandardMaterial, parent = root) {
    const path = new CatmullRomCurve3(points.map(p => new Vector3(...p)));
    return mesh(new TubeGeometry(path, 40, radius, 10, false), surface, [0, 0, 0], parent);
  }

  function profile(points: [
    number,
    number
  ][], surface: MeshStandardMaterial, parent = root) {
    return mesh(new LatheGeometry(points.map(([r, y]) => new Vector2(r, y)), 64), surface, [0, 0, 0], parent);
  }

  function pin(x: number, z: number, top: number, parent = root) {
    drum(0.072, 0.025, [x, top, z], nickel, parent);
    block([0.085, 0.012, 0.014], [x, top + 0.014, z], graphite, 0.002, parent).rotation.y = 0.5;
  }

  function consoleDesk() {
    const desk = new Group();
    desk.rotation.x = 0.29;
    root.add(desk);
    block([3.55, 0.58, 2.28], [0, 0, 0], graphite, 0.22, desk);
    block([3.57, 0.10, 2.30], [0, 0.12, 0], copper, 0.05, desk);
    block([3.49, 0.25, 2.22], [0, 0.24, 0], porcelain, 0.12, desk);
    block([1.98, 0.10, 0.94], [-0.52, 0.37, -0.40], graphite, 0.06, desk);
    block([1.77, 0.04, 0.74], [-0.52, 0.43, -0.40], jade, 0.04, desk);
    cord([[-1.32, .47, -.32], [-1.08, .47, -.32], [-.92, .47, -.52], [-.73, .47, -.18], [-.52, .47, -.64], [-.32, .47, -.35], [.24, .47, -.35]], .026, mint, desk);
    drum(.44, .13, [1.01, .42, -.34], copper, desk);
    drum(.37, .22, [1.01, .52, -.34], graphite, desk);
    drum(.33, .04, [1.01, .642, -.34], nickel, desk);
    block([.055, .016, .20], [1.01, .668, -.52], graphite, .008, desk);
    for (const [i, surface] of [jade, mint, apricot, porcelain].entries()) {
      const x = -1.13 + i * .75;
      block([.62, .11, .6], [x, .39, .57], graphite, .055, desk);
      const key = block([.53, .19, .51], [x, .49, .57], surface, .075, desk);
      key.userData.destination = dashboardKeys[i];
    }
    for (const x of [-1.53, 1.53])
      for (const z of [-.88, .88])
        pin(x, z, .369, desk);
  }

  function badge(checklist = false) {
    block([1.96, 2.28, .30], [0, 0, 0], checklist ? copper : jade, .16);
    block([1.78, 2.08, .09], [0, 0, .167], porcelain, .08);
    block([.72, .18, .16], [0, 1.03, .15], graphite, .08);
    if (checklist) {
      for (const y of [.51, -.05, -.60]) {
        cord([[-.69, y, .24], [-.58, y - .11, .25], [-.38, y + .15, .25]], .055, jade);
        block([.73, .085, .06], [.22, y, .235], graphite, .035);
      }
    }
    else {
      band(.26, .076, [0, 1.36, 0], copper);
      oval([.32, .33, .10], [-.10, .32, .23], jade);
      oval([.56, .32, .10], [-.10, -.28, .23], jade);
      block([.98, .08, .07], [-.10, -.78, .24], copper, .035);
    }
    root.rotation.z = -.12;
  }

  function volumes() {
    for (const [i, cover] of [jade, porcelain, apricot].entries()) {
      const book = new Group();
      const h = [2.1, 2.42, 1.9][i] ?? 2;
      book.position.set((i - 1) * .57, h / 2 - 1.12, (i - 1) * .06);
      if (i === 2)
        book.rotation.z = -.18;
      root.add(book);
      block([.43, h - .12, 1.22], [0, 0, 0], porcelain, .05, book);
      for (const x of [-.24, .24])
        block([.08, h, 1.36], [x, 0, 0], cover, .04, book);
      block([.54, h, .18], [0, 0, .61], cover, .08, book);
      for (const y of [h * .31, -h * .31])
        block([.46, .055, .06], [0, y, .713], copper, .02, book);
      block([.26, .4, .04], [0, .03, .723], graphite, .035, book);
    }
  }

  function message(parent: Group, surface: MeshStandardMaterial) {
    const outline = new Shape();
    outline.moveTo(-.80, .56);
    outline.lineTo(.78, .56);
    outline.quadraticCurveTo(1, .56, 1, .32);
    outline.lineTo(1, -.28);
    outline.quadraticCurveTo(1, -.50, .75, -.50);
    outline.lineTo(-.30, -.50);
    outline.lineTo(-.75, -.83);
    outline.lineTo(-.71, -.50);
    outline.quadraticCurveTo(-1, -.50, -1, -.26);
    outline.lineTo(-1, .32);
    outline.quadraticCurveTo(-1, .56, -.8, .56);
    casting(outline, .20, .08, [0, 0, 0], surface, parent);
    for (const x of [-.48, 0, .48])
      oval([.105, .105, .052], [x, .03, .282], surface === jade ? mint : copper, parent);
  }

  function conversation() {
    const back = new Group();
    back.position.set(-.39, .45, -.23);
    back.rotation.z = .10;
    const front = new Group();
    front.position.set(.32, -.27, .27);
    front.rotation.z = -.10;
    root.add(back, front);
    message(back, jade);
    message(front, porcelain);
  }

  function handset() {
    const outline = new Shape();
    outline.moveTo(-1.45, .06);
    outline.bezierCurveTo(-1.26, 1.15, 1.25, 1.15, 1.45, .06);
    outline.lineTo(1.38, -.23);
    outline.quadraticCurveTo(1.03, -.43, .81, -.16);
    outline.lineTo(.74, .09);
    outline.bezierCurveTo(.47, .53, -.46, .53, -.74, .09);
    outline.lineTo(-.81, -.16);
    outline.quadraticCurveTo(-1.06, -.43, -1.38, -.23);
    outline.closePath();
    casting(outline, .38, .115, [0, 0, -.2], jade);
    for (const x of [-1.14, 1.14]) {
      const ear = new Group();
      ear.position.set(x, -.19, 0);
      ear.rotation.z = x * .36;
      root.add(ear);
      drum(.43, .16, [0, 0, 0], jade, ear);
      drum(.49, .11, [0, -.12, 0], copper, ear);
      drum(.52, .20, [0, -.24, 0], porcelain, ear);
      drum(.39, .025, [0, -.35, 0], graphite, ear);
      for (let i = 0; i < 8; i++)
        drum(.044, .015, [.22 * Math.cos(i * Math.PI / 4), -.37, .22 * Math.sin(i * Math.PI / 4)], nickel, ear);
    }
    root.rotation.set(-.70, 0, -.65);
  }

  function network() {
    const points: Position[] = [[-.96, .40, .34], [.78, .82, -.46], [.93, -.38, .79], [-.68, -.54, -.70]];
    for (const [a, b] of [[0, 1], [1, 2], [0, 3], [2, 3]] as const) {
      const p = points[a]!, q = points[b]!;
      cord([p, [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2], q], .074, copper);
    }
    for (const [i, p] of points.entries()) {
      block([.75, .32, .75], p, graphite, .13);
      block([.72, .16, .72], [p[0], p[1] + .19, p[2]], [jade, porcelain, mint, apricot][i]!, .08);
    }
  }

  function funnel() {
    profile([[.17, -1.08], [.25, -1.08], [.25, -.42], [.44, -.22], [1.12, .60], [1.13, .75], [1.08, .80], [.99, .73], [.38, -.12], [.17, -.38], [.17, -1.08]], copper);
    const rim = band(1.1, .085, [0, .75, 0], jade);
    rim.rotation.x = Math.PI / 2;
    drum(.30, .13, [0, -.90, 0], graphite);
    root.rotation.z = -.20;
  }

  function megaphone() {
    const horn = new Group();
    horn.rotation.z = -1.32;
    root.add(horn);
    profile([[.21, -1.06], [.36, -.93], [.39, -.38], [.56, .19], [.95, .81], [.98, .98], [.89, 1.01], [.79, .82], [.44, .20], [.22, -.32]], porcelain, horn);
    const rim = band(.95, .088, [0, .97, 0], copper, horn);
    rim.rotation.x = Math.PI / 2;
    drum(.37, .38, [0, -.85, 0], jade, horn);
    oval([.20, .27, .20], [0, .26, 0], graphite, horn);
    block([.35, .90, .38], [-.43, -.48, 0], jade, .12).rotation.z = -.22;
    root.rotation.y = -.47;
  }

  function chart() {
    block([2.18, .22, 1.08], [0, -.90, 0], graphite, .10);
    for (const [i, h] of [.78, 1.30, 1.94].entries()) {
      const x = (i - 1) * .61;
      block([.48, h, .64], [x, -.80 + h / 2, 0], [jade, copper, porcelain][i]!, .07);
      block([.38, .04, .54], [x, -.78 + h, 0], mint, .018);
    }
  }

  function crew() {
    for (const [i, surface] of [jade, apricot, porcelain].entries()) {
      const x = (i - 1) * .86, y = i === 1 ? .28 : 0, z = i === 1 ? -.26 : .14;
      oval([.38, .4, .35], [x, y + .40, z], surface);
      oval([.53, .63, .38], [x, y - .45, z], surface);
      const ring = band(.28, .05, [x, y + .01, z], copper);
      ring.rotation.x = Math.PI / 2;
    }
  }

  function gear() {
    const outline = new Shape();
    const teeth = 12;
    for (let i = 0; i < teeth * 4; i++) {
      const r = i % 4 === 1 || i % 4 === 2 ? 1.2 : .99;
      const a = i * Math.PI * 2 / (teeth * 4);
      if (i === 0)
        outline.moveTo(r * Math.cos(a), r * Math.sin(a));
      else
        outline.lineTo(r * Math.cos(a), r * Math.sin(a));
    }
    outline.closePath();
    const hole = new Path();
    hole.absarc(0, 0, .43, 0, Math.PI * 2, true);
    outline.holes.push(hole);
    casting(outline, .32, .065, [0, 0, -.18], jade);
    for (const z of [-.21, .19])
      band(.45, .095, [0, 0, z], copper);
    for (let i = 0; i < 6; i++)
      oval([.082, .082, .035], [.75 * Math.cos(i * Math.PI / 3), .75 * Math.sin(i * Math.PI / 3), .19], nickel);
  }

  function wallet() {
    block([2.24, 1.40, .24], [-.14, .24, -.18], copper, .14).rotation.z = .15;
    block([2.36, 1.49, .36], [0, 0, .08], jade, .16);
    block([.64, .43, .10], [.87, .08, .30], porcelain, .07);
    oval([.10, .10, .035], [.82, .08, .365], copper);
    for (let i = 0; i < 8; i++)
      block([.12, .026, .029], [-.91 + i * .24, -.57, .268], mint, .012);
  }
  const build: Record<WorkspaceModule, () => void> = {
    dashboard: consoleDesk, employees: () => badge(), knowledge: volumes, conversations: conversation,
    calls: handset, "follow-ups": () => badge(true), "workspace-map": network, leads: funnel,
    campaigns: megaphone, analytics: chart, team: crew, settings: gear, billing: wallet,
  };
  build[section]();
  const bounds = new Box3().setFromObject(root);
  const center = bounds.getCenter(new Vector3());
  const size = bounds.getSize(new Vector3());
  const scaled = new Group();
  root.position.sub(center);
  scaled.add(root);
  const span = section === "analytics" || section === "knowledge" ? 2.65 : 3.08;
  scaled.scale.setScalar(span / Math.max(size.x, size.y, size.z));
  return { scaled, finishes };
}

export function createModuleModel(canvas: HTMLCanvasElement, section: WorkspaceModule, unavailable: () => void) {
  const view = createViewport(canvas, null, unavailable);
  if (!view) return null;
  const { render, camera } = view;
  const light = studioLight();
  for (const item of view.scene.children) {
    if (item instanceof Light) item.intensity *= 0.72;
  }
  view.scene.environment = light;
  view.scene.environmentIntensity = .78;
  const { scaled, finishes } = makeObject(section);
  view.scene.add(scaled);
  view.camera.position.set(0, 2.25, 5.9);
  view.camera.lookAt(0, 0, 0);

  function draw(angle: number) {
    scaled.rotation.y = -0.38 + angle * Math.PI / 180;
    render();
  }
  const picker = new Raycaster();
  const pointer = new Vector2();

  function shortcutAt(x: number, y: number): WorkspaceModule | null {
    if (section !== "dashboard") return null;
    pointer.set(2 * x - 1, 1 - 2 * y);
    picker.setFromCamera(pointer, camera);
    const hit = picker.intersectObject(scaled)[0];
    return hit?.object.userData.destination ?? null;
  }
  draw(0);
  return {
    draw,
    shortcutAt,
    dispose() {
      view.dispose(finishes);
      light.dispose();
    },
  };
}
