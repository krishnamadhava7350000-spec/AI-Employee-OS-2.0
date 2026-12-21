export type Recognition = {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((event: {
    resultIndex: number;
    results: ArrayLike<{ isFinal: boolean; 0?: { transcript: string } }>;
  }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
};

export type RecognitionConstructor = new () => Recognition;

export function getSpeechRecognition(): RecognitionConstructor | undefined {
  const browser = window as Window & {
    SpeechRecognition?: RecognitionConstructor;
    webkitSpeechRecognition?: RecognitionConstructor;
  };
  return browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
}

// Languages offered for dictation and reply playback. The browser can only
// recognize or speak a language when the device has support for it.
export const voiceLanguages = [
  "en-IN",
  "en-US",
  "hi-IN",
  "te-IN",
  "ta-IN",
  "kn-IN",
  "ml-IN",
  "mr-IN",
  "bn-IN",
  "gu-IN",
  "pa-IN",
  "or-IN",
  "as-IN",
];

export function getDictationLanguages(): string[] {
  return [...new Set([...voiceLanguages, ...navigator.languages])];
}

// Short sample sentence per language for the "Test voice" button.
export const voiceSamples: Record<string, string> = {
  "en-IN": "Hello. This is how I sound. How can I help you today?",
  "en-US": "Hello. This is how I sound. How can I help you today?",
  "hi-IN": "नमस्ते। मैं आपकी कैसे मदद कर सकता हूँ?",
  "te-IN": "నమస్కారం. నేను మీకు ఎలా సహాయం చేయగలను?",
  "ta-IN": "வணக்கம். நான் உங்களுக்கு எப்படி உதவ முடியும்?",
  "kn-IN": "ನಮಸ್ಕಾರ. ನಾನು ನಿಮಗೆ ಹೇಗೆ ಸಹಾಯ ಮಾಡಬಹುದು?",
  "ml-IN": "നമസ്കാരം. ഞാൻ നിങ്ങളെ എങ്ങനെ സഹായിക്കാം?",
  "mr-IN": "नमस्कार. मी तुम्हाला कशी मदत करू शकतो?",
  "bn-IN": "নমস্কার। আমি আপনাকে কীভাবে সাহায্য করতে পারি?",
  "gu-IN": "નમસ્તે. હું તમને કેવી રીતે મદદ કરી શકું?",
  "pa-IN": "ਸਤ ਸ੍ਰੀ ਅਕਾਲ। ਮੈਂ ਤੁਹਾਡੀ ਕਿਵੇਂ ਮਦਦ ਕਰ ਸਕਦਾ ਹਾਂ?",
  "or-IN": "ନମସ୍କାର। ମୁଁ ଆପଣଙ୍କୁ କିପରି ସାହାଯ୍ୟ କରିପାରିବି?",
  "as-IN": "নমস্কাৰ। মই আপোনাক কেনেকৈ সহায় কৰিব পাৰোঁ?",
};

// Pick an installed browser voice for a language code. Exact region match first,
// then any voice with the same base language. Returns undefined when the device
// has no voice for that language, so the browser default voice is used.
export function findVoice(
  voices: SpeechSynthesisVoice[],
  language: string,
): SpeechSynthesisVoice | undefined {
  const target = language.toLowerCase();
  const base = target.split("-")[0];
  return (
    voices.find((voice) => voice.lang.toLowerCase() === target) ??
    voices.find((voice) => voice.lang.toLowerCase().split("-")[0] === base)
  );
}
