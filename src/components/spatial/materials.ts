import { ExtrudeGeometry, MeshStandardMaterial, Shape, Vector2 } from "three";

export function material(color: number, metalness = 0.12) {
  return new MeshStandardMaterial({ color, roughness: 0.47, metalness });
}

/** A beveled, chamfered tile extruded in XY. Callers orient it in world space. */
export function tile(width: number, height: number, depth: number) {
  const x = width / 2;
  const y = height / 2;
  const cut = Math.min(x, y) * 0.27;
  const shape = new Shape([
    [-x + cut, -y], [x - cut, -y], [x, -y + cut], [x, y - cut],
    [x - cut, y], [-x + cut, y], [-x, y - cut], [-x, -y + cut],
  ].map(([x, y]) => new Vector2(x, y)));
  const geometry = new ExtrudeGeometry(shape, {
    depth, bevelEnabled: true, bevelSize: 0.035, bevelThickness: 0.035, bevelSegments: 2,
  });
  geometry.center();
  return geometry;
}
