import { DataTexture, EquirectangularReflectionMapping, FloatType, RGBAFormat } from "three";

// Rectangular studio lights reflected in the enamel and turned metal.
export function studioLight() {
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
