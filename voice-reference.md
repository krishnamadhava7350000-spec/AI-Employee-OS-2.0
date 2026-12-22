# Voice Reference and Chat Message Guide

## How to ask for a chat voice

When you want to change a voice in the app, tell me the language and the character name.

For example:

- "Change the Hindi voice of Sanjay."
- "Change the Kannada voice of Anita."
- "Change the Telugu voice of Anvitha."

Do not give me a voice ID. Give me the character name. I will find the voice behind that name.

If you remove a character by mistake, tell me the character name and I will restore it.

- Model: Fish Audio s3-pro
- Key: FISH_AUDIO_API_KEY
- File: src/lib/voice-catalog.ts

## Character reference

This table has three names for each voice:

- Character name: the name you use in the app.
- Fish Audio title: the name Fish Audio gives the voice.
- Label: a short description I can remember.

Language | Character | Gender | Role | Fish Audio title | Label | Voice id
--- | --- | --- | --- | --- | --- | ---
en-IN | Laura | female | main | Laura | clear female narrator | e3cd384158934cc9a01029cd7d278634
en-IN | Selene | female | extra | Selene | soft calm female voice | b347db033a6549378b48d00acb0d06cd
en-IN | Adrian | male | extra | Adrian | steady male narrator | bf322df2096a46f18c579d0baa36f41d
hi-IN | Ishani | female | main | Friendly Hindi Voice | clear friendly Hindi female voice | 94fc4065e6e04b9baf1aea2107e91d66
hi-IN | Aryan | male | extra | आर्यन Aryan | clear friendly Hindi male voice | 4ebf5f78ef984caba1fbf70c8803f12b
hi-IN | Sanjay | male | extra | Bunty | warm confident Hindi male voice | 6366ea69a97d41ada9eb855a64e56fba
te-IN | Sravani | female | main | మృదువైన తెలుగు వాయిస్ | clear gentle sweet Telugu female voice | dd6199ce73f04bf18b10e1687c8472ed
te-IN | Anvitha | female | extra | లత Lata | bright expressive Telugu female voice | 171122b90809487fa626406f8337e994
te-IN | Karthik | male | extra | కార్తీక్ Karthik | clear professional Telugu male voice | 3fa40f9596bb4f0c8cd1d796eac43fa5
ta-IN | Kavya | female | main | இளம்பெண் குரல் | clear warm Tamil female voice | 0df3ec0735ae44a5a27c7b0009239210
ta-IN | Pavithra | female | extra | tamil sneha | clear friendly Tamil female voice | 31792949c082466bab25d6f3327ac216
ta-IN | Kathir | male | extra | தெளிவான தமிழ் உரையாளர் | deep clear Tamil male voice | d8f32f60ec1f42f789b831f449cf43c0
kn-IN | Chaitra | female | main | ಚೈತ್ರಾ Chaitra | clear professional Kannada female voice | 86e2003b9e864c40992f941139e63f4c
kn-IN | Anita | female | extra | ಶಾಂತ ಕನ್ನಡ ಧ್ವನಿ | calm storytelling Kannada female voice | 92dbed0026104689bc0bca1e516e2061
kn-IN | Prajwal | male | extra | ಪ್ರಜ್ವಲ್ Prajwal | clear brisk Kannada male voice | 56e03b67752c41b19b894777ee9006c0
ml-IN | Gayatri | female | main | ഗായത്രി Gayatri | clear empathetic Malayalam female voice | 794b458b1605411c9a249d067b7022dd
ml-IN | Anjali | female | extra | RN | soft warm gentle Malayalam female voice | c53ae4c2496a4376900691e99f790be1
ml-IN | Arun | male | extra | Friendly Malayalam Speaker | friendly clear Malayalam male voice | 587bcf8d3b864fadadc3a10bbb819e9b
mr-IN | Sai | female | main | शांत मराठी स्त्री | calm warm gentle Marathi female voice | fbc9e8ecd2bf40eab03f432ca3fd1077
mr-IN | Meera | female | extra | सई Sai | clear professional Marathi female voice | 4c7b5fd24ef741f19cfc9507a0455616
mr-IN | Sameer | male | extra | Warm Marathi Narrator | warm clear Marathi male voice | f7c0cb8373774cf59aa926b6d2499563
bn-IN | Nusrat | female | main | Bengali Melody | soft warm gentle Bengali female voice | d017252f4aa447509f0bf0111c56e8c0
bn-IN | Mou | female | extra | শান্ত মেয়ে কন্ঠ | calm expressive Bengali female voice | a776116d6eb04deba4cc5222cad3e6bd
bn-IN | Romel | male | extra | Romel | calm professional Bengali male voice | e3856b21a37d4a648395292b21539d45
gu-IN | Hetal | female | main | મધુર ગુજરાતી અવાજ | sweet clear friendly Gujarati female voice | 0d59cab4a53e49e385bd19d981fc7f77
gu-IN | Janki | female | extra | રિદ્ધિ Riddhi | clear professional Gujarati female voice | 65df8ca39f644eb0b603b68ad6822167
gu-IN | Hardik | male | extra | હાર્દિક Hardik | clear brisk Gujarati male voice | e4349954438b4cc08d4b64185decb020
pa-IN | Simran | female | main | ਪੰਜਾਬੀ ਮਹਿਲਾ ਵੋਇਸ | clear smooth calm Punjabi female voice | d45d7419aca445eb9a4787331d050030
pa-IN | Harleen | female | extra | ਸਹਿਜ ਪੰਜਾਬੀ ਆਵਾਜ਼ | calm pleasant Punjabi female voice | 3e9cca3ba8ea4ed58eb8b34e3d83e27a
pa-IN | Gurpreet | male | extra | ਵਿਕਰਮ Vikram | clear friendly Punjabi male voice | 25c2cfd3d6194a3aa34850dfde4b20b5
or-IN | Ipsita | female | main | ଓଡିଆ ଉପସ୍ଥାପିକା | clear crisp energetic Odia female voice | 80dd00eab940422f8228f6a8700f1b78
or-IN | Farhin | female | extra | Vipin kumar | clear calm friendly Odia female voice | 8a3d1a299efe47bcb05f5ec7d061e3f1
or-IN | Bikash | male | extra | DK Voice | clear crisp measured Odia male voice | 8b8cbda758514dc5b6494b7238269784
as-IN | Rupali | female | main | Shabana Shaikh | soft calm gentle Assamese female voice | 756940ba2b39448fb663a8a723090cf6
as-IN | Junali | female | extra | Assamese Young Female | clear calm friendly Assamese female voice | 2dcb20f319694c6eb077a4113cac2740
as-IN | Varsit | male | extra | Varsit Kha | clear confident Assamese male voice | ec728313bf7341bfaeef312adf35d011

## Prompts you can use

Use the character name when you know it.

- "Change the Hindi voice of Sanjay."
- "Change the Telugu voice of Anvitha."
- "Change the Kannada voice of Chaitra."
- "Change the Gujarati voice of Janki."
- "Change the Punjabi voice of Gurpreet."
- "Change the Odia voice of Ipsita."
- "Change the Assamese voice of Rupali."

Use the Fish Audio title when you do not remember the character name.

- "Change the voice to Friendly Hindi Voice."
- "Change the voice to Bharatiya Sneha voice."
- "Change the voice to DK Voice."

Use the label when you remember the sound.

- "Change the voice to the calm Punjabi female voice."
- "Change the voice to the clear professional Gujarati female voice."

If you want a newer voice for the same character, say:

- "Give Sanjay a newer warm Hindi male voice."
- "Give Anita a newer calm Kannada female voice."
