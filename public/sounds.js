// Short sounds for a few actions. Each one plays once, after the action is saved.
// Where the files come from: /assets/sounds/SOURCES.txt

const SOUNDS = new Set(['income', 'expense', 'reservation', 'handover', 'goal', 'new-cat', 'birth']);
const OFF_KEY = 'furvice_sounds_off';
const TOO_LATE_MS = 2000; // a sound that loads this slowly no longer fits the action

const loading = new Map(); // name -> its loaded sound
let audio = null;
let playing = null;
let lastAsked = 0;
let off = false;
try {
  off = window.localStorage.getItem(OFF_KEY) === '1';
} catch {
  // ignore storage restrictions
}

const wait = (ms) => new Promise((resolve) => { window.setTimeout(resolve, ms); });

// Browsers allow sound only after a click or a key. Phones want it to start inside that click.
function allowSound() {
  if (off) return;
  try {
    audio ??= new AudioContext();
    if (audio.state !== 'running') audio.resume().catch(() => {});
  } catch {
    // no sound on this device
  }
}
if (typeof document !== 'undefined') { // the tests load this file without a page
  for (const type of ['click', 'keydown']) document.addEventListener(type, allowSound, true);
}

async function load(name) {
  const res = await fetch(`/assets/sounds/${name}.mp3`);
  if (!res.ok) throw new Error(`No sound file: ${name}`);
  return audio.decodeAudioData(await res.arrayBuffer());
}

// Loads a sound early, so it can start together with something on the page
export async function prepareSound(name) {
  if (off || !audio) return null;
  if (!loading.has(name)) loading.set(name, load(name));
  try {
    return await loading.get(name);
  } catch {
    loading.delete(name);
    return null;
  }
}

export function stopSound() {
  if (!playing) return;
  const { source, volume } = playing;
  playing = null;
  // A very short fade, because a sudden stop makes a click
  volume.gain.cancelScheduledValues(audio.currentTime);
  volume.gain.setTargetAtTime(0, audio.currentTime, 0.008);
  source.stop(audio.currentTime + 0.04);
}

// Only one sound at a time: a new one stops the old one. It never throws.
export async function playSound(name, { seconds } = {}) {
  if (off || !audio || !SOUNDS.has(name)) return;
  lastAsked += 1;
  const asked = lastAsked;
  const start = performance.now();
  const sound = await prepareSound(name);
  if (audio.state !== 'running') await wait(150); // still waking up
  if (!sound || off || asked !== lastAsked || audio.state !== 'running' || performance.now() - start > TOO_LATE_MS) return;

  stopSound();
  try {
    const source = audio.createBufferSource();
    const volume = audio.createGain();
    source.buffer = sound;
    source.connect(volume).connect(audio.destination);
    source.onended = () => { if (playing?.source === source) playing = null; };
    source.start();
    playing = { source, volume };
    if (seconds && seconds < sound.duration) {
      const end = audio.currentTime + seconds;
      volume.gain.setValueAtTime(1, end - 0.3);
      volume.gain.linearRampToValueAtTime(0, end);
      source.stop(end);
    }
  } catch {
    // the action itself still worked
  }
}

export const soundsAreOn = () => !off;

export function setSounds(on) {
  off = !on;
  if (off) stopSound();
  else allowSound();
  try {
    window.localStorage.setItem(OFF_KEY, off ? '1' : '0');
  } catch {
    // ignore storage restrictions
  }
}
