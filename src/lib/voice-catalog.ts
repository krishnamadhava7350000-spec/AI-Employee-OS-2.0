// Fish Audio voice characters offered for each voice language.
// Every language has one main clear and sweet female voice and two optional
// voices: a second female and a male voice where a clear male voice exists.
// Character names stay the same when a voice ID changes. Swap only the voice
// ID of one entry to change a character's voice, not the character name.
export type VoiceGender = "female" | "male";

export type VoiceCharacter = {
  id: string;
  name: string;
  gender: VoiceGender;
  role: "main" | "extra";
  note: string;
};

const englishVoices: VoiceCharacter[] = [
  { id: "e3cd384158934cc9a01029cd7d278634", name: "Laura", gender: "female", role: "main", note: "clear female narrator" },
  { id: "b347db033a6549378b48d00acb0d06cd", name: "Selene", gender: "female", role: "extra", note: "soft calm female voice" },
  { id: "bf322df2096a46f18c579d0baa36f41d", name: "Adrian", gender: "male", role: "extra", note: "steady male narrator" },
];

export const voiceCatalog: Record<string, VoiceCharacter[]> = {
  "en-IN": englishVoices,
  "en-US": englishVoices,
  "hi-IN": [
    // Friendly Hindi Voice: clear, crisp, friendly and cheerful.
    { id: "94fc4065e6e04b9baf1aea2107e91d66", name: "Ishani", gender: "female", role: "main", note: "clear friendly Hindi female voice" },
    // Aryan, Fish Official: clear, friendly and bright young Hindi male voice.
    { id: "4ebf5f78ef984caba1fbf70c8803f12b", name: "Aryan", gender: "male", role: "extra", note: "clear friendly Hindi male voice" },
    // Bunty: warm, friendly and confident Hindi male voice.
    { id: "6366ea69a97d41ada9eb855a64e56fba", name: "Sanjay", gender: "male", role: "extra", note: "warm confident Hindi male voice" },
  ],
  "te-IN": [
    // Sravani keeps her name; her voice is a clear, gentle and sweet Telugu female voice.
    { id: "dd6199ce73f04bf18b10e1687c8472ed", name: "Sravani", gender: "female", role: "main", note: "clear gentle sweet Telugu female voice" },
    // Fish Official Telugu female voice: bright and expressive.
    { id: "171122b90809487fa626406f8337e994", name: "Anvitha", gender: "female", role: "extra", note: "bright expressive Telugu female voice" },
    { id: "3fa40f9596bb4f0c8cd1d796eac43fa5", name: "Karthik", gender: "male", role: "extra", note: "clear professional Telugu male voice" },
  ],
  "ta-IN": [
    // Young, clear, warm and friendly native Tamil female voice.
    { id: "0df3ec0735ae44a5a27c7b0009239210", name: "Kavya", gender: "female", role: "main", note: "clear warm Tamil female voice" },
    { id: "31792949c082466bab25d6f3327ac216", name: "Pavithra", gender: "female", role: "extra", note: "clear friendly Tamil female voice" },
    { id: "d8f32f60ec1f42f789b831f449cf43c0", name: "Kathir", gender: "male", role: "extra", note: "deep clear Tamil male voice" },
  ],
  "kn-IN": [
    // Chaitra, Fish Official: clear, friendly and professional Kannada female voice.
    { id: "86e2003b9e864c40992f941139e63f4c", name: "Chaitra", gender: "female", role: "main", note: "clear professional Kannada female voice" },
    // Calm, clear and storytelling Kannada female voice (clean source audio).
    { id: "92dbed0026104689bc0bca1e516e2061", name: "Anita", gender: "female", role: "extra", note: "calm storytelling Kannada female voice" },
    { id: "56e03b67752c41b19b894777ee9006c0", name: "Prajwal", gender: "male", role: "extra", note: "clear brisk Kannada male voice" },
  ],
  "ml-IN": [
    // Gayatri, Fish Official: clear, empathetic native Malayalam.
    { id: "794b458b1605411c9a249d067b7022dd", name: "Gayatri", gender: "female", role: "main", note: "clear empathetic Malayalam female voice" },
    // Soft, warm, smooth and gentle female voice.
    { id: "c53ae4c2496a4376900691e99f790be1", name: "Anjali", gender: "female", role: "extra", note: "soft warm gentle Malayalam female voice" },
    { id: "587bcf8d3b864fadadc3a10bbb819e9b", name: "Arun", gender: "male", role: "extra", note: "friendly clear Malayalam male voice" },
  ],
  "mr-IN": [
    // Calm, warm, gentle, clear and smooth native Marathi female voice.
    { id: "fbc9e8ecd2bf40eab03f432ca3fd1077", name: "Sai", gender: "female", role: "main", note: "calm warm gentle Marathi female voice" },
    // Fish Official Marathi female voice.
    { id: "4c7b5fd24ef741f19cfc9507a0455616", name: "Meera", gender: "female", role: "extra", note: "clear professional Marathi female voice" },
    { id: "f7c0cb8373774cf59aa926b6d2499563", name: "Sameer", gender: "male", role: "extra", note: "warm clear Marathi male voice" },
  ],
  "bn-IN": [
    // Soft, warm, smooth, gentle and clear native Bengali female voice.
    { id: "d017252f4aa447509f0bf0111c56e8c0", name: "Nusrat", gender: "female", role: "main", note: "soft warm gentle Bengali female voice" },
    // Soft, warm, calm and gentle native Bengali female voice.
    { id: "a776116d6eb04deba4cc5222cad3e6bd", name: "Mou", gender: "female", role: "extra", note: "calm expressive Bengali female voice" },
    { id: "e3856b21a37d4a648395292b21539d45", name: "Romel", gender: "male", role: "extra", note: "calm professional Bengali male voice" },
  ],
  "gu-IN": [
    // Madhur Gujarati voice: sweet, clear, crisp, friendly and warm.
    { id: "0d59cab4a53e49e385bd19d981fc7f77", name: "Hetal", gender: "female", role: "main", note: "sweet clear friendly Gujarati female voice" },
    // Fish Official Gujarati female voice: clear and professional.
    { id: "65df8ca39f644eb0b603b68ad6822167", name: "Janki", gender: "female", role: "extra", note: "clear professional Gujarati female voice" },
    // Fish Official Gujarati male voice: clear and confident.
    { id: "e4349954438b4cc08d4b64185decb020", name: "Hardik", gender: "male", role: "extra", note: "clear brisk Gujarati male voice" },
  ],
  "pa-IN": [
    // Clear, smooth and calm Punjabi female voice (clean source audio).
    { id: "d45d7419aca445eb9a4787331d050030", name: "Simran", gender: "female", role: "main", note: "clear smooth calm Punjabi female voice" },
    // Calm and pleasant Punjabi female voice (clean source audio).
    { id: "3e9cca3ba8ea4ed58eb8b34e3d83e27a", name: "Harleen", gender: "female", role: "extra", note: "calm pleasant Punjabi female voice" },
    // Fish Official Punjabi male voice: clear and friendly.
    { id: "25c2cfd3d6194a3aa34850dfde4b20b5", name: "Gurpreet", gender: "male", role: "extra", note: "clear friendly Punjabi male voice" },
  ],
  "or-IN": [
    // Clear, crisp and energetic Odia female voice (clean source audio).
    { id: "80dd00eab940422f8228f6a8700f1b78", name: "Ipsita", gender: "female", role: "main", note: "clear crisp energetic Odia female voice" },
    // Clear, calm and friendly Odia female voice (clean source audio).
    { id: "8a3d1a299efe47bcb05f5ec7d061e3f1", name: "Farhin", gender: "female", role: "extra", note: "clear calm friendly Odia female voice" },
    // Clear, crisp and measured Odia male voice (clean source audio).
    { id: "8b8cbda758514dc5b6494b7238269784", name: "Bikash", gender: "male", role: "extra", note: "clear crisp measured Odia male voice" },
  ],
  "as-IN": [
    // Soft, calm and gentle Assamese female voice (clean source audio).
    { id: "756940ba2b39448fb663a8a723090cf6", name: "Rupali", gender: "female", role: "main", note: "soft calm gentle Assamese female voice" },
    // Assamese Young Female: clear, calm and friendly.
    { id: "2dcb20f319694c6eb077a4113cac2740", name: "Junali", gender: "female", role: "extra", note: "clear calm friendly Assamese female voice" },
    // Clear and confident Assamese male voice.
    { id: "ec728313bf7341bfaeef312adf35d011", name: "Varsit", gender: "male", role: "extra", note: "clear confident Assamese male voice" },
  ],
};

