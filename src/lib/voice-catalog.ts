// Fish Audio voice characters offered for each voice language.
// Every language has one main female voice and two optional voices.
// The optional voices give a second female and a male voice where the male is
// clear and warm; where no good male voice exists, a second female is used.
// Swap only the voice ID or name of one entry to change a character.
export type VoiceGender = "female" | "male";

export type VoiceCharacter = {
  id: string;
  name: string;
  gender: VoiceGender;
  role: "main" | "extra";
};

const englishVoices: VoiceCharacter[] = [
  { id: "e3cd384158934cc9a01029cd7d278634", name: "Laura", gender: "female", role: "main" },
  { id: "b347db033a6549378b48d00acb0d06cd", name: "Selene", gender: "female", role: "extra" },
  { id: "bf322df2096a46f18c579d0baa36f41d", name: "Adrian", gender: "male", role: "extra" },
];

export const voiceCatalog: Record<string, VoiceCharacter[]> = {
  "en-IN": englishVoices,
  "en-US": englishVoices,
  "hi-IN": [
    { id: "fc53c5a8a3fd4e2aaa1d4b7eded7ef3f", name: "Gentle Hindi Female", gender: "female", role: "main" },
    { id: "2f64e528a4f2406691925ab1e0ed5b7f", name: "Ananya", gender: "female", role: "extra" },
    { id: "6366ea69a97d41ada9eb855a64e56fba", name: "Bunty", gender: "male", role: "extra" },
  ],
  "te-IN": [
    // Sravani keeps her name; her voice is a clear, gentle and sweet Telugu female voice.
    { id: "dd6199ce73f04bf18b10e1687c8472ed", name: "Sravani", gender: "female", role: "main" },
    { id: "8248a0215aa341e9978e37f0565b6eac", name: "Lakshmi", gender: "female", role: "extra" },
    { id: "3fa40f9596bb4f0c8cd1d796eac43fa5", name: "Vikram", gender: "male", role: "extra" },
  ],
  "ta-IN": [
    { id: "0df3ec0735ae44a5a27c7b0009239210", name: "Ilampen Kural", gender: "female", role: "main" },
    { id: "31792949c082466bab25d6f3327ac216", name: "Sneha", gender: "female", role: "extra" },
    { id: "d8f32f60ec1f42f789b831f449cf43c0", name: "Clear Tamil Narrator", gender: "male", role: "extra" },
  ],
  "kn-IN": [
    { id: "73e349f449fa41a58f754994ce55ef00", name: "Komal", gender: "female", role: "main" },
    { id: "74ee7f2eacf64a44bb29ac31fb83e885", name: "Gentle Kannada Voice", gender: "female", role: "extra" },
    { id: "56e03b67752c41b19b894777ee9006c0", name: "Prajwal", gender: "male", role: "extra" },
  ],
  "ml-IN": [
    { id: "794b458b1605411c9a249d067b7022dd", name: "Gayatri", gender: "female", role: "main" },
    { id: "c53ae4c2496a4376900691e99f790be1", name: "RN", gender: "female", role: "extra" },
    { id: "587bcf8d3b864fadadc3a10bbb819e9b", name: "Friendly Malayalam Speaker", gender: "male", role: "extra" },
  ],
  "mr-IN": [
    { id: "fbc9e8ecd2bf40eab03f432ca3fd1077", name: "Calm Marathi Woman", gender: "female", role: "main" },
    { id: "4c7b5fd24ef741f19cfc9507a0455616", name: "Sai", gender: "female", role: "extra" },
    { id: "f7c0cb8373774cf59aa926b6d2499563", name: "Warm Marathi Narrator", gender: "male", role: "extra" },
  ],
  "bn-IN": [
    { id: "a776116d6eb04deba4cc5222cad3e6bd", name: "Soft Bengali Girl", gender: "female", role: "main" },
    { id: "d017252f4aa447509f0bf0111c56e8c0", name: "Bengali Melody", gender: "female", role: "extra" },
    { id: "e3856b21a37d4a648395292b21539d45", name: "Romel", gender: "male", role: "extra" },
  ],
  "pa-IN": [
    { id: "3e9cca3ba8ea4ed58eb8b34e3d83e27a", name: "Sahaj Punjabi Voice", gender: "female", role: "main" },
    { id: "bacf595435f04f55ba66e0305b3acec2", name: "Warm Punjabi Voice", gender: "female", role: "extra" },
    { id: "4353f2ba29614cadbcd76e94538bbfcc", name: "Gurpreet", gender: "male", role: "extra" },
  ],
  "or-IN": [
    { id: "3292492298164a75849451621ab6b9dd", name: "Youthful Odia Voice", gender: "female", role: "main" },
    { id: "06e58bc6ec8a4bc8a33408cd7f980a68", name: "Farhin", gender: "female", role: "extra" },
    { id: "52a32230eab74ccd8678df902add3dfb", name: "Odia Male Voice", gender: "male", role: "extra" },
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
