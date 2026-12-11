/**
 * Notification sound + optional voice announcement for the display screen.
 *
 * Browsers block audio until the user interacts with the page, so the display
 * shows an "Enable sound" button that unlocks the AudioContext.
 */
let audioContext = null;
let voiceEnabled = true;

export const isSoundReady = () => audioContext !== null && audioContext.state === "running";

export const enableSound = async () => {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return false;
  audioContext ??= new Ctx();
  await audioContext.resume();
  chime(); // confirmation beep
  return isSoundReady();
};

export const setVoiceEnabled = (value) => {
  voiceEnabled = Boolean(value);
};

/** Pleasant two-tone "ding-dong". */
export const chime = () => {
  if (!isSoundReady()) return;
  const now = audioContext.currentTime;
  [
    { freq: 880, start: 0, length: 0.45 },
    { freq: 660, start: 0.38, length: 0.7 },
  ].forEach(({ freq, start, length }) => {
    const osc = audioContext.createOscillator();
    const gain = audioContext.createGain();
    osc.type = "sine";
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, now + start);
    gain.gain.exponentialRampToValueAtTime(0.35, now + start + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + start + length);
    osc.connect(gain).connect(audioContext.destination);
    osc.start(now + start);
    osc.stop(now + start + length + 0.05);
  });
};

/** Speak "Appointment A 0 0 1, <name>, please proceed" using the browser's TTS. */
export const announce = ({ appointmentNumber, name }) => {
  if (!voiceEnabled || !("speechSynthesis" in window)) return;
  const spokenNumber = appointmentNumber.replace("A-", "A ").replace(/^A 0*/, "A ");
  const utterance = new SpeechSynthesisUtterance(
    `Appointment ${spokenNumber}. ${name}. Please proceed to the doctor.`
  );
  utterance.rate = 0.95;
  window.speechSynthesis.cancel();
  setTimeout(() => window.speechSynthesis.speak(utterance), 1200); // let the chime finish
};

/** Chime, then voice. */
export const notify = (appointment) => {
  chime();
  announce(appointment);
};
