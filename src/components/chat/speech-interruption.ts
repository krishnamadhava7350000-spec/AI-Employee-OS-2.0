const CALIBRATION_MS = 250;
const SUSTAINED_SOUND_MS = 140;
const MIN_VOLUME = 0.025;

export function createInterruptionDetector() {
  let startedAt: number | undefined;
  let louderSince: number | undefined;
  let background = 0;

  return (volume: number, now: number): boolean => {
    if (startedAt === undefined) {
      startedAt = now;
      background = volume;
    }

    const calibrating = now - startedAt < CALIBRATION_MS;
    if (calibrating || volume < Math.max(MIN_VOLUME, background * 3)) {
      background += (volume - background) * 0.08;
      louderSince = undefined;
      return false;
    }

    louderSince ??= now;
    return now - louderSince >= SUSTAINED_SOUND_MS;
  };
}

export function watchForSpeech(onSpeech: () => void): () => void {
  const mediaDevices = navigator.mediaDevices;
  if (!mediaDevices?.getSupportedConstraints().echoCancellation || !window.AudioContext) {
    return () => {};
  }

  let active = true;
  let stream: MediaStream | undefined;
  let context: AudioContext | undefined;
  let frame: number | undefined;

  const stop = () => {
    active = false;
    if (frame !== undefined) cancelAnimationFrame(frame);
    stream?.getTracks().forEach((track) => track.stop());
    if (context && context.state !== "closed") void context.close().catch(() => {});
    stream = undefined;
    context = undefined;
  };

  async function monitor() {
    const media = await mediaDevices.getUserMedia({
      audio: { echoCancellation: { exact: true }, noiseSuppression: true, autoGainControl: false },
    });
    if (!active) {
      media.getTracks().forEach((track) => track.stop());
      return;
    }
    stream = media;
    context = new AudioContext();
    const analyser = context.createAnalyser();
    analyser.fftSize = 1024;
    const samples = new Float32Array(analyser.fftSize);
    context.createMediaStreamSource(stream).connect(analyser);
    await context.resume();
    if (!active) return;

    const detected = createInterruptionDetector();
    const sample = (now: number) => {
      if (!active) return;
      analyser.getFloatTimeDomainData(samples);
      const meanSquare = samples.reduce((sum, value) => sum + value * value, 0) / samples.length;
      if (detected(Math.sqrt(meanSquare), now)) {
        stop();
        onSpeech();
        return;
      }
      frame = requestAnimationFrame(sample);
    };
    frame = requestAnimationFrame(sample);
  }

  void monitor().catch(stop);
  return stop;
}