// Exact region match first, then the same base language, then Indian English.
export function voicesForLanguage(language: string | undefined): VoiceCharacter[] {
  const code = language?.trim().toLowerCase() ?? "";
  const keys = Object.keys(voiceCatalog);
  const exact = keys.find((key) => key.toLowerCase() === code);
  if (exact) return voiceCatalog[exact]!;
  const base = code.split(/[-_]/)[0];
  const match = keys.find((key) => key.toLowerCase().split("-")[0] === base);
  return voiceCatalog[match ?? "en-IN"]!;
}

export function findVoiceCharacter(voiceId: string | undefined): VoiceCharacter | undefined {
  const id = voiceId?.trim().toLowerCase();
  if (!id) return undefined;
  for (const list of Object.values(voiceCatalog)) {
    const found = list.find((voice) => voice.id === id);
    if (found) return found;
  }
  return undefined;
}

// The main voice of the language, or a requested catalog voice if it is valid.
export function fishVoiceId(language: string | undefined, requestedVoice?: string) {
  return findVoiceCharacter(requestedVoice)?.id ?? voicesForLanguage(language)[0]!.id;
}

export function mainVoiceFor(language: string | undefined): VoiceCharacter {
  return voicesForLanguage(language).find((voice) => voice.role === "main") ?? voicesForLanguage(language)[0]!;
}
