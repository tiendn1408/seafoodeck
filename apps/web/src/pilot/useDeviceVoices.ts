import { useEffect, useState } from 'react';
import { availableVoices, speechAvailable } from './speechVoice';

/** The device's speech voices; they often arrive late, so follow `voiceschanged`. */
export function useDeviceVoices(): SpeechSynthesisVoice[] {
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>(() => availableVoices());
  useEffect(() => {
    if (!speechAvailable()) return;
    const synth = window.speechSynthesis;
    const update = () => setVoices(availableVoices());
    synth.addEventListener?.('voiceschanged', update);
    update();
    return () => synth.removeEventListener?.('voiceschanged', update);
  }, []);
  return voices;
}
