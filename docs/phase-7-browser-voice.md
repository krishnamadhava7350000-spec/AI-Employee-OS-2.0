# Phase 7 browser voice architecture

Start with a turn-based voice option in the authenticated employee playground. The user speaks, reviews the transcript, and submits it through the existing chat form. The existing Brain generates the reply and remains responsible for retrieval, action proposals, and policy. Add optional playback of the assistant's visible reply. This first increment targets live dictation and playback in the browser. Continuous, interruptible audio conversation remains a separate milestone within Phase 7.

## First implementation

1. Add voice controls to the playground instance of `EmployeeChat`. Detect browser speech recognition and speech synthesis independently. Keep the text composer available in every state, including unsupported browsers and denied microphone permission.
2. Start microphone capture only after an explicit click. Tell the user that browser speech recognition may send audio to the browser vendor's speech service. Use final transcript text as editable draft content. Keep interim results out of the submitted conversation.
3. Send reviewed text through the existing `/api/employees/[id]/chat` endpoint with the existing conversation ID. Voice transcripts can contain sensitive information and follow the same conversation storage rules as typed text. Audio stays out of app requests, storage, and logs. Keep action confirmation explicit. A recognition result by itself must never trigger the form or a confirmation.
4. Offer user-initiated playback through browser speech synthesis. Read the visible assistant reply text only. Cancel recognition or playback on navigation and component cleanup. If recognition or playback is unavailable or fails, keep the text interface usable.

## Providers and rollout

Use the current deterministic demo provider for Brain replies during QA. Browser speech capabilities vary across browsers and devices. Test at least one supported browser and the unsupported-browser fallback on localhost or HTTPS. The existing microphone permissions policy is scoped to the app origin. The first rollout is limited to the playground, so it needs no changes to the public chat page, iframe permissions, Supabase schema, or provider registry.

If browser recognition cannot meet accuracy, availability, or privacy requirements, evaluate explicitly configured speech-to-text and text-to-speech providers before expanding rollout. The registry already names those capabilities. A later server-backed integration would need typed adapter methods, audio size and duration limits, a retention policy, and cost approval. Measure time from the end of speech to an editable transcript and from submission to playable reply before selecting a streaming approach.

## Acceptance checks

- In a supported browser, dictate a reply, edit it, submit it once, and hear the assistant reply on request. Verify the text and voice inputs share the same conversation.
- Deny microphone permission, cancel recognition, and navigate away during recognition or playback. Verify capture and playback stop and the text path still works.
- Speak a phrase that resembles confirmation. Verify it stays in the composer until a user action and cannot change the pending action state merely by being recognized.
- Verify the text playground and the public page and widget continue to work with the existing authentication and confirmation behavior.
