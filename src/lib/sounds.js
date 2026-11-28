import applauseUrl from "../assets/applause.ogg";

let audioContext;
let applauseBufferPromise;

function getAudioContext() {
  if (typeof window === "undefined") return null;
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) return null;
  if (!audioContext || audioContext.state === "closed") audioContext = new AudioContextClass();
  if (audioContext.state === "suspended") {
    audioContext.resume().catch((error) => console.warn("Wheel audio could not resume:", error));
  }
  return audioContext;
}

export function unlockAudio() {
  const context = getAudioContext();
  if (context) loadApplause(context);
}

function loadApplause(context) {
  if (!applauseBufferPromise) {
    applauseBufferPromise = fetch(applauseUrl)
      .then((response) => {
        if (!response.ok) throw new Error(`Applause audio request failed (${response.status}).`);
        return response.arrayBuffer();
      })
      .then((audioData) => context.decodeAudioData(audioData))
      .catch((error) => {
        applauseBufferPromise = null;
        console.warn("Could not load audience applause:", error);
        return null;
      });
  }
  return applauseBufferPromise;
}

export function playWheelTick() {
  const context = getAudioContext();
  if (!context) return;
  const now = context.currentTime;
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  oscillator.type = "triangle";
  oscillator.frequency.setValueAtTime(1150, now);
  oscillator.frequency.exponentialRampToValueAtTime(470, now + 0.03);
  gain.gain.setValueAtTime(0.045, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.035);
  oscillator.connect(gain);
  gain.connect(context.destination);
  oscillator.start(now);
  oscillator.stop(now + 0.04);
}

function playWinnerChime(context, start) {
  [523.25, 659.25, 783.99].forEach((frequency, index) => {
    const time = start + index * 0.14;
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = "sine";
    oscillator.frequency.setValueAtTime(frequency, time);
    gain.gain.setValueAtTime(0.001, time);
    gain.gain.exponentialRampToValueAtTime(0.07, time + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.48);
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start(time);
    oscillator.stop(time + 0.5);
  });
}

export function playWinnerSound() {
  const context = getAudioContext();
  if (!context) return;
  const start = context.currentTime + 0.04;
  playWinnerChime(context, start);
  loadApplause(context).then((buffer) => {
    if (!buffer) return;
    const time = context.currentTime + 0.04;
    const duration = Math.min(3.2, buffer.duration);
    const source = context.createBufferSource();
    const gain = context.createGain();
    source.buffer = buffer;
    gain.gain.setValueAtTime(0.001, time);
    gain.gain.linearRampToValueAtTime(0.28, time + 0.12);
    gain.gain.setValueAtTime(0.28, time + duration - 0.18);
    gain.gain.linearRampToValueAtTime(0.001, time + duration);
    source.connect(gain);
    gain.connect(context.destination);
    source.start(time, 0, duration);
  });
}
