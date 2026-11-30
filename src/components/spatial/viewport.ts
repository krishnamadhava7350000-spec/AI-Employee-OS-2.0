import {
  AmbientLight, Color, DirectionalLight, InstancedMesh, LineSegments, Mesh, PerspectiveCamera, Scene, WebGLRenderer, type Material,
} from "three";

export function createViewport(canvas: HTMLCanvasElement, background: string | null, onUnavailable: () => void) {
  const context = canvas.getContext("webgl2", { antialias: true, alpha: background === null, powerPreference: "low-power" });
  if (!context) return null;

  const renderer = new WebGLRenderer({ canvas, context, alpha: background === null });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  const scene = new Scene();
  if (background) scene.background = new Color(background);
  const camera = new PerspectiveCamera(36, 1, 0.1, 100);

  scene.add(new AmbientLight(0xe7f7ef, 1.8));
  const warm = new DirectionalLight(0xffd8af, 3.1);
  warm.position.set(-5, 7, 3);
  scene.add(warm);
  const rim = new DirectionalLight(0x77c9d0, 2);
  rim.position.set(4, 2, -5);
  scene.add(rim);

  let lost = false;
  function render() {
    if (lost) return;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || !height) return;

    const aspect = width / height;
    if (camera.aspect !== aspect) {
      camera.aspect = aspect;
      camera.fov = Math.max(36, Math.min(65, 37 / aspect));
      camera.updateProjectionMatrix();
    }
    const ratio = renderer.getPixelRatio();
    if (canvas.width !== Math.floor(width * ratio) || canvas.height !== Math.floor(height * ratio)) {
      renderer.setSize(width, height, false);
    }
    renderer.render(scene, camera);
  }

  const observer = new ResizeObserver(render);
  observer.observe(canvas);
  function contextLost(event: Event) {
    event.preventDefault();
    lost = true;
    onUnavailable();
  }
  canvas.addEventListener("webglcontextlost", contextLost);

  function dispose(extraMaterials: Material[] = []) {
    observer.disconnect();
    canvas.removeEventListener("webglcontextlost", contextLost);
    const geometries = new Set<Mesh["geometry"]>();
    const materials = new Set(extraMaterials);
    scene.traverse((object) => {
      if (!(object instanceof Mesh) && !(object instanceof LineSegments)) return;
      if (object instanceof InstancedMesh) object.dispose();
      geometries.add(object.geometry);
      for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
        materials.add(material);
      }
    });
    geometries.forEach((geometry) => geometry.dispose());
    materials.forEach((material) => material.dispose());
    renderer.dispose();
  }

  return { scene, camera, render, dispose };
}
