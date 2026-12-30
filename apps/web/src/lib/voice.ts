type Meter = (level: number, device: string) => void;

export async function recordSpeech(
  onStop: (audio: Blob) => void,
  onError: () => void,
  onLevel?: Meter,
  seconds = 60,
) {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  });
  let context: AudioContext | undefined;
  let meter: number | undefined;
  let timer: number | undefined;
  let discard = false;
  const close = () => {
    clearTimeout(timer);
    clearInterval(meter);
    stream.getTracks().forEach((track) => track.stop());
    if (context && context.state !== "closed") void context.close();
  };
  try {
    const recorder = new MediaRecorder(stream);
    const chunks: Blob[] = [];
    const stop = (cancel = false) => {
      discard ||= cancel;
      if (recorder.state !== "inactive") recorder.stop();
      close();
    };
    if (onLevel) {
      const name = stream.getAudioTracks()[0]?.label || "Microphone";
      onLevel(0, name);
      context = new AudioContext();
      const analyser = context.createAnalyser();
      analyser.fftSize = 2048;
      context.createMediaStreamSource(stream).connect(analyser);
      const data = new Float32Array(analyser.fftSize);
      void context.resume().catch(() => {});
      meter = window.setInterval(() => {
        analyser.getFloatTimeDomainData(data);
        const rms = Math.sqrt(data.reduce((sum, v) => sum + v * v, 0) / data.length);
        onLevel(Math.min(1, Math.sqrt(rms * 6)), name);
      }, 100);
    }
    recorder.ondataavailable = (event) => chunks.push(event.data);
    recorder.onerror = () => {
      stop(true);
      onError();
    };
    recorder.onstop = () => {
      close();
      if (!discard) onStop(new Blob(chunks, { type: recorder.mimeType }));
    };
    recorder.start();
    timer = window.setTimeout(() => stop(), seconds * 1000);
    return stop;
  } catch (error) {
    close();
    throw error;
  }
}

// Measure short frames so one click cannot make an otherwise silent clip pass.
// Keep 300 ms on each side to preserve quiet consonants.
export function prepareSpeech(samples: Float32Array) {
  const frame = 320;
  const levels: number[] = [];
  let peak = 0;
  let strongest = 0;
  for (let offset = 0; offset < samples.length; offset += frame) {
    let power = 0;
    for (let i = offset; i < Math.min(offset + frame, samples.length); i++) {
      const value = samples[i] ?? 0;
      peak = Math.max(peak, Math.abs(value));
      power += value * value;
    }
    const level = Math.sqrt(power / frame);
    strongest = Math.max(strongest, level);
    levels.push(level);
  }
  const threshold = Math.max(0.001, Math.min(0.01, strongest * 0.035));
  const active = levels.flatMap((level, i) => (level >= threshold ? [i] : []));
  if (active.length < 7) throw new Error("We couldn’t hear you. Check your mic and speak closer to it.");
  const from = Math.max(0, ((active[0] ?? 0) - 15) * frame);
  const to = Math.min(samples.length, ((active.at(-1) ?? 0) + 16) * frame);
  const pcm = new Int16Array(to - from);
  const gain = Math.max(1, Math.min(8, 0.85 / peak));
  for (let i = from; i < to; i++)
    pcm[i - from] = Math.round(Math.max(-1, Math.min(1, (samples[i] ?? 0) * gain)) * 32767);
  return pcm;
}

export async function audioForm(audio: Blob, language: string) {
  const decoder = new OfflineAudioContext(1, 1, 16000);
  const decoded = await decoder.decodeAudioData(await audio.arrayBuffer());
  const pcm = prepareSpeech(decoded.getChannelData(0));
  const form = new FormData();
  form.set("audio", new Blob([pcm.buffer]), "speech.pcm");
  form.set("language", language);
  return form;
}
