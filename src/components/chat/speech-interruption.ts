const CALIBRATION_MS = 160;
const SUSTAINED_SOUND_MS = 125;
const MIN_VOLUME = 0.012;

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
    if (calibrating || volume < Math.max(MIN_VOLUME, background * 2.5, background + 0.008)) {
      // A syllable or playback leakage during startup should not set the floor.
      if (!calibrating || volume < background) background += (volume - background) * 0.18;
      louderSince = undefined;
      return false;
    }

    louderSince ??= now;
    return now - louderSince >= SUSTAINED_SOUND_MS;
  };
}

export function watchForSpeech(onSpeech: () => void, onUnavailable: () => void): () => void {
  const mediaDevices = navigator.mediaDevices;
  if (!mediaDevices?.getSupportedConstraints().echoCancellation || !window.AudioContext) {
    onUnavailable();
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
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    if (!active) {
      media.getTracks().forEach((track) => track.stop());
      return;
    }
    stream = media;
    if (media.getAudioTracks()[0]?.getSettings().echoCancellation === false) {
      throw new Error("Echo cancellation is unavailable");
    }
    context = new AudioContext();
    const analyser = context.createAnalyser();
    analyser.fftSize = 1024;
    const samples = new Float32Array(analyser.fftSize);
    context.createMediaStreamSource(stream).connect(analyser);
    const silentOutput = context.createGain();
    silentOutput.gain.value = 0;
    analyser.connect(silentOutput).connect(context.destination);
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

  void monitor().catch(() => {
    if (!active) return;
    stop();
    onUnavailable();
  });
  return stop;
}
